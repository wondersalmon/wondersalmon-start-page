import { computed, shallowRef } from 'vue';

import type { PageApi } from './api';
import { copyPage, createId, type Page, toPlayerPage } from './page';
import { createTravel } from './travel';
import { loadPage, savePage } from './world';

const SETTING = 'published';
const MOVED_KEY = 'vttg-start-page:moved';
/** Столько ждём прежнюю сцену у того, кто вошёл, когда игра уже идёт. */
const RETURN_PATIENCE = 3000;
/** Пауза перед новой загрузкой файла. Растёт вдвое, чтобы не стучаться в пропавший файл. */
const RELOAD_DELAY = 15_000;
const MAX_RELOAD_DELAY = 300_000;

/** Мастер перевёл всех на карту. */
export interface Departure {
  /** Отличает этот перевод от прежних. */
  id: string;
  sceneId: string;
}

/**
 * Что лежит в настройке мира. Сама страница — в файле: настройку длиннее
 * примерно 500 символов VTTG 1.0.137 не принимает.
 */
interface Announcement {
  /** Меняется, когда мастер показывает страницу заново. */
  revision: string;
  file: string;
  /** `null` — игроки ещё на странице. */
  departure: Departure | null;
}

export interface Published extends Announcement {
  page: Page;
}

type Fields = Partial<Record<string, unknown>>;

function readDeparture(value: unknown): Departure | null {
  const { id, sceneId } = (value ?? {}) as Fields;
  return typeof id === 'string' && typeof sceneId === 'string' ? { id, sceneId } : null;
}

function readAnnouncement(value: unknown): Announcement | null {
  if (typeof value !== 'string' || !value) return null;
  try {
    const { revision, file, departure } = (JSON.parse(value) ?? {}) as Fields;
    if (typeof revision !== 'string' || typeof file !== 'string') return null;
    return { revision, file, departure: readDeparture(departure) };
  } catch {
    return null;
  }
}

/** Хранилище браузера бывает закрыто настройками. */
function readMoved(): string | null {
  try {
    return sessionStorage.getItem(MOVED_KEY);
  } catch {
    return null;
  }
}

function writeMoved(departureId: string): void {
  try {
    sessionStorage.setItem(MOVED_KEY, departureId);
  } catch {
    // Запомнить нельзя, но перейти на карту это не мешает.
  }
}

