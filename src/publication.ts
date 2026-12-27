import type { PageApi } from './api';
import { createId, type Page } from './page';
import { savePage } from './publicationFiles';
import {
  type Announcement,
  isNewer,
  readAnnouncement,
  readRecord,
  type RecordKey,
  type Records,
  writeRecord,
} from './publicationRecords';
import { createPublicationSettings, EDIT, MOVE, PUBLICATION } from './publicationSettings';
import type { Departure } from './travel';

/**
 * Сколько раз возвращать запись поверх записи другого показа. Если вкладка пропустила
 * новый показ, без предела она вечно спорила бы с вкладкой, которая его видела.
 */
const MAX_RETURNS = 2;

/** Текущий показ и самые новые записи о нём, которые видела эта вкладка. */
interface State {
  base: Announcement;
  last: { [Key in RecordKey]?: Records[Key] };
  /** Сколько раз запись с таким id уже вернули поверх чужого показа. */
  returns: Map<string, number>;
}

export interface PublicationView {
  announcement: Announcement | null;
  /** Страница, которую эта вкладка сама и записала: загружать её незачем. */
  page?: Page;
  /** Показ начался раньше, чем участник вошёл. */
  isLate: boolean;
}

const fileOf = ({ base, last }: State): string => last[EDIT]?.file ?? base.file;
const departureOf = ({ base, last }: State): Departure | null =>
  last[MOVE] ? last[MOVE].departure : base.departure;

/**
 * Показ страницы всем. Состояние целиком лежит в настройках мира: их пишет только
 * мастер, а файлы в мир может загрузить и игрок. Сверки версий у настроек нет,
 * поэтому запоздавшую запись исправляет вкладка любого мастера, который видел новую.
 */
