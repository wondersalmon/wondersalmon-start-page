import { EDIT, MOVE } from './publicationSettings';
import type { Departure } from './travel';

/** Показ, каким его объявил мастер. Правка меняет файл, перевод — `departure`. */
export interface Announcement {
  revision: string;
  file: string;
  departure: Departure | null;
}

/** По номеру и id все вкладки одинаково решают, какая из двух записей новее. */
interface Stamp {
  number: number;
  id: string;
}

export interface EditRecord extends Stamp {
  file: string;
}

export interface MoveRecord extends Stamp {
  departure: Departure | null;
}

export interface Records {
  [EDIT]: EditRecord;
  [MOVE]: MoveRecord;
}
export type RecordKey = keyof Records;

type Fields = Record<string, unknown>;

const fields = (value: unknown): Fields =>
  value && typeof value === 'object' ? (value as Fields) : {};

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

export function readAnnouncement(value: unknown): Announcement | null {
  const { revision, file, departure } = decode(value);
  if (typeof revision !== 'string' || typeof file !== 'string') return null;
  return { revision, file, departure: readDeparture(departure) };
}

const readers: { [Key in RecordKey]: (value: Fields, stamp: Stamp) => Records[Key] | null } = {
  [EDIT]: ({ file }, stamp) => (typeof file === 'string' ? { ...stamp, file } : null),
  [MOVE]: ({ departure: value }, stamp) => {
    const departure = readDeparture(value);
    return departure || value === null ? { ...stamp, departure } : null;
  },
};

/** Запись о правке или переводе. `null` — её нет или она относится к другому показу. */
export function readRecord<Key extends RecordKey>(
  key: Key,
  base: Announcement,
  value: unknown,
): Records[Key] | null {
  const data = decode(value);
  if (data.revision !== base.revision || data.baseFile !== base.file) return null;
  const number = Number.isSafeInteger(data.number) ? Math.max(0, data.number as number) : 0;
  return readers[key](data, { number, id: typeof data.id === 'string' ? data.id : '' });
}

export const writeRecord = (base: Announcement, record: Stamp): object => ({
  revision: base.revision,
  baseFile: base.file,
  ...record,
});

export function isNewer(record: Stamp, than: Stamp | null | undefined): boolean {
  if (!than) return true;
  return record.number === than.number ? record.id > than.id : record.number > than.number;
}
