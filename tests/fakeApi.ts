import { type Component, reactive, shallowReactive, shallowRef } from 'vue';

import type {
  CanvasLayerContext,
  GridSettings,
  ChatMessage,
  DataTarget,
  Encounter,
  HookEvents,
  MenuItem,
  ModuleApi,
  Note,
  PixiGraphics,
  PixiText,
  PixiTextOptions,
  Scene,
  SceneFloor,
  SceneToken,
  SettingDefinition,
  SettingValue,
  SystemLanguage,
  TokenDecorationContext,
  TokenMenuContext,
  WorldEntity,
} from '../src/shared/vttg';

type Decoration = Parameters<ModuleApi['canvas']['registerTokenDecoration']>[0];
type Layer = Parameters<ModuleApi['canvas']['registerLayer']>[0];
/** Контекст у каждого меню свой, поэтому тест передаёт любой. */
type AnyMenuItem = MenuItem<string, any>;
type Place = Omit<SceneToken, 'id'>;
type Command = Parameters<ModuleApi['chat']['registerCommand']>[0];
type MessageAction = Parameters<ModuleApi['chat']['registerMessageAction']>[0];
type Binding = Parameters<ModuleApi['keybindings']['register']>[0];

export const USER_ID = 'me';

/** Рисунок Pixi, который только помнит, что в нём нарисовали. */
export class FakeGraphics implements PixiGraphics {
  alpha = 1;
  colors: Array<number | string> = [];
  destroyed = false;
  polygons: number[][] = [];
  /** Сколько контуров на рисунке сейчас. */
  strokes = 0;
  /** Прозрачность последнего контура. */
  strokeAlpha = 0;
  /** Цвет и толщина последнего контура. */
  strokeLook: { color?: number | string; width?: number } = {};
  poly(points: number[]): this {
    this.polygons.push(points);
    return this;
  }
  rotation = 0;
  position = { set: () => {} };
  pivot = { set: () => {} };
  circle = () => this;
  fill({ color }: { color: number | string }) {
    this.colors.push(color);
    return this;
  }
  roundRect = () => this;
  stroke({ alpha = 1, color, width }: { alpha?: number; color?: number | string; width?: number }) {
    this.strokeLook = { color, width };
    this.strokes += 1;
    this.strokeAlpha = alpha;
    return this;
  }
  clear() {
    // Уничтоженный рисунок Pixi падает так же.
    if (this.destroyed) throw new TypeError("Cannot read properties of null (reading 'clear')");
    this.strokes = 0;
    this.polygons = [];
    return this;
  }
  destroy() {
    this.destroyed = true;
  }
}

/** Надпись Pixi. */
export class FakeText implements PixiText {
  text: string;
  visible = true;
  style: PixiText['style'];
  place = { x: 0, y: 0 };
  anchor = { set: () => {} };
  position = { set: (x: number, y: number) => void (this.place = { x, y }) };
  constructor({ text, style }: PixiTextOptions) {
    this.text = text;
    this.style = style;
  }
}