export function createPublication(
  api: PageApi,
  receive: (view: PublicationView) => void,
  reconnected: () => void,
) {
  const isGM = api.scene.isGM();
  let active: State | null = null;
  let own: { file: string; page: Page } | undefined;
  let isLate = true;
  let stopped = false;
  const settings = createPublicationSettings(api, sync);

  const isCurrent = (state: State | null): state is State => state !== null && state === active;

  function emit(): void {
    const file = active && fileOf(active);
    receive({
      announcement: active && { revision: active.base.revision, file: fileOf(active), departure: departureOf(active) },
      page: own?.file === file ? own?.page : undefined,
      isLate,
    });
    isLate = false;
  }

  function adopt<Key extends RecordKey>(state: State, key: Key, record: Records[Key]): void {
    if (isNewer(record, state.last[key])) state.last[key] = record;
  }

  /** В настройке мира не то, что эта вкладка уже видела: новую запись затёрла старая. */
  function isOverwritten(state: State, key: RecordKey): boolean {
    const known = state.last[key];
    if (!known) return false;
    const stored = readRecord(key, state.base, settings.get(key));
    return !stored || isNewer(known, stored);
  }

  function sync(): void {
    const base = readAnnouncement(settings.get(PUBLICATION));
    if (!base) active = null;
    else if (active?.base.revision === base.revision && active.base.file === base.file) active.base = base;
    else active = { base, last: {}, returns: new Map() };

    const state = active;
    if (state) {
      for (const key of [EDIT, MOVE] as const) {
        const record = readRecord(key, state.base, settings.get(key));
        if (record) adopt(state, key, record);
        if (isOverwritten(state, key)) restore(state, key);
      }
    }
    emit();
  }

  /** Возвращает в настройку самую новую запись. Все вкладки выбирают одну и ту же. */
  function restore(state: State, key: RecordKey): void {
    if (!isGM) return;
    put(state, key, () => {
      const record = state.last[key];
      if (!record || !isOverwritten(state, key)) return undefined;
      if (!readRecord(key, state.base, settings.get(key))) {
        const count = state.returns.get(record.id) ?? 0;
        if (count >= MAX_RETURNS) return undefined;
        state.returns.set(record.id, count + 1);
      }
      return record;
    }).catch((error: unknown) => {
      console.warn(`[${api.moduleId}] Не удалось вернуть последнюю запись о показе`, error);
    });
  }

  /** Записывает и возвращает запись. `undefined` — показ или условия успели измениться. */
  async function put<Key extends RecordKey>(
    state: State,
    key: Key,
    prepare: () => Records[Key] | undefined,
  ): Promise<Records[Key] | undefined> {
    let record: Records[Key] | undefined;
    await settings.write(key, () => {
      record = isCurrent(state) ? prepare() : undefined;
      return record && writeRecord(state.base, record);
    });
    if (!record || !isCurrent(state)) return record;

    adopt(state, key, record);
    emit();
    // Пока ждали ответ, пришла запись новее. Какая из них дошла до сервера последней, неизвестно.
    const newest = state.last[key];
    if (newest && isNewer(newest, record)) {
      put(state, key, () => state.last[key]).catch((error: unknown) => {
        console.warn(`[${api.moduleId}] Не удалось подтвердить последнюю запись о показе`, error);
      });
    } else if (isOverwritten(state, key)) restore(state, key);
    return record;
  }

  const nextStamp = (state: State, key: RecordKey) => ({
    number: (state.last[key]?.number ?? 0) + 1,
    id: createId(),
  });

  async function publish(page: Page): Promise<void> {
    const file = await savePage(api, page);
    if (stopped) return;
    own = { file, page };
    await settings.write(PUBLICATION, () => ({ revision: createId(), file, departure: null }));
  }

  function canUpdate(state: State | null): state is State {
    if (isCurrent(state)) return true;
    if (!stopped) api.notifications.info(active ? 'Другой мастер показал другую страницу' : 'Страницу уже убрали');
    return false;
  }

  async function update(page: Page, state: State | null): Promise<void> {
    if (!canUpdate(state)) return;
    try {
      const file = await savePage(api, page);
      if (!canUpdate(state)) return;
      own = { file, page };
      await put(state, EDIT, () => ({ ...nextStamp(state, EDIT), file }));
      if (canUpdate(state) && fileOf(state) !== file) {
        api.notifications.info(
          'Другой мастер обновил страницу одновременно с вами',
          'У игроков его правка. Чтобы показать свою, обновите ещё раз',
        );
      }
    } catch (error) {
      if (isCurrent(state)) throw error;
      canUpdate(state);
    }
  }

  function movement() {
    return active && { state: active, number: active.last[MOVE]?.number ?? 0, previous: departureOf(active) };
  }
  type Movement = NonNullable<ReturnType<typeof movement>>;

  /** С момента нажатия никто не перевёл игроков и не вернул им страницу. */
  const canMove = ({ state, number, previous }: Movement): boolean =>
    isCurrent(state) && (state.last[MOVE]?.number ?? 0) === number && departureOf(state)?.id === previous?.id;

  /** Модуль выключили, пока перевод записывался: остался ли он в мире последним. */
  function isInWorld({ base }: State, record: Records[typeof MOVE]): boolean {
    const now = readAnnouncement(api.settings.get(PUBLICATION));
    if (now?.revision !== base.revision || now.file !== base.file) return false;
    const stored = readRecord(MOVE, base, api.settings.get(MOVE));
    return !stored || !isNewer(stored, record);
  }

  async function move(target: Movement, departure: Departure | null): Promise<boolean> {
    const { state } = target;
    try {
      const record = await put(state, MOVE, () =>
        canMove(target) ? { ...nextStamp(state, MOVE), departure } : undefined,
      );
      if (!record) return false;
      if (stopped) return isInWorld(state, record);
      return isCurrent(state) && state.last[MOVE]?.id === record.id;
    } catch (error) {
      if (isCurrent(state)) throw error;
      return false;
    }
  }

  function isSceneUsed({ id, sceneId }: Departure): boolean {
    const isForeign = (departure: Departure | null | undefined): boolean =>
      departure?.sceneId === sceneId && departure.id !== id;
    if (active && isForeign(departureOf(active))) return true;
    // Прямо из мира: после выключения модуля за настройками уже никто не следит.
    const base = readAnnouncement(api.settings.get(PUBLICATION));
    if (!base) return false;
    const record = readRecord(MOVE, base, api.settings.get(MOVE));
    return isForeign(record ? record.departure : base.departure);
  }

  function online(): void {
    settings.refresh();
    reconnected();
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
    isSceneUsed,
    unpublish: () => settings.write(PUBLICATION, () => null),
    stop(): void {
      stopped = true;
      window.removeEventListener('online', online);
      settings.stop();
      active = null;
    },
  };
}