/** Что показано у этого участника: страница мастера или предпросмотр. */
export function createScreen(api: PageApi) {
  const isGM = api.scene.isGM();
  const travel = createTravel(api);
  /** Что мастер объявил в мире. Страница к этому может ещё загружаться или не загрузиться. */
  const announced = shallowRef<Announcement | null>(null);
  /** Страница, которая загрузилась. */
  const published = shallowRef<Published | null>(null);
  /** Игрок ещё переходит на карту: страница закрывает ему пустой стол. */
  const isTravelling = shallowRef(false);
  /** Мастер свернул страницу у себя, чтобы видеть стол. */
  const isFolded = shallowRef(false);
  /** Мастер сам перевёл игроков, и ему ещё нужна кнопка «Вернуть». */
  const canBringBack = shallowRef(false);
  const preview = shallowRef<{ page: Page; onClose: () => void } | null>(null);

  const shown = computed(() => {
    if (preview.value) return { page: preview.value.page, isPreview: true };
    const live = published.value;
    if (!live) return null;
    const isOpen = isGM ? !live.departure && !isFolded.value : !live.departure || isTravelling.value;
    return isOpen ? { page: live.page, isPreview: false } : null;
  });

  /** Панель мастера: пока игроки на странице и сразу после перевода. */
  const hasPanel = computed(
    () =>
      isGM &&
      !preview.value &&
      announced.value !== null &&
      (!announced.value.departure || canBringBack.value),
  );

  function closePreview(): void {
    const { onClose } = preview.value ?? {};
    preview.value = null;
    onClose?.();
  }

  let reload: ReturnType<typeof setTimeout> | undefined;

  /** Берёт страницу из файла. Не вышло — повторяет, пока мастер не показал другую. */
  async function load(next: Announcement, reloadDelay = RELOAD_DELAY): Promise<void> {
    clearTimeout(reload);
    const page = await loadPage(api, next.file);
    // Пока страница загружалась, мастер мог показать другую. Перевод на карту файла не меняет.
    const latest = announced.value;
    if (latest?.file !== next.file) return;
    if (page) {
      published.value = { ...latest, page };
      return;
    }
    // Её уже загрузила повторная попытка.
    if (published.value?.file === next.file) return;
    // Не пришла правка — оставляем прежний вид. Другую страницу мастер уже убрал.
    if (published.value?.revision !== next.revision) published.value = null;
    clearTimeout(reload);
    reload = setTimeout(
      () => void load(latest, Math.min(reloadDelay * 2, MAX_RELOAD_DELAY)),
      reloadDelay,
    );
    // О повторах мастеру сообщать незачем.
    if (isGM && reloadDelay === RELOAD_DELAY) {
      api.notifications.error(
        'Показанная страница не загрузилась',
        'Игроки могут её не увидеть. Покажите страницу ещё раз или уберите её',
      );
    }
  }

  async function follow(next: Announcement | null): Promise<void> {
    const isSameFile = announced.value?.file === next?.file;
    announced.value = next;
    if (!isSameFile) clearTimeout(reload);
    const known = published.value;
    if (!next) {
      published.value = null;
      return;
    }
    if (known?.file === next.file) {
      published.value = { ...next, page: known.page };
      return;
    }
    // Перевод на карту действует сразу, даже если правка страницы ещё не загрузилась.
    if (known?.revision === next.revision) {
      published.value = { ...known, departure: next.departure };
    }
    // Тот же файл уже загружается.
    if (!isSameFile) await load(next);
  }

  async function depart({ id, sceneId }: Departure, isLate: boolean): Promise<void> {
    if (readMoved() === id) return;
    if (isLate) {
      const isBack = await travel.settle(RETURN_PATIENCE);
      if (isBack === null) return;
      if (isBack) {
        writeMoved(id);
        return;
      }
    }
    isTravelling.value = true;
    const isMoved = await travel.go(sceneId);
    // Мастер успел вернуть страницу или увести всех в другое место.
    if (isMoved === null) return;
    isTravelling.value = false;
    // Не вышло — после перезагрузки страницы игрок попробует ещё раз.
    if (isMoved) writeMoved(id);
    else {
      api.notifications.info('Сцена не открылась', 'Попросите мастера перенести вас на карту');
    }
  }

  function receive(value: unknown, isLate = false): void {
    const next = readAnnouncement(value);
    // Свою запись мастер тоже получает обратно, страница у него уже есть.
    if (JSON.stringify(next) === JSON.stringify(announced.value)) return;

    const previous = announced.value?.departure?.id;
    if (next?.revision !== announced.value?.revision) isFolded.value = false;
    void follow(next);
    if (isGM || next?.departure?.id === previous) return;
    travel.cancel();
    isTravelling.value = false;
    if (next?.departure) void depart(next.departure, isLate);
  }

  function retry(): void {
    // Пока связи не было, игрок мог пропустить объявление. Мастер пишет его сам.
    if (!isGM) receive(api.settings.get(SETTING));
    const next = announced.value;
    if (next && next.file !== published.value?.file) void load(next);
  }

  let queue: Promise<unknown> = Promise.resolve();
  /** Действия мастера по одному: медленный показ не отменит «Убрать», нажатое после него. */
  function enqueue(action: () => Promise<void>): Promise<void> {
    const result = queue.then(action);
    queue = result.catch(() => {});
    return result;
  }

  /** Записывает объявление. Не вышло — возвращает прежнее. */
  async function announce(next: Announcement, page: Page | null): Promise<void> {
    const previous = announced.value;
    announced.value = next;
    try {
      await api.settings.set(SETTING, JSON.stringify(next));
    } catch (error) {
      if (announced.value === next) {
        announced.value = previous;
        if (previous) retry();
      }
      throw error;
    }
    if (announced.value === next && page) published.value = { ...next, page };
  }

  /** Файл каждый раз новый: прежний мастер мог удалить из папки мира. */
  async function show(source: Page, isNew: boolean): Promise<void> {
    const page = toPlayerPage(source);
    const file = await savePage(api, page);
    const current = announced.value;
    const isUpdate = !isNew && current !== null;
    await announce(
      {
        revision: isUpdate ? current.revision : createId(),
        file,
        departure: isUpdate ? current.departure : null,
      },
      page,
    );
    if (!isUpdate) isFolded.value = false;
  }

  /** Открывает сцену игрокам и подаёт сигнал. Дальше каждый переходит сам. */
  async function start(sceneId: string): Promise<void> {
    const current = announced.value;
    if (!current) return;
    const scene = api.scene.getAllScenes().find(({ id }) => id === sceneId);
    if (!scene) throw new Error('Такой сцены больше нет');

    const { visibility } = scene;
    const isClosed = visibility !== 'navigable';
    if (isClosed) api.scene.updateScene(sceneId, { visibility: 'navigable' });
    try {
      await announce(
        { ...current, departure: { id: createId(), sceneId } },
        published.value?.page ?? null,
      );
    } catch (error) {
      if (isClosed && visibility) api.scene.updateScene(sceneId, { visibility });
      throw error;
    }
    canBringBack.value = true;
    if (!api.scene.openScene(sceneId)) {
      api.notifications.info('Игроки переведены', 'У вас сцена не открылась, откройте её сами');
    }
  }

  const unsubscribe = api.settings.onChange(SETTING, (value) => receive(value));
  window.addEventListener('online', retry);
  receive(api.settings.get(SETTING), true);

  return {
    isGM,
    announced,
    published,
    shown,
    hasPanel,
    isFolded,
    closePreview,
    showPreview: (page: Page, onClose: () => void) =>
      void (preview.value = { page: toPlayerPage(page), onClose }),
    /** Показывает страницу всем игрокам, в том числе тем, кто уже на карте. */
    publish: (page: Page) => enqueue(() => show(copyPage(page), true)),
    /** Правит показанную страницу и никого с карты не возвращает. */
    update: (page: Page) => enqueue(() => show(copyPage(page), false)),
    start: (sceneId: string) => enqueue(() => start(sceneId)),
    /** Возвращает игроков с карты на страницу. */
    bringBack: () =>
      enqueue(async () => {
        const current = announced.value;
        if (!current?.departure) return;
        await announce({ ...current, departure: null }, published.value?.page ?? null);
        isFolded.value = false;
      }),
    hidePanel: () => void (canBringBack.value = false),
    unpublish: () =>
      enqueue(async () => {
        await api.settings.set(SETTING, '');
        await follow(null);
      }),
    stop(): void {
      clearTimeout(reload);
      travel.cancel();
      isTravelling.value = false;
      preview.value = null;
      announced.value = null;
      published.value = null;
      window.removeEventListener('online', retry);
      unsubscribe();
    },
  };
}

export type Screen = ReturnType<typeof createScreen>;
