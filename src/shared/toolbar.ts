import { createSharedSlot } from './sharedSlot';

/**
 * Ставит кнопку в левую панель и возвращает действие, которое её убирает.
 * Порядок кнопок: 10–19 — «Бытовая магия», 20–29 — «Боевая магия».
 * Подпись общая: место может занять любой модуль репозитория.
 */
export const addToToolbar = createSharedSlot({
  slotName: 'toolbar:buttons',
  label: 'Кнопки модулей',
  icon: 'tabler:apps',
});
