// @vitest-environment happy-dom
import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { h } from 'vue';

import type { PageApi, SceneSummary } from '../src/api';
import { createDrafting } from '../src/drafting';
import { createLibrary } from '../src/library';
import { placeBelow, sortForReading } from '../src/layout';
import { applyPreset } from '../src/looks';
import {
  createExtra,
  findProblems,
  listPlaces,
  type Page,
  PARTS,
  PRESETS,
  parseGoals,
  parsePage,
  putPlace,
  startNextSession,
  toPlayerPage,
} from '../src/page';
import { readPageFile } from '../src/pageFile';
import { renderRichText } from '../src/richText';
import { createScreen } from '../src/screen';
import { startPages } from '../src/startPage';
import { templates } from '../src/templates';
import { listForeign, resolveFile } from '../src/world';
import type { SettingValue } from '../src/shared/vttg';
import { createApi } from './fakeApi';

/** Файлы мира: адрес и содержимое. */
const files = new Map<string, string>();

/** Поддельный API и те методы, которые нужны только этому модулю. */
function createTable({ isGM = true, settings = {} as Record<string, SettingValue> } = {}) {
  const table = createApi(settings, { isGM, moduleId: 'wondersalmon-start-page' });
  const stored = new Map<string, unknown>();
  const scenes: SceneSummary[] = [];
  const opened: string[] = [];
  const setPublished = (value: SettingValue) => table.api.settings.set('published', value);
  const api: PageApi = {
    ...table.api,
    settings: { ...table.api.settings },
    scene: {
      ...table.api.scene,
      getAllScenes: () => scenes,
      openScene: (id) => {
        const canOpen = scenes.some((it) => it.id === id && it.visibility === 'navigable');
        if (canOpen) {
          opened.push(`scene:${id}`);
          table.openScene(id);
        }
        return canOpen;
      },
      updateScene: (id, patch) => {
        const index = scenes.findIndex((it) => it.id === id);
        scenes[index] = { ...scenes[index]!, ...patch };
      },
    },
    storage: {
      getAll: async () => Object.fromEntries(stored),
      set: async (key, value) => void stored.set(key, value),
      delete: async (key) => void stored.delete(key),
    },
    assets: {
      upload: async (folder, name, data) => {
        const text = await data.text();
        const dot = name.lastIndexOf('.');
        let relativePath = `${folder}/${name}`;
        for (let suffix = 1; files.has(`/world/${relativePath}`); suffix += 1) {
          relativePath = `${folder}/${name.slice(0, dot)}-${suffix}${name.slice(dot)}`;
        }
        files.set(`/world/${relativePath}`, text);
        return { relativePath };
      },
      resolveUrl: (path) => `/world/${path}`,
    },
    journal: { ...table.api.journal, open: (id) => void opened.push(`note:${id}`) },
  };
  return { ...table, api, stored, scenes, opened, setPublished };
}

type Table = ReturnType<typeof createTable>;

const adventure = () => templates[0]!.create();
/** Кладёт страницу в файл мира и возвращает настройку, которая на него указывает. */
function publishedAs(page: object, revision = 'r1', departure?: object): string {
  const file = `start-pages/test-${files.size}.json`;
  files.set(`/world/${file}`, JSON.stringify(page));
  return JSON.stringify({ revision, file, departure });
}
/** Страница, которую сейчас получит игрок. */
function readPublished(table: Table) {
  const { revision, file: baseFile } = JSON.parse(String(table.api.settings.get('published')));
  const update = JSON.parse(String(table.api.settings.get('publishedUpdate') || 'null'));
  const file = update?.revision === revision && update.baseFile === baseFile ? update.file : baseFile;
  return { revision, file, page: JSON.parse(files.get(`/world/${file}`)!) };
}
const findScreen = () => document.body.querySelector<HTMLElement>('.stp-screen');
const findPanel = () => document.body.querySelector<HTMLElement>('.stp-panel');
/** Нажимает кнопку панели мастера или предпросмотра. */
async function pressPanel(label: string): Promise<void> {
  const buttons = [...findPanel()!.querySelectorAll('button')];
  buttons.find((it) => it.textContent!.trim() === label)!.click();
  await flushPromises();
}
const textOf = (table: Table) => JSON.stringify([...table.stored.values()]);

const cleanups: Array<() => void> = [];

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<T>((finish, fail) => {
    resolve = finish;
    reject = fail;
  });
  return { promise, resolve, reject };
}

function trackScreen(table: Table) {
  const screen = createScreen(table.api);
  cleanups.push(screen.stop);
  return screen;
}

function delayUpload(table: Table) {
  const pending = deferred<void>();
  const { upload } = table.api.assets;
  vi.spyOn(table.api.assets, 'upload').mockImplementationOnce(async (...args) => {
    await pending.promise;
    return upload(...args);
  });
  return () => pending.resolve();
}

async function start(table: Table) {
  cleanups.push(startPages(table.api));
  const screen = mount(table.slots.get('scene:overlay')!);
  cleanups.push(() => screen.unmount());
  // Страница приходит файлом, а не вместе с настройкой.
  await flushPromises();
}

async function openEditor(table: Table) {
  await start(table);
  const toolbar = mount(table.slots.get('toolbar:buttons')!);
  cleanups.push(() => toolbar.unmount());
  await toolbar.get('button').trigger('click');
  const editor = mount(table.modals.get('modal')!.component);
  cleanups.push(() => editor.unmount());
  await flushPromises();
  const press = async (label: string) => {
    await editor.findAll('button').find((it) => it.text() === label)!.trigger('click');
    await flushPromises();
  };
  return { editor, press };
}

