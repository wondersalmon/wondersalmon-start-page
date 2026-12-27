// @vitest-environment happy-dom
import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { shallowRef } from 'vue';

import { createCrew } from '../src/crew';
import { type Page, parsePage, toPlayerPage } from '../src/page';
import PageView from '../src/PageView.vue';
import { createSound } from '../src/sound';
import SoundControl from '../src/SoundControl.vue';
import { templates } from '../src/templates';
import type { Hero } from '../src/world';
import { createApi } from './fakeApi';

const cleanups: Array<() => void> = [];
const rest = () => templates.find(({ id }) => id === 'rest')!.create();
const createSoundPage = (patch: Partial<Page['sound']> = {}): Page['sound'] => ({
  music: '',
  musicVolume: 50,
  ambience: '',
  ambienceVolume: 60,
  ...patch,
});

/** Канал между вкладками. В отличие от настоящего, доставляет сразу. */
class FakeChannel {
  static open = new Set<FakeChannel>();
  onmessage: ((event: { data: unknown }) => void) | null = null;
  constructor(readonly name: string) {
    FakeChannel.open.add(this);
  }
  postMessage(data: unknown) {
    for (const it of FakeChannel.open) if (it !== this && it.name === this.name) it.onmessage?.({ data });
  }
  close() {
    FakeChannel.open.delete(this);
  }
}

