/**
 * Типы той части API модулей VTTG (версия 2), которой пользуется модуль.
 * Официального пакета типов нет, поэтому дополняйте по документации:
 * https://new.ttg.club/vttg/docs/modules/module-api
 */
import type { Component } from 'vue';

export type SettingValue = boolean | number | string;

export interface Scene {
  readonly id: string;
}

/** Актёр или существо. */
export interface WorldEntity {
  id: string;
  name?: string;
  /** Картинка: путь файла мира или полный адрес. */
  avatar?: string | null;
  /** Кто управляет. Пустой список — только мастер. */
  ownerIds?: readonly string[] | null;
}

export interface Note {
  id: string;
  title: string;
  isHidden?: boolean;
}

/** События, на которые подписывается модуль. */
export interface HookEvents {
  'actor:updated': (actor: WorldEntity) => void;
}

export interface ModuleApi {
  readonly apiVersion: 2;
  readonly moduleId: string;
  onDispose(handler: () => void): void;
  settings: {
    get(key: string): SettingValue | undefined;
    /** Разрешение `settings`. Настройку мира меняет только мастер. */
    set(key: string, value: SettingValue): Promise<unknown>;
    /** Возвращает функцию отписки. */
    onChange(key: string, handler: (value: SettingValue) => void): () => void;
  };
  /** Разрешение `settings`. Читает и пишет только мастер. */
  storage: {
    getAll(): Promise<Record<string, unknown>>;
    set(key: string, value: unknown): Promise<void>;
    delete(key: string): Promise<void>;
  };
  scene: {
    isGM(): boolean;
    getCurrentScene(): Scene | null;
    getLoggedUserId(): string | null;
    /** Персонажи и существа, видимые пользователю. */
    getAllActors(): readonly WorldEntity[];
  };
  hooks: {
    on<Event extends keyof HookEvents>(event: Event, handler: HookEvents[Event]): number;
    off(hookId: number): void;
  };
  extensions: {
    /** У модуля один компонент на слот: повторный вызов заменяет прежний. */
    register(registration: {
      slotName: string;
      component: Component;
      label?: string;
      icon?: string;
      order?: number;
    }): void;
    unregister(slotName: string): void;
  };
  /** Разрешение `notifications`. */
  notifications: Record<
    'info' | 'warning' | 'error' | 'success',
    (title: string, description?: string) => void
  >;
  /** Разрешение `modals`. */
  modals: {
    open(options: {
      title?: string;
      component: Component;
      props?: Record<string, unknown>;
    }): string;
    close(modalId: string): void;
  };
  journal: {
    getNotes(): readonly Note[];
    getNote(noteId: string): Note | null;
  };
  /** Разрешение `socket`. Прислать событие может любой участник: проверяйте данные. */
  socket: {
    /** Себе событие не приходит. */
    emit(eventName: string, payload: unknown, options?: { to?: 'gm' | string[] }): void;
    on(eventName: string, handler: (payload: unknown) => void): () => void;
  };
}

declare global {
  const VTTModules: {
    register(id: string, setup: (api: ModuleApi) => void): void;
  };
}
