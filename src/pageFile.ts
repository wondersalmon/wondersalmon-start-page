import { createId, type Page, parsePage } from './page';

/** Страница из файла. Получает новый id, чтобы не заменить свою же. */
export function readPageFile(text: string): Page | null {
  try {
    const page = parsePage(JSON.parse(text));
    return page && { ...page, id: createId() };
  } catch {
    return null;
  }
}

/** Отдаёт страницу браузеру как файл. */
export function exportPage(page: Page): void {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(page, null, 2)], { type: 'application/json' }),
  );
  const link = document.createElement('a');
  link.href = url;
  link.download = `${page.title.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'page'}.json`;
  link.click();
  // Браузер забирает файл не сразу.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