beforeEach(() => {
  vi.stubGlobal('BroadcastChannel', FakeChannel);
  sessionStorage.clear();
  localStorage.clear();
  vi.useFakeTimers();
});
afterEach(() => {
  for (const cleanup of cleanups.splice(0).reverse()) cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('кто в сети и кто готов', () => {
  type Announced = { revision: string; departure: { id: string } | null } | null;
  function createPlayer({ isGM = false, departure = null as { id: string } | null } = {}) {
    const table = createApi({}, { isGM });
    const announced = shallowRef<Announced>({ revision: 'r1', departure });
    const crew = createCrew(table.api as never, announced);
    cleanups.push(crew.stop);
    const me = table.api.scene.getLoggedUserId()!;
    const sent = () => table.calls.filter(([name]) => name === 'socket.emit').map(([, ...args]) => args);
    return { ...table, announced, crew, me, sent };
  }
  const say = (userId: string, ready: string | null = null, isGM = false) => ({ userId, isGM, ready });

  it('здоровается при входе и отвечает только новичку', () => {
    const { crew, me, sent, receive } = createPlayer();
    expect(sent()).toEqual([['crew:hello', say(me), undefined]]);
    receive('crew:hello', say('p2'));
    expect(sent().at(-1)).toEqual(['crew:here', say(me), { to: ['p2'] }]);
    expect(crew.getStatus(['p2'])).toBe('here');
    receive('crew:here', say('p2'));
    expect(sent()).toHaveLength(2);
  });

  it('уходит сразу по прощанию и по долгому молчанию', () => {
    const { crew, receive } = createPlayer();
    receive('crew:here', say('p2'));
    receive('crew:here', say('p3'));
    receive('crew:bye', say('p2'));
    expect(crew.getStatus(['p2'])).toBe('away');
    vi.advanceTimersByTime(140_000);
    expect(crew.getStatus(['p3'])).toBe('here');
    vi.advanceTimersByTime(40_000);
    expect(crew.getStatus(['p3'])).toBe('away');
  });

  it.each(['crew:hello', 'crew:bye'])('убирает таймер и подписки при сбое %s', (failed) => {
    const table = createApi();
    const announced = shallowRef<Announced>({ revision: 'r1', departure: null });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const sent = vi.spyOn(table.api.socket, 'emit').mockImplementation((event) => {
      if (event === failed) throw new Error('Нет связи');
    });
    const unsubscribe = vi.fn();
    const { on } = table.api.socket;
    vi.spyOn(table.api.socket, 'on').mockImplementation((event, handler) => {
      const stop = on(event, handler);
      return () => {
        unsubscribe();
        stop();
      };
    });
    const start = () => createCrew(table.api as never, announced);
    if (failed === 'crew:hello') expect(start).toThrow('Нет связи');
    else expect(start().stop).not.toThrow();
    expect(unsubscribe).toHaveBeenCalledTimes(3);
    expect(vi.getTimerCount()).toBe(0);
    sent.mockClear();
    window.dispatchEvent(new Event('online'));
    window.dispatchEvent(new Event('pagehide'));
    table.receive('crew:hello', say('p2'));
    vi.advanceTimersByTime(60_000);
    expect(sent).not.toHaveBeenCalled();
  });

  it('готовность относится к одному показу и переживает перезагрузку', () => {
    const { crew, me, sent, announced } = createPlayer();
    crew.toggleReady();
    expect(crew.getStatus([me])).toBe('ready');
    expect(sent().at(-1)).toEqual(['crew:here', say(me, 'r1'), undefined]);
    const reloaded = createPlayer().crew;
    expect(reloaded.isReady.value).toBe(true);
    reloaded.stop();

    announced.value = { revision: 'r2', departure: null };
    expect(crew.getStatus([me])).toBe('here');
    crew.toggleReady();
    announced.value = { revision: 'r2', departure: { id: 'd1' } };
    expect(crew.isReady.value).toBe(false);
    expect(sent().at(-1)).toEqual(['crew:here', say(me), undefined]);
  });

  it('две вкладки одного игрока держат общую отметку', () => {
    const { crew, me, sent, receive } = createPlayer();
    crew.toggleReady();
    sessionStorage.clear();
    // Новая вкладка ещё не знает об отметке и спрашивает прежнюю.
    const second = createPlayer();
    expect(second.crew.isReady.value).toBe(true);
    // Остальные услышали её приветствие без отметки, поэтому напоминание идёт всем.
    receive('crew:hello', say(me));
    expect(sent().at(-1)).toEqual(['crew:here', say(me, 'r1'), undefined]);
    second.crew.toggleReady();
    expect(crew.isReady.value).toBe(false);
    second.crew.stop();
    // Вторую вкладку закрыли: остальные не должны решить, что игрок ушёл.
    const before = sent().length;
    receive('crew:bye', say(me));
    vi.advanceTimersByTime(1500);
    expect(sent().slice(before)).toEqual([['crew:here', say(me), undefined]]);
  });

  it('новая вкладка сообщает об отметке, которую узнала от прежней', () => {
    createPlayer().crew.toggleReady();
    sessionStorage.clear();
    const { sent, me } = createPlayer();
    expect(sent()).toContainEqual(['crew:here', say(me, 'r1'), undefined]);
  });

  it('при входе здоровается и без показанной страницы', () => {
    const { api, calls } = createApi({}, { isGM: false });
    const crew = createCrew(api as never, shallowRef(null));
    vi.advanceTimersByTime(3_600_000);
    expect(calls.map(([, event]) => event)).toEqual(['crew:hello']);
    crew.stop();
  });

  it('событие от имени игрока его отметку не меняет', () => {
    const { crew, me, receive } = createPlayer();
    receive('crew:here', say(me, 'r1'));
    expect(crew.isReady.value).toBe(false);
    crew.toggleReady();
    receive('crew:here', say(me));
    receive('crew:bye', say(me));
    expect(crew.isReady.value).toBe(true);
  });

  it('выдуманные участники не вытесняют владельцев героев', () => {
    const { crew, entities, receive } = createPlayer({ isGM: true });
    entities.push({ id: 'hero', ownerIds: ['p1'] }, { id: 'other', ownerIds: ['p2'] });
    receive('crew:here', say('p1', 'r1'));
    for (let i = 0; i < 300; i += 1) receive('crew:here', say(`fake${i}`));
    receive('crew:here', say('p2', 'r1'));
    expect(crew.getStatus(['p1'])).toBe('ready');
    expect(crew.getStatus(['p2'])).toBe('ready');
    expect(crew.summary.value.online).toBe(100);
  });

  it('на поток приветствий отвечает редко и всем сразу', () => {
    const { sent, receive } = createPlayer();
    const before = sent().length;
    for (let i = 0; i < 50; i += 1) receive('crew:hello', say(`p${i}`));
    vi.advanceTimersByTime(1500);
    expect(sent().slice(before)).toEqual([
      ['crew:here', say('me'), { to: ['p0'] }],
      ['crew:here', say('me'), undefined],
    ]);
  });

  it('без страницы и на карте молчит, а с новым показом даёт о себе знать', () => {
    const { announced, crew, sent, me } = createPlayer();
    const during = (action: () => void) => {
      const before = sent().length;
      action();
      return sent().slice(before);
    };
    const hour = () => vi.advanceTimersByTime(3_600_000);
    expect(during(() => (announced.value = { revision: 'r1', departure: { id: 'd1' } }))).toEqual([]);
    expect(during(hour)).toEqual([]);
    window.dispatchEvent(new Event('online'));
    const back = during(() => (announced.value = { revision: 'r1', departure: null }));
    expect(back).toEqual([['crew:here', say(me), undefined]]);
    expect(during(() => crew.ask())).toEqual([]);
    announced.value = null;
    expect(during(hour)).toEqual([]);
    // Мастер открыл редактор и хочет видеть, кто в сети.
    expect(during(() => crew.ask())).toEqual([['crew:hello', say(me), undefined]]);
  });

  it('отметка снимается, даже если вкладка перезагружалась во время перевода', () => {
    const { crew } = createPlayer();
    crew.toggleReady();
    crew.stop();
    expect(createPlayer({ departure: { id: 'd1' } }).crew.isReady.value).toBe(false);
    expect(createPlayer().crew.isReady.value).toBe(false);
  });

  it('мастер в той же вкладке отметку игрока не наследует', () => {
    createPlayer().crew.toggleReady();
    const { crew, me, sent, receive } = createPlayer({ isGM: true });
    expect(crew.isReady.value).toBe(false);
    expect(sent()).toEqual([['crew:hello', say(me, null, true), undefined]]);
    receive('crew:here', say('gm2', 'r1', true));
    expect(crew.getStatus(['gm2'])).toBe('here');
  });

  it('мастер считает игроков, а сам готовым не бывает', () => {
    const { crew, me, receive } = createPlayer({ isGM: true });
    receive('crew:here', say('p2', 'r1'));
    receive('crew:here', say('p3', 'старый показ'));
    receive('crew:here', say('gm2', 'r1', true));
    crew.toggleReady();
    expect(crew.summary.value).toEqual({ online: 2, ready: 1 });
    // Мастер записан во владельцы вместе с игроком, которого нет.
    expect(crew.getStatus([me, 'p4'])).toBe('away');
    expect(crew.getStatus([me, 'p2'])).toBe('ready');
  });

  it('мусор из сокета не принимает', () => {
    const { crew, receive } = createPlayer({ isGM: true });
    for (const value of [null, 'x', {}, { userId: 5 }, { userId: 'x'.repeat(101) }]) {
      receive('crew:here', value);
      receive('crew:hello', value);
      receive('crew:bye', value);
    }
    for (let i = 0; i < 150; i += 1) receive('crew:here', say(`p${i}`));
    expect(crew.summary.value.online).toBe(100);
  });
});

describe('отметки на странице', () => {
  const hero = (id: string): Hero => ({ id, name: id, portrait: '', ownerIds: [id] });
  function show(patch: Partial<Page> = {}, props = {}) {
    const view = mount(PageView, {
      props: {
        page: { ...rest(), ...patch },
        heroes: [hero('ready'), hero('here'), hero('away')],
        getStatus: ([id]: readonly string[]) => id as 'ready' | 'here' | 'away',
        resolve: () => '',
        canBeReady: true,
        ...props,
      },
    });
    cleanups.push(() => view.unmount());
    return view;
  }
  const statuses = (view: ReturnType<typeof show>) => view.findAll('.stp-status').map((it) => it.text());

  it('показывает состояние героев и отдаёт нажатие', async () => {
    const view = show();
    expect(statuses(view)).toEqual(['Готов', 'В сети', 'Не в сети']);
    await view.get('.stp-ready').trigger('click');
    expect(view.emitted('ready')).toHaveLength(1);
  });

  it('присутствие и готовность скрываются по отдельности', () => {
    expect(statuses(show({ hasPresence: false }))).toEqual(['Готов']);
    expect(statuses(show({ hidden: ['ready'] }))).toEqual(['В сети', 'В сети', 'Не в сети']);
    const hidden = toPlayerPage({ ...rest(), hidden: ['ready'] });
    expect(statuses(show(hidden))).toEqual(['В сети', 'В сети', 'Не в сети']);
  });

  it('у мастера кнопка не нажимается', async () => {
    const view = show({}, { canBeReady: false });
    await view.get('.stp-ready').trigger('click');
    expect(view.emitted('ready')).toBeUndefined();
  });

  it('у костра до шести героев сидят полукругом, остальные стоят рядами', () => {
    const seats = (count: number) =>
      show({}, { heroes: Array.from({ length: count }, (_, i) => hero(`h${i}`)) })
        .findAll('.stp-party li')
        .map((it) => it.attributes('style') ?? '');
    expect(seats(1)[0]).toContain('left: 50.0%');
    expect(new Set(seats(6)).size).toBe(6);
    expect(seats(7).join('')).toBe('');
  });
});

describe('звук страницы', () => {
  it('старая страница молчит, негодные громкости исправляются', () => {
    const { sound: _, ...old } = rest();
    expect(parsePage(old)!.sound).toEqual(createSoundPage({ musicVolume: 60 }));
    const sound = { music: 5, musicVolume: 900, ambienceVolume: -3 };
    expect(parsePage({ ...old, sound })!.sound).toEqual(createSoundPage({ musicVolume: 100, ambienceVolume: 0 }));
  });

  /** Поддельный проигрыватель: до щелчка браузер играть не даёт. */
  function createPlayer({ isAllowed = true } = {}) {
    const state = { isAllowed, isVolumeFixed: false, unloaded: 0, tracks: [] as HTMLAudioElement[] };
    class FakeAudio extends EventTarget {
      loop = false;
      #volume = 1;
      get volume() {
        return state.isVolumeFixed ? 1 : this.#volume;
      }
      set volume(value: number) {
        this.#volume = value;
      }
      paused = true;
      constructor(public src: string) {
        super();
        state.tracks.push(this as unknown as HTMLAudioElement);
      }
      async play() {
        if (!state.isAllowed) throw new DOMException('Нужен щелчок', 'NotAllowedError');
        this.paused = false;
      }
      pause() {
        this.paused = true;
      }
      removeAttribute() {
        this.src = '';
      }
      load() {
        state.unloaded += this.src === '' ? 1 : 0;
      }
    }
    vi.stubGlobal('Audio', FakeAudio);
    const table = createApi();
    const sound = createSound(table.api as never);
    cleanups.push(sound.stop);
    return { ...table, state, sound };
  }
  const song = (name: string, musicVolume = 50) =>
    createSoundPage({ music: `https://example.test/${name}.mp3`, musicVolume });

  it('музыка нарастает, не прерывается при обновлении и затихает', async () => {
    const { sound, state } = createPlayer();
    sound.setLevel({ volume: 100 });
    sound.show(song('a'));
    await vi.advanceTimersByTimeAsync(2000);
    const track = state.tracks[0]!;
    expect(track).toMatchObject({ loop: true, paused: false, volume: 0.5 });

    sound.show(song('a', 80));
    await vi.advanceTimersByTimeAsync(2000);
    expect(state.tracks).toHaveLength(1);
    expect(track.volume).toBe(0.8);

    sound.show(song('b'));
    await vi.advanceTimersByTimeAsync(2000);
    expect(track.paused).toBe(true);
    expect(state.tracks[1]).toMatchObject({ paused: false, volume: 0.5 });

    sound.show(null);
    await vi.advanceTimersByTimeAsync(2000);
    expect(state.tracks[1]!.paused).toBe(true);
  });

  it('ждёт щелчка, если браузер запретил звук', async () => {
    const { sound, state } = createPlayer({ isAllowed: false });
    sound.show(song('a'));
    await flushPromises();
    const control = mount(SoundControl, { props: { sound } });
    cleanups.push(() => control.unmount());
    expect(control.text()).toBe('Включить звук');
    await vi.advanceTimersByTimeAsync(3000);

    state.isAllowed = true;
    window.dispatchEvent(new Event('pointerdown'));
    await flushPromises();
    expect(state.tracks[0]!.paused).toBe(false);
    expect(control.text()).toBe('Звук включён');
    // Пока ждали щелчка, громкость не успела вырасти.
    expect(state.tracks[0]!.volume).toBe(0);

    // Тот же щелчок доходит до кнопки и не должен выключить звук.
    await control.get('button').trigger('click');
    expect(control.text()).toBe('Звук включён');
    window.dispatchEvent(new Event('pointerdown'));
    await control.get('button').trigger('click');
    expect(control.text()).toBe('Звук выключен');
  });

  it('палец снимает запрет, только когда его отпустят', async () => {
    const { sound, state } = createPlayer({ isAllowed: false });
    sound.show(song('a'));
    await flushPromises();
    window.dispatchEvent(new Event('pointerdown'));
    await flushPromises();
    state.isAllowed = true;
    window.dispatchEvent(new Event('pointerup'));
    await flushPromises();
    sound.toggle();
    expect(sound.level.value.isMuted).toBe(false);
    expect(sound.isBlocked.value).toBe(false);
    expect(state.tracks[0]!.paused).toBe(false);
  });

  it('на iPhone громкость не меняется, но звук выключается', async () => {
    const { sound, state } = createPlayer();
    state.isVolumeFixed = true;
    sound.show(song('a'));
    await vi.advanceTimersByTimeAsync(2000);
    sound.setLevel({ isMuted: true });
    await vi.advanceTimersByTimeAsync(2000);
    expect(state.tracks[0]!.paused).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('своя громкость запоминается, выключенный звук не играет', async () => {
    const { sound, state } = createPlayer();
    sound.setLevel({ isMuted: true });
    sound.show(song('a'));
    expect(state.tracks).toHaveLength(0);

    sound.setLevel({ isMuted: false });
    await vi.advanceTimersByTimeAsync(2000);
    expect(state.tracks.at(-1)).toMatchObject({ paused: false, volume: 0.3 });

    sound.setLevel({ volume: 25, isMuted: true });
    expect(createPlayer().sound.level.value).toEqual({ volume: 25, isMuted: true });
  });

  it('проба в редакторе звучит поверх страницы и возвращает её звук', async () => {
    const { sound, state } = createPlayer();
    sound.show(song('page'));
    sound.test(song('draft'));
    await vi.advanceTimersByTimeAsync(2000);
    expect(state.tracks.map(({ paused }) => paused)).toEqual([true, false]);
    sound.test(null);
    await vi.advanceTimersByTimeAsync(2000);
    expect(state.tracks.map(({ paused }) => paused)).toEqual([true, true, false]);

    // Выключенный на странице звук пробе не мешает.
    sound.setLevel({ isMuted: true });
    sound.test(song('draft'));
    await vi.advanceTimersByTimeAsync(2000);
    expect(state.tracks.at(-1)!.paused).toBe(false);
  });

  it('музыка и фоновый звук играют вместе, каждый со своей громкостью', async () => {
    const { sound, state } = createPlayer();
    sound.setLevel({ volume: 100 });
    const both = { ...song('a'), ambience: 'https://example.test/fire.mp3', ambienceVolume: 20 };
    sound.show(both);
    await vi.advanceTimersByTimeAsync(2000);
    expect(state.tracks).toMatchObject([
      { paused: false, volume: 0.5 },
      { paused: false, volume: 0.2 },
    ]);
    sound.show({ ...both, music: '' });
    await vi.advanceTimersByTimeAsync(2000);
    expect(state.tracks.map(({ paused }) => paused)).toEqual([true, false]);
  });

  it('повтор после обрыва не включает звук, который участник выключил', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { sound, state } = createPlayer();
    sound.show(song('a'));
    await vi.advanceTimersByTimeAsync(2000);
    sound.setLevel({ isMuted: true });
    state.tracks[0]!.dispatchEvent(new Event('error'));
    await vi.advanceTimersByTimeAsync(20_000);
    expect(state.tracks).toHaveLength(1);
    sound.setLevel({ isMuted: false });
    expect(state.tracks).toHaveLength(2);
  });

  it('о файле, который не открылся, узнаёт мастер, а модуль пробует снова', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { sound, state, notices } = createPlayer();
    sound.show(song('a'));
    state.tracks[0]!.dispatchEvent(new Event('error'));
    expect(notices).toHaveLength(1);
    expect(notices.join()).toContain('Музыка не открывается');
    await vi.advanceTimersByTimeAsync(15_000);
    expect(state.tracks).toHaveLength(2);
    state.tracks[1]!.dispatchEvent(new Event('error'));
    expect(notices).toHaveLength(1);
    sound.show(null);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(state.tracks).toHaveLength(2);
  });

  it('негодный файл просит всё реже, а после возврата связи — сразу', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { sound, state } = createPlayer();
    const fail = () => state.tracks.at(-1)!.dispatchEvent(new Event('error'));
    sound.show(song('a'));
    fail();
    // Ползунок громкости лишних запросов не делает.
    for (let volume = 0; volume <= 100; volume += 5) sound.setLevel({ volume });
    expect(state.tracks).toHaveLength(1);
    // Снятый файл браузер больше не скачивает.
    expect(state.unloaded).toBe(1);
    for (const [delay, count] of [[15_000, 2], [15_000, 2], [15_000, 3], [60_000, 4]] as const) {
      await vi.advanceTimersByTimeAsync(delay);
      expect(state.tracks).toHaveLength(count);
      if (!state.tracks.at(-1)!.paused) fail();
    }
    window.dispatchEvent(new Event('online'));
    expect(state.tracks).toHaveLength(5);
    sound.show(song('b'));
    expect(state.tracks).toHaveLength(6);
  });
});
