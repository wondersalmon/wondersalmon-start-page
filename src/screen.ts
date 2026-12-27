import { computed, shallowRef } from 'vue';

import type { PageApi } from './api';
import { type Page, toPlayerPage } from './page';
import { createPublication, type Announcement, type PublicationView } from './publication';
import { loadPage } from './publicationFiles';
import { createQueue } from './shared/queue';
import { createScreenTravel, startTravel } from './travel';

/** Пауза растёт, чтобы не стучаться в пропавший файл. */
const RELOAD_DELAY = 15_000;
const MAX_RELOAD_DELAY = 300_000;

export interface Published extends Announcement {
  page: Page;
}

/** Вид этого участника: опубликованная страница, предпросмотр или стол. */
export function createScreen(api: PageApi) {
  const isGM = api.scene.isGM();
  const travel = createScreenTravel(api, isGM);
  const announced = shallowRef<Announcement | null>(null);
  const published = shallowRef<Published | null>(null);
  const isFolded = shallowRef(false);
  const isTravelReady = shallowRef(false);
  const canBringBack = shallowRef(false);
  const preview = shallowRef<{ page: Page; onClose: () => void } | null>(null);
  const queue = createQueue();
  let stopped = false;

  const isPageOpen = computed(() => {
    const next = announced.value;
    if (!next) return false;
    return isGM ? !next.departure && !isFolded.value : !next.departure || travel.isTravelling.value;
  });
  const shown = computed(() => {
    if (preview.value) return { page: preview.value.page, isPreview: true };
    const live = published.value;
    return live && isPageOpen.value ? { page: live.page, isPreview: false } : null;
  });
  const isLoading = computed(() => isPageOpen.value && !shown.value);
  const hasPanel = computed(() =>
    isGM && isTravelReady.value && !preview.value && announced.value !== null &&
    (!announced.value.departure || canBringBack.value),
  );

  let reload: ReturnType<typeof setTimeout> | undefined;
  let loading = new AbortController();
  let fileReady = false;
  function cancelLoad(): void {
    clearTimeout(reload);
    loading.abort();
    loading = new AbortController();
  }

  async function load(next: Announcement, delay = RELOAD_DELAY): Promise<void> {
    cancelLoad();
    const { signal } = loading;
    const page = await loadPage(api, next.file, signal);
    const latest = announced.value;
    if (signal.aborted || latest?.file !== next.file || latest.revision !== next.revision) return;
    if (page) {
      published.value = { ...latest, page };
      return;
    }
    if (published.value?.file === next.file) return;
    reload = setTimeout(() => void load(latest, Math.min(delay * 2, MAX_RELOAD_DELAY)), delay);
    if (isGM && delay === RELOAD_DELAY) {
      api.notifications.error(
        'Показанная страница не загрузилась',
        'Игроки могут её не увидеть. Покажите страницу ещё раз или уберите её',
      );
    }
  }

  function receive({ announcement: next, page, fileReady: ready, travelReady, isLate }: PublicationView): void {
    const previous = announced.value;
    const newRevision = previous?.revision !== next?.revision;
    const newFile = newRevision || previous?.file !== next?.file;
    const shouldLoad = ready && (newFile || !fileReady);
    if (newRevision) {
      published.value = null;
      isFolded.value = false;
      canBringBack.value = false;
    }
    if (newFile) cancelLoad();
    fileReady = ready;
    isTravelReady.value = travelReady;
    if (newFile || previous?.departure?.id !== next?.departure?.id) announced.value = next;
    if (travelReady) travel.receive(next?.departure ?? null, isLate);
    else if (newRevision) travel.receive(null, false);
    if (!next) return;

    const known = published.value;
    if (page) {
      if (known?.page !== page || known.departure?.id !== next.departure?.id) {
        published.value = { ...next, page };
        cancelLoad();
      }
    } else if (known && known.departure?.id !== next.departure?.id) {
      published.value = { ...known, departure: next.departure };
    }
    if (!page && shouldLoad && published.value?.file !== next.file) void load(next);
  }

  function retryPage(): void {
    const next = announced.value;
    if (next && fileReady && next.file !== published.value?.file) void load(next);
  }

  const publication = createPublication(api, receive, retryPage);

  return {
    isGM,
    announced,
    published,
    shown,
    isLoading,
    hasPanel,
    isFolded,
    closePreview(): void {
      const { onClose } = preview.value ?? {};
      preview.value = null;
      onClose?.();
    },
    showPreview(page: Page, onClose: () => void): void {
      if (!stopped) preview.value = { page: toPlayerPage(page), onClose };
    },
    publish(page: Page): Promise<void> {
      const snapshot = toPlayerPage(page);
      return queue.enqueue(() => publication.publish(snapshot));
    },
    update(page: Page): Promise<void> {
      const snapshot = toPlayerPage(page);
      const target = publication.target();
      return queue.enqueue(() => publication.update(snapshot, target));
    },
    start(sceneId: string): Promise<void> {
      const target = publication.movement();
      return queue.enqueue(async () => {
        if (!target || !publication.canMove(target)) return;
        const moved = await startTravel(
          api, sceneId, (next) => publication.move(target, next), publication.usesScene, () => stopped,
        );
        if (moved && !stopped) canBringBack.value = true;
      });
    },
    bringBack(): Promise<void> {
      const target = publication.movement();
      return queue.enqueue(async () => {
        if (target?.previous && await publication.move(target, null)) isFolded.value = false;
      });
    },
    hidePanel: () => void (canBringBack.value = false),
    unpublish: () => queue.enqueue(publication.unpublish),
    stop(): void {
      stopped = true;
      queue.stop();
      publication.stop();
      travel.stop();
      cancelLoad();
      preview.value = null;
      announced.value = null;
      published.value = null;
    },
  };
}

export type Screen = ReturnType<typeof createScreen>;
