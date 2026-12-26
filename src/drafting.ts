import { effectScope, ref, watch } from 'vue';

import { reportFailure } from './shared/report';
import type { PageApi } from './api';
import type { Library } from './library';
import { copyPage, createId, type Page } from './page';
import { FOLDER } from './world';

const SAVE_DELAY = 600;

/**
 * Страница, которую мастер правит, и её автосохранение. Живёт дольше окна
 * редактора: правка и загрузка картинки не пропадают, если окно закрыли.
 */
export function createDrafting(api: PageApi, library: Library) {
  const draft = ref<Page | null>(null);
  const saveState = ref<'saved' | 'pending' | 'failed'>('saved');
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** Номер правки: по нему видно, что записалась последняя. */
  let revision = 0;

  /** Записывает черновик, если в нём есть несохранённое. */
  async function flush(): Promise<void> {
    clearTimeout(timer);
    const page = draft.value;
    if (!page || saveState.value === 'saved') return;

    const { id } = page;
    const written = revision;
    const isLatest = () => draft.value?.id === id && revision === written;
    try {
      await library.save(page);
      if (isLatest()) saveState.value = 'saved';
    } catch (error) {
      if (isLatest()) saveState.value = 'failed';
      reportFailure(api, 'Страница не сохранилась', error);
    }
  }

  function markChanged(): void {
    revision += 1;
    saveState.value = 'pending';
    clearTimeout(timer);
    timer = setTimeout(() => void flush(), SAVE_DELAY);
  }

  const scope = effectScope(true);
  scope.run(() =>
    watch(
      draft,
      (page, previous) => {
        // Смена страницы — не правка.
        if (page && page === previous) markChanged();
      },
      { deep: true, flush: 'sync' },
    ),
  );

  function select(pageId: string | null): void {
    void flush();
    const page = library.find(pageId);
    revision += 1;
    draft.value = page ? copyPage(page) : null;
    saveState.value = 'saved';
    if (page && library.isUnsaved(page.id)) {
      // Прошлая запись не удалась или ещё идёт. Повтор покажет верное состояние.
      saveState.value = 'pending';
      void flush();
    }
  }

  async function remove(pageId: string): Promise<void> {
    await library.remove(pageId);
    if (draft.value?.id === pageId) select(library.pages.value[0]?.id ?? null);
  }

  /** Записывает файл туда, откуда начали загрузку, даже если мастер уже ушёл оттуда. */
  function placeFile(pageId: string, put: (page: Page) => boolean): boolean {
    const isOpen = draft.value?.id === pageId;
    const stored = library.find(pageId);
    const page = isOpen ? draft.value : stored && copyPage(stored);
    if (!page || !put(page)) return false;
    if (!isOpen) {
      library
        .save(page)
        .catch((error: unknown) => reportFailure(api, 'Страница не сохранилась', error));
    }
    return true;
  }

  /** Загружает файл в мир и передаёт его путь в `put`. */
  async function upload(
    file: File,
    pageId: string,
    kind: 'Картинка' | 'Запись',
    put: (page: Page, source: string) => boolean,
  ): Promise<void> {
    // Своё имя: в исходном бывают кириллица и пробелы, а одинаковые затёрли бы друг друга.
    const fallback = kind === 'Картинка' ? 'png' : 'mp3';
    const extension = /\.([a-z\d]{2,5})$/i.exec(file.name)?.[1]?.toLowerCase() ?? fallback;
    try {
      const { relativePath } = await api.assets.upload(FOLDER, `${createId()}.${extension}`, file);
      if (!placeFile(pageId, (page) => put(page, relativePath))) {
        api.notifications.info(`${kind} не понадобилась`, 'Блок или страницу уже удалили');
      }
    } catch (error) {
      reportFailure(api, `${kind} не загрузилась`, error);
    }
  }

  return {
    draft,
    saveState,
    flush,
    select,
    remove,
    /** `blockId` — картинка блока, `null` — фон страницы. */
    uploadImage: (file: File, pageId: string, blockId: string | null) =>
      upload(file, pageId, 'Картинка', (page, source) => {
        if (blockId === null) {
          page.background = source;
          return true;
        }
        const extra = page.extras.find(({ id }) => id === blockId);
        if (extra?.kind !== 'image') return false;
        extra.src = source;
        return true;
      }),
    uploadSound: (file: File, pageId: string, field: 'music' | 'ambience') =>
      upload(file, pageId, 'Запись', (page, source) => {
        page.sound[field] = source;
        return true;
      }),
    stop(): void {
      void flush();
      scope.stop();
      // Картинка, которая ещё загружается, запишется в хранилище, а не в черновик.
      draft.value = null;
    },
  };
}

export type Drafting = ReturnType<typeof createDrafting>;
