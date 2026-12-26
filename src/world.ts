import type { PageApi } from './api';
import { backgrounds } from './backgrounds';
import { createId, isWebAddress, type Page, parsePage } from './page';

/** Папка мира для картинок и показанных страниц. */
export const FOLDER = 'start-pages';

export interface Hero {
  id: string;
  name: string;
  /** Пустая строка — портрета нет. */
  portrait: string;
  /** Кто из участников им управляет. */
  ownerIds: readonly string[];
}

/** Адрес картинки или музыки для браузера. Пустая строка — показывать нечего. */
export function resolveFile(api: PageApi, source: string): string {
  const path = source.trim();
  const builtIn = backgrounds.find(({ id }) => id === path);
  if (builtIn) return builtIn.url;
  if (!path || isWebAddress(path) || path.startsWith('/')) return path;
  // Любая другая схема (`data:`, `javascript:`) — не файл мира.
  if (/^[a-z][a-z\d+.-]*:/i.test(path)) return '';
  // Файлы мира лежат от корня сайта, а в данных записаны без первой косой черты.
  return api.assets.resolveUrl(path) ?? `/${path}`;
}

/** Пишет копию страницы в папку мира и возвращает её путь. Удалять файлы VTTG модулю не даёт. */
export async function savePage(api: PageApi, page: Page): Promise<string> {
  const data = new Blob([JSON.stringify(page)], { type: 'application/json' });
  return (await api.assets.upload(FOLDER, `page-${createId()}.json`, data)).relativePath;
}

/** Читает копию страницы. При обрыве связи пробует ещё, потом сдаётся и возвращает `null`. */
export async function loadPage(api: PageApi, file: string): Promise<Page | null> {
  for (const delay of [0, 1000, 5000]) {
    if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay));
    try {
      const response = await fetch(resolveFile(api, file));
      if (!response.ok) throw new Error(`Сервер ответил ${response.status}`);
      const page = parsePage(await response.json());
      if (page) return page;
      throw new Error('В файле не страница');
    } catch (error) {
      console.error(`[${api.moduleId}] Страница не загрузилась`, error);
    }
  }
  return null;
}

/** Персонажи, которыми управляет кто-то из игроков. */
export const listHeroes = (api: PageApi): Hero[] =>
  api.scene
    .getAllActors()
    .filter(({ ownerIds }) => (ownerIds?.length ?? 0) > 0)
    .map(({ id, name, avatar, ownerIds }) => ({
      id,
      name: name || 'Без имени',
      portrait: resolveFile(api, avatar ?? ''),
      ownerIds: (ownerIds ?? []).filter((it): it is string => typeof it === 'string'),
    }));

/** Открывает запись журнала. Ссылку открывает сам браузер. */
export function openNote(api: PageApi, noteId: string): void {
  if (api.journal.getNote(noteId)) api.journal.open(noteId);
  else api.notifications.info('Запись пока недоступна', 'Мастер ещё не открыл её игрокам');
}