beforeEach(() => {
  sessionStorage.clear();
  files.clear();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      const text = files.get(url);
      return text === undefined ? new Response('', { status: 404 }) : new Response(text);
    }),
  );
});
afterEach(() => {
  for (const cleanup of cleanups.splice(0).reverse()) cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('данные страницы', () => {
  it('пропускает незнакомое и чинит негодные поля', () => {
    const page = parsePage({
      preset: 'desk',
      accent: 'red; background: url(x)',
      dim: 900,
      ready: 'Готов',
      hidden: ['goals', 'чужое'],
      extras: [{ kind: 'script' }, null, { kind: 'text', id: 'title', text: 5 }, { kind: 'divider', id: 'a' }],
      layouts: {
        desk: [
          { id: 'goals', x: -50, y: 'x', width: 9000 },
          { id: 'goals', x: 5, y: 5, width: 100 },
          { id: 'нет такого', x: 0, y: 0, width: 100 },
        ],
      },
    })!;

    expect(page).toMatchObject({ accent: '#d4a24e', dim: 100, title: 'Без названия', session: 0 });
    expect(page.hidden).toEqual(['goals']);
    expect(page.extras.map(({ kind }) => kind)).toEqual(['text', 'divider']);
    // Id части страницы блоку не достаётся.
    expect(page.extras[0]!.id).not.toBe('title');
    expect(page.layouts).toEqual({ desk: [{ id: 'goals', x: 0, y: 0, width: 1440 }] });
    expect(parsePage({ title: 'без пресета' })).toBeNull();
  });

  it.each(templates)('заготовка «$name» переживает сохранение без потерь', ({ create }) => {
    const page = create();
    expect(JSON.stringify(parsePage(JSON.parse(JSON.stringify(page))))).toBe(JSON.stringify(page));
  });

  it('страница из файла получает новый id, чужой файл отвергается', () => {
    const page = adventure();
    const imported = readPageFile(JSON.stringify(page))!;
    expect(imported.title).toBe(page.title);
    expect(imported.id).not.toBe(page.id);
    expect(readPageFile('не json')).toBeNull();
  });

  it('предупреждает о том, что не сработает у игроков', () => {
    const button = (action: string, target: string) => ({ ...createExtra('button'), action, target });
    const page = {
      ...adventure(),
      hidden: [],
      extras: [
        createExtra('image'),
        button('note', 'secret'),
        button('note', 'open'),
        button('link', 'javascript:alert(1)'),
        button('link', 'https://ttg.club'),
      ],
    } as Page;
    // Картинка, скрытая запись, негодная ссылка и кнопка журнала без записи.
    const notes = [{ id: 'secret', isHidden: true }, { id: 'open' }];
    expect(findProblems(page, notes)).toHaveLength(4);
    expect(findProblems({ ...page, hidden: ['journal'] }, notes)).toHaveLength(3);
  });

  it('новая встреча убирает рассказ в хронику', () => {
    const page = adventure();
    page.story.text = 'Взяли замок';
    startNextSession(page);
    expect(page).toMatchObject({ session: 2, story: { heading: 'В прошлый раз', text: '' } });
    expect(page.chronicle).toEqual([{ title: 'Встреча 1', text: 'Взяли замок' }]);
    startNextSession(page);
    expect(page.session).toBe(3);
    expect(page.chronicle).toHaveLength(1);
  });

  it('цели: плюс отмечает выполненную, пустые строки не считаются', () => {
    expect(parseGoals('+ Найти ключ\r\n\n  Открыть дверь ')).toEqual([
      { text: 'Найти ключ', isDone: true },
      { text: 'Открыть дверь', isDone: false },
    ]);
  });

  it('скрытое мастером не попадает к игрокам', () => {
    const page = {
      ...adventure(),
      letter: 'секрет письма',
      goals: 'секрет целей',
      scene: 'секрет сцены',
      chronicle: [{ title: 'x', text: 'секрет хроники' }],
      story: { heading: 'секрет', text: 'секрет рассказа' },
      title: 'секрет названия',
      subtitle: 'секрет главы',
      partyTitle: 'секрет отряда',
      wait: 'секрет ожидания',
      ready: 'секрет готовности',
      journal: { label: 'секрет', action: 'note', target: 'секрет' },
      session: 7,
      hidden: [...PARTS],
      layouts: { desk: [{ id: 'title', x: 0, y: 0, width: 100 }] },
    } as Page;
    expect(toPlayerPage(page)).toMatchObject({ session: 0, layouts: {} });
    expect(JSON.stringify(toPlayerPage(page))).not.toContain('секрет');
    expect(page.letter).toBe('секрет письма');
  });

  it('перенесённый блок встаёт сверху, скрытый в расстановке не показывается', () => {
    const page = adventure();
    page.layouts.poster = [
      { id: 'title', x: 0, y: 0, width: 300 },
      { id: 'letter', x: 0, y: 0, width: 300 },
      { id: 'story', x: 0, y: 100, width: 300 },
    ];
    putPlace(page, { id: 'title', x: 10, y: 200, width: 300 });
    const ids = listPlaces(page)!.map(({ id }) => id);
    expect(ids.slice(0, 2)).toEqual(['story', 'title']);
    expect(ids).not.toContain('letter');
    // Блоку без места оно находится само.
    expect(ids).toContain('party');
  });

  it('на телефоне блоки идут сверху вниз, а в ряду слева направо', () => {
    const at = (id: string, x: number, y: number) => ({ id, x, y, width: 100 });
    const places = [at('низ', 0, 400), at('справа', 700, 0), at('слева', 0, 10)];
    expect(sortForReading(places).map(({ id }) => id)).toEqual(['слева', 'справа', 'низ']);
  });

  it('в старой расстановке блоки без координат получают разные места', () => {
    const extras = [createExtra('text'), createExtra('text'), createExtra('text')];
    const page = { ...adventure(), hidden: [...PARTS], extras, layouts: { poster: [] } };
    const places = listPlaces(page)!;
    expect(places.map(({ id }) => id)).toEqual(extras.map(({ id }) => id));
    expect(new Set(places.map(({ y }) => y)).size).toBe(3);
    expect(page.layouts.poster).toEqual([]);
  });

  it.each([
    { center: 600, x: 0, y: 5000 },
    { center: 460, x: 460, y: 4856 },
  ])('у нижней границы ищет свободное место ($x, $y)', ({ center, x, y }) => {
    const next = placeBelow('new', [{ id: 'bottom', x: center, y: 5000, width: 520, height: 300 }]);
    expect(next).toMatchObject({ x, y });
  });

  it('у нижней границы находит свободное место между блоками', () => {
    const blocks = [
      { id: 'left', x: 0, y: 0, width: 150, height: 5200 },
      { id: 'right', x: 900, y: 0, width: 100, height: 5200 },
    ];
    const next = placeBelow('new', blocks);
    expect(next.y).toBe(5000);
    expect(next.x).toBeGreaterThanOrEqual(150);
    expect(next.x + next.width).toBeLessThanOrEqual(900);
  });

  it('у нижней границы выбирает узкий зазор, если блок в нём помещается', () => {
    const blocks = [
      { id: 'top', x: 0, y: 0, width: 1440, height: 2490 },
      { id: 'bottom', x: 0, y: 2580, width: 1440, height: 3000 },
    ];
    const next = placeBelow('new', blocks, 60);
    expect(next.y).toBeGreaterThanOrEqual(2490);
    expect(next.y + 60).toBeLessThanOrEqual(2580);
  });

  it('в старую страницу со своей расстановкой кнопка готовности не лезет', () => {
    const { ready: _, ...old } = adventure();
    const layouts = { poster: [{ id: 'title', x: 0, y: 0, width: 300 }] };
    expect(parsePage({ ...old, layouts })!.hidden).toContain('ready');
    expect(parsePage(old)!.hidden).not.toContain('ready');
  });

  it('новый вид меняет фон и цвет, только если мастер их не трогал', () => {
    const page = adventure();
    applyPreset(page, 'column');
    expect(page).toMatchObject({ preset: 'column', background: 'stars', accent: '#7fc4c9' });
    page.background = 'start-pages/a.webp';
    applyPreset(page, 'desk');
    expect(page).toMatchObject({ background: 'start-pages/a.webp', accent: '#d4a24e' });
  });
});

describe('разметка текста', () => {
  const render = (source: string) => mount({ render: () => h('div', renderRichText(source)) });

  it('рисует абзацы, списки, подзаголовки и выделение', () => {
    const { element } = render('## Письмо\nПервая\nвторая **важная**\n\n- раз\n- *два*\n\n> цитата');
    expect(element.innerHTML).toBe(
      '<h3>Письмо</h3><p>Первая<br>вторая <strong>важная</strong></p>' +
        '<ul><li>раз</li><li><em>два</em></li></ul><blockquote>цитата</blockquote>',
    );
  });

  it('не вставляет HTML и ссылки с кодом', () => {
    const wrapper = render('<img src=x onerror=alert(1)> [тут](javascript:alert(1))');
    expect(wrapper.find('img').exists()).toBe(false);
    expect(wrapper.find('a').exists()).toBe(false);
  });
});

it('картинка: файл мира, адрес сайта и чужая схема', () => {
  const { api } = createTable();
  expect(resolveFile(api, 'maps/a.webp')).toBe('/world/maps/a.webp');
  expect(resolveFile(api, 'https://ttg.club/a.png')).toBe('https://ttg.club/a.png');
  expect(resolveFile(api, 'data:text/html,x')).toBe('');
  expect(resolveFile(api, '/world/a.png')).toBe('/world/a.png');
  expect(resolveFile(api, '//example.com/a.png')).toBe('');
  expect(resolveFile(api, '/\\example.com/a.png')).toBe('');
  api.assets.resolveUrl = () => null;
  expect(resolveFile(api, 'maps/a.webp')).toBe('/maps/a.webp');
  expect(resolveFile(api, '\\example.com/a.png')).toBe('');
  expect(resolveFile(api, 'hills')).toContain('hills.webp');
});

describe('страница у игрока', () => {
  it('появляется сама, закрыть её и уйти с неё игрок не может', async () => {
    const settings = { published: publishedAs(adventure()) };
    const table = createTable({ isGM: false, settings });
    await start(table);
    expect(findScreen()?.textContent).toContain('Название кампании');
    expect(findPanel()).toBeNull();
    expect(table.slots.has('toolbar:buttons')).toBe(false);
  });

  it('обновляется, убирается и появляется снова', async () => {
    const table = createTable({ isGM: false, settings: { published: publishedAs(adventure()) } });
    await start(table);
    await table.setPublished(publishedAs({ ...adventure(), title: 'Барония' }));
    await flushPromises();
    expect(findScreen()!.textContent).toContain('Барония');
    await table.setPublished('');
    await flushPromises();
    expect(findScreen()).toBeNull();
    await table.setPublished(publishedAs(adventure(), 'r2'));
    await flushPromises();
    expect(findScreen()).not.toBeNull();
  });

  describe('перевод на карту', () => {
    const departure = { id: 'd1', sceneId: 'tavern' };
    /** Та же страница, но мастер уже увёл с неё игроков. */
    const withDeparture = (value: string, next: object | null) =>
      JSON.stringify({ ...JSON.parse(value), departure: next });

    async function createGuest() {
      vi.useFakeTimers();
      const published = publishedAs(adventure());
      const table = createTable({ isGM: false, settings: { published } });
      table.openScene(null);
      await start(table);
      return { table, published };
    }

    it('игрок ждёт сцену, переходит на неё, и страница уходит', async () => {
      const { table, published } = await createGuest();
      await table.setPublished(withDeparture(published, departure));
      await vi.advanceTimersByTimeAsync(1000);
      // Сервер ещё не прислал сцену: пустой стол игроку не показываем.
      expect(findScreen()).not.toBeNull();

      table.scenes.push({ id: 'tavern', visibility: 'navigable' });
      await vi.advanceTimersByTimeAsync(300);
      expect(table.opened).toEqual(['scene:tavern']);
      expect(findScreen()).toBeNull();

      // Мастер вернул страницу и перевёл ещё раз.
      await table.setPublished(withDeparture(published, null));
      await vi.advanceTimersByTimeAsync(0);
      expect(findScreen()).not.toBeNull();
      await table.setPublished(withDeparture(published, { ...departure, id: 'd2' }));
      await vi.advanceTimersByTimeAsync(0);
      expect(table.opened).toHaveLength(2);
    });

    it('сцена не открылась: страница уходит, игрок знает, что делать', async () => {
      const { table, published } = await createGuest();
      await table.setPublished(withDeparture(published, departure));
      await vi.advanceTimersByTimeAsync(21_000);
      expect(findScreen()).toBeNull();
      expect(table.notices.join()).toContain('Сцена не открылась');
    });

    it('после неудачного перевода помогает перезагрузка', async () => {
      const { table, published } = await createGuest();
      const settings = { published: withDeparture(published, departure) };
      await table.setPublished(settings.published);
      await vi.advanceTimersByTimeAsync(21_000);
      cleanups.splice(0).reverse().forEach((cleanup) => cleanup());

      const again = createTable({ isGM: false, settings });
      again.openScene(null);
      again.scenes.push({ id: 'tavern', visibility: 'navigable' });
      await start(again);
      await vi.advanceTimersByTimeAsync(4000);
      expect(again.opened).toEqual(['scene:tavern']);
    });

    it('вкладка, которая проспала весь срок, всё равно переходит', async () => {
      const { table, published } = await createGuest();
      await table.setPublished(withDeparture(published, departure));
      table.scenes.push({ id: 'tavern', visibility: 'navigable' });
      vi.setSystemTime(Date.now() + 60_000);
      await vi.advanceTimersByTimeAsync(300);
      expect(table.opened).toEqual(['scene:tavern']);
    });

    it('правка, которая не загрузилась, не оставляет страницу поверх карты', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const { table, published } = await createGuest();
      table.scenes.push({ id: 'tavern', visibility: 'navigable' });
      const next = JSON.stringify({ ...JSON.parse(published), file: 'start-pages/no.json', departure });
      await table.setPublished(next);
      await vi.advanceTimersByTimeAsync(1000);
      expect(table.opened).toEqual(['scene:tavern']);
      expect(findScreen()).toBeNull();
    });

    it('объявление, пропущенное без связи, игрок узнаёт, когда она вернулась', async () => {
      const { table, published } = await createGuest();
      table.scenes.push({ id: 'tavern', visibility: 'navigable' });
      const { get } = table.api.settings;
      table.api.settings.get = (key) =>
        key === 'published' ? withDeparture(published, departure) : get(key);
      window.dispatchEvent(new Event('online'));
      await vi.advanceTimersByTimeAsync(0);
      expect(table.opened).toEqual(['scene:tavern']);
    });

    it('возврат страницы отменяет незаконченный переход', async () => {
      const { table, published } = await createGuest();
      await table.setPublished(withDeparture(published, departure));
      await vi.advanceTimersByTimeAsync(500);
      await table.setPublished(withDeparture(published, null));
      table.scenes.push({ id: 'tavern', visibility: 'navigable' });
      await vi.advanceTimersByTimeAsync(30_000);
      expect(table.opened).toEqual([]);
      expect(table.notices).toEqual([]);
      expect(findScreen()).not.toBeNull();
    });

    it('правка страницы после перевода игрока с карты не уводит', async () => {
      const { table, published } = await createGuest();
      table.scenes.push({ id: 'tavern', visibility: 'navigable' });
      await table.setPublished(withDeparture(published, departure));
      await vi.advanceTimersByTimeAsync(0);
      await table.setPublished(publishedAs(adventure(), 'r1', departure));
      await vi.advanceTimersByTimeAsync(5000);
      expect(findScreen()).toBeNull();
      expect(table.opened).toHaveLength(1);
    });

    it.each([
      ['без сцены попадает к остальным', null, ['scene:tavern']],
      ['со своей сценой остаётся на ней', 'forest', []],
    ])('опоздавший %s', async (_name, sceneId, opened) => {
      vi.useFakeTimers();
      const settings = { published: publishedAs(adventure(), 'r1', departure) };
      const table = createTable({ isGM: false, settings });
      table.openScene(sceneId);
      table.scenes.push({ id: 'tavern', visibility: 'navigable' });
      await start(table);
      expect(findScreen()).toBeNull();
      await vi.advanceTimersByTimeAsync(4000);
      expect(table.opened).toEqual(opened);
      expect(findScreen()).toBeNull();
    });

    it('перезагрузка не переводит второй раз', async () => {
      const { table, published } = await createGuest();
      table.scenes.push({ id: 'tavern', visibility: 'navigable' });
      const settings = { published: withDeparture(published, departure) };
      await table.setPublished(settings.published);
      await vi.advanceTimersByTimeAsync(0);
      cleanups.splice(0).reverse().forEach((cleanup) => cleanup());

      const again = createTable({ isGM: false, settings });
      again.openScene(null);
      again.scenes.push({ id: 'tavern', visibility: 'navigable' });
      await start(again);
      await vi.advanceTimersByTimeAsync(4000);
      expect(again.opened).toEqual([]);
    });
  });

  it('после обрыва связи загружает страницу ещё раз', async () => {
    vi.useFakeTimers();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const published = publishedAs(adventure());
    vi.mocked(fetch).mockRejectedValueOnce(new Error('Нет связи'));
    await start(createTable({ isGM: false, settings: { published } }));
    expect(findScreen()?.querySelector('[role="status"]')?.textContent).toBe('Страница загружается');
    await vi.advanceTimersByTimeAsync(1000);
    expect(findScreen()?.textContent).toContain('Название кампании');
  });

  it('страница, которая загрузилась позже новой, её не заменяет', async () => {
    const table = createTable({ isGM: false });
    await start(table);
    const slow = publishedAs({ ...adventure(), title: 'Старая' }, 'old');
    let respond = () => {};
    vi.mocked(fetch).mockReturnValueOnce(
      new Promise((resolve) => (respond = () => resolve(Response.json(adventure())))),
    );
    void table.setPublished(slow);
    await table.setPublished(publishedAs({ ...adventure(), title: 'Другая' }, 'new'));
    await flushPromises();
    const before = findScreen()!.outerHTML;
    respond();
    await flushPromises();
    expect(findScreen()!.outerHTML).toBe(before);
  });

  describe('файл страницы не загружается', () => {
    beforeEach(() => {
      vi.useFakeTimers();
      vi.spyOn(console, 'error').mockImplementation(() => {});
    });

    it('неудачное обновление не убирает открытую страницу и догоняет, когда вернулась сеть', async () => {
      const table = createTable({
        isGM: false,
        settings: { published: publishedAs(adventure(), 'r1') },
      });
      await start(table);
      const before = findScreen()!.outerHTML;
      const next = publishedAs({ ...adventure(), title: 'Другая' }, 'r1');
      const { file } = JSON.parse(next);
      const text = files.get(`/world/${file}`)!;
      files.delete(`/world/${file}`);

      await table.setPublished(next);
      await vi.advanceTimersByTimeAsync(10_000);
      expect(findScreen()!.outerHTML).toBe(before);
      expect(table.notices).toEqual([]);

      files.set(`/world/${file}`, text);
      window.dispatchEvent(new Event('online'));
      await vi.advanceTimersByTimeAsync(0);
      expect(findScreen()!.outerHTML).not.toBe(before);
    });

    it('страница появляется, даже если сервер долго не отвечал', async () => {
      const published = publishedAs(adventure());
      const path = `/world/${JSON.parse(published).file}`;
      const text = files.get(path)!;
      files.delete(path);
      await start(createTable({ isGM: false, settings: { published } }));
      await vi.advanceTimersByTimeAsync(40_000);
      expect(findScreen()?.textContent).toContain('Страница загружается');
      files.set(path, text);
      await vi.advanceTimersByTimeAsync(60_000);
      expect(findScreen()?.textContent).toContain('Название кампании');
    });

    it('мастер не видит ошибку, если повтор уже загрузил страницу', async () => {
      const table = createTable({ settings: { published: publishedAs(adventure()) } });
      const respond = vi.mocked(fetch).getMockImplementation()!;
      vi.mocked(fetch).mockRejectedValue(new Error('Нет связи'));
      vi.mocked(fetch)
        .mockRejectedValueOnce(new Error('Нет связи'))
        .mockImplementationOnce(respond);
      const screen = createScreen(table.api);
      cleanups.push(screen.stop);
      window.dispatchEvent(new Event('online'));
      await vi.advanceTimersByTimeAsync(10_000);
      expect(screen.published.value).not.toBeNull();
      expect(table.notices).toEqual([]);
    });

    it('новая страница, которая не загрузилась, прежнюю не оставляет', async () => {
      const table = createTable({
        isGM: false,
        settings: { published: publishedAs(adventure(), 'r1') },
      });
      await start(table);
      expect(findScreen()?.querySelector('.stp-ready')).not.toBeNull();
      await table.setPublished(JSON.stringify({ revision: 'r2', file: 'start-pages/no.json' }));
      await flushPromises();
      expect(findScreen()?.textContent).toContain('Страница загружается');
      expect(findScreen()?.querySelector('button')).toBeNull();
      await vi.advanceTimersByTimeAsync(10_000);
      expect(findScreen()?.textContent).toContain('Страница загружается');
      expect(findScreen()?.textContent).not.toContain('Название кампании');
    });

    it.each(['нет файла', '{битый', 'null'])('мастер видит сбой и может убрать: %s', async (text) => {
      const published = publishedAs(adventure());
      const path = `/world/${JSON.parse(published).file}`;
      if (text === 'нет файла') files.delete(path);
      else files.set(path, text);
      const table = createTable({ settings: { published } });
      const { press } = await openEditor(table);
      await vi.advanceTimersByTimeAsync(10_000);
      expect(table.notices.join()).toContain('Показанная страница не загрузилась');
      await press('Убрать');
      expect(table.api.settings.get('published')).toBe('');
    });
  });

  it('битая настройка ничего не показывает', async () => {
    await start(createTable({ isGM: false, settings: { published: '{"revision":1' } }));
    expect(findScreen()).toBeNull();
  });

  it('кнопки открывают запись журнала, а недоступное объясняют', async () => {
    const button = (label: string, target: string) => ({ ...createExtra('button'), label, target });
    const page = {
      ...adventure(),
      hidden: ['ready'],
      extras: [button('Запись', 'note-1'), button('Тайна', 'note-2'), button('Пустая', '')],
    };
    const table = createTable({ isGM: false, settings: { published: publishedAs(page) } });
    table.notes.push({ id: 'note-1', title: 'Письмо' });
    await start(table);

    const buttons = [...findScreen()!.querySelectorAll<HTMLButtonElement>('.stp-button')];
    expect(buttons.map((it) => it.textContent!.trim())).toEqual(['Запись', 'Тайна']);
    buttons.forEach((it) => it.click());
    expect(table.opened).toEqual(['note:note-1']);
    expect(table.notices).toHaveLength(1);
  });

  it.each(['', '   '])('кнопки с пустой подписью видны в предпросмотре и у игрока (%j)', async (label) => {
    const page = {
      ...adventure(),
      extras: [
        { id: 'link', kind: 'button', label, action: 'link', target: 'https://example.com/' },
        { id: 'note', kind: 'button', label, action: 'note', target: 'note-1' },
      ],
    } satisfies Page;
    const table = createTable({ isGM: false, settings: { published: publishedAs(page) } });
    await start(table);
    expect(findProblems(page, [{ id: 'note-1' }])).toEqual(['Кнопка: нет подписи', 'Кнопка: нет подписи']);
    const labels = () => [...findScreen()!.querySelectorAll('[data-part="link"] a, [data-part="note"] button')]
      .map((button) => button.textContent!.trim());
    expect(labels()).toEqual(['Кнопка', 'Кнопка']);

    const master = createTable();
    master.stored.set(`page-${page.id}`, page);
    await table.setPublished('');
    await flushPromises();
    const { press } = await openEditor(master);
    await press('На весь экран');
    expect(labels()).toEqual(['Кнопка', 'Кнопка']);
  });

  it('письмо и хроника открываются листом и закрываются', async () => {
    const page = {
      ...adventure(),
      letter: 'Приезжайте скорее',
      hidden: [],
      chronicle: [{ title: 'Встреча 1', text: 'Взяли замок' }],
    };
    await start(createTable({ isGM: false, settings: { published: publishedAs(page) } }));
    const find = (selector: string) => findScreen()!.querySelector<HTMLElement>(selector);

    find('.stp-envelope')!.click();
    await flushPromises();
    expect(find('.stp-sheet')!.textContent).toContain('Приезжайте скорее');
    find('.stp-sheet__close')!.click();
    await flushPromises();
    expect(find('.stp-sheet')).toBeNull();

    find('[data-part="chronicle"] button, button[data-part="chronicle"]')!.click();
    await flushPromises();
    expect(find('.stp-sheet')!.textContent).toContain('Взяли замок');
  });

  it.each(PRESETS)('пресет %s показывает все видимые части', async (preset) => {
    const page = {
      ...adventure(),
      preset,
      hidden: ['journal'],
      chronicle: [{ title: 'Встреча 1', text: 'Взяли замок' }],
      extras: [{ ...createExtra('text'), id: 'own', text: 'Свой текст' }],
    };
    const settings = { published: publishedAs(page) };
    await start(createTable({ isGM: false, settings }));
    const parts = [...findScreen()!.querySelectorAll<HTMLElement>('[data-part]')];
    expect(parts.map(({ dataset }) => dataset.part).sort()).toEqual(
      ['title', 'story', 'goals', 'letter', 'party', 'ready', 'chronicle', 'wait', 'own'].sort(),
    );
  });

  it('в героях только персонажи игроков', async () => {
    const table = createTable({ isGM: false, settings: { published: publishedAs(adventure()) } });
    table.entities.push(
      { id: 'a', name: 'Астра', ownerIds: ['p1'], avatar: 'heroes/a.webp' },
      { id: 'b', name: 'Трактирщик', ownerIds: [] },
    );
    await start(table);
    const party = findScreen()!.querySelector('.stp-party')!;
    expect(party.textContent).toContain('Астра');
    expect(party.textContent).not.toContain('Трактирщик');
    expect(party.querySelector('img')!.getAttribute('src')).toBe('/world/heroes/a.webp');
  });
});

describe('панель мастера', () => {
  async function createMaster(scene: SceneSummary = { id: 'cave', visibility: 'hidden' }) {
    const page = adventure();
    const table = createTable({ settings: { published: publishedAs(page) } });
    table.scenes.push({ id: 'arena', visibility: 'navigable' }, scene);
    table.stored.set(`page-${page.id}`, { ...page, scene: scene.id });
    await start(table);
    return table;
  }
  const readMove = (table: Table) => JSON.parse(String(table.api.settings.get('publishedDeparture')));

  it('открывает сцену игрокам, переводит всех и возвращает на страницу', async () => {
    const table = await createMaster();
    const before = table.api.settings.get('published');
    expect(findScreen()).not.toBeNull();
    // Сцену выбрали в редакторе.
    expect(findPanel()!.querySelector('select')!.value).toBe('cave');

    await pressPanel('Перевести всех на карту');
    expect(table.scenes[1]!.visibility).toBe('navigable');
    expect(readMove(table).departure.sceneId).toBe('cave');
    expect(table.opened).toEqual(['scene:cave']);
    expect(findScreen()).toBeNull();

    await pressPanel('Вернуть страницу игрокам');
    expect(readMove(table).departure).toBeNull();
    expect(table.api.settings.get('published')).toBe(before);
    expect(findScreen()).not.toBeNull();
  });

  it('сбой перевода оставляет всех на странице и сцену закрытой', async () => {
    const table = await createMaster();
    table.api.settings.set = async () => {
      throw new Error('Нет связи');
    };
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await pressPanel('Перевести всех на карту');
    expect(table.notices).toEqual(['Игроки остались на странице: Нет связи']);
    expect(table.scenes[1]!.visibility).toBe('hidden');
    expect(table.opened).toEqual([]);
    expect(findScreen()).not.toBeNull();
  });

  it('у новой страницы предлагает её сцену, а не выбранную для прежней', async () => {
    const table = await createMaster();
    const select = findPanel()!.querySelector('select')!;
    select.value = 'arena';
    select.dispatchEvent(new Event('change'));
    await flushPromises();
    expect(select.value).toBe('arena');
    const [page] = [...table.stored.values()];
    await table.setPublished(publishedAs(page as Page, 'r2'));
    await flushPromises();
    expect(findPanel()!.querySelector('select')!.value).toBe('cave');
  });

  it('пока правка загружается, не предлагает сцену со старой страницы', async () => {
    const table = await createMaster();
    const load = deferred<Response>();
    vi.mocked(fetch).mockReturnValueOnce(load.promise);
    table.openScene('arena');
    const page = { ...adventure(), title: 'Другая' };
    await table.setPublished(publishedAs(page));
    await flushPromises();
    expect(findPanel()!.querySelector('select')!.value).toBe('arena');
    load.resolve(Response.json(page));
    await flushPromises();
  });

  it('сворачивает страницу только у себя и прячет панель после перевода', async () => {
    const table = await createMaster();
    const before = table.api.settings.get('published');
    await pressPanel('Свернуть у себя');
    expect(findScreen()).toBeNull();
    expect(table.api.settings.get('published')).toBe(before);
    await pressPanel('Развернуть у себя');
    expect(findScreen()).not.toBeNull();

    await pressPanel('Перевести всех на карту');
    await pressPanel('Скрыть панель');
    expect(findPanel()).toBeNull();
  });
});

describe('действия двух мастеров и выключение модуля', () => {
  it.each([
    ['перевод', false],
    ['возврат', true],
  ] as const)('%s сохраняет объявление, пока его файл ещё грузится', async (_action, isBack) => {
    vi.useFakeTimers();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const first = publishedAs({ ...adventure(), title: 'Первая' });
    const table = createTable({ settings: { published: first } });
    table.scenes.push({ id: 'cave', visibility: 'hidden' });
    const screen = trackScreen(table);
    await flushPromises();

    const page = { ...adventure(), title: 'Другая' };
    const next = publishedAs(page, 'r1', isBack ? { id: 'd1', sceneId: 'cave' } : undefined);
    const { file } = JSON.parse(next);
    const path = `/world/${file}`;
    const load = deferred<Response>();
    vi.mocked(fetch).mockReturnValueOnce(load.promise);
    if (isBack) files.delete(path);
    await table.setPublished(next);
    await (isBack ? screen.bringBack() : screen.start('cave'));

    expect(screen.announced.value).toMatchObject({
      file,
      departure: isBack ? null : { sceneId: 'cave' },
    });
    expect(screen.published.value?.file).toBe(JSON.parse(first).file);
    load.resolve(isBack ? new Response('', { status: 404 }) : Response.json(page));
    if (isBack) {
      await vi.advanceTimersByTimeAsync(7000);
      expect(screen.published.value?.file).toBe(JSON.parse(first).file);
      files.set(path, JSON.stringify(page));
      await vi.advanceTimersByTimeAsync(15_000);
    }
    await flushPromises();
    expect(screen.published.value).toMatchObject({ file, page: { title: 'Другая' } });
  });

  it.each(['другой показ', 'снятие показа'])('обновление не отменяет %s', async (change) => {
    const page = adventure();
    const table = createTable({ settings: { published: publishedAs(page) } });
    const screen = trackScreen(table);
    const write = vi.spyOn(table.api.settings, 'set');
    await flushPromises();
    const release = delayUpload(table);
    const save = screen.update({ ...page, title: 'Правка' });
    await flushPromises();
    const next = change === 'другой показ' ? publishedAs(adventure(), 'r2') : '';
    await table.setPublished(next);
    release();
    await save;
    expect(write).not.toHaveBeenCalled();
    expect(table.api.settings.get('published')).toBe(next);
    expect(table.notices).toContain(
      next ? 'Другой мастер показал другую страницу' : 'Страницу уже убрали',
    );
  });

  it.each(['другой показ', 'снятие показа'])('запоздавшая запись обновления не отменяет %s', async (change) => {
    const page = { ...adventure(), title: 'Первая' };
    const world = createTable({ settings: { published: publishedAs(page) } });
    const first = trackScreen(world);
    const second = createTable();
    second.api.settings = { ...world.api.settings };
    const other = trackScreen(second);
    const guest = createTable({ isGM: false });
    guest.api.settings = { ...world.api.settings };
    const player = trackScreen(guest);
    const commit = deferred<void>();
    const set = world.api.settings.set;
    const write = vi.spyOn(world.api.settings, 'set').mockImplementationOnce(async (...args) => {
      await commit.promise;
      return set(...args);
    });

    const saving = first.update({ ...page, title: 'Запоздавшая правка' });
    await flushPromises();
    expect(write).toHaveBeenCalledWith('publishedUpdate', expect.any(String));
    if (change === 'другой показ') await other.publish({ ...adventure(), title: 'Другая' });
    else await other.unpublish();
    await flushPromises();
    const current = world.api.settings.get('published');
    const expectedTitle = change === 'другой показ' ? 'Другая' : undefined;
    expect(player.published.value?.page.title).toBe(expectedTitle);

    commit.resolve();
    await saving;
    const reloaded = trackScreen(guest);
    await flushPromises();
    expect(world.api.settings.get('published')).toBe(current);
    expect(first.published.value?.page.title).toBe(expectedTitle);
    expect(player.published.value?.page.title).toBe(expectedTitle);
    expect(reloaded.published.value?.page.title).toBe(expectedTitle);
  });

  it('запоздавшая правка прежнего показа не стирает правку нового', async () => {
    const world = createTable();
    const first = trackScreen(world);
    const page = { ...adventure(), title: 'Первая' };
    await first.publish(page);
    const oldRevision = readPublished(world).revision;

    const second = createTable();
    second.api.settings = { ...world.api.settings };
    const other = trackScreen(second);
    const guest = createTable({ isGM: false });
    guest.api.settings = { ...world.api.settings };
    const player = trackScreen(guest);
    const pending = deferred<void>();
    const set = world.api.settings.set;
    const write = vi.spyOn(world.api.settings, 'set').mockImplementationOnce(async (...args) => {
      await pending.promise;
      return set(...args);
    });
    const saving = first.update({ ...page, title: 'Старая правка' });
    await flushPromises();
    expect(write).toHaveBeenCalledWith('publishedUpdate', expect.any(String));

    const next = { ...adventure(), title: 'Вторая' };
    await other.publish(next);
    const baseFile = readPublished(second).file;
    await other.update({ ...next, title: 'Первая правка второй страницы' });
    await other.update({ ...next, title: 'Вторая правка второй страницы' });
    await other.update({ ...next, title: 'Правка второй страницы' });
    await flushPromises();
    expect(player.published.value?.page.title).toBe('Правка второй страницы');
    pending.resolve();
    await saving;
    await flushPromises();
    // Запоздавшая запись легла поверх новой, и вкладка мастера вернула новую.
    expect(write.mock.calls.some(([, value]) => String(value).includes(oldRevision))).toBe(true);
    expect(JSON.parse(String(world.api.settings.get('publishedUpdate')))).toMatchObject({
      revision: readPublished(second).revision,
      number: 3,
    });

    first.stop();
    other.stop();
    player.stop();
    vi.mocked(fetch).mockClear();
    const reloaded = trackScreen(guest);
    await flushPromises();
    expect(reloaded.published.value?.page.title).toBe('Правка второй страницы');
    expect(fetch).not.toHaveBeenCalledWith(`/world/${baseFile}`, expect.anything());
  });

  it('из двух одновременных правок все вкладки выбирают одну, а второй мастер узнаёт об этом', async () => {
    const world = createTable();
    const page = adventure();
    const first = trackScreen(world);
    await first.publish(page);
    const second = createTable();
    second.api.settings = { ...world.api.settings };
    const other = trackScreen(second);
    const pending = deferred<void>();
    const set = world.api.settings.set;
    vi.spyOn(world.api.settings, 'set').mockImplementationOnce(async (...args) => {
      await pending.promise;
      return set(...args);
    });
    const saving = first.update({ ...page, title: 'Запоздавшая' });
    await flushPromises();
    await other.update({ ...page, title: 'Вторая запись' });
    await other.update({ ...page, title: 'Третья запись' });

    pending.resolve();
    await saving;
    await flushPromises();
    expect(JSON.parse(String(world.api.settings.get('publishedUpdate'))).number).toBe(2);
    expect(world.notices.join()).toContain('Другой мастер обновил страницу одновременно с вами');
    const guest = createTable({ isGM: false });
    guest.api.settings = { ...world.api.settings };
    const player = trackScreen(guest);
    await flushPromises();
    for (const screen of [first, other, player]) {
      expect(screen.published.value?.page.title).toBe('Третья запись');
    }
  });

  it('правка не видна до подтверждения настройки и после её отказа', async () => {
    const world = createTable();
    const gm = trackScreen(world);
    const page = { ...adventure(), title: 'Исходная страница' };
    await gm.publish(page);
    const pending = deferred<void>();
    vi.spyOn(world.api.settings, 'set').mockReturnValueOnce(pending.promise);
    const saving = gm.update({ ...page, title: 'Отклонённая правка' });
    const failed = expect(saving).rejects.toThrow('Настройку отклонили');
    await flushPromises();
    const guest = createTable({ isGM: false });
    guest.api.settings = { ...world.api.settings };
    const player = trackScreen(guest);
    await flushPromises();
    expect(player.shown.value?.page.title).toBe(page.title);
    pending.reject(new Error('Настройку отклонили'));
    await failed;
    const reloaded = trackScreen(guest);
    await flushPromises();
    expect(gm.shown.value?.page.title).toBe(page.title);
    expect(reloaded.shown.value?.page.title).toBe(page.title);
  });

  it('правка с долгой загрузкой встаёт после той, что записали раньше', async () => {
    const world = createTable();
    const first = trackScreen(world);
    const page = adventure();
    await first.publish(page);
    const second = createTable();
    second.api.settings = { ...world.api.settings };
    const other = trackScreen(second);
    const release = delayUpload(world);
    const late = first.update({ ...page, title: 'Медленная правка' });
    await flushPromises();
    await other.update({ ...page, title: 'Первая записанная правка' });
    release();
    await late;
    expect(readPublished(world).page.title).toBe('Медленная правка');
    await flushPromises();
    expect(other.shown.value?.page.title).toBe('Медленная правка');
  });

  it('файл, который подложил игрок, не меняет ни страницу, ни перевод', async () => {
    const world = createTable();
    const gm = trackScreen(world);
    const page = { ...adventure(), title: 'Страница мастера' };
    await gm.publish(page);
    await gm.update({ ...page, title: 'Правка мастера' });
    const { file } = readPublished(world);
    const base = JSON.parse(String(world.api.settings.get('published'))).file as string;
    for (const path of [file, base]) {
      for (let number = 1; number <= 3; number += 1) {
        const name = `/world/${path.slice(0, -5)}`;
        files.set(`${name}-edit-${number}.json`, JSON.stringify({ ...page, title: 'Подделка' }));
        files.set(`${name}-move-${number}.json`, JSON.stringify({ departure: { id: 'x', sceneId: 'cave' } }));
      }
    }
    gm.stop();
    vi.mocked(fetch).mockClear();
    for (const isGM of [true, false]) {
      const table = createTable({ isGM });
      table.api.settings = { ...world.api.settings };
      const screen = trackScreen(table);
      await flushPromises();
      expect(screen.shown.value?.page.title).toBe('Правка мастера');
      expect(screen.announced.value?.departure).toBeNull();
    }
    // Модуль открывает только файл, названный в настройке мира.
    expect(new Set(vi.mocked(fetch).mock.calls.map(([url]) => url))).toEqual(new Set([`/world/${file}`]));
  });

  it('игрок настройку не чинит, даже если видел запись новее', async () => {
    const published = publishedAs(adventure());
    const { revision, file: baseFile } = JSON.parse(published);
    const table = createTable({ isGM: false, settings: { published } });
    const player = trackScreen(table);
    const record = (number: number, title: string) => {
      const { file } = JSON.parse(publishedAs({ ...adventure(), title }));
      return JSON.stringify({ revision, baseFile, number, id: 'a', file });
    };
    await table.api.settings.set('publishedUpdate', record(2, 'Новая'));
    const stale = record(1, 'Старая');
    const write = vi.spyOn(table.api.settings, 'set');
    await table.api.settings.set('publishedUpdate', stale);
    await flushPromises();
    expect(write).toHaveBeenCalledOnce();
    expect(player.published.value?.page.title).toBe('Новая');
  });

  it('старую запись, которая затёрла новую, чинит вкладка другого мастера', async () => {
    const world = createTable();
    const gm = trackScreen(world);
    const page = adventure();
    await gm.publish(page);
    await gm.update({ ...page, title: 'Первая' });
    const stale = String(world.api.settings.get('publishedUpdate'));
    await gm.update({ ...page, title: 'Вторая' });
    const latest = world.api.settings.get('publishedUpdate');
    await world.api.settings.set('publishedUpdate', stale);
    await flushPromises();
    expect(world.api.settings.get('publishedUpdate')).toBe(latest);
    expect(gm.published.value?.page.title).toBe('Вторая');
  });

  it('вкладка, пропустившая новый показ, не спорит с другим мастером без конца', async () => {
    const world = createTable();
    const second = createTable();
    let isDeaf = false;
    // Первая вкладка перестаёт узнавать о новом показе, а о правках узнаёт.
    second.api.settings = { ...world.api.settings };
    const { onChange } = world.api.settings;
    world.api.settings.onChange = (key, handler) =>
      onChange(key, (value) => void (isDeaf && key === 'published' ? undefined : handler(value)));
    const first = trackScreen(world);
    const other = trackScreen(second);
    await first.publish(adventure());
    await first.update({ ...adventure(), title: 'Старая правка' });
    isDeaf = true;
    await other.publish(adventure());
    world.calls.length = 0;
    await other.update({ ...adventure(), title: 'Новая правка' });
    for (let i = 0; i < 20; i += 1) await flushPromises();
    const writes = world.calls.filter(([name, key]) => name === 'settings.set' && key === 'publishedUpdate');
    expect(writes.length).toBeGreaterThan(1);
    expect(writes.length).toBeLessThanOrEqual(5);
    expect(readPublished(world).page.title).toBe('Новая правка');
  });

  it.each([true, false])('модуль выключили во время записи перевода, запись удалась: %s', async (isSaved) => {
    const world = createTable();
    world.scenes.push({ id: 'cave', visibility: 'hidden' });
    const screen = trackScreen(world);
    await screen.publish(adventure());
    const pending = deferred<void>();
    const { set } = world.api.settings;
    vi.spyOn(world.api.settings, 'set').mockImplementationOnce(async (...args) => {
      await pending.promise;
      return set(...args);
    });
    const going = screen.start('cave').catch(() => {});
    await flushPromises();
    screen.stop();
    if (isSaved) pending.resolve();
    else pending.reject(new Error('Нет связи'));
    await going;
    // Игроков уже перевели: спрятанная сцена у них не откроется.
    expect(world.scenes[0]?.visibility).toBe(isSaved ? 'navigable' : 'hidden');
    expect(world.opened).toEqual([]);
  });

  it.each(['другой показ', 'снятие показа'])('запоздавший перевод не отменяет %s', async (change) => {
    const world = createTable();
    world.scenes.push({ id: 'cave', visibility: 'hidden' });
    const first = trackScreen(world);
    await first.publish(adventure());
    const second = createTable();
    second.api.settings = { ...world.api.settings };
    const other = trackScreen(second);
    const pending = deferred<void>();
    const set = world.api.settings.set;
    vi.spyOn(world.api.settings, 'set').mockImplementationOnce(async (...args) => {
      await pending.promise;
      return set(...args);
    });
    const going = first.start('cave');
    await flushPromises();
    if (change === 'другой показ') await other.publish({ ...adventure(), title: 'Новая страница' });
    else await other.unpublish();
    const expected = world.api.settings.get('published');
    pending.resolve();
    await going;
    expect(world.api.settings.get('published')).toBe(expected);
    expect(first.shown.value?.page.title).toBe(change === 'другой показ' ? 'Новая страница' : undefined);
    expect(world.opened).toEqual([]);
    expect(world.scenes[0]?.visibility).toBe('hidden');
  });

  it.each(['перевод', 'возврат'])('новая вкладка находит актуальный перевод, когда запоздал %s прежней страницы', async (action) => {
    const world = createTable();
    world.scenes.push({ id: 'cave', visibility: 'navigable' }, { id: 'arena', visibility: 'navigable' });
    const first = trackScreen(world);
    await first.publish(adventure());
    if (action === 'возврат') await first.start('cave');
    const second = createTable();
    second.api.settings = { ...world.api.settings };
    second.api.scene = { ...world.api.scene };
    const other = trackScreen(second);
    const pending = deferred<void>();
    const set = world.api.settings.set;
    const write = vi.spyOn(world.api.settings, 'set').mockImplementationOnce(async (...args) => {
      await pending.promise;
      return set(...args);
    });
    const moving = action === 'возврат' ? first.bringBack() : first.start('cave');
    await flushPromises();
    expect(write).toHaveBeenCalledOnce();
    await other.publish(adventure());
    await other.start('arena');
    const latest = other.announced.value?.departure;
    expect(latest?.sceneId).toBe('arena');
    pending.resolve();
    await moving;
    expect(first.announced.value?.departure).toEqual(latest);
    const fresh = trackScreen(second);
    await flushPromises();
    expect(fresh.announced.value?.departure).toEqual(latest);
  });

  it('правка сохраняется после входа игрока и перевода на карту', async () => {
    const page = adventure();
    const base = publishedAs(page);
    const table = createTable({ settings: { published: base } });
    table.scenes.push({ id: 'cave', visibility: 'navigable' });
    const screen = trackScreen(table);
    await screen.update({ ...page, title: 'Обновлённая' });
    expect(table.api.settings.get('published')).toBe(base);

    const guest = createTable({ isGM: false });
    guest.api.settings = { ...table.api.settings };
    guest.scenes.push({ id: 'cave', visibility: 'navigable' });
    const player = trackScreen(guest);
    await flushPromises();
    expect(player.shown.value?.page.title).toBe('Обновлённая');
    await screen.start('cave');
    await flushPromises();
    expect(player.shown.value).toBeNull();
    expect(guest.opened).toEqual(['scene:cave']);
    await screen.bringBack();
    expect(player.shown.value?.page.title).toBe('Обновлённая');
  });

  it('принятая правка не пропадает у игрока при записи устаревшей правки', async () => {
    const current = publishedAs(adventure(), 'b');
    const table = createTable({ isGM: false, settings: { published: current } });
    const player = trackScreen(table);
    const { file: baseFile } = JSON.parse(current);
    const active = publishedAs({ ...adventure(), title: 'Текущая правка' }, 'b');
    await table.api.settings.set('publishedUpdate', JSON.stringify({ ...JSON.parse(active), baseFile }));
    await flushPromises();
    const stale = publishedAs({ ...adventure(), title: 'Чужая правка' }, 'a');
    await table.api.settings.set('publishedUpdate', JSON.stringify({ ...JSON.parse(stale), baseFile }));
    await flushPromises();
    expect(player.shown.value?.page.title).toBe('Текущая правка');
  });

  it('новый показ заменяет чужой и берёт страницу в момент нажатия', async () => {
    const table = createTable();
    const screen = trackScreen(table);
    const release = delayUpload(table);
    const source = { ...adventure(), title: 'В момент нажатия' };
    const saving = screen.publish(source);
    source.title = 'Поздняя правка';
    await flushPromises();
    await table.setPublished(publishedAs(adventure(), 'r2'));
    release();
    await saving;
    expect(readPublished(table)).toMatchObject({ page: { title: 'В момент нажатия' } });
    expect(readPublished(table).revision).not.toBe('r2');
  });

  it('мастер после восстановления связи перечитывает объявление', async () => {
    const settings = { published: publishedAs(adventure()) };
    const table = createTable({ settings });
    const screen = trackScreen(table);
    await flushPromises();
    settings.published = publishedAs({ ...adventure(), title: 'Другая' }, 'r2');
    window.dispatchEvent(new Event('online'));
    await flushPromises();
    expect(screen.published.value?.page.title).toBe('Другая');
  });

  it('после восстановления связи мастер узнаёт о показе, пока его правка ещё записывается', async () => {
    const page = adventure();
    const settings = { published: publishedAs(page) };
    const table = createTable({ settings });
    const screen = trackScreen(table);
    const pending = deferred<void>();
    const set = table.api.settings.set;
    const write = vi.spyOn(table.api.settings, 'set').mockImplementationOnce(async (...args) => {
      await pending.promise;
      return set(...args);
    });
    const save = screen.update({ ...page, title: 'Старая правка' });
    await flushPromises();
    expect(write).toHaveBeenCalledWith('publishedUpdate', expect.any(String));

    settings.published = publishedAs({ ...adventure(), title: 'Текущая страница' }, 'r2');
    window.dispatchEvent(new Event('online'));
    pending.resolve();
    await save;
    await flushPromises();
    expect(screen.published.value?.page.title).toBe('Текущая страница');
    expect(table.notices).toContain('Другой мастер показал другую страницу');
  });

  it('после восстановления связи мастер получает правку, пока ещё записывает перевод', async () => {
    const base = publishedAs(adventure());
    const settings = { published: base, publishedUpdate: '' };
    const table = createTable({ settings });
    table.scenes.push({ id: 'cave', visibility: 'navigable' });
    const screen = trackScreen(table);
    const pending = deferred<void>();
    const set = table.api.settings.set;
    const write = vi.spyOn(table.api.settings, 'set').mockImplementationOnce(async (...args) => {
      await pending.promise;
      return set(...args);
    });
    const going = screen.start('cave');
    await flushPromises();
    expect(write).toHaveBeenCalledWith('publishedDeparture', expect.any(String));
    const edit = publishedAs({ ...adventure(), title: 'Правка во время перевода' });
    settings.publishedUpdate = JSON.stringify({ ...JSON.parse(edit), baseFile: JSON.parse(base).file });

    window.dispatchEvent(new Event('online'));
    pending.resolve();
    await going;
    await flushPromises();
    expect(screen.announced.value?.departure?.sceneId).toBe('cave');
    expect(screen.published.value?.page.title).toBe('Правка во время перевода');
  });

  it('пока идёт запись и после её отказа сохраняет полученное объявление', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const table = createTable({ settings: { published: publishedAs(adventure()) } });
    const screen = trackScreen(table);
    const get = vi.spyOn(table.api.settings, 'get');
    const rejecting = deferred<void>();
    table.api.settings.set = async () => {
      await rejecting.promise;
      throw new Error('Нет связи');
    };
    const save = screen.publish(adventure());
    await flushPromises();
    await table.setPublished(publishedAs({ ...adventure(), title: 'Текущая' }, 'r2'));
    get.mockReturnValue(publishedAs(adventure(), 'r1'));
    window.dispatchEvent(new Event('online'));
    expect(get.mock.calls).toEqual([['publishedUpdate'], ['publishedDeparture']]);
    rejecting.resolve();
    await expect(save).rejects.toThrow('Нет связи');
    await flushPromises();
    expect(screen.published.value?.page.title).toBe('Текущая');
    expect(get.mock.calls).toEqual([['publishedUpdate'], ['publishedDeparture']]);
  });

  it('после отказа ожидающей записи перечитывает настройку, которую обновило переподключение', async () => {
    const settings = { published: publishedAs({ ...adventure(), title: 'Исходная страница' }) };
    const table = createTable({ settings });
    const gm = trackScreen(table);
    const pending = deferred<void>();
    vi.spyOn(table.api.settings, 'set').mockReturnValueOnce(pending.promise);
    const saving = gm.publish(adventure());
    const failed = expect(saving).rejects.toThrow('Нет связи');
    await flushPromises();
    settings.published = publishedAs({ ...adventure(), title: 'Текущая страница' }, 'r2');
    window.dispatchEvent(new Event('online'));
    pending.reject(new Error('Нет связи'));
    await failed;
    await flushPromises();
    expect(gm.shown.value?.page.title).toBe('Текущая страница');
  });

  it.each(['прежняя', 'другая'])('после события записи может быть объявлена %s страница', async (which) => {
    const previous = publishedAs({ ...adventure(), title: 'Прежняя' });
    const table = createTable({ settings: { published: previous } });
    const screen = trackScreen(table);
    const write = deferred<void>();
    const set = table.api.settings.set;
    vi.spyOn(table.api.settings, 'set').mockImplementationOnce(async (...args) => {
      await set(...args);
      await write.promise;
    });
    const saving = screen.publish(adventure());
    await flushPromises();
    const next = which === 'прежняя' ? previous : publishedAs({ ...adventure(), title: 'Другая' }, 'r2');
    await table.setPublished(next);
    write.resolve();
    await saving;
    await flushPromises();
    expect(screen.published.value?.file).toBe(JSON.parse(next).file);
  });

  it('выключение во время загрузки отменяет текущий показ и следующие действия', async () => {
    const table = createTable({ settings: { published: publishedAs(adventure()) } });
    const screen = trackScreen(table);
    const write = vi.spyOn(table.api.settings, 'set');
    const release = delayUpload(table);
    const pending = [screen.publish(adventure()), screen.publish(adventure()), screen.unpublish()];
    await flushPromises();
    screen.stop();
    release();
    await Promise.all(pending);
    expect(write).not.toHaveBeenCalled();
    expect(table.api.assets.upload).toHaveBeenCalledTimes(1);
    expect(screen.published.value).toBeNull();
  });

  it('после подтверждения записи выключенный модуль не открывает сцену', async () => {
    const table = createTable({ settings: { published: publishedAs(adventure()) } });
    table.scenes.push({ id: 'cave', visibility: 'navigable' });
    const screen = trackScreen(table);
    const write = deferred<void>();
    vi.spyOn(table.api.settings, 'set').mockReturnValueOnce(write.promise);
    const going = screen.start('cave');
    await flushPromises();
    expect(table.api.settings.set).toHaveBeenCalledOnce();
    screen.stop();
    write.resolve();
    await going;
    expect(table.opened).toEqual([]);
    expect(screen.announced.value).toBeNull();
  });

  it.each(['hidden', undefined])('отказ записи после выключения снова скрывает сцену (%s)', async (visibility) => {
    const initial = publishedAs(adventure());
    const table = createTable({ settings: { published: initial } });
    table.scenes.push({ id: 'cave', visibility });
    const screen = trackScreen(table);
    const write = deferred<void>();
    vi.spyOn(table.api.settings, 'set').mockReturnValueOnce(write.promise);
    const going = screen.start('cave');
    await flushPromises();
    expect(table.scenes[0]?.visibility).toBe('navigable');
    screen.stop();
    write.reject(new Error('Сервер отказал в записи'));
    await going;

    expect(table.scenes[0]?.visibility).toBe('hidden');
    expect(table.api.settings.get('published')).toBe(initial);
    expect(table.opened).toEqual([]);
  });

  it('при отказе записи не скрывает сцену, на которую уже перевёл другой мастер', async () => {
    const initial = publishedAs(adventure());
    const table = createTable({ settings: { published: initial } });
    table.scenes.push({ id: 'cave', visibility: 'hidden' });
    const screen = trackScreen(table);
    const write = deferred<void>();
    vi.spyOn(table.api.settings, 'set').mockReturnValueOnce(write.promise);
    const going = screen.start('cave');
    const failed = expect(going).rejects.toThrow('Сервер отказал в записи');
    await flushPromises();
    await table.setPublished(JSON.stringify({
      ...JSON.parse(initial),
      departure: { id: 'other', sceneId: 'cave' },
    }));
    write.reject(new Error('Сервер отказал в записи'));
    await failed;
    expect(table.scenes[0]?.visibility).toBe('navigable');
  });

  it('подтверждённый перевод открывает сцену после отката другого мастера', async () => {
    const world = createTable({ settings: { published: publishedAs(adventure()) } });
    world.scenes.push({ id: 'cave', visibility: 'hidden' });
    const first = trackScreen(world);
    const second = createTable();
    second.api.settings = { ...world.api.settings };
    second.api.scene = { ...world.api.scene };
    const other = trackScreen(second);
    const rejected = deferred<void>();
    const confirmed = deferred<void>();
    const set = world.api.settings.set;
    vi.spyOn(world.api.settings, 'set').mockReturnValueOnce(rejected.promise);
    vi.spyOn(second.api.settings, 'set').mockImplementationOnce(async (...args) => {
      await confirmed.promise;
      return set(...args);
    });

    const failed = first.start('cave');
    await flushPromises();
    expect(world.scenes[0]?.visibility).toBe('navigable');
    const moving = other.start('cave');
    await flushPromises();
    expect(second.api.settings.set).toHaveBeenCalledOnce();
    first.stop();
    rejected.reject(new Error('Сервер отказал в записи'));
    await failed;
    expect(world.scenes[0]?.visibility).toBe('hidden');

    confirmed.resolve();
    await moving;
    expect(other.announced.value?.departure?.sceneId).toBe('cave');
    expect(world.scenes[0]?.visibility).toBe('navigable');
    expect(world.opened).toEqual(['scene:cave']);
  });

  it('выключение прерывает паузу загрузки и отменяет следующий запрос', async () => {
    vi.useFakeTimers();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const table = createTable({ settings: { published: publishedAs(adventure()) } });
    vi.mocked(fetch).mockRejectedValueOnce(new Error('Нет связи'));
    const screen = trackScreen(table);
    await flushPromises();
    const signal = vi.mocked(fetch).mock.calls[0]![1]?.signal;
    expect(signal?.aborted).toBe(false);
    expect(vi.getTimerCount()).toBeGreaterThan(0);
    screen.stop();
    expect(signal?.aborted).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(table.notices).toEqual([]);
  });

  it('выключение прерывает запрос уже загружаемой страницы', async () => {
    const table = createTable({ settings: { published: publishedAs(adventure()) } });
    const cancelled = vi.fn();
    vi.mocked(fetch).mockImplementationOnce((_url, options) => new Promise((_resolve, reject) => {
      const signal = options!.signal!;
      signal.addEventListener('abort', () => {
        cancelled();
        reject(signal.reason);
      }, { once: true });
    }));
    const screen = trackScreen(table);
    screen.stop();
    await flushPromises();
    expect(cancelled).toHaveBeenCalledOnce();
    expect(screen.published.value).toBeNull();
    expect(table.notices).toEqual([]);
  });
});

