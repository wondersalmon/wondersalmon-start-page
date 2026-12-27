import type { PageApi } from './api';
import { backgrounds } from './backgrounds';
import { isWebAddress } from './page';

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
