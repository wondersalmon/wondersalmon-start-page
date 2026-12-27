import type { PageApi } from './api';
import type { SettingValue } from './shared/vttg';

export const PUBLICATION = 'published';
export const EDIT = 'publishedUpdate';
export const MOVE = 'publishedDeparture';
const keys = [PUBLICATION, EDIT, MOVE] as const;
type Key = (typeof keys)[number];

/** Кеш настроек и согласование уведомлений с ожидающим ответом на собственную запись. */
export function createPublicationSettings(api: PageApi, changed: (key?: Key) => void) {
  const values = new Map<Key, SettingValue | undefined>();
  const writes = new Map<Key, { value: string; newer: boolean; foreign: boolean; reread: boolean }>();
  /** Записи одной настройки идут по одной: у каждой свой ответ и свои чужие правки. */
  const tails = new Map<Key, Promise<void>>();
  let stopped = false;

  const stops = keys.map((key) => api.settings.onChange(key, (value) => {
    const writing = writes.get(key);
    if (writing && writing.value === value) {
      writing.newer = false;
      return;
    }
    if (writing) writing.newer = writing.foreign = true;
    values.set(key, value);
    changed(key);
  }));

  function refresh(): void {
    for (const key of keys) {
      const writing = writes.get(key);
      if (writing) writing.reread = true;
      else values.set(key, api.settings.get(key));
    }
    changed();
  }

  async function commit(key: Key, data: object | null): Promise<void> {
    const value = data ? JSON.stringify(data) : '';
    const writing = { value, newer: false, foreign: false, reread: false };
    const previous = values.get(key);
    writes.set(key, writing);
    let acknowledged = false;
    try {
      await api.settings.set(key, value);
      acknowledged = true;
    } finally {
      writes.delete(key);
      if (!stopped) {
        const known = values.get(key);
        let next = acknowledged && !writing.newer ? value : known;
        if (writing.reread && !writing.foreign) {
          const current = api.settings.get(key);
          // После отказа собственное значение могло остаться в кеше API.
          // После успеха кеш может ещё показывать значение до записи.
          if (current !== (acknowledged ? previous : value)) next = current;
        }
        if (next !== known) {
          values.set(key, next);
          changed(key);
        }
      }
    }
  }

  /** `prepare` зовём, когда подошла очередь. `undefined` — записывать уже нечего. */
  function write(key: Key, prepare: () => object | null | undefined): Promise<void> {
    const result = (tails.get(key) ?? Promise.resolve()).then(async () => {
      const data = stopped ? undefined : prepare();
      if (data !== undefined) await commit(key, data);
    });
    tails.set(key, result.catch(() => {}));
    return result;
  }

  return {
    get: (key: Key) => values.get(key),
    refresh,
    write,
    stop(): void {
      stopped = true;
      for (const stop of stops) stop();
    },
  };
}