describe('редактор мастера', () => {
  it('создаёт страницу, сохраняет правки и показывает её игрокам', async () => {
    vi.useFakeTimers();
    const table = createTable();
    const { editor, press } = await openEditor(table);
    expect(editor.text()).toContain('Страниц пока нет');

    await press('Кампания');
    expect(table.stored.size).toBe(1);

    await editor.get('.stp-blocks__name').trigger('click');
    await editor.get('.stp-blocks input[type="text"]').setValue('Замок Равенлофт');
    expect(editor.get('.stp-stage').text()).toContain('Замок Равенлофт');
    expect(JSON.stringify([...table.stored.values()])).not.toContain('Равенлофт');
    await vi.advanceTimersByTimeAsync(600);
    expect(JSON.stringify([...table.stored.values()])).toContain('Равенлофт');

    await press('Показать игрокам');
    expect(readPublished(table).page.title).toBe('Замок Равенлофт');
    expect(editor.text()).toContain('У игроков эта версия');
    // Мастер видит то же, что игроки.
    expect(findScreen()).not.toBeNull();

    const { revision, file } = readPublished(table);
    // Мастер мог почистить папку мира, поэтому показ пишет файл снова.
    files.delete(`/world/${file}`);
    await press('Показать заново');
    expect(readPublished(table).revision).not.toBe(revision);
    expect(readPublished(table).page.title).toBe('Замок Равенлофт');
    const shown = readPublished(table);
    await editor.get('.stp-blocks input[type="text"]').setValue('Барония');
    await press('Обновить у игроков');
    const updated = readPublished(table);
    expect(updated.revision).toBe(shown.revision);
    expect(updated.page.title).toBe('Барония');

    await press('Убрать');
    expect(table.api.settings.get('published')).toBe('');
  });

  it('не теряет правку, если окно закрыли сразу', async () => {
    const table = createTable();
    const { editor, press } = await openEditor(table);
    await press('Ваншот');
    await editor.get('.stp-blocks__name').trigger('click');
    await editor.get('.stp-blocks input[type="text"]').setValue('Последнее слово');
    editor.unmount();
    await flushPromises();
    expect(JSON.stringify([...table.stored.values()])).toContain('Последнее слово');
  });

  it('добавляет, переставляет и убирает свои блоки', async () => {
    const { editor, press } = await openEditor(createTable());
    await press('Ваншот');
    await press('Текст');
    await press('Разделитель');
    const names = () =>
      editor.findAll('.stp-blocks li:has(.stp-icon) .stp-blocks__name strong').map((it) => it.text());
    expect(names()).toEqual(['Текст', 'Разделитель']);

    await editor.findAll('[aria-label="Поднять блок"]')[1]!.trigger('click');
    expect(names()).toEqual(['Разделитель', 'Текст']);
    await editor.get('[aria-label="Удалить блок"]').trigger('click');
    expect(names()).toEqual(['Текст']);
  });

  it('скрывает и показывает части страницы', async () => {
    const { editor, press } = await openEditor(createTable());
    await press('Кампания');
    const goals = () => editor.find('.stp-stage [data-part="goals"]').exists();
    expect(goals()).toBe(true);
    await editor.get('[aria-label="Показывать: Цели"]').setValue(false);
    expect(goals()).toBe(false);
    await editor.get('[aria-label="Показывать: Цели"]').setValue(true);
    expect(goals()).toBe(true);
  });

  it('кнопка «Новая встреча» пополняет хронику', async () => {
    const { editor, press } = await openEditor(createTable());
    await press('Кампания');
    await editor.findAll('.stp-blocks__name')[1]!.trigger('click');
    await press('Новая встреча');
    expect(editor.get('.stp-stage').text()).toContain('Встреча 2');
    await editor.findAll('.stp-blocks__name')[PARTS.indexOf('chronicle')]!.trigger('click');
    expect(editor.get('.stp-entry').text()).toContain('Встреча 1');
  });

  describe('расстановка', () => {
    const point = (type: string, x: number, y: number) =>
      new PointerEvent(type, { clientX: x, clientY: y, pointerId: 1, button: 0, bubbles: true });
    const layoutOf = (table: Table) =>
      ([...table.stored.values()][0] as Page).layouts.poster?.find(({ id }) => id === 'title');

    it('перетаскивание, стрелки, числа и возврат к пресету', async () => {
      const table = createTable();
      const { editor, press } = await openEditor(table);
      await press('Кампания');
      const drag = async (x: number, y: number) => {
        const title = editor.get('.stp-stage [data-part="title"]').element;
        title.dispatchEvent(point('pointerdown', 0, 0));
        window.dispatchEvent(point('pointermove', x, y));
        window.dispatchEvent(point('pointerup', x, y));
        window.dispatchEvent(point('pointermove', 500, 500));
        await flushPromises();
      };
      const save = async () => {
        editor.unmount();
        await flushPromises();
      };

      // Щелчок выделяет, но расстановку не заводит.
      await drag(2, 1);
      expect(editor.findAll('.stp-box')).toHaveLength(0);
      expect(editor.find('.stp-part--selected').attributes('data-part')).toBe('title');

      await drag(203, 104);
      expect(editor.findAll('.stp-box').length).toBeGreaterThan(3);
      await editor.get('.stp-stage').trigger('keydown', { key: 'ArrowRight' });
      const [x, y, width] = editor.findAll<HTMLInputElement>('.stp-number input');
      expect([x!.element.value, y!.element.value]).toEqual(['210', '100']);
      await width!.setValue('400');
      await width!.trigger('change');
      await save();
      expect(layoutOf(table)).toEqual({ id: 'title', x: 210, y: 100, width: 400 });
    });

    it('возврат к пресету стирает расстановку', async () => {
      const { editor, press } = await openEditor(createTable());
      await press('Кампания');
      await editor.get('.stp-blocks__name').trigger('click');
      await editor.get('.stp-stage').trigger('keydown', { key: 'ArrowDown' });
      expect(editor.find('.stp-box').exists()).toBe(true);
      await press('Вернуть расстановку пресета');
      expect(editor.find('.stp-box').exists()).toBe(false);
    });

    it('сохраняет места трёх новых блоков и включённой части и прокручивает к ним', async () => {
      const table = createTable();
      const page = adventure();
      page.hidden = PARTS.filter((id) => id !== 'title');
      page.layouts.poster = [{ id: 'title', x: 460, y: 700, width: 520 }];
      table.stored.set(`page-${page.id}`, page);
      const { editor, press } = await openEditor(table);
      const { getBoundingClientRect } = HTMLElement.prototype;
      vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
        if (this.dataset.box) return new DOMRect(0, 0, 520, this.dataset.box === 'title' ? 250 : 60);
        if (this.classList.contains('stp-canvas')) return new DOMRect(0, 0, 1440, 720);
        return getBoundingClientRect.call(this);
      });
      const scroll = vi.spyOn(HTMLElement.prototype, 'scrollIntoView');
      for (let index = 0; index < 3; index += 1) await press('Текст');
      await editor.get('[aria-label="Показывать: Цели"]').setValue(true);
      await flushPromises();
      const tops = () => editor.findAll<HTMLElement>('.stp-box').map(({ element }) => element.style.top);
      const expected = ['700px', '974px', '1058px', '1142px', '1226px'];
      expect(tops()).toEqual(expected);
      expect(scroll.mock.contexts.filter((element) => element instanceof HTMLElement && element.dataset.box))
        .toHaveLength(4);
      editor.unmount();
      await flushPromises();
      const reopened = mount(table.modals.get('modal')!.component);
      cleanups.push(() => reopened.unmount());
      await flushPromises();
      expect(reopened.findAll<HTMLElement>('.stp-box').map(({ element }) => element.style.top)).toEqual(expected);
    });
  });

  it('удаляет страницу только со второго нажатия', async () => {
    const table = createTable();
    const { press } = await openEditor(table);
    await press('Ваншот');
    await press('Удалить');
    expect(table.stored.size).toBe(1);
    await press('Удалить навсегда');
    expect(table.stored.size).toBe(0);
  });

  it('предпросмотр закрывает окно и возвращает в редактор', async () => {
    const table = createTable();
    const { press } = await openEditor(table);
    await press('Кампания');
    await press('На весь экран');
    expect(table.modals.size).toBe(0);
    expect(findScreen()).not.toBeNull();

    await pressPanel('Вернуться в редактор');
    expect(findScreen()).toBeNull();
    expect(table.modals.size).toBe(1);
  });

  describe('медленная загрузка картинки', () => {
    function chooseFile(input: HTMLInputElement, name: string): void {
      Object.defineProperty(input, 'files', { configurable: true, value: [new File(['x'], name)] });
      input.dispatchEvent(new Event('change'));
    }

    /** Начинает загрузку в первом поле файла картинки, ответ сервера — по `finish`. */
    async function upload(table: Table, editor: Awaited<ReturnType<typeof openEditor>>['editor']) {
      let finish = () => {};
      table.api.assets.upload = () =>
        new Promise((resolve) => (finish = () => resolve({ relativePath: 'start-pages/a.webp' })));
      const input = editor.findAll('.stp-side input[accept="image/*"]').at(-1)!;
      const files = [new File(['x'], 'фон.png', { type: 'image/png' })];
      Object.defineProperty(input.element, 'files', { value: files });
      await input.trigger('change');
      return async () => {
        finish();
        await flushPromises();
      };
    }

    it('фон попадает на свою страницу, даже если открыли другую', async () => {
      const table = createTable();
      const { editor, press } = await openEditor(table);
      await press('Кампания');
      const first = [...table.stored.keys()][0]!;
      const finish = await upload(table, editor);
      await press('Ваншот');
      await finish();

      const backgrounds = [...table.stored].map(([key, page]) => [
        key === first,
        (page as { background: string }).background,
      ]);
      expect(backgrounds).toEqual([
        [true, 'start-pages/a.webp'],
        [false, 'hills'],
      ]);
    });

    it('две загрузки из одного поля сохраняют последнее выбранное изображение', async () => {
      const table = createTable();
      const { editor, press } = await openEditor(table);
      await press('Кампания');
      const first = deferred<{ relativePath: string }>();
      const second = deferred<{ relativePath: string }>();
      vi.spyOn(table.api.assets, 'upload')
        .mockReturnValueOnce(first.promise)
        .mockReturnValueOnce(second.promise);
      const field = editor.get<HTMLInputElement>('.stp-field input[accept="image/*"]');
      chooseFile(field.element, 'first.png');
      await flushPromises();
      expect(field.element.disabled).toBe(false);
      chooseFile(field.element, 'second.png');
      second.resolve({ relativePath: 'start-pages/second.png' });
      await flushPromises();
      first.resolve({ relativePath: 'start-pages/first.png' });
      await flushPromises();
      editor.unmount();
      await flushPromises();
      expect([...table.stored.values()][0]).toMatchObject({ background: 'start-pages/second.png' });
      expect(table.notices.join()).toContain('Выбран другой файл или адрес');
    });

    it.each(['фон', 'блок', 'музыка', 'фоновый звук'])('%s: ручной адрес важнее ожидающей загрузки', async (field) => {
      const table = createTable();
      const { editor, press } = await openEditor(table);
      await press('Кампания');
      if (field === 'блок') await press('Картинка');
      const audio = field === 'музыка' || field === 'фоновый звук';
      const inputs = editor.findAll<HTMLInputElement>(`input[accept="${audio ? 'audio' : 'image'}/*"]`);
      const file = (field === 'блок' ? inputs.at(-1) : inputs[field === 'фоновый звук' ? 1 : 0])!;
      const address = file.element.closest('.stp-field')!.querySelector<HTMLInputElement>('input[type="text"]')!;
      const pending = deferred<{ relativePath: string }>();
      table.api.assets.upload = () => pending.promise;
      chooseFile(file.element, audio ? 'sample.mp3' : 'sample.png');
      address.value = 'https://example.com/manual';
      address.dispatchEvent(new Event('input', { bubbles: true }));
      pending.resolve({ relativePath: 'start-pages/discarded' });
      await flushPromises();
      editor.unmount();
      await flushPromises();
      expect(textOf(table)).toContain('https://example.com/manual');
      expect(textOf(table)).not.toContain('start-pages/discarded');
      expect(table.notices.join()).toContain('Выбран другой файл или адрес');
    });

    it('картинка блока не теряется, если окно закрыли', async () => {
      vi.useFakeTimers();
      const table = createTable();
      const { editor, press } = await openEditor(table);
      await press('Ваншот');
      await press('Картинка');
      const finish = await upload(table, editor);
      editor.unmount();
      await finish();
      await vi.advanceTimersByTimeAsync(600);
      expect(JSON.stringify([...table.stored.values()])).toContain('start-pages/a.webp');
    });
  });

  describe('сбой хранилища', () => {
    const fail = async () => {
      throw new Error('Нет связи');
    };

    it('несохранённая правка переживает предпросмотр и сохраняется повтором', async () => {
      const table = createTable();
      const { set } = table.api.storage;
      const { editor, press } = await openEditor(table);
      await press('Ваншот');
      table.api.storage.set = fail;
      await editor.get('.stp-blocks__name').trigger('click');
      await editor.get('.stp-blocks input[type="text"]').setValue('Барония');
      await press('На весь экран');
      editor.unmount();
      await pressPanel('Вернуться в редактор');

      const again = mount(table.modals.get('modal')!.component);
      cleanups.push(() => again.unmount());
      await flushPromises();
      expect(again.get('.stp-stage').text()).toContain('Барония');
      expect(again.text()).toContain('Не сохранено');

      table.api.storage.set = set;
      const retry = again.findAll('button').find((it) => it.text() === 'Сохранить ещё раз')!;
      await retry.trigger('click');
      await flushPromises();
      expect(JSON.stringify([...table.stored.values()])).toContain('Барония');
      expect(again.text()).toContain('Сохранено');
    });

    it('страница, которая не создалась, в список не попадает', async () => {
      const table = createTable();
      table.api.storage.set = fail;
      const { editor, press } = await openEditor(table);
      await press('Ваншот');
      expect(table.notices).toEqual(['Страница не создалась: Нет связи']);
      expect(editor.find('select[aria-label="Страница"]').exists()).toBe(false);
    });

    it('неудачное удаление не теряет последнюю правку', async () => {
      vi.useFakeTimers();
      const table = createTable();
      const { editor, press } = await openEditor(table);
      await press('Ваншот');
      table.api.storage.delete = fail;
      await editor.get('.stp-blocks__name').trigger('click');
      await editor.get('.stp-blocks input[type="text"]').setValue('Барония');
      await press('Удалить');
      await press('Удалить навсегда');
      await vi.advanceTimersByTimeAsync(600);
      expect(JSON.stringify([...table.stored.values()])).toContain('Барония');
    });
  });

  it('правка во время удаления не возвращает страницу', async () => {
    vi.useFakeTimers();
    const table = createTable();
    const { editor, press } = await openEditor(table);
    await press('Ваншот');
    let finish = () => {};
    const remove = table.api.storage.delete;
    table.api.storage.delete = async (key) => {
      await new Promise<void>((resolve) => (finish = resolve));
      await remove(key);
    };
    await press('Удалить');
    await press('Удалить навсегда');
    await editor.get('.stp-blocks__name').trigger('click');
      await editor.get('.stp-blocks input[type="text"]').setValue('Барония');
    await vi.advanceTimersByTimeAsync(600);
    finish();
    await vi.advanceTimersByTimeAsync(600);
    expect(table.stored.size).toBe(0);
  });

  it('сбой публикации виден мастеру', async () => {
    const table = createTable();
    table.api.settings.set = async () => {
      throw new Error('Нет связи');
    };
    const { editor, press } = await openEditor(table);
    await press('Кампания');
    await press('Показать игрокам');
    expect(table.notices).toEqual(['Страница не показана игрокам: Нет связи']);
    expect(editor.text()).toContain('Показать игрокам');
  });

  it('сбой публикации не теряет прежнюю страницу, даже если она ещё загружалась', async () => {
    const table = createTable({ settings: { published: publishedAs(adventure()) } });
    let respond = () => {};
    vi.mocked(fetch).mockReturnValueOnce(
      new Promise((resolve) => (respond = () => resolve(Response.json(adventure())))),
    );
    const screen = createScreen(table.api);
    cleanups.push(screen.stop);
    table.api.settings.set = async () => {
      respond();
      await flushPromises();
      throw new Error('Нет связи');
    };
    await expect(screen.publish(adventure())).rejects.toThrow('Нет связи');
    await flushPromises();
    expect(screen.published.value?.revision).toBe('r1');
  });

  it('медленный показ не отменяет действий, нажатых после него', async () => {
    const table = createTable();
    const { upload } = table.api.assets;
    let release = () => {};
    vi.spyOn(table.api.assets, 'upload').mockImplementationOnce(async (...args) => {
      await new Promise<void>((resolve) => (release = resolve));
      return upload(...args);
    });
    const screen = createScreen(table.api);
    cleanups.push(screen.stop);
    const slow = screen.publish({ ...adventure(), title: 'Первая' });
    const fast = screen.publish({ ...adventure(), title: 'Вторая' });
    await flushPromises();
    release();
    await Promise.all([slow, fast]);
    expect(readPublished(table).page.title).toBe('Вторая');

    vi.spyOn(table.api.assets, 'upload').mockImplementationOnce(async (...args) => {
      await new Promise<void>((resolve) => (release = resolve));
      return upload(...args);
    });
    const update = screen.update(adventure());
    const remove = screen.unpublish();
    await flushPromises();
    release();
    await Promise.all([update, remove]);
    expect(table.api.settings.get('published')).toBe('');
    expect(screen.published.value).toBeNull();
  });

  it('страница без названия после показа не считается изменённой', async () => {
    const table = createTable();
    const { editor, press } = await openEditor(table);
    await press('Кампания');
    await editor.get('.stp-blocks__name').trigger('click');
    await editor.get('.stp-blocks input[type="text"]').setValue('');
    await press('Показать игрокам');
    expect(editor.text()).toContain('У игроков эта версия');
  });
});

