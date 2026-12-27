import { computed, shallowRef, watch } from 'vue';

import type { PageApi } from './api';
import { hasSound, type PageSound } from './page';
import { resolveFile } from './world';

const DEFAULT_VOLUME = 60;
const VOLUME_KEY = 'vttg-start-page:volume';
/** Секунды, за которые звук нарастает и затихает. */
const FADE = 1.2;
const STEP = 50;
/** Через сколько снова просить файл, который не открылся. С каждым разом пауза растёт. */
const RETRY = 15_000;
const MAX_RETRY = 300_000;
/** Мышь снимает запрет браузера нажатием, а палец — только когда его отпустят. */
const GESTURES = ['pointerdown', 'pointerup', 'keydown'] as const;

interface Level {
  /** Проценты. */
  volume: number;
  isMuted: boolean;
}

/** Хранилище браузера бывает закрыто настройками, тогда громкость живёт до перезагрузки. */
function readLevel(): Level {
  try {
    const { volume, isMuted } = JSON.parse(localStorage.getItem(VOLUME_KEY) ?? '{}');
    return {
      volume: typeof volume === 'number' && volume >= 0 && volume <= 100 ? volume : DEFAULT_VOLUME,
      isMuted: isMuted === true,
    };
  } catch {
    return { volume: DEFAULT_VOLUME, isMuted: false };
  }
}

function writeLevel(level: Level): void {
  try {
    localStorage.setItem(VOLUME_KEY, JSON.stringify(level));
  } catch {
    // Громкость просто не запомнится.
  }
}

/** Один файл по кругу. Громкость меняет плавно, на нуле ставит на паузу. */
function createTrack(url: string, onBlocked: () => void, onBroken: () => void, onOpened: () => void) {
  const audio = new Audio(url);
  // Свой счёт: на iPhone громкость элемента не меняется и всегда читается как 1.
  let loudness = 0;
  let target = 0;
  let timer: ReturnType<typeof setInterval> | undefined;
  audio.loop = true;
  audio.volume = 0;
  audio.addEventListener('error', onBroken);
  audio.addEventListener('canplay', onOpened);

  function halt(): void {
    clearInterval(timer);
    timer = undefined;
  }

  function step(): void {
    const change = STEP / 1000 / FADE;
    const gap = target - loudness;
    loudness = Math.abs(gap) <= change ? target : loudness + Math.sign(gap) * change;
    audio.volume = loudness;
    if (loudness !== target) return;
    halt();
    if (target === 0) audio.pause();
  }

  function play(): void {
    if (!audio.paused) return;
    // Файл, который не открылся, сообщает о себе событием `error`.
    audio.play().catch((error: unknown) => {
      if (!(error instanceof DOMException) || error.name !== 'NotAllowedError') return;
      // После щелчка звук должен нарастать с нуля.
      halt();
      loudness = 0;
      audio.volume = 0;
      onBlocked();
    });
  }

  return {
    url,
    fadeTo(volume: number): void {
      target = volume;
      if (volume > 0) play();
      timer ??= setInterval(step, STEP);
    },
    stop(): void {
      halt();
      audio.removeEventListener('error', onBroken);
      audio.removeEventListener('canplay', onOpened);
      audio.pause();
      audio.removeAttribute('src');
      // Без этого браузер продолжит скачивать файл.
      audio.load();
    },
  };
}

type Track = ReturnType<typeof createTrack>;

