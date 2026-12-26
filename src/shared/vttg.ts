/**
 * Типы той части API модулей VTTG (версия 2), которой пользуются модули
 * репозитория. Официального пакета типов нет, поэтому дополняйте по
 * документации: https://new.ttg.club/vttg/docs/modules/module-api
 */
import type { Component } from 'vue';

export type SettingValue = boolean | number | string;

/** Объявление настройки из module.json. */
export interface SettingDefinition {
  key: string;
  label: string;
  description?: string;
  type: 'boolean' | 'number' | 'string' | 'select';
  /** Варианты для `select`. */
  options?: ReadonlyArray<{ value: string; label: string }>;
}

export interface TokenTarget {
  kind: 'token';
  id: string;
  sceneId: string;
}

/** Актёр или существо мира. */
export interface EntityTarget {
  kind: 'actor' | 'creature';
  id: string;
}

export type DataTarget = TokenTarget | EntityTarget;

export interface TokenMenuContext {
  sceneId: string;
  tokenId: string;
}

export interface SceneMenuContext {
  sceneId: string;
  /** Точка клика в пикселях мира. */
  x: number;
  y: number;
}

export interface Point {
  x: number;
  y: number;
}

export type Disposition = 'friendly' | 'neutral' | 'hostile';

export interface SceneToken {
  id: string;
  /** Актёр или существо токена. */
  actorId?: string;
  /** Левый верхний угол в координатах сцены. */
  x: number;
  y: number;
  /** Нет поля — базовый этаж `base`. */
  floorId?: string;
  /** Скрыта от игроков. */
  hidden?: boolean;
  /** Своё отношение токена. Нет поля — берётся у персонажа или существа. */
  disposition?: Disposition;
}

export interface Scene {
  readonly id: string;
  readonly tokens: readonly SceneToken[];
  readonly width?: number;
  readonly height?: number;
  readonly gridSettings?: { cellSize?: number };
  /** Стены, двери, окна и рисунки. */
  readonly drawings?: ReadonlyArray<{
    type?: string;
    points?: readonly number[];
    blocksVision?: boolean;
    doorState?: string;
    floorId?: string;
  }>;
}

/** Актёр или существо. Поля `system` у каждой системы свои. */
export interface WorldEntity {
  id: string;
  entityType?: 'actor' | 'creature';
  name?: string;
  /** Картинка: путь файла мира или полный адрес. */
  avatar?: string | null;
  /** Кто управляет. Пустой список — только мастер. */
  ownerIds?: readonly string[] | null;
  /** Настройки токена по умолчанию. */
  token?: { disposition?: Disposition } | null;
}

export interface CombatEntry {
  actorId: string;
  actorName: string;
  ownerIds?: readonly (string | null)[] | null;
  /** Игроки видят «Неизвестный» вместо имени. */
  nameHidden?: boolean;
  /** Инициатива брошена или вписана мастером. */
  hasRolled?: boolean;
  total: number;
}

export interface Encounter {
  id: string;
  entries: readonly CombatEntry[];
  round: number;
  /** Место в очереди по инициативе, `-1` — ходы ещё не начались. */
  currentTurnIndex: number;
  isActive: boolean;
}

export interface CombatTurn {
  encounterId: string;
  actorId: string;
  round: number;
}

export interface RestrictedContent {
  /** Кому, кроме автора и мастеров, положен настоящий текст. */
  userIds: string[];
  fallbackContent: string;
}

type ModuleDataMap = Record<string, Record<string, unknown> | undefined>;

export interface ChatMessage {
  id: string;
  type: 'text' | 'roll' | 'item-card' | 'image';
  content: string;
  authorId?: string;
  authorName?: string;
  /** Время отправки в миллисекундах. */
  timestamp?: number;
  moduleData?: ModuleDataMap;
  /** Дополнения: их дописывает только автор сообщения. */
  followUps?: ReadonlyArray<{ kind?: string; payload?: string }>;
}

/** Сообщение в хуке `preSend:chat`. */
export interface OutgoingMessage {
  content: string;
  type: ChatMessage['type'];
  /** `input` — набрано в поле ввода, `api` — отправлено кодом. */
  source: 'input' | 'api';
  /** За кого пользователь действует: лист или токен, по которым он щёлкнул. */
  actingEntityId?: string | null;
  restrictedContent?: RestrictedContent | null;
  moduleData?: ModuleDataMap | null;
}