describe('медленное хранилище', () => {
  /** Две страницы, открыта первая. Удаление и запись ждут `release`. */
  async function createSlow() {
    const table = createTable();
    const library = createLibrary(table.api);
    const drafting = createDrafting(table.api, library);
    cleanups.push(drafting.stop);
    const [first, second] = [adventure(), adventure()];
    await library.create(first);
    await library.create(second);
    drafting.select(first.id);

    let release = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    const { set, delete: remove } = table.api.storage;
    table.api.storage.set = async (key, value) => gate.then(() => set(key, value));
    table.api.storage.delete = async (key) => gate.then(() => remove(key));
    const finish = async () => {
      release();
      await flushPromises();
    };
    return { table, library, drafting, first, second, finish };
  }

  it('неудачное удаление не теряет правку, если открыли другую страницу', async () => {
    const { table, drafting, first, second, finish } = await createSlow();
    drafting.draft.value!.title = 'Барония';
    table.api.storage.delete = async () => {
      throw new Error('Нет связи');
    };
    const removal = drafting.remove(first.id).catch(() => {});
    drafting.select(second.id);
    await finish();
    await removal;
    expect(table.stored.get(`page-${first.id}`)).toMatchObject({ title: 'Барония' });
  });

  it('загруженная картинка не возвращает удалённую страницу', async () => {
    const { table, library, drafting, first, second, finish } = await createSlow();
    const removal = drafting.remove(first.id);
    drafting.select(second.id);
    await drafting.uploadImage(new File(['x'], 'a.png'), first.id, null);
    await finish();
    await removal;
    expect([...table.stored.keys()]).toEqual([`page-${second.id}`]);
    expect(library.pages.value.map(({ id }) => id)).toEqual([second.id]);
  });

  it('возврат к странице во время записи показывает «Сохранено», когда она закончилась', async () => {
    const { drafting, first, second, finish } = await createSlow();
    drafting.draft.value!.title = 'Барония';
    drafting.select(second.id);
    drafting.select(first.id);
    expect(drafting.saveState.value).toBe('pending');
    await finish();
    expect(drafting.draft.value!.title).toBe('Барония');
    expect(drafting.saveState.value).toBe('saved');
  });
});

