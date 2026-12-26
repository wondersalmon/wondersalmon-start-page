import type { PageApi } from './api';
import { startPages } from './startPage';

VTTModules.register('wondersalmon-start-page', (api) => {
  // Общие типы описывают не весь API, остальное — в `api.ts` модуля.
  api.onDispose(startPages(api as PageApi));
  console.info(`[${api.moduleId}] Модуль загружен`);
});
