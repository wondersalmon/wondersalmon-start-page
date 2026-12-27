import { type Component, reactive, shallowRef } from 'vue';

import type { HookEvents, ModuleApi, Note, SettingValue, WorldEntity } from '../src/shared/vttg';

export const USER_ID = 'me';

/** Поддельный API VTTG. Повторяет только то, что обещает документация. */
export function createApi(
  settings: Record<string, SettingValue> = {},
  { isGM = true, moduleId = 'wondersalmon-start-page' } = {},
) {
  const listeners = new Map<string, Set<(value: SettingValue) => void>>();
  const disposers: Array<() => void> = [];
  const slots = reactive(new Map<string, Component>());
  const entities: WorldEntity[] = [];
  const calls: Array<[string, ...unknown[]]> = [];
  const notices: string[] = [];
  const notes: Note[] = [];
  const modals = new Map<string, { component: Component; props?: Record<string, unknown> }>();
  const stored = new Map<string, unknown>();
  const sockets = new Map<string, Set<(payload: unknown) => void>>();
  const currentSceneId = shallowRef<string | null>('scene');
  const hooks = new Map<number, { event: keyof HookEvents; handler: (...args: never[]) => unknown }>();
  let hookCount = 0;
  const note = (title: string, description?: string) =>
    void notices.push(description ? `${title}: ${description}` : title);

  const api: ModuleApi = {
    apiVersion: 2,
    moduleId,
    onDispose: (handler) => void disposers.push(handler),
    settings: {
      get: (key) => settings[key],
      set: async (key, value) => {
        if (typeof value === 'string' && value.length > 500) {
          throw new Error('Значение не подходит настройке');
        }
        settings[key] = value;
        calls.push(['settings.set', key, value]);
        listeners.get(key)?.forEach((handler) => handler(value));
      },
      onChange: (key, handler) => {
        const handlers = listeners.get(key) ?? new Set();
        listeners.set(key, handlers.add(handler));
        return () => void handlers.delete(handler);
      },
    },
    storage: {
      getAll: async () => Object.fromEntries(stored),
      set: async (key, value) => void stored.set(key, structuredClone(value)),
      delete: async (key) => void stored.delete(key),
    },
    scene: {
      isGM: () => isGM,
      getLoggedUserId: () => USER_ID,
      getAllActors: () => entities,
      getCurrentScene: () => (currentSceneId.value === null ? null : { id: currentSceneId.value }),
    },
    hooks: {
      on: (event, handler) => {
        hookCount += 1;
        hooks.set(hookCount, { event, handler: handler as (...args: never[]) => unknown });
        return hookCount;
      },
      off: (hookId) => void hooks.delete(hookId),
    },
    extensions: {
      register: ({ slotName, component }) => void slots.set(slotName, component),
      unregister: (slotName) => void slots.delete(slotName),
    },
    notifications: { info: note, warning: note, error: note, success: note },
    modals: {
      open: ({ component, props }) => {
        modals.set('modal', { component, props });
        return 'modal';
      },
      close: (id) => void modals.delete(id),
    },
    journal: {
      getNotes: () => notes,
      getNote: (id) => notes.find((it) => it.id === id) ?? null,
    },
    socket: {
      emit: (...args) => void calls.push(['socket.emit', ...args]),
      on: (eventName, handler) => {
        const handlers = sockets.get(eventName) ?? new Set();
        sockets.set(eventName, handlers.add(handler));
        return () => handlers.delete(handler);
      },
    },
  };

  return {
    api,
    slots,
    hooks,
    /** `null` — экран без сцены. */
    openScene: (id: string | null) => void (currentSceneId.value = id),
    entities,
    calls,
    notices,
    notes,
    modals,
    /** Хранилище мастера в мире. */
    stored,
    /** Вызывает обработчики события. */
    emit<Event extends keyof HookEvents>(event: Event, ...args: Parameters<HookEvents[Event]>): void {
      for (const hook of hooks.values()) {
        if (hook.event === event) (hook.handler as (...values: unknown[]) => unknown)(...args);
      }
    },
    /** Присылает событие сокета от другого участника. */
    receive: (eventName: string, payload: unknown) =>
      sockets.get(eventName)?.forEach((handler) => handler(payload)),
  };
}
