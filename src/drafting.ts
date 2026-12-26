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

  /** Записывает картинку туда, откуда начали загрузку, даже если мастер уже ушёл оттуда. */
  function placeImage(pageId: string, blockId: string | null, source: string): boolean {
    const isOpen = draft.value?.id === pageId;
    const stored = library.find(pageId);
    const page = isOpen ? draft.value : stored && copyPage(stored);
    if (!page) return false;

    if (blockId === null) {
      page.background = source;
    } else {
      const extra = page.extras.find(({ id }) => id === blockId);
      if (extra?.kind !== 'image') return false;
      extra.src = source;
    }
    if (!isOpen) {
      library
        .save(page)
        .catch((error: unknown) => reportFailure(api, 'Страница не сохранилась', error));
    }
    return true;
  }

  return {
    draft,
    saveState,
    flush,
    select,
    remove,
    /** `blockId` — картинка блока, `null` — фон страницы. */
    async uploadImage(file: File, pageId: string, blockId: string | null): Promise<void> {
      // Своё имя: в исходном бывают кириллица и пробелы, а одинаковые затёрли бы друг друга.
      const extension = /\.([a-z\d]{2,5})$/i.exec(file.name)?.[1]?.toLowerCase() ?? 'png';
      try {
        const { relativePath } = await api.assets.upload(FOLDER, `${createId()}.${extension}`, file);
        if (!placeImage(pageId, blockId, relativePath)) {
          api.notifications.info('Картинка не понадобилась', 'Блок или страницу уже удалили');
        }
      } catch (error) {
        reportFailure(api, 'Картинка не загрузилась', error);
      }
    },
    stop(): void {
      void flush();
      scope.stop();
      // Картинка, которая ещё загружается, запишется в хранилище, а не в черновик.
      draft.value = null;
    },
  };
}

export type Drafting = ReturnType<typeof createDrafting>;
