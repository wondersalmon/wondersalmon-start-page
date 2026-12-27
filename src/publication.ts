import type { PageApi } from './api';
import { createId, type Page } from './page';
import { appendEdit, findLastFile, isPublicationFile, numberedFile, readJson, savePage, trySaveNumberedFile } from './publicationFiles';
import { createPublicationSettings, EDIT, MOVE, PUBLICATION } from './publicationSettings';
import type { Departure } from './travel';

const RETRY_DELAY = 15_000;
const PENDING_CHECK_DELAY = 1000;
const PENDING_CHECK_WINDOW = 30_000;

export interface Announcement {
  revision: string;
  file: string;
  departure: Departure | null;
}

interface Base extends Announcement {
  edits?: true;
}

type Fields = Record<string, unknown>;
type LocalPage = { file: string; page: Page };
type Key = typeof PUBLICATION | typeof EDIT | typeof MOVE;

const fields = (value: unknown): Fields => value && typeof value === 'object' ? value as Fields : {};
function decode(value: unknown): Fields {
  try {
    return typeof value === 'string' ? fields(JSON.parse(value)) : {};
  } catch {
    return {};
  }
}

function readDeparture(value: unknown): Departure | null {
  const { id, sceneId } = fields(value);
  return typeof id === 'string' && typeof sceneId === 'string' ? { id, sceneId } : null;
}

function readBase(value: unknown): Base | null {
  const { revision, file, departure, edits } = decode(value);
  if (typeof revision !== 'string' || typeof file !== 'string') return null;
  const base: Base = { revision, file, departure: readDeparture(departure) };
  if (edits === true && isPublicationFile(file)) base.edits = true;
  return base;
}

const fileNumber = (value: unknown): number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : 0;

function createState(base: Base, isLate: boolean, local?: LocalPage) {
  return {
    base, lifetime: new AbortController(), isLate, local,
    editFile: base.file, editNumber: 0, editReady: !base.edits || local?.file === base.file,
    departure: base.departure, moveNumber: 0, moveReady: !isPublicationFile(base.file) || local?.file === base.file,
    pending: new Map<string, number>(),
    checking: false, again: false, timer: undefined as ReturnType<typeof setTimeout> | undefined,
  };
}
type State = ReturnType<typeof createState>;

export interface PublicationView {
  announcement: Announcement | null;
  page?: Page;
  fileReady: boolean;
  travelReady: boolean;
  isLate: boolean;
}

