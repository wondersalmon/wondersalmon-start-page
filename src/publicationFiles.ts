import type { PageApi } from './api';
import { createId, type Page, parsePage } from './page';
import { FOLDER, resolveFile } from './world';

type History = 'edit' | 'move';

export const isPublicationFile = (file: string): boolean =>
  /^\/?(?:[\w-]+\/)*page-[\w-]+\.json$/.test(file);

export const numberedFile = (baseFile: string, kind: History, number: number): string =>
  baseFile.slice(0, -5) + '-' + kind + '-' + number + '.json';

async function saveJson(api: PageApi, name: string, value: unknown): Promise<string> {
  const data = new Blob([JSON.stringify(value)], { type: 'application/json' });
  return (await api.assets.upload(FOLDER, name, data)).relativePath;
}

export const savePage = (api: PageApi, page: Page): Promise<string> =>
  saveJson(api, 'page-' + createId() + '.json', page);

const requestSignal = (lifetime: AbortSignal): AbortSignal =>
  AbortSignal.any([lifetime, AbortSignal.timeout(10_000)]);

async function request(api: PageApi, file: string, lifetime: AbortSignal, cache?: RequestCache) {
  lifetime.throwIfAborted();
  const response = await fetch(resolveFile(api, file), { signal: requestSignal(lifetime), cache });
  lifetime.throwIfAborted();
  return response;
}

export async function readJson(api: PageApi, file: string, signal: AbortSignal): Promise<unknown> {
  const response = await request(api, file, signal);
  if (!response.ok) throw new Error('Сервер ответил ' + response.status);
  const value: unknown = await response.json();
  signal.throwIfAborted();
  return value;
}

/** Номера идут подряд. Проверки обходят кеш, поскольку файл мог только что появиться. */
export async function findLastFile(
  api: PageApi, baseFile: string, kind: History, known: number, signal: AbortSignal,
): Promise<number> {
  async function exists(number: number): Promise<boolean> {
    const response = await request(api, numberedFile(baseFile, kind, number), signal, 'no-store');
    void response.body?.cancel().catch(() => {});
    if (response.status === 404) return false;
    if (!response.ok) throw new Error('Сервер ответил ' + response.status);
    if (response.headers.get('content-type')?.startsWith('text/html')) {
      throw new Error('Вместо файла сервер вернул HTML');
    }
    return true;
  }

  let found = known;
  let step = 1;
  let missing = Math.min(known + step, Number.MAX_SAFE_INTEGER);
  while (missing > found && await exists(missing)) {
    found = missing;
    step *= 2;
    missing = Math.min(known + step, Number.MAX_SAFE_INTEGER);
  }
  while (missing - found > 1) {
    const candidate = found + Math.floor((missing - found) / 2);
    if (await exists(candidate)) found = candidate;
    else missing = candidate;
  }
  return found;
}

/** При совпадении сервер сохраняет исходное имя за первой записью. */
export async function trySaveNumberedFile(
  api: PageApi, baseFile: string, kind: History, number: number, value: unknown, signal: AbortSignal,
): Promise<string | null> {
  signal.throwIfAborted();
  if (!Number.isSafeInteger(number)) throw new Error('Закончились номера файлов');
  const expected = numberedFile(baseFile, kind, number);
  const file = await saveJson(api, expected.slice(expected.lastIndexOf('/') + 1), value);
  if (file === expected) return file;
  if (await findLastFile(api, baseFile, kind, number - 1, signal) >= number) return null;
  throw new Error('Сервер изменил имя файла публикации');
}

export async function appendEdit(
  api: PageApi, page: Page, baseFile: string, known: number, signal: AbortSignal,
): Promise<{ file: string; number: number }> {
  while (true) {
    const number = known + 1;
    const file = await trySaveNumberedFile(api, baseFile, 'edit', number, page, signal);
    if (file) return { file, number };
    known = await findLastFile(api, baseFile, 'edit', number, signal);
  }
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

export async function loadPage(api: PageApi, file: string, signal: AbortSignal): Promise<Page | null> {
  for (const delay of [0, 1000, 5000]) {
    if (signal.aborted) return null;
    if (delay > 0) await waitForRetry(delay, signal);
    try {
      const page = parsePage(await readJson(api, file, signal));
      if (page) return page;
      throw new Error('В файле не страница');
    } catch (error) {
      if (signal.aborted) return null;
      console.error('[' + api.moduleId + '] Страница не загрузилась', error);
    }
  }
  return null;
}