/** Оформление сообщения: шапка и строки под ней. VTTG рисует их вместо текста. */
export interface ChatBlock {
  icon?: string;
  title?: string;
  rows?: Array<{
    name: string;
    /** Итог справа. */
    value?: string;
    accent?: 'success' | 'error' | 'warning' | 'primary' | 'neutral';
    /** Мелкая пометка под строкой. */
    note?: string;
  }>;
}

export interface NotePage {
  id: string;
  title: string;
  content?: string;
}

export interface Note {
  id: string;
  title: string;
  authorId?: string;
  isHidden?: boolean;
  pages: readonly NotePage[];
}

export type JournalOutcome =
  | { ok: true; noteId: string; pageId?: string }
  | { ok: false; reason: string };

export interface SystemLanguage {
  id: string;
  label: string;
}

/** События, на которые подписываются модули репозитория. */
export interface HookEvents {
  'floors:changed': (sceneId: string) => void;
  'token:selected': (sceneId: string, tokenIds: readonly string[]) => void;
  'token:moved': (sceneId: string, tokenId: string, position: Point, previous: Point) => void;
  'token:deleted': (sceneId: string, tokenId: string) => void;
  'token:floor-changed': (sceneId: string, tokenId: string, floorId: string) => void;
  /** Состояние боя, в том числе первое после входа в мир. */
  'combat:updated': (encounter: Encounter | null) => void;
  'combat:started': (encounter: Encounter) => void;
  'combat:ended': (encounterId: string) => void;
  /** Ход перешёл к участнику. На вход в мир не срабатывает. */
  'combat:turn-started': (turn: CombatTurn) => void;
  'actor:updated': (actor: WorldEntity) => void;
  /** Открыт лист персонажа. Зовёт лист системы, поэтому есть не в каждой. */
  'render:actor-sheet': (actorId: string) => void;
  'chat:message': (message: ChatMessage) => void;
  /** Сообщение поправили или дополнили. */
  'chat:message-updated': (message: ChatMessage) => void;
  'chat:message-deleted': (messageId: string) => void;
  'chat:cleared': () => void;
  /** Ошибка в обработчике или негодный ответ отменяют отправку. */
  'preSend:chat': (
    message: OutgoingMessage,
  ) =>
    | false
    | void
    | Partial<Pick<OutgoingMessage, 'content' | 'restrictedContent' | 'moduleData'>>;
}

/** Используемая часть контейнера Pixi 8. */
export interface PixiNode {
  readonly x: number;
  readonly y: number;
  readonly visible: boolean;
  readonly parent: PixiNode | null;
}

/** Контекст украшения токена. Начало координат — левый верхний угол токена. */
export interface TokenDecorationContext {
  /** Лежит в контейнере токена и прячется вместе с ним. */
  container: PixiNode & { addChild(child: PixiGraphics): unknown };
  pixi: { Graphics: new () => PixiGraphics };
  sceneId: string;
  tokenId: string;
  /** `null` — токен уже убрали. */
  getToken(): SceneToken | null;
  /** `null` — у токена нет персонажа или существа. */
  getEntity(): WorldEntity | null;
  /** Сторона токена в пикселях. */
  getSize(): number;
  /** Каждый кадр. Подписка снимается вместе с украшением. */
  onTick(callback: (deltaMs: number) => void): void;
}

/** Используемая часть `Graphics` из Pixi 8. */
export interface PixiGraphics {
  alpha: number;
  readonly destroyed: boolean;
  /** Поворот вокруг `pivot`, в радианах. */
  rotation: number;
  readonly position: { set(x: number, y: number): void };
  readonly pivot: { set(x: number, y: number): void };
  /** `close: false` — ломаная вместо многоугольника. */
  poly(points: number[], close?: boolean): PixiGraphics;
  circle(x: number, y: number, radius: number): PixiGraphics;
  roundRect(x: number, y: number, width: number, height: number, radius: number): PixiGraphics;
  fill(style: { color: number | string; alpha?: number }): PixiGraphics;
  stroke(style: { color: number | string; width: number; alpha?: number }): PixiGraphics;
  clear(): PixiGraphics;
  destroy(): void;
}

/** Используемая часть `Text` из Pixi 8. */
export interface PixiText {
  text: string;
  visible: boolean;
  readonly style: { fill: number | string; fontSize: number };
  readonly anchor: { set(x: number, y: number): void };
  readonly position: { set(x: number, y: number): void };
}

export interface PixiTextOptions {
  text: string;
  /** Плотность рисунка: при 1 текст мылится, когда карту приближают. */
  resolution?: number;
  style: {
    fontFamily: string;
    fontSize: number;
    fontWeight: 'bold';
    fill: number | string;
    stroke: { color: number | string; width: number; join: 'round' };
  };
}