/** Место для одного файла. Новый файл плавно сменяет прежний. */
function createChannel(name: string, api: PageApi, onBlocked: () => void) {
  let track: Track | null = null;
  /** Прежние файлы ещё затихают. */
  const fading = new Set<Track>();
  /** Файл, который не открылся и ждёт повтора. */
  let broken: { url: string; retry: () => void; timer: ReturnType<typeof setTimeout> } | null = null;
  let delay = RETRY;
  /** Последняя громкость, о которой просили: с ней идёт и повтор. */
  let wanted = 0;
  let lastUrl = '';
  /** О негодном файле говорим один раз, хотя пробуем его снова. */
  let reported = '';

  function leave(): void {
    const old = track;
    track = null;
    if (!old) return;
    old.fadeTo(0);
    fading.add(old);
    setTimeout(() => {
      old.stop();
      fading.delete(old);
    }, FADE * 1000 + STEP * 2);
  }

  function reportBroken(url: string): void {
    if (reported === url) return;
    reported = url;
    console.error(`[${api.moduleId}] ${name} не открывается: ${url}`);
    if (!api.scene.isGM()) return;
    api.notifications.error(`${name} не открывается`, 'Проверьте файл в настройках страницы');
  }

  function stopWaiting(): void {
    clearTimeout(broken?.timer);
    broken = null;
  }

  function waitForRetry(url: string, source: string): void {
    const retry = () => {
      stopWaiting();
      play(source, wanted);
    };
    broken = { url, retry, timer: setTimeout(retry, delay) };
    delay = Math.min(delay * 2, MAX_RETRY);
  }

  /** Громкость от нуля до единицы. */
  function play(source: string, volume: number): void {
    wanted = volume;
    const url = source && resolveFile(api, source);
    // Ползунок громкости не должен просить негодный файл на каждом шаге.
    if (broken?.url === url) return;
    stopWaiting();
    if (lastUrl !== url) delay = RETRY;
    lastUrl = url;
    if (track?.url !== url) leave();
    if (!url) return;
    if (!track) {
      if (volume === 0) return;
      const onBroken = () => {
        if (track !== own) return;
        reportBroken(url);
        // Могла пропасть связь, поэтому просим файл заново.
        own.stop();
        track = null;
        waitForRetry(url, source);
      };
      const own = createTrack(url, onBlocked, onBroken, () => void (delay = RETRY));
      track = own;
    }
    track.fadeTo(volume);
  }

  return {
    play,
    /** Связь вернулась: ждать повтора незачем. */
    retry(): void {
      delay = RETRY;
      broken?.retry();
    },
    stop(): void {
      stopWaiting();
      track?.stop();
      fading.forEach((old) => old.stop());
      track = null;
    },
  };
}

/**
 * Звук страницы на этом устройстве. Плейлистами VTTG модули управлять не могут,
 * поэтому файлы играет сам модуль, у каждого участника отдельно.
 */
export function createSound(api: PageApi) {
  const level = shallowRef(readLevel());
  /** Звук страницы, которую видит участник. */
  const shown = shallowRef<PageSound | null>(null);
  /** Мастер слушает черновик в редакторе. */
  const tested = shallowRef<PageSound | null>(null);
  /** Браузер молчит, пока человек не щёлкнул по странице. */
  const isBlocked = shallowRef(false);
  const block = () => void (isBlocked.value = true);
  const music = createChannel('Музыка', api, block);
  const ambience = createChannel('Фоновый звук', api, block);
  const current = computed(() => tested.value ?? shown.value);

  function apply(): void {
    const sound = current.value;
    const { volume, isMuted } = level.value;
    // Проба в редакторе звучит, даже если на странице мастер звук выключил.
    const percent = tested.value ? volume || DEFAULT_VOLUME : isMuted ? 0 : volume;
    const loudness = percent / 100;
    if (!sound || loudness === 0) isBlocked.value = false;
    music.play(sound?.music ?? '', ((sound?.musicVolume ?? 0) / 100) * loudness);
    ambience.play(sound?.ambience ?? '', ((sound?.ambienceVolume ?? 0) / 100) * loudness);
  }

  /** Нажатие началось, когда браузер ещё не давал играть: оно включает звук. */
  let isWaking = false;

  /** Первый щелчок или клавиша снимают запрет браузера. */
  function unblock({ type }: Event): void {
    if (type !== 'pointerup') isWaking = isBlocked.value;
    if (!isBlocked.value) return;
    isBlocked.value = false;
    apply();
  }

  function setLevel(patch: Partial<Level>): void {
    level.value = { ...level.value, ...patch };
    writeLevel(level.value);
  }

  const stopWatch = watch([current, level], apply, { flush: 'sync' });
  GESTURES.forEach((name) => window.addEventListener(name, unblock, true));
  const retry = () => [music, ambience].forEach((channel) => channel.retry());
  window.addEventListener('online', retry);

  return {
    level,
    isBlocked,
    isTesting: computed(() => tested.value !== null),
    /** Есть ли на странице участника что слушать. */
    isAudible: computed(() => shown.value !== null && hasSound(shown.value)),
    show: (sound: PageSound | null) => void (shown.value = sound && { ...sound }),
    /** Включает звук черновика, `null` — выключает. */
    test: (sound: PageSound | null) => void (tested.value = sound && { ...sound }),
    setLevel,
    /** Кнопка звука. Нажатие, которое сняло запрет, не должно тут же выключить звук. */
    toggle(): void {
      if (!isWaking && !isBlocked.value) setLevel({ isMuted: !level.value.isMuted });
      else if (isBlocked.value) {
        // Нажатие без мыши и клавиатуры, например из программы чтения с экрана.
        isBlocked.value = false;
        apply();
      }
      isWaking = false;
    },
    stop(): void {
      stopWatch();
      window.removeEventListener('online', retry);
      GESTURES.forEach((name) => window.removeEventListener(name, unblock, true));
      music.stop();
      ambience.stop();
    },
  };
}

export type Sound = ReturnType<typeof createSound>;
