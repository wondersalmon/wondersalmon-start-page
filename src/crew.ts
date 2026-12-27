import { computed, type Ref, shallowRef, watch } from 'vue';

import type { PageApi } from './api';
import { withCleanups } from './shared/scope';
import { createTabs } from './tabs';

const READY_KEY = 'vttg-start-page:ready:';
const BEAT = 20_000;
/** Вкладка в фоне подаёт голос не чаще раза в минуту, поэтому ждём с запасом. */
const SILENCE = 150_000;
const MAX_PEOPLE = 100;
/** Новичкам отвечаем не чаще: приветствий может прийти сколько угодно. */
const ANSWER_PAUSE = 1500;
/** Больше адресатов — отвечаем сразу всем. */
const MAX_NAMED = 20;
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

/**
 * Событие может прислать любой участник и от чужого имени, а отправителя VTTG не
 * называет. Поэтому проверяем форму, а своё состояние по событиям не меняем.
 */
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
 * Кто сейчас в мире и кто готов. VTTG модулям этого не сообщает, поэтому, пока
 * страница показана, каждый клиент раз в 20 секунд сам подаёт голос. Без страницы
 * и на карте он только здоровается при входе и прощается при выходе.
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
  /** Страница перед игроками: отметки кому-то видны. */
  const isActive = computed(() => announced.value !== null && !announced.value.departure);
  const isReady = computed(() => ready.value !== null && ready.value === revision.value);

  /** Кого забыть, когда список полон: давно молчащего, но не владельца героя. */
  function findStranger(): string | undefined {
    const owners = new Set(api.scene.getAllActors().flatMap(({ ownerIds }) => ownerIds ?? []));
    let oldest: string | undefined;
    let seenAt = Infinity;
    for (const [id, person] of others.value) {
      if (owners.has(id) || person.seenAt >= seenAt) continue;
      oldest = id;
      ({ seenAt } = person);
    }
    return oldest;
  }

  function remember(id: string, person: Person): void {
    const next = new Map(others.value);
    if (!next.has(id) && next.size >= MAX_PEOPLE) {
      const stranger = findStranger();
      if (stranger === undefined) return;
      next.delete(stranger);
    }
    others.value = next.set(id, person);
  }

  function forget(isGone: (id: string, person: Person) => boolean): void {
    const next = new Map([...others.value].filter(([id, person]) => !isGone(id, person)));
    if (next.size < others.value.size) others.value = next;
  }
  const forgetSilent = () => forget((_id, { seenAt }) => Date.now() - seenAt > SILENCE);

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

  const newcomers = new Set<string>();
  let answerTimer: ReturnType<typeof setTimeout> | undefined;
  /** Первому отвечаем сразу, остальным — вместе после паузы. */
  function answer(id: string): void {
    if (newcomers.size <= MAX_NAMED) newcomers.add(id);
    if (answerTimer === undefined) sendAnswer();
  }
  function sendAnswer(): void {
    answerTimer = undefined;
    if (newcomers.size === 0) return;
    // О себе напоминаем всем: своя новая вкладка поздоровалась без отметки.
    const isForAll = newcomers.size > MAX_NAMED || (userId !== null && newcomers.has(userId));
    const to = isForAll ? undefined : [...newcomers];
    newcomers.clear();
    answerTimer = setTimeout(sendAnswer, ANSWER_PAUSE);
    report('crew:here', to);
  }

  /** `isAnswerNeeded` — человек только вошёл и ещё никого не знает. */
  function meet(payload: unknown, isAnswerNeeded: boolean): void {
    const person = readReport(payload);
    if (!person) return;
    if (person.userId !== userId) {
      remember(person.userId, { isGM: person.isGM, ready: person.ready, seenAt: Date.now() });
    }
    if (isAnswerNeeded) answer(person.userId);
  }

  function part(payload: unknown): void {
    const person = readReport(payload);
    if (!person) return;
    // Закрылась вторая вкладка, а эта осталась.
    if (person.userId === userId) answer(userId);
    else forget((id) => id === person.userId);
  }

  function beat(): void {
    report('crew:here');
    forgetSilent();
  }

  let timer: ReturnType<typeof setInterval> | undefined;
  function followShow(isShown: boolean): void {
    clearInterval(timer);
    if (isShown) timer = setInterval(beat, BEAT);
  }

  const greet = () => report('crew:hello');
  const greetAgain = () => void (isActive.value && greet());
  const leave = () => {
    if (userId) api.socket.emit('crew:bye', { userId, isGM, ready: null } satisfies Report);
  };

  // Ушли на карту: если мастер вернёт страницу, готовность отмечают заново.
  const readDeparture = () => announced.value?.departure?.id;
  function resetReady(departure: string | undefined): void {
    if (!departure || !isReady.value) return;
    setReady(null);
    tabs?.share(null);
    report('crew:here');
  }

  function receiveReady(value: string | null): void {
    if (value === ready.value) return;
    setReady(value);
    // Эта вкладка могла поздороваться раньше, чем узнала об отметке.
    if (isActive.value) report('crew:here');
  }

  /** Вкладки одного участника держат общую отметку. Сокету её не доверяем. */
  const tabs = userId && !isGM ? createTabs(userId, () => ready.value, receiveReady) : null;

  const stop = withCleanups((onStop) => {
    // Уборка идёт в обратном порядке: прощаемся после снятия таймера и подписок.
    onStop(leave);
    onStop(api.socket.on('crew:hello', (payload) => meet(payload, true)));
    onStop(api.socket.on('crew:here', (payload) => meet(payload, false)));
    onStop(api.socket.on('crew:bye', part));
    onStop(watch(readDeparture, resetReady, { flush: 'sync' }));
    onStop(() => tabs?.stop());
    onStop(() => {
      clearInterval(timer);
      clearTimeout(answerTimer);
    });
    onStop(
      watch(
        isActive,
        (isShown) => {
          followShow(isShown);
          if (isShown) beat();
        },
        { flush: 'sync' },
      ),
    );
    window.addEventListener('online', greetAgain);
    onStop(() => window.removeEventListener('online', greetAgain));
    window.addEventListener('pagehide', leave);
    onStop(() => window.removeEventListener('pagehide', leave));
    // Вкладка могла перезагружаться, пока мастер переводил всех.
    resetReady(readDeparture());
    followShow(isActive.value);
    // Здороваемся и без показа: у мастера может быть открыт редактор.
    greet();
  });

  return {
    isReady,
    /** Узнаёт, кто в сети, пока страница не показана: мастеру это видно в редакторе. */
    ask(): void {
      if (isActive.value) return;
      forgetSilent();
      try {
        greet();
      } catch (error) {
        // Редактору присутствие не обязательно, открываться он должен и без него.
        console.warn(`[${api.moduleId}] Не удалось узнать, кто в сети`, error);
      }
    },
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
      tabs?.share(ready.value);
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