/** Сетка сцены. Поля проверены в VTTG 1.0.137. */
export interface GridSettings {
  shape?: string;
  cellSize?: number;
  /** Сколько единиц `units` в клетке. */
  scale?: number;
  units?: string;
}

export interface CanvasLayerContext {
  container: { addChild(child: PixiGraphics | PixiText): unknown };
  pixi: {
    Graphics: new () => PixiGraphics;
    Text: new (options: PixiTextOptions) => PixiText;
  };
  scene: { readonly id: string };
  /** Этаж слоя `per-floor`, у остальных `null`. */
  floorId: string | null;
  grid: {
    settings?: GridSettings;
    /** Клетка в точке мира. Что внутри, знает только VTTG. */
    cellAtPoint(x: number, y: number): unknown;
    cellCenter(cell: unknown): Point;
  };
  /** Этаж на экране. У одноэтажной сцены — базовый. */
  getViewedFloor(): { id: string };
  onFloorChange(callback: () => void): void;
}

export interface SceneFloor {
  id: string;
  /** Данные модулей по id модуля. Видны всем, пишет мастер. */
  moduleData?: Record<string, unknown>;
}

export interface EntityResource {
  key: string;
  label: string;
  current: number;
  max: number;
  temp?: number;
  color?: string;
  /** Чем больше, тем лучше, ноль — выбыл. Стресс и усталость система так не отмечает. */
  health?: boolean;
}

/** Пропсы компонента из `canvas.registerTokenDisplay`. */
export interface TokenDisplayProps {
  tokenId: string;
  /** Остальные поля, в том числе `system`, у каждой системы свои. */
  entity: { id?: string; name?: string; system?: unknown } | null;
  resources: readonly EntityResource[];
  primaryResource: EntityResource | null;
  /** `text` — мастер не хочет показывать игрокам величину здоровья. */
  mode: 'bar' | 'text';
  stateLabel?: string;
  color?: string;
  isGM: boolean;
  canControl: boolean;
}

export interface MenuItem<Target extends string, Context> {
  id: string;
  target: Target;
  label: string;
  icon: string;
  /** Раздел меню. Есть только у токенов. */
  group?: string;
  gmOnly?: boolean;
  isVisible?(context: Context): boolean;
  onSelect(context: Context): void | Promise<unknown>;
}

