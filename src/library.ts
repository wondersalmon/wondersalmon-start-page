import { shallowRef } from 'vue';

import type { PageApi } from './api';
import { copyPage, createId, type Page, parsePage } from './page';

const PREFIX = 'page-';

/** Черновики мастера. Каждый под своим ключом, чтобы два мастера не затирали чужие. */
export function createLibrary(api: PageApi) {
  const pages = shallowRef<readonly Page[]>([]);
  /** Правки, которых на сервере ещё нет: запись идёт или не удалась. */
  const unsaved = new Map<string, Page>();
  /** Запись, которая ждала в очереди за удалением, не должна вернуть страницу. */
  const removed = new Set<string>();
  let queue: Promise<unknown> = Promise.resolve();

  /** Обращения к хранилищу по одному: чтение не обгонит запись, а запись — удаление. */
  function enqueue<Result>(action: () => Promise<Result>): Promise<Result> {
    const result = queue.then(action);
    queue = result.catch(() => {});
    return result;
  }

  const setPages = (next: Iterable<Page>): void => {
    pages.value = [...next].sort((a, b) => a.title.localeCompare(b.title, 'ru'));
  };
  const put = (page: Page): void =>
    setPages([...pages.value.filter(({ id }) => id !== page.id), page]);

  return {
    pages,
    find: (pageId: string | null): Page | undefined => pages.value.find(({ id }) => id === pageId),
    isUnsaved: (pageId: string): boolean => unsaved.has(pageId),
    load: () =>
      enqueue(async () => {
        const stored = new Map<string, Page>();
        for (const [key, value] of Object.entries(await api.storage.getAll())) {
          const page = key.startsWith(PREFIX) ? parsePage(value) : null;
          // Ключ важнее поля: по нему страницу потом сохраняют и удаляют.
          const id = key.slice(PREFIX.length);
          if (page) stored.set(id, { ...page, id });
        }
        for (const [id, page] of unsaved) stored.set(id, page);
        setPages(stored.values());
      }),
    /** Новая страница появляется в списке, только когда записалась. */
    create: (page: Page) =>
      enqueue(async () => {
        const copy = copyPage(page);
        await api.storage.set(PREFIX + copy.id, copy);
        put(copy);
      }),
    async save(page: Page): Promise<void> {
      if (removed.has(page.id)) return;
      const copy = copyPage(page);
      // Сразу в список: к странице могут вернуться раньше, чем ответит сервер.
      put(copy);
      unsaved.set(copy.id, copy);
      return enqueue(async () => {
        if (removed.has(copy.id)) return;
        await api.storage.set(PREFIX + copy.id, copy);
        // Пока писали, могла прийти правка новее.
        if (unsaved.get(copy.id) === copy) unsaved.delete(copy.id);
      });
    },
    remove: (pageId: string) =>
      enqueue(async () => {
        await api.storage.delete(PREFIX + pageId);
        removed.add(pageId);
        unsaved.delete(pageId);
        setPages(pages.value.filter(({ id }) => id !== pageId));
      }),
  };
}

export type Library = ReturnType<typeof createLibrary>;

/** Страница из файла. Получает новый id, чтобы не заменить свою же. */
export function readPageFile(text: string): Page | null {
  try {
    const page = parsePage(JSON.parse(text));
    return page && { ...page, id: createId() };
  } catch {
    return null;
  }
}
