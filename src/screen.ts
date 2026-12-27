import { computed, shallowRef } from 'vue';

import type { PageApi } from './api';
import { type Page, toPlayerPage } from './page';
import { createPublication, type PublicationView } from './publication';
import { loadPage } from './publicationFiles';
import type { Announcement } from './publicationRecords';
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
    isGM && !preview.value && announced.value !== null &&
    (!announced.value.departure || canBringBack.value),
  );

  let reload: ReturnType<typeof setTimeout> | undefined;
  let loading = new AbortController();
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

  function receive({ announcement: next, page, isLate }: PublicationView): void {
    const previous = announced.value;
    const isNewShow = previous?.revision !== next?.revision;
    const isNewFile = isNewShow || previous?.file !== next?.file;
    if (isNewShow) {
      published.value = null;
      isFolded.value = false;
      canBringBack.value = false;
    }
    if (isNewFile) cancelLoad();
    if (isNewFile || previous?.departure?.id !== next?.departure?.id) announced.value = next;
    travel.receive(next?.departure ?? null, isLate);
    if (!next) return;

    const known = published.value;
    const isMoved = known?.departure?.id !== next.departure?.id;
    if (page) {
      if (known?.page !== page || isMoved) published.value = { ...next, page };
      cancelLoad();
    } else {
      if (known && isMoved) published.value = { ...known, departure: next.departure };
      if (isNewFile && known?.file !== next.file) void load(next);
    }
  }

  /** Связь вернулась: страницу, которой ещё нет, просим сразу. */
  function retryPage(): void {
    const next = announced.value;
    if (next && next.file !== published.value?.file) void load(next);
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
          api, sceneId, (next) => publication.move(target, next), publication.isSceneUsed, () => stopped,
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
