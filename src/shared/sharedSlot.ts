import {
  type Component,
  defineComponent,
  h,
  onErrorCaptured,
  type ShallowRef,
  shallowRef,
} from 'vue';

import type { ModuleApi } from './vttg';

/** Вклад одного модуля в общее место интерфейса. */
export interface SlotPart {
  id: string;
  /** Меньше — раньше. */
  order: number;
  component: Component;
}

interface Entry extends SlotPart {
  moduleId: string;
  /** Занимает слот от имени своего модуля. */
  claim(): void;
  release(): void;
}

interface SharedSlot {
  entries: ShallowRef<readonly Entry[]>;
  /** Чей компонент сейчас стоит в слоте. */
  holder: Entry | null;
}

declare global {
  /**
   * Общие места модулей репозитория. Лежат на странице, потому что код у каждого
   * модуля свой. Меняете форму записи — смените и имя: у модулей разные версии.
   */
  var __qolSharedSlots1: Record<string, SharedSlot | undefined> | undefined;
}

function getSlot(slotName: string): SharedSlot {
  const slots = (globalThis.__qolSharedSlots1 ??= {});
  return (slots[slotName] ??= { entries: shallowRef([]), holder: null });
}

/** Отдаёт слот первому, кто сможет его занять. */
function handOver(slot: SharedSlot): void {
  slot.holder = null;
  for (const entry of slot.entries.value) {
    try {
      entry.claim();
      slot.holder = entry;
      return;
    } catch (error) {
      console.error(`[${entry.moduleId}] Не удалось занять место в интерфейсе`, error);
    }
  }
}

interface SharedSlotOptions {
  slotName: string;
  label: string;
  icon: string;
  /** Что рисовать в слоте. По умолчанию — вклады всех модулей подряд. */
  view?: (parts: () => readonly SlotPart[], api: ModuleApi) => Component;
}

/** Рисует вклады подряд. Сбой одного не прячет остальные. */
const listParts = (parts: () => readonly SlotPart[]): Component =>
  defineComponent({
    name: 'QolSharedSlot',
    // Слот передаёт свои параметры (isAdmin), в разметке они не нужны.
    inheritAttrs: false,
    setup() {
      onErrorCaptured((error) => {
        console.error('[модуль VTTG] Ошибка в общем месте интерфейса', error);
        return false;
      });
      return () => parts().map(({ id, component }) => h(component, { key: id }));
    },
  });

/**
 * Одно место в слоте на все модули репозитория. VTTG считает регистрации: две
 * кнопки в левой панели от разных модулей он сворачивает в группу «Модули».
 * Поэтому слот занимает один модуль, а остальные отдают ему свои части. Когда он
 * уходит, слот подхватывает следующий, так что модули не зависят друг от друга.
 */
export function createSharedSlot({ slotName, label, icon, view = listParts }: SharedSlotOptions) {
  /** Добавляет часть и возвращает действие, которое её убирает. */
  return function addToSlot(api: ModuleApi, part: SlotPart): () => void {
    const slot = getSlot(slotName);
    const entry: Entry = {
      ...part,
      id: `${api.moduleId}/${part.id}`,
      moduleId: api.moduleId,
      claim: () =>
        api.extensions.register({
          slotName,
          label,
          icon,
          component: view(() => slot.entries.value, api),
        }),
      release: () => api.extensions.unregister(slotName),
    };
    slot.entries.value = [...slot.entries.value, entry].sort((a, b) => a.order - b.order);
    if (!slot.holder) handOver(slot);

    return () => {
      if (!slot.entries.value.includes(entry)) return;

      slot.entries.value = slot.entries.value.filter((it) => it !== entry);
      if (slot.holder !== entry) return;
      try {
        entry.release();
      } finally {
        handOver(slot);
      }
    };
  };
}
