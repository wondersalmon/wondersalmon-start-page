import type { PageApi } from './api';
import { backgrounds } from './backgrounds';
import { isWebAddress, type Page } from './page';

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

function readOrigin(address: string): string | null {
  try {
    return new URL(address, location.href).origin;
  } catch {
    return null;
  }
}

/** Путь от корня сайта. `//сайт/файл` и `/\сайт/файл` браузер считает чужим адресом. */
const keepLocal = (path: string): string => (readOrigin(path) === location.origin ? path : '');

/** Файл лежит на другом сайте: его владелец увидит IP-адрес каждого, кто открыл страницу. */
const isForeign = (source: string): boolean =>
  isWebAddress(source.trim()) && readOrigin(source.trim()) !== location.origin;

/** Что страница загружает с других сайтов. Портреты берутся из мира, поэтому героев передают отдельно. */
export function listForeign(
  { background, extras, hidden, sound }: Page,
  heroes: readonly Hero[] = [],
): string[] {
  const names: string[] = [];
  if (isForeign(background)) names.push('фон');
  if (extras.some((extra) => extra.kind === 'image' && isForeign(extra.src))) names.push('картинка');
  if (!hidden.includes('party') && heroes.some(({ portrait }) => isForeign(portrait))) {
    names.push('портреты героев');
  }
  if (isForeign(sound.music)) names.push('музыка');
  if (isForeign(sound.ambience)) names.push('фоновый звук');
  return names;
}

/** Адрес картинки или музыки для браузера. Пустая строка — показывать нечего. */
export function resolveFile(api: PageApi, source: string): string {
  const path = source.trim();
  const builtIn = backgrounds.find(({ id }) => id === path);
  if (builtIn) return builtIn.url;
  if (!path || isWebAddress(path)) return path;
  if (path.startsWith('/')) return keepLocal(path);
  // Любая другая схема (`data:`, `javascript:`) — не файл мира.
  if (/^[a-z][a-z\d+.-]*:/i.test(path)) return '';
  // Файлы мира лежат от корня сайта, а в данных записаны без первой косой черты.
  return api.assets.resolveUrl(path) ?? keepLocal(`/${path}`);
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
