import type { ModuleApi } from './vttg';

/**
 * Показывает пользователю, почему действие не вышло. VTTG бросает ошибку сразу,
 * если не хватает прав или закрыта сцена.
 */
export function reportFailure(api: ModuleApi, title: string, error: unknown): void {
  console.error(`[${api.moduleId}] ${title}`, error);
  api.notifications.error(title, error instanceof Error ? error.message : undefined);
}