it('черновики читает только из своих ключей', async () => {
  const table = createTable();
  const page = adventure();
  table.stored.set('published', '{}');
  table.stored.set('page-чужой', 'мусор');
  table.stored.set('page-x', page);
  const library = createLibrary(table.api);
  await library.load();
  expect(library.pages.value.map(({ id }) => id)).toEqual(['x']);
});

it('выключение закрывает окно редактора', async () => {
  const table = createTable();
  const { press } = await openEditor(table);
  await press('Кампания');
  expect(table.modals.size).toBe(1);
  // Первой в списке лежит остановка самого модуля.
  cleanups.shift()!();
  expect(table.modals.size).toBe(0);
});

it('мастер видит, что загружается с чужих сайтов', () => {
  const page = {
    ...adventure(),
    background: 'https://example.com/a.png',
    extras: [{ ...createExtra('image'), src: `${location.origin}/world/b.png` }] as Page['extras'],
    sound: { ...adventure().sound, music: 'HTTPS://example.com/c.mp3' },
  };
  expect(listForeign(page)).toEqual(['фон', 'музыка']);
  expect(listForeign(adventure())).toEqual([]);
});

it('предупреждает о портретах героев с чужих сайтов, пока блок «Герои» не скрыт', async () => {
  const table = createTable();
  table.entities.push({ id: 'a', name: 'Астра', ownerIds: ['p1'], avatar: 'heroes/a.webp' });
  table.stored.set('page-x', { ...adventure(), id: 'x', hidden: [] });
  const { editor } = await openEditor(table);
  expect(editor.text()).not.toContain('С других сайтов');

  // Портрет сменили, пока редактор открыт.
  table.entities[0] = { ...table.entities[0]!, avatar: 'https://example.com/a.png' };
  table.emit('actor:updated', table.entities[0]);
  await flushPromises();
  expect(editor.get('.stp-problems').text()).toContain('С других сайтов: портреты героев');

  const heroes = [{ id: 'a', name: 'Астра', portrait: 'https://example.com/a.png', ownerIds: [] }];
  expect(listForeign({ ...adventure(), hidden: ['party'] }, heroes)).toEqual([]);
  expect(listForeign({ ...adventure(), hidden: [] }, [{ ...heroes[0]!, portrait: '/world/a.png' }])).toEqual([]);
});

