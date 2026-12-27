import { effectScope, ref, toRef, watch } from 'vue';

import { reportFailure } from './shared/report';
import type { PageApi } from './api';
import type { Library } from './library';
import { copyPage, createId, type Page } from './page';
import { FOLDER } from './world';

const SAVE_DELAY = 600;

export type SaveState = 'saved' | 'pending' | 'failed';
type FileField = 'background' | 'music' | 'ambience' | { blockId: string };

function fileSource(page: Page | null | undefined, field: FileField) {
  if (!page) return;
  if (field === 'background') return toRef(page, 'background');
  if (typeof field === 'string') return toRef(page.sound, field);
  const block = page.extras.find(({ id }) => id === field.blockId);
  if (block?.kind === 'image') return toRef(block, 'src');
}

/**
 * Страница, которую мастер правит, и её автосохранение. Живёт дольше окна
 * редактора: правка и загрузка картинки не пропадают, если окно закрыли.
 */
export function createDrafting(api: PageApi, library: Library) {
  const draft = ref<Page | null>(null);
  const saveState = ref<SaveState>('saved');
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** Номер правки: по нему видно, что записалась последняя. */
  let revision = 0;
  let uploadNumber = 0;
  const uploads = new Map<string, number>();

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

  /** Записывает путь туда, откуда начали загрузку, пока выбор мастера ещё актуален. */
  async function upload(
    file: File,
    pageId: string,
    kind: 'Картинка' | 'Запись',
    field: FileField,
  ): Promise<void> {
    const currentPage = () => (draft.value?.id === pageId ? draft.value : library.find(pageId));
    const readSource = () => fileSource(currentPage(), field)?.value;
    const original = readSource();
    const key = JSON.stringify([pageId, field]);
    const number = ++uploadNumber;
    uploads.set(key, number);
    let wasEdited = false;
    const stopWatching = scope.run(() =>
      watch(readSource, () => void (wasEdited = true), { flush: 'sync' }),
    );
    // Своё имя: в исходном бывают кириллица и пробелы, а одинаковые затёрли бы друг друга.
    const fallback = kind === 'Картинка' ? 'png' : 'mp3';
    const extension = /\.([a-z\d]{2,5})$/i.exec(file.name)?.[1]?.toLowerCase() ?? fallback;
    try {
      const { relativePath } = await api.assets.upload(FOLDER, `${createId()}.${extension}`, file);
      const stored = currentPage();
      const source = fileSource(stored, field);
      if (!stored || !source) {
        api.notifications.info(`${kind} не понадобилась`, 'Блок или страницу уже удалили');
      } else if (uploads.get(key) !== number || wasEdited || source.value !== original) {
        api.notifications.info(`${kind} не понадобилась`, 'Выбран другой файл или адрес');
      } else if (stored === draft.value) {
        source.value = relativePath;
      } else {
        const page = copyPage(stored);
        fileSource(page, field)!.value = relativePath;
        void library.save(page).catch((error: unknown) =>
          reportFailure(api, 'Страница не сохранилась', error),
        );
      }
    } catch (error) {
      if (uploads.get(key) === number && !wasEdited) reportFailure(api, `${kind} не загрузилась`, error);
    } finally {
      stopWatching?.();
      if (uploads.get(key) === number) uploads.delete(key);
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
      upload(file, pageId, 'Картинка', blockId === null ? 'background' : { blockId }),
    uploadSound: (file: File, pageId: string, field: 'music' | 'ambience') =>
      upload(file, pageId, 'Запись', field),
    stop(): void {
      void flush();
      scope.stop();
      // Картинка, которая ещё загружается, запишется в хранилище, а не в черновик.
      draft.value = null;
    },
  };
}

export type Drafting = ReturnType<typeof createDrafting>;
