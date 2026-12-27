import { computed, type Ref, shallowRef, watch } from 'vue';

import type { PageApi } from './api';
import { withCleanups } from './shared/scope';

const READY_KEY = 'vttg-start-page:ready:';
const BEAT = 20_000;
/** Вкладка в фоне подаёт голос не чаще раза в минуту, поэтому ждём с запасом. */
const SILENCE = 150_000;
const MAX_PEOPLE = 100;
const MAX_TEXT = 100;

export type Status = 'away' | 'here' | 'ready';

interface Person {
  isGM: boolean;
  /** Показ страницы, к которому человек готов. */
  ready: string | null;
  seenAt: number;
}

/** Что участник сообщает о себе. */
interface Report {
  userId: string;
  isGM: boolean;
  ready: string | null;
}

const isText = (value: unknown): value is string =>
  typeof value === 'string' && value !== '' && value.length <= MAX_TEXT;

/** Событие может прислать любой участник, поэтому форму проверяем. */
function readReport(value: unknown): Report | null {
  if (typeof value !== 'object' || value === null) return null;
  const { userId, isGM, ready } = value as Partial<Record<keyof Report, unknown>>;
  if (!isText(userId)) return null;
  // Мастер готовым не бывает: он сам ведёт всех на карту.
  return { userId, isGM: isGM === true, ready: isGM !== true && isText(ready) ? ready : null };
}

/** В одной вкладке могут сменить участника, поэтому отметка у каждого своя. */
function readReady(userId: string): string | null {
  try {
    return sessionStorage.getItem(READY_KEY + userId);
  } catch {
    return null;
  }
}

function writeReady(userId: string, ready: string | null): void {
  try {
    if (ready) sessionStorage.setItem(READY_KEY + userId, ready);
    else sessionStorage.removeItem(READY_KEY + userId);
  } catch {
    // Отметка не переживёт перезагрузку, но сейчас работает.
  }
}

/**
 * Кто сейчас в мире и кто готов. VTTG модулям этого не сообщает, поэтому каждый
 * клиент сам подаёт голос: при входе, раз в 20 секунд и при выходе.
 */
export function createCrew(
  api: PageApi,
  announced: Readonly<Ref<{ revision: string; departure: { id: string } | null } | null>>,
) {
  const userId = api.scene.getLoggedUserId();
  const isGM = api.scene.isGM();
  const others = shallowRef<ReadonlyMap<string, Person>>(new Map());
  const ready = shallowRef(userId && !isGM ? readReady(userId) : null);

  const revision = computed(() => announced.value?.revision ?? null);
  const isReady = computed(() => ready.value !== null && ready.value === revision.value);

  function put(id: string, person: Person | null): void {
    const next = new Map(others.value);
    if (person) next.set(id, person);
    else next.delete(id);
    if (next.size <= MAX_PEOPLE) others.value = next;
  }

  function report(event: 'crew:hello' | 'crew:here', to?: string[]): void {
    if (!userId) return;
    const payload: Report = { userId, isGM, ready: ready.value };
    api.socket.emit(event, payload, to && { to });
  }

  function setReady(value: string | null): void {
    if (!userId || isGM) return;
    ready.value = value;
    writeReady(userId, value);
  }

  /** `isAnswerNeeded` — человек только вошёл и ещё никого не знает. */
  function meet(payload: unknown, isAnswerNeeded: boolean): void {
    const person = readReport(payload);
    if (!person) return;
    if (person.userId === userId) {
      // Вторая вкладка того же участника: отметка у них общая.
      if (!isAnswerNeeded) setReady(person.ready);
    } else {
      put(person.userId, { isGM: person.isGM, ready: person.ready, seenAt: Date.now() });
    }
    if (!isAnswerNeeded) return;
    // Своя новая вкладка поздоровалась без отметки: напоминаем о ней всем.
    report('crew:here', person.userId === userId ? undefined : [person.userId]);
  }

  function part(payload: unknown): void {
    const person = readReport(payload);
    if (!person) return;
    // Закрылась вторая вкладка, а эта осталась.
    if (person.userId === userId) report('crew:here');
    else put(person.userId, null);
  }

  function beat(): void {
    report('crew:here');
    const now = Date.now();
    for (const [id, { seenAt }] of others.value) if (now - seenAt > SILENCE) put(id, null);
  }

  const greet = () => report('crew:hello');
  const leave = () => {
    if (userId) api.socket.emit('crew:bye', { userId, isGM, ready: null } satisfies Report);
  };

  // Ушли на карту: если мастер вернёт страницу, готовность отмечают заново.
  const readDeparture = () => announced.value?.departure?.id;
  function resetReady(departure: string | undefined): void {
    if (!departure || !isReady.value) return;
    setReady(null);
    report('crew:here');
  }

  const stop = withCleanups((onStop) => {
    // Уборка идёт в обратном порядке: прощаемся после снятия таймера и подписок.
    onStop(leave);
    onStop(api.socket.on('crew:hello', (payload) => meet(payload, true)));
    onStop(api.socket.on('crew:here', (payload) => meet(payload, false)));
    onStop(api.socket.on('crew:bye', part));
    onStop(watch(readDeparture, resetReady, { flush: 'sync' }));
    const timer = setInterval(beat, BEAT);
    onStop(() => clearInterval(timer));
    window.addEventListener('online', greet);
    onStop(() => window.removeEventListener('online', greet));
    window.addEventListener('pagehide', leave);
    onStop(() => window.removeEventListener('pagehide', leave));
    // Вкладка могла перезагружаться, пока мастер переводил всех.
    resetReady(readDeparture());
    greet();
  });

  return {
    isReady,
    /** Игроки в сети и сколько из них готово. */
    summary: computed(() => {
      const players = [...others.value.values()].filter((person) => !person.isGM);
      const own = isGM ? [] : [isReady.value];
      const marks = [...own, ...players.map((it) => it.ready !== null && it.ready === revision.value)];
      return { online: marks.length, ready: marks.filter(Boolean).length };
    }),
    toggleReady(): void {
      if (isGM || !revision.value) return;
      setReady(isReady.value ? null : revision.value);
      report('crew:here');
    },
    /** Состояние героя по тем, кто им управляет. */
    getStatus(ownerIds: readonly string[]): Status {
      let status: Status = 'away';
      for (const id of ownerIds) {
        const person = id === userId ? { isGM, ready: ready.value } : others.value.get(id);
        // Мастер часто записан во владельцы вместе с игроком: сам игрок от этого не в сети.
        if (!person || (person.isGM && ownerIds.length > 1)) continue;
        if (person.ready !== null && person.ready === revision.value) return 'ready';
        status = 'here';
      }
      return status;
    },
    stop,
  };
}

export type Crew = ReturnType<typeof createCrew>;