describe('страница из файла', () => {
  async function importFile(page: Page) {
    const table = createTable();
    const opened = await openEditor(table);
    const input = opened.editor.get<HTMLInputElement>('input[accept=".json,application/json"]');
    const choose = async (text: string) => {
      Object.defineProperty(input.element, 'files', { configurable: true, value: [new File([text], 'page.json')] });
      await input.trigger('change');
      await flushPromises();
    };
    await choose(JSON.stringify(page));
    return { ...opened, table, choose };
  }
  const foreignPage = (): Page => ({ ...adventure(), background: 'https://example.com/a.png' });

  it('с чужими файлами не сохраняется и не рисуется до согласия мастера', async () => {
    const { editor, press, table } = await importFile(foreignPage());
    expect(editor.get('[role="alert"]').text()).toContain('с других сайтов: фон');
    expect(editor.html()).not.toContain('example.com');
    expect(table.stored.size).toBe(0);

    await press('Открыть');
    expect(editor.find('[role="alert"]').exists()).toBe(false);
    expect(editor.html()).toContain('example.com');
    expect(table.stored.size).toBe(1);
  });

  it('после отказа или выбора другого файла не открывается', async () => {
    const { editor, press, table, choose } = await importFile(foreignPage());
    await press('Не открывать');
    expect(editor.find('[role="alert"]').exists()).toBe(false);
    expect(table.stored.size).toBe(0);

    await choose(JSON.stringify(foreignPage()));
    await choose('мусор');
    expect(editor.find('[role="alert"]').exists()).toBe(false);
    expect(table.stored.size).toBe(0);
  });

  it('без чужих файлов открывается сразу', async () => {
    const { editor, table } = await importFile(adventure());
    expect(editor.find('[role="alert"]').exists()).toBe(false);
    expect(table.stored.size).toBe(1);
  });
});

it('после выключения ничего не остаётся', async () => {
  const table = createTable({ isGM: false, settings: { published: publishedAs(adventure()) } });
  await start(table);
  cleanups.splice(0).reverse().forEach((cleanup) => cleanup());
  expect(table.slots.size).toBe(0);
  expect(table.hooks.size).toBe(0);
  expect(findScreen()).toBeNull();
});