export interface ModuleApi {
  readonly apiVersion: 2;
  readonly moduleId: string;
  onDispose(handler: () => void): void;
  settings: {
    list(): readonly SettingDefinition[];
    get(key: string): SettingValue | undefined;
    /** Разрешение `settings`. Настройку мира меняет только мастер. */
    set(key: string, value: SettingValue): Promise<unknown>;
    /** Возвращает функцию отписки. */
    onChange(key: string, handler: (value: SettingValue) => void): () => void;
  };
  /** Разрешение `settings`. Читает и пишет только мастер. */
  storage: {
    /** `null` — такого ключа нет. */
    get(key: string): Promise<unknown>;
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
    floors: {
      /** У одноэтажной сцены — один базовый этаж `base`. */
      getFloors(sceneId?: string): ReadonlyArray<SceneFloor>;
      /** Разрешение `scene-write`, только мастер. Данные чужих модулей не трогает. */
      update(
        sceneId: string,
        floorId: string,
        patch: { moduleData: Record<string, unknown> },
      ): Promise<void>;
    };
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
  moduleData: {
    get(target: DataTarget, key: string): unknown;
    set(target: DataTarget, key: string, value: unknown): Promise<boolean>;
    delete(target: DataTarget, key: string): Promise<boolean>;
  };
  /** Разрешение `context-menu`. */
  contextMenu: {
    register(
      item:
        | MenuItem<'token', TokenMenuContext>
        | MenuItem<'scene', SceneMenuContext>
        | MenuItem<'actor' | 'creature', { entityId: string }>,
    ): void;
    unregister(itemId: string): void;
  };
  /** Разрешение `canvas`. */
  canvas: {
    registerLayer(layer: {
      id: string;
      level: 'below-tokens' | 'below-fog' | 'above-fog' | 'screen';
      floorScope?: 'all' | 'viewed' | 'per-floor';
      create(context: CanvasLayerContext): (() => void) | void;
    }): void;
    unregisterLayer(layerId: string): void;
    registerTokenDisplay(registration: {
      id: string;
      component: Component;
      placement?: 'replace' | 'append';
    }): void;
    unregisterTokenDisplay(displayId: string): void;
    registerTokenDecoration(decoration: {
      id: string;
      /** Под картинкой токена или над ней (`above`, по умолчанию). */
      layer?: 'above' | 'below';
      create(context: TokenDecorationContext): (() => void) | void;
      update?(context: TokenDecorationContext): void;
    }): void;
    unregisterTokenDecoration(decorationId: string): void;
  };
  /** Разрешение `notifications`. */
  notifications: Record<
    'info' | 'warning' | 'error' | 'success',
    (title: string, description?: string) => void
  >;
  /** Разрешение `keybindings`. */
  keybindings: {
    register(binding: { key: string; label?: string; handler: () => void }): void;
    unregister(key: string): void;
  };
  /** Разрешение `modals`. */
  modals: {
    open(options: {
      title?: string;
      component: Component;
      props?: Record<string, unknown>;
    }): string;
    close(modalId: string): void;
  };
  /** Чтение — всем, управление — разрешение `combat-write` и права мастера. */
  combat: {
    getEncounter(): Encounter | null;
    getCurrentTurn(): CombatTurn | null;
    start(): void;
    add(entityIds: string[]): void;
    remove(entityId: string): void;
    /** Целое от −99 до 999. */
    setInitiative(entityId: string, total: number): void;
  };
  /** Разрешение `token-write`. Работает только на открытой сцене. */
  tokens: {
    /** Координаты — центр токена. */
    move(
      sceneId: string,
      tokenId: string,
      position: Point,
      options?: { animate?: boolean; floorId?: string },
    ): void;
    /** Существо остаётся в мире. Ctrl+Z такое удаление не отменяет. */
    remove(sceneId: string, tokenId: string): void;
  };
  chat: {
    /** `null` — отправка не состоялась. */
    sendMessage(
      content: string,
      type: 'text',
      rollData: undefined,
      cardData: undefined,
      options: {
        speakerEntityId?: null;
        /** Видят только мастера и автор: игрокам сервер сообщение не отправляет. */
        gmOnly?: boolean;
        moduleData?: ModuleDataMap;
        blocks?: ChatBlock[];
      },
    ): string | null;
    getMessages(): readonly ChatMessage[];
    /**
     * Дополняет своё сообщение, видимость у дополнения та же. `false` — нельзя.
     * `kind` начинается с `<id модуля>:`.
     */
    appendToMessage(
      messageId: string,
      content: string,
      type: 'text',
      rollData: undefined,
      options: { kind: string; payload: string; blocks?: ChatBlock[] },
    ): boolean;
    registerCommand(command: {
      name: string;
      aliases?: string[];
      description: string;
      /** Возвращает текст ошибки, если команду выполнить нельзя. */
      run(input: { argumentsText: string }): string | void;
    }): void;
    unregisterCommand(name: string): void;
    registerMessageAction(action: {
      id: string;
      label: string;
      icon: string;
      isShown?(message: ChatMessage): boolean;
      run(context: { message: ChatMessage }): void | Promise<unknown>;
    }): void;
    unregisterMessageAction(actionId: string): void;
  };
  /** Чтение — всем, запись — разрешение `journal-write`. */
  journal: {
    getNotes(): readonly Note[];
    getNote(noteId: string): Note | null;
    createNote(draft: {
      title: string;
      pages: Array<{ title: string; content: string }>;
      isHidden: boolean;
    }): Promise<JournalOutcome>;
    addPage(noteId: string, page: { title: string; content: string }): Promise<JournalOutcome>;
    updatePage(
      noteId: string,
      pageId: string,
      patch: { content: string },
    ): Promise<JournalOutcome>;
  };
  /** Разрешение `socket`. Прислать событие может любой участник: проверяйте данные. */
  socket: {
    /** Себе событие не приходит. */
    emit(eventName: string, payload: unknown, options?: { to?: 'gm' | string[] }): void;
    on(eventName: string, handler: (payload: unknown) => void): () => void;
  };
  audio: {
    /** Звук слышит только этот участник, громкость — его канал эффектов. */
    playEffect(url: string): void;
  };
  system: {
    /** Пустой список — система языков не описывает. */
    getLanguages(): readonly SystemLanguage[];
    getEntityLanguages(entityId: string): readonly SystemLanguage[];
  };
}

declare global {
  const VTTModules: {
    register(id: string, setup: (api: ModuleApi) => void): void;
  };
  /** Модули приложения: https://new.ttg.club/vttg/docs/system-api/host-modules */
  var __VTTHost: Record<string, Record<string, unknown> | undefined> | undefined;
}