/** Поддельный API VTTG. Повторяет только то, что обещает документация. */
export function createApi(
  settings: Record<string, SettingValue> = {},
  { isGM = true, moduleId = 'wondersalmon-start-page', hasLag = false } = {},
) {
  const listeners = new Map<string, Set<(value: SettingValue) => void>>();
  const definitions: SettingDefinition[] = [];
  const sounds: string[] = [];
  const disposers: Array<() => void> = [];
  const slots = reactive(new Map<string, Component>());
  const displays = new Map<string, Component>();
  const decorations = new Map<string, Decoration>();
  const layers = new Map<string, Layer>();
  const walls: Array<NonNullable<Scene['drawings']>[number]> = [];
  const menu = new Map<string, AnyMenuItem>();
  const tokenData = new Map<string, unknown>();
  const tokens: TokenDecorationContext[] = [];
  /** Токены, которые сцена прячет: в темноте или вне зрения персонажа. */
  const concealed = new Set<string>();
  const places = shallowReactive(new Map<string, SceneToken>());
  const entities: WorldEntity[] = [];
  const calls: Array<[string, ...unknown[]]> = [];
  const notices: string[] = [];
  const keys = new Map<string, Binding>();
  const commands = new Map<string, Command>();
  const messageActions = new Map<string, MessageAction>();
  const messages: ChatMessage[] = [];
  const notes: Note[] = [];
  const modals = new Map<string, { component: Component; props?: Record<string, unknown> }>();
  const stored = new Map<string, unknown>();
  const sockets = new Map<string, Set<(payload: unknown) => void>>();
  const languages: { all: SystemLanguage[]; known: Record<string, SystemLanguage[]> } = {
    all: [],
    known: {},
  };
  let encounter: Encounter | null = null;
  let viewedFloor = 'base';
  const floorListeners = new Set<() => void>();
  const cleanups = new Map<string, (() => void) | void>();
  const floors = new Map<string, SceneFloor>([['base', { id: 'base' }]]);
  const currentSceneId = shallowRef<string | null>('scene');
  const hooks = new Map<number, { event: keyof HookEvents; handler: (...args: never[]) => unknown }>();
  let hookCount = 0;
  const ticks: Array<(deltaMs: number) => void> = [];
  const dataKey = (target: DataTarget, key: string) =>
    `${'sceneId' in target ? target.sceneId : target.kind}/${target.id}/${key}`;
  const note = (title: string, description?: string) =>
    void notices.push(description ? `${title}: ${description}` : title);

  /** Вызывает обработчики события и возвращает их ответы. */
  function emit<Event extends keyof HookEvents>(
    event: Event,
    ...args: Parameters<HookEvents[Event]>
  ): unknown[] {
    return [...hooks.values()]
      .filter((hook) => hook.event === event)
      .map(({ handler }) => (handler as (...values: unknown[]) => unknown)(...args));
  }
  const updateDecorations = () => {
    for (const decoration of decorations.values()) tokens.forEach((it) => decoration.update?.(it));
  };

  const api: ModuleApi = {
    apiVersion: 2,
    moduleId,
    onDispose: (handler) => void disposers.push(handler),
    settings: {
      list: () => definitions,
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
      get: async (key) => stored.get(key) ?? null,
      getAll: async () => Object.fromEntries(stored),
      set: async (key, value) => void stored.set(key, structuredClone(value)),
      delete: async (key) => void stored.delete(key),
    },
    scene: {
      isGM: () => isGM,
      getLoggedUserId: () => USER_ID,
      getAllActors: () => entities,
      getCurrentScene: () => {
        const id = currentSceneId.value;
        if (id === null) return null;
        const size = { width: 2000, height: 2000, gridSettings: { cellSize: 50 } };
        return { id, tokens: id === 'scene' ? [...places.values()] : [], drawings: walls, ...size };
      },
      floors: {
        getFloors: () => [...floors.values()],
        update: async (sceneId, floorId, { moduleData }) => {
          const floor = floors.get(floorId)!;
          const merged = { ...floor.moduleData, ...moduleData };
          floors.set(floorId, { ...floor, moduleData: structuredClone(merged) });
          emit('floors:changed', sceneId);
        },
      },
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
    moduleData: {
      get: (target, key) => tokenData.get(dataKey(target, key)),
      set: async (target, key, value) => {
        tokenData.set(dataKey(target, key), value);
        updateDecorations();
        return true;
      },
      delete: async (target, key) => {
        const existed = tokenData.delete(dataKey(target, key));
        updateDecorations();
        return existed;
      },
    },
    contextMenu: {
      register: (item) => void menu.set(item.id, item),
      unregister: (itemId) => void menu.delete(itemId),
    },
    canvas: {
      registerLayer: (layer) => void layers.set(layer.id, layer),
      unregisterLayer: (id) => void layers.delete(id),
      registerTokenDisplay: ({ id, component }) => void displays.set(id, component),
      unregisterTokenDisplay: (id) => void displays.delete(id),
      registerTokenDecoration: (decoration) => void decorations.set(decoration.id, decoration),
      unregisterTokenDecoration: (id) => void decorations.delete(id),
    },
    notifications: { info: note, warning: note, error: note, success: note },
    keybindings: {
      register: (binding) => void keys.set(binding.key, binding),
      unregister: (key) => void keys.delete(key),
    },
    modals: {
      open: ({ component, props }) => {
        modals.set('modal', { component, props });
        return 'modal';
      },
      close: (id) => void modals.delete(id),
    },
    combat: {
      getEncounter: () => encounter,
      getCurrentTurn: () => {
        if (!encounter?.isActive || encounter.currentTurnIndex < 0) return null;
        const queue = [...encounter.entries].sort((a, b) => b.total - a.total);
        const { actorId } = queue[encounter.currentTurnIndex]!;
        return { encounterId: encounter.id, actorId, round: encounter.round };
      },
      start: () => void calls.push(['combat.start']),
      add: (ids) => void calls.push(['combat.add', ids]),
      remove: (id) => void calls.push(['combat.remove', id]),
      setInitiative: (id, total) => void calls.push(['combat.setInitiative', id, total]),
    },
    tokens: {
      move: (...args) => {
        calls.push(['tokens.move', ...args]);
        const [sceneId, tokenId, { x, y }, options] = args;
        const token = places.get(tokenId);
        if (!token) throw new Error('Нет токена');
        const moved = { ...token, x: x - 25, y: y - 25 };
        // В мире данные меняются по одному токену и позже, чем приходит хук.
        const apply = () =>
          places.set(tokenId, options?.floorId ? { ...moved, floorId: options.floorId } : moved);
        const report = () =>
          emit('token:moved', sceneId, tokenId, { x: moved.x, y: moved.y }, token);
        if (!hasLag) {
          apply();
          report();
          return;
        }
        setTimeout(() => {
          report();
          apply();
        });
      },
      remove: (...args) => void calls.push(['tokens.remove', ...args]),
    },
    chat: {
      sendMessage: (content, type, _roll, _card, options) => {
        const id = `message-${messages.length + 1}`;
        const { moduleData, blocks, gmOnly } = options;
        const message = { id, content, type, authorId: USER_ID, moduleData, blocks, gmOnly };
        messages.push(message);
        emit('chat:message', message);
        return id;
      },
      getMessages: () => messages,
      appendToMessage: (id, _content, _type, _roll, { kind, payload }) => {
        const index = messages.findIndex((it) => it.id === id && it.authorId === USER_ID);
        if (index < 0) return false;
        const message = messages[index]!;
        const followUps = [...(message.followUps ?? []), { kind, payload }];
        messages[index] = { ...message, followUps };
        emit('chat:message-updated', messages[index]!);
        return true;
      },
      registerCommand: (command) => void commands.set(command.name, command),
      unregisterCommand: (name) => void commands.delete(name),
      registerMessageAction: (action) => void messageActions.set(action.id, action),
      unregisterMessageAction: (id) => void messageActions.delete(id),
    },
    journal: {
      getNotes: () => notes,
      getNote: (id) => notes.find((it) => it.id === id) ?? null,
      createNote: async ({ title, pages, isHidden }) => {
        const id = `note-${notes.length + 1}`;
        const saved = pages.map((page, index) => ({ id: `${id}-page-${index + 1}`, ...page }));
        notes.push({ id, title, isHidden, authorId: USER_ID, pages: saved });
        return { ok: true, noteId: id };
      },
      addPage: async (noteId, page) => {
        const index = notes.findIndex((it) => it.id === noteId);
        const { pages } = notes[index]!;
        const pageId = `${noteId}-page-${pages.length + 1}`;
        notes[index] = { ...notes[index]!, pages: [...pages, { id: pageId, ...page }] };
        return { ok: true, noteId, pageId };
      },
      updatePage: async (noteId, pageId, patch) => {
        const index = notes.findIndex((it) => it.id === noteId);
        const pages = notes[index]!.pages.map((it) => (it.id === pageId ? { ...it, ...patch } : it));
        notes[index] = { ...notes[index]!, pages };
        return { ok: true, noteId, pageId };
      },
    },
    socket: {
      emit: (...args) => void calls.push(['socket.emit', ...args]),
      on: (eventName, handler) => {
        const handlers = sockets.get(eventName) ?? new Set();
        sockets.set(eventName, handlers.add(handler));
        return () => handlers.delete(handler);
      },
    },
    audio: { playEffect: (url) => void sounds.push(url) },
    system: {
      getLanguages: () => languages.all,
      getEntityLanguages: (id) => languages.known[id] ?? [],
    },
  };

  return {
    api,
    slots,
    displays,
    decorations,
    layers,
    hooks,
    floors,
    menu,
    /** `null` — экран без сцены. Украшения токенов остаются, как в VTTG. */
    openScene: (id: string | null) => void (currentSceneId.value = id),
    emit,
    entities,
    calls,
    notices,
    keys,
    commands,
    messageActions,
    messages,
    notes,
    modals,
    languages,
    definitions,
    sounds,
    /** Хранилище мастера в мире. */
    stored,
    /** Присылает событие сокета от другого участника. */
    receive: (eventName: string, payload: unknown) =>
      sockets.get(eventName)?.forEach((handler) => handler(payload)),
    /** Меняет бой и рассылает то же, что VTTG: сначала состояние, потом ход. */
    setEncounter(state: Encounter | null) {
      const before = api.combat.getCurrentTurn();
      encounter = state;
      emit('combat:updated', state);
      const turn = api.combat.getCurrentTurn();
      const isNew = turn && (turn.actorId !== before?.actorId || turn.round !== before.round);
      if (isNew) emit('combat:turn-started', turn);
    },
    walls,
    viewFloor(floorId: string) {
      viewedFloor = floorId;
      floorListeners.forEach((listener) => listener());
    },
    /** Сколько подписок на настройки сейчас живо. */
    subscriptions: () => [...listeners.values()].reduce((sum, { size }) => sum + size, 0),
    change: (key: string, value: SettingValue) => listeners.get(key)?.forEach((handler) => handler(value)),
    dispose: () => disposers.forEach((handler) => handler()),
    /** Открывает этаж сцены и возвращает то, что на нём нарисовано сейчас. */
    openFloor(layerId: string, floorId = 'base', settings?: GridSettings) {
      const drawn: FakeGraphics[] = [];
      const labels: FakeText[] = [];
      const context: CanvasLayerContext = {
        container: {
          addChild: (child) =>
            child instanceof FakeText ? labels.push(child) : drawn.push(child as FakeGraphics),
        },
        pixi: { Graphics: FakeGraphics, Text: FakeText },
        scene: { id: 'scene' },
        floorId,
        grid: {
          settings,
          cellAtPoint: (x, y) => ({ column: Math.floor(x / 50), row: Math.floor(y / 50) }),
          cellCenter: (cell) => {
            const { column, row } = cell as { column: number; row: number };
            return { x: column * 50 + 25, y: row * 50 + 25 };
          },
        },
        getViewedFloor: () => ({ id: viewedFloor }),
        onFloorChange: (listener) => void floorListeners.add(listener),
      };
      const close = layers.get(layerId)!.create(context);
      return { visible: () => drawn.filter((it) => !it.destroyed), labels, close };
    },
    moveToken(tokenId: string, place: Place) {
      places.set(tokenId, { ...places.get(tokenId), ...place, id: tokenId });
      updateDecorations();
    },
    addToken({ sceneId, tokenId }: TokenMenuContext, place: Place = { x: 0, y: 0 }) {
      places.set(tokenId, { ...place, id: tokenId });
      const drawn: FakeGraphics[] = [];
      const context: TokenDecorationContext = {
        container: {
          addChild: (child) => drawn.push(child as FakeGraphics),
          x: 0,
          y: 0,
          visible: true,
          parent: {
            get x() {
              return places.get(tokenId)!.x;
            },
            get y() {
              return places.get(tokenId)!.y;
            },
            get visible() {
              return !concealed.has(tokenId);
            },
            parent: null,
          },
        },
        pixi: { Graphics: FakeGraphics },
        sceneId,
        tokenId,
        getToken: () => places.get(tokenId) ?? null,
        getEntity: () =>
          entities.find(({ id }) => id === places.get(tokenId)?.actorId) ?? null,
        getSize: () => 50,
        onTick: (callback) => void ticks.push(callback),
      };
      tokens.push(context);
      for (const decoration of decorations.values()) {
        cleanups.set(context.tokenId, decoration.create(context));
      }
      return { drawn };
    },
    /** Прячет токен, но оставляет в данных сцены: так VTTG делает с темнотой. */
    conceal: (tokenId: string) => void concealed.add(tokenId),
    /** Проходит кадр анимации. */
    tick: (deltaMs: number) => ticks.forEach((callback) => callback(deltaMs)),
    reveal: (tokenId: string) => void concealed.delete(tokenId),
    removeToken(tokenId: string) {
      tokens.splice(tokens.findIndex((it) => it.tokenId === tokenId), 1);
      places.delete(tokenId);
      cleanups.get(tokenId)?.();
    },
  };
}
