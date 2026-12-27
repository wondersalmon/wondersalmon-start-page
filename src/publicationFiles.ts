import type { PageApi } from './api';
import { createId, type Page, parsePage } from './page';
import { FOLDER, resolveFile } from './world';

const TIMEOUT = 10_000;
const RETRY_DELAYS = [0, 1000, 5000];

/**
 * Записывает страницу и возвращает её путь. Файл в мир может загрузить и игрок,
 * поэтому доверять можно только пути из настройки мира, а не имени или папке.
 */
export async function savePage(api: PageApi, page: Page): Promise<string> {
  const data = new Blob([JSON.stringify(page)], { type: 'application/json' });
  return (await api.assets.upload(FOLDER, `page-${createId()}.json`, data)).relativePath;
}

async function readPage(api: PageApi, file: string, lifetime: AbortSignal): Promise<Page> {
  const signal = AbortSignal.any([lifetime, AbortSignal.timeout(TIMEOUT)]);
  const response = await fetch(resolveFile(api, file), { signal });
  if (!response.ok) throw new Error(`Сервер ответил ${response.status}`);
  const page = parsePage(await response.json());
  if (!page) throw new Error('В файле не страница');
  return page;
}

function waitForRetry(delay: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const finish = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', finish);
      resolve();
    };
    const timer = setTimeout(finish, delay);
    signal.addEventListener('abort', finish, { once: true });
  });
}

/** `null` — страница не загрузилась или загрузку отменили. */
export async function loadPage(api: PageApi, file: string, signal: AbortSignal): Promise<Page | null> {
  for (const delay of RETRY_DELAYS) {
    if (delay > 0) await waitForRetry(delay, signal);
    if (signal.aborted) return null;
    try {
      const page = await readPage(api, file, signal);
      return signal.aborted ? null : page;
    } catch (error) {
      if (signal.aborted) return null;
      console.error(`[${api.moduleId}] Страница не загрузилась`, error);
    }
  }
  return null;
}