export function createPublication(api: PageApi, receive: (view: PublicationView) => void, reconnected: () => void) {
  let active: State | null = null;
  let prepared: LocalPage | undefined;
  let joining = true;
  let stopped = false;
  const settings = createPublicationSettings(api, sync);

  function emit(): void {
    const state = active;
    if (!state) {
      receive({ announcement: null, fileReady: true, travelReady: true, isLate: false });
      return;
    }
    receive({
      announcement: {
        revision: state.base.revision,
        file: state.editFile,
        departure: state.moveReady ? state.departure : null,
      },
      fileReady: state.editReady && state.moveReady,
      travelReady: state.moveReady,
      isLate: state.isLate,
      page: state.local?.file === state.editFile ? state.local.page : undefined,
    });
    if (state.moveReady) state.isLate = false;
  }

  function endState(): void {
    if (!active) return;
    active.lifetime.abort();
    clearTimeout(active.timer);
    active = null;
  }

  /** Настройки сообщают о действиях, пронумерованные файлы хранят их порядок. */
  function accept(state: State, key: typeof EDIT | typeof MOVE): boolean {
    const { revision, baseFile, file, number, departure, pending, action } = decode(settings.get(key));
    if (revision !== state.base.revision || baseFile !== state.base.file) return true;
    if (typeof pending === 'string') {
      if (!state.pending.has(pending)) state.pending.set(pending, Date.now() + PENDING_CHECK_WINDOW);
      return true;
    }
    if (typeof action === 'string') state.pending.delete(action);
    const order = fileNumber(number);
    if (key === EDIT) {
      if (typeof file !== 'string') return true;
      if (!state.base.edits) {
        state.editFile = file;
      } else {
        if (order < state.editNumber || !order || file !== numberedFile(state.base.file, 'edit', order)) return true;
        state.editFile = file;
        state.editNumber = order;
      }
    } else {
      const move = readDeparture(departure);
      if (order < state.moveNumber || !order || (departure !== null && !move)) return true;
      state.moveNumber = order;
      state.departure = move;
    }
    return false;
  }

  function sync(key?: Key): void {
    const base = readBase(settings.get(PUBLICATION));
    const previous = active;
    if (base?.revision !== previous?.base.revision || base?.file !== previous?.base.file || base?.edits !== previous?.base.edits) {
      endState();
      if (base) active = createState(base, joining, prepared?.file === base.file ? prepared : undefined);
    } else if (base && active) {
      active.base = base;
      if (!active.moveNumber) active.departure = base.departure;
    }
    joining = false;
    const state = active;
    if (!state) {
      emit();
      return;
    }
    const needsEditCheck = (!key || key === EDIT || state !== previous) && accept(state, EDIT);
    const needsMoveCheck = (!key || key === MOVE || state !== previous) && accept(state, MOVE);
    emit();
    if (!key || state !== previous || needsEditCheck || needsMoveCheck) refresh(state);
  }

  async function recoverEdit(state: State): Promise<void> {
    if (!state.base.edits) return;
    const file = state.base.file;
    const signal = state.lifetime.signal;
    const number = await findLastFile(api, file, 'edit', state.editNumber, signal);
    if (signal.aborted) return;
    if (number > state.editNumber) {
      state.editNumber = number;
      state.editFile = numberedFile(file, 'edit', number);
    }
    state.editReady = true;
    emit();
  }

  async function recoverMove(state: State): Promise<void> {
    const file = state.base.file;
    const signal = state.lifetime.signal;
    if (isPublicationFile(file) || state.moveNumber || state.pending.size) {
      const number = await findLastFile(api, file, 'move', state.moveNumber, signal);
      if (number > state.moveNumber) {
        const { departure } = fields(await readJson(api, numberedFile(file, 'move', number), signal));
        const move = readDeparture(departure);
        if (departure !== null && !move) throw new Error('В файле нет состояния перевода');
        if (signal.aborted) return;
        if (number > state.moveNumber) {
          state.moveNumber = number;
          state.departure = move;
        }
      }
    }
    if (signal.aborted) return;
    state.moveReady = true;
    emit();
  }

  function refresh(state: State): void {
    if (state.checking) {
      state.again = true;
      return;
    }
    clearTimeout(state.timer);
    state.checking = true;
    void Promise.allSettled([recoverEdit(state), recoverMove(state)]).then((results) => {
      if (state.lifetime.signal.aborted) return;
      state.checking = false;
      if (state.again) {
        state.again = false;
        refresh(state);
        return;
      }
      const failed = results.find((result) => result.status === 'rejected');
      if (failed) console.error('[' + api.moduleId + '] Не удалось проверить историю показа', failed.reason);
      const now = Date.now();
      for (const [action, until] of state.pending) if (until <= now) state.pending.delete(action);
      if (state.pending.size || failed) {
        state.timer = setTimeout(() => refresh(state), state.pending.size ? PENDING_CHECK_DELAY : RETRY_DELAY);
      }
    });
  }

  function online(): void {
    settings.refresh();
    reconnected();
  }

  function current(state: State): boolean {
    return !state.lifetime.signal.aborted;
  }

  const scope = (state: State) => ({ revision: state.base.revision, baseFile: state.base.file });
  const reserve = (state: State, key: typeof EDIT | typeof MOVE, action: string) =>
    settings.write(key, { ...scope(state), pending: action });

  async function notify(
    state: State, key: typeof EDIT | typeof MOVE, action: string, data: object,
  ): Promise<void> {
    state.pending.delete(action);
    try {
      await settings.write(key, { ...scope(state), ...data, action });
    } catch (error) {
      // Файл уже виден. Остальные вкладки проверяют историю после резервирования и при входе.
      console.warn('[' + api.moduleId + '] Не удалось разослать указатель на файл показа', error);
    }
  }

  async function publish(page: Page): Promise<void> {
    const file = await savePage(api, page);
    if (stopped) return;
    prepared = { file, page };
    try {
      await settings.write(PUBLICATION, { revision: createId(), file, departure: null, edits: true });
    } finally {
      prepared = undefined;
    }
  }

  function canUpdate(state: State | null): state is State {
    if (state && current(state)) return true;
    if (!stopped) api.notifications.info(active ? 'Другой мастер показал другую страницу' : 'Страницу уже убрали');
    return false;
  }

  async function update(page: Page, state: State | null): Promise<void> {
    if (!canUpdate(state)) return;
    try {
      if (!state.base.edits) {
        const file = await savePage(api, page);
        if (!canUpdate(state)) return;
        state.local = { file, page };
        await settings.write(EDIT, { ...scope(state), file });
        canUpdate(state);
      } else {
        const action = createId();
        // Пока настройка не подтверждена, файла с очередным номером ещё нет.
        await reserve(state, EDIT, action);
        if (!canUpdate(state)) return;
        const saved = await appendEdit(api, page, state.base.file, state.editNumber, state.lifetime.signal);
        if (!canUpdate(state)) return;
        if (saved.number >= state.editNumber) {
          state.editNumber = saved.number;
          state.editFile = saved.file;
          state.local = { file: saved.file, page };
          state.editReady = true;
          emit();
        }
        await notify(state, EDIT, action, saved);
      }
    } catch (error) {
      if (current(state)) throw error;
      canUpdate(state);
    }
  }

  function movement() {
    return active?.moveReady ? { state: active, number: active.moveNumber, previous: active.departure } : null;
  }

  type Movement = NonNullable<ReturnType<typeof movement>>;

  function canMove({ state, number, previous }: Movement): boolean {
    return current(state) && state.moveNumber === number && state.departure?.id === previous?.id;
  }

  async function move(target: Movement, departure: Departure | null): Promise<boolean> {
    if (!canMove(target)) return false;
    const { state, number } = target;
    const action = createId();
    try {
      await reserve(state, MOVE, action);
      if (!canMove(target)) return false;
      const file = await trySaveNumberedFile(api, state.base.file, 'move', number + 1, { departure }, state.lifetime.signal);
      if (!file || !canMove(target)) {
        if (current(state)) refresh(state);
        return false;
      }
      state.moveNumber = number + 1;
      state.departure = departure;
      state.moveReady = true;
      emit();
      await notify(state, MOVE, action, { number: number + 1, departure });
      return current(state) && state.departure?.id === departure?.id;
    } catch (error) {
      if (current(state)) throw error;
      return false;
    }
  }

  function usesScene(sceneId: string): boolean {
    if (active?.departure?.sceneId === sceneId) return true;
    const base = readBase(api.settings.get(PUBLICATION));
    const move = decode(api.settings.get(MOVE));
    const known = base && active && base.revision === active.base.revision && base.file === active.base.file
      ? active.moveNumber : 0;
    if (base && move.revision === base.revision && move.baseFile === base.file && fileNumber(move.number) > known) {
      return readDeparture(move.departure)?.sceneId === sceneId;
    }
    return !known && base?.departure?.sceneId === sceneId;
  }

  window.addEventListener('online', online);
  settings.refresh();
  return {
    publish,
    update,
    move,
    movement,
    canMove,
    target: () => active,
    usesScene,
    unpublish: () => settings.write(PUBLICATION, null),
    stop(): void {
      stopped = true;
      window.removeEventListener('online', online);
      settings.stop();
      endState();
    },
  };
}
