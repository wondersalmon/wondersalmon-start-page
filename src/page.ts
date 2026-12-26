export const PRESETS = ['poster', 'desk', 'book', 'column', 'campfire'] as const;
export const BUTTON_ACTIONS = ['note', 'link'] as const;
/** Части, которые есть на каждой странице. Лишние мастер скрывает. */
export const PARTS = [
  'title',
  'story',
  'goals',
  'letter',
  'party',
  'ready',
  'journal',
  'chronicle',
  'wait',
] as const;

/** Поле, на котором стоят блоки. На экране оно целиком масштабируется. */
export const CANVAS = { width: 1440, height: 720 } as const;
const MIN_WIDTH = 60;
/** Столько блока всегда остаётся на поле, чтобы его можно было схватить. */
const MIN_VISIBLE = 40;
/** Длинная страница прокручивается, но не бесконечно. */
const MAX_Y = 5000;

export type Preset = (typeof PRESETS)[number];
export type Part = (typeof PARTS)[number];

/** Звук страницы: два файла играют по кругу одновременно. Громкость — в процентах. */
export interface PageSound {
  /** Путь файла мира или адрес http(s). */
  music: string;
  musicVolume: number;
  /** Фоновый звук: треск костра, дождь, шум таверны. */
  ambience: string;
  ambienceVolume: number;
}

/** Что открывает кнопка. */
export interface ButtonFields {
  label: string;
  action: (typeof BUTTON_ACTIONS)[number];
  /** Id записи журнала или адрес ссылки. */
  target: string;
}

interface ExtraBase {
  id: string;
}

export interface HeadingExtra extends ExtraBase {
  kind: 'heading';
  text: string;
}

export interface TextExtra extends ExtraBase {
  kind: 'text';
  text: string;
}

export interface ImageExtra extends ExtraBase {
  kind: 'image';
  /** Путь файла мира или адрес http(s). */
  src: string;
  caption: string;
}

export interface ButtonExtra extends ExtraBase, ButtonFields {
  kind: 'button';
}

export interface DividerExtra extends ExtraBase {
  kind: 'divider';
}

/** Блок, который мастер добавил сам. */
export type Extra = HeadingExtra | TextExtra | ImageExtra | ButtonExtra | DividerExtra;
export type ExtraKind = Extra['kind'];

/** Место блока на поле. Высота всегда по содержимому. */
export interface Place {
  /** Часть страницы или id добавленного блока. */
  id: string;
  x: number;
  y: number;
  width: number;
}

export interface ChronicleEntry {
  title: string;
  text: string;
}

export interface Page {
  id: string;
  /** Крупный заголовок, он же название в списке мастера. */
  title: string;
  subtitle: string;
  preset: Preset;
  /** Цвет `#rrggbb`. */
  accent: string;
  /** Имя встроенного фона, путь файла мира или адрес http(s). */
  background: string;
  /** Затемнение фона в процентах. */
  dim: number;
  /** Сцена, которую панель мастера предложит первой. */
  scene: string;
  /** Номер встречи. У ваншота — ноль. */
  session: number;
  story: { heading: string; text: string };
  /** Каждая цель с новой строки, выполненные начинаются с плюса. */
  goals: string;
  letter: string;
  partyTitle: string;
  /** Показывать под героями, кто из игроков в сети. */
  hasPresence: boolean;
  /** Надпись на кнопке, которой игрок отмечает готовность. */
  ready: string;
  journal: ButtonFields;
  wait: string;
  /** Прошлые встречи, новые сверху. */
  chronicle: ChronicleEntry[];
  sound: PageSound;
  hidden: Part[];
  extras: Extra[];
  /** Своя расстановка пресета. Нет её — блоки стоят, как задумано в пресете. */
  layouts: Partial<Record<Preset, Place[]>>;
}

export const PRESET_NAMES: Record<Preset, string> = {
  poster: 'Афиша',
  desk: 'Стол',
  book: 'Книга',
  column: 'Колонка',
  campfire: 'Костёр',
};

export const PART_NAMES: Record<Part, string> = {
  title: 'Заголовок',
  story: 'Рассказ',
  goals: 'Цели',
  letter: 'Письмо',
  party: 'Герои',
  ready: 'Готовность',
  journal: 'Кнопка журнала',
  chronicle: 'Хроника',
  wait: 'Строка ожидания',
};

export const EXTRA_NAMES: Record<ExtraKind, string> = {
  heading: 'Заголовок',
  text: 'Текст',
  image: 'Картинка',
  button: 'Кнопка',
  divider: 'Разделитель',
};

export const MAX_EXTRAS = 40;
const MAX_CHRONICLE = 300;
const MAX_LINE = 200;
const MAX_TEXT = 10_000;
const MAX_ADDRESS = 1_000;

let idCount = 0;

/** `crypto.randomUUID` недоступен игрокам и мастеру на адресе http://<ip>. */
export function createId(): string {
  idCount += 1;
  return `${Date.now().toString(36)}-${idCount}-${Math.random().toString(36).slice(2, 8)}`;
}

export const isWebAddress = (value: string): boolean => /^https?:\/\/[^\s]+$/i.test(value);
export const isPart = (id: string): id is Part => (PARTS as readonly string[]).includes(id);

type Fields = Record<string, unknown>;

const isFields = (value: unknown): value is Fields =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const readFields = (value: unknown): Fields => (isFields(value) ? value : {});
const readList = (value: unknown, limit: number): unknown[] =>
  Array.isArray(value) ? value.slice(0, limit) : [];
const readText = (value: unknown, limit: number): string =>
  typeof value === 'string' ? value.slice(0, limit) : '';
const readChoice = <Value extends string>(value: unknown, choices: readonly [Value, ...Value[]]) =>
  choices.find((choice) => choice === value) ?? choices[0];
const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));
const readNumber = (value: unknown, min: number, max: number, fallback: number): number =>
  typeof value === 'number' && Number.isFinite(value)
    ? Math.round(clamp(value, min, max))
    : fallback;

function readButton(value: unknown): ButtonFields {
  const fields = readFields(value);
  return {
    label: readText(fields.label, MAX_LINE),
    action: readChoice(fields.action, BUTTON_ACTIONS),
    target: readText(fields.target, MAX_ADDRESS),
  };
}

/** У страниц, сохранённых до появления звука, его нет: они молчат. */
function parseSound(value: unknown): PageSound {
  const fields = readFields(value);
  return {
    music: readText(fields.music, MAX_ADDRESS),
    musicVolume: readNumber(fields.musicVolume, 0, 100, 60),
    ambience: readText(fields.ambience, MAX_ADDRESS),
    ambienceVolume: readNumber(fields.ambienceVolume, 0, 100, 60),
  };
}

export const hasSound = (sound: PageSound): boolean =>
  (sound.music !== '' && sound.musicVolume > 0) ||
  (sound.ambience !== '' && sound.ambienceVolume > 0);

function parseExtra(value: unknown): Extra | null {
  if (!isFields(value)) return null;

  const id = readText(value.id, 80);
  switch (value.kind) {
    case 'heading':
      return { id, kind: 'heading', text: readText(value.text, MAX_LINE) };
    case 'text':
      return { id, kind: 'text', text: readText(value.text, MAX_TEXT) };
    case 'image':
      return {
        id,
        kind: 'image',
        src: readText(value.src, MAX_ADDRESS),
        caption: readText(value.caption, MAX_LINE),
      };
    case 'button':
      return { id, kind: 'button', ...readButton(value) };
    case 'divider':
      return { id, kind: 'divider' };
    default:
      return null;
  }
}

function parseExtras(value: unknown): Extra[] {
  const usedIds = new Set<string>(PARTS);
  const extras: Extra[] = [];
  for (const entry of readList(value, MAX_EXTRAS)) {
    const extra = parseExtra(entry);
    if (!extra) continue;
    if (!extra.id || usedIds.has(extra.id)) extra.id = createId();
    usedIds.add(extra.id);
    extras.push(extra);
  }
  return extras;
}

/** Не выпускает блок за поле. */
export function fitPlace({ id, x, y, width }: Place): Place {
  return {
    id,
    x: Math.round(clamp(x, 0, CANVAS.width - MIN_VISIBLE)),
    y: Math.round(clamp(y, 0, MAX_Y)),
    width: Math.round(clamp(width, MIN_WIDTH, CANVAS.width)),
  };
}

function parseLayouts(value: unknown, extras: readonly Extra[]): Page['layouts'] {
  const fields = readFields(value);
  const known = new Set<string>([...PARTS, ...extras.map(({ id }) => id)]);
  const layouts: Page['layouts'] = {};
  for (const preset of PRESETS) {
    if (!Array.isArray(fields[preset])) continue;
    const places = new Map<string, Place>();
    for (const entry of readList(fields[preset], PARTS.length + MAX_EXTRAS)) {
      const { id, x, y, width } = readFields(entry);
      if (typeof id !== 'string' || !known.has(id) || places.has(id)) continue;
      places.set(
        id,
        fitPlace({
          id,
          x: readNumber(x, 0, CANVAS.width, 0),
          y: readNumber(y, 0, MAX_Y, 0),
          width: readNumber(width, MIN_WIDTH, CANVAS.width, 480),
        }),
      );
    }
    layouts[preset] = [...places.values()];
  }
  return layouts;
}

/**
 * Приводит чужие данные (файл, настройку мира) к странице. Незнакомые блоки
 * пропускает, у негодных полей берёт значение по умолчанию.
 */
export function parsePage(value: unknown): Page | null {
  if (!isFields(value) || !(PRESETS as readonly unknown[]).includes(value.preset)) return null;

  const story = readFields(value.story);
  const extras = parseExtras(value.extras);
  const layouts = parseLayouts(value.layouts, extras);
  const hidden = [...readList(value.hidden, 100)];
  // Страницу расставили до появления готовности: новая кнопка легла бы поверх блоков.
  if (value.ready === undefined && Object.keys(layouts).length > 0) hidden.push('ready');

  return {
    id: readText(value.id, 80) || createId(),
    title: readText(value.title, MAX_LINE) || 'Без названия',
    subtitle: readText(value.subtitle, MAX_LINE),
    preset: readChoice(value.preset, PRESETS),
    accent:
      typeof value.accent === 'string' && /^#[0-9a-f]{6}$/i.test(value.accent)
        ? value.accent
        : '#d4a24e',
    background: readText(value.background, MAX_ADDRESS),
    dim: readNumber(value.dim, 0, 100, 0),
    scene: readText(value.scene, 200),
    session: readNumber(value.session, 0, 9999, 0),
    story: { heading: readText(story.heading, MAX_LINE), text: readText(story.text, MAX_TEXT) },
    goals: readText(value.goals, MAX_TEXT),
    letter: readText(value.letter, MAX_TEXT),
    partyTitle: readText(value.partyTitle, MAX_LINE),
    hasPresence: value.hasPresence !== false,
    ready: typeof value.ready === 'string' ? readText(value.ready, MAX_LINE) : 'Я готов',
    journal: readButton(value.journal),
    wait: readText(value.wait, MAX_LINE),
    chronicle: readList(value.chronicle, MAX_CHRONICLE).filter(isFields).map((entry) => ({
      title: readText(entry.title, MAX_LINE),
      text: readText(entry.text, MAX_TEXT),
    })),
    sound: parseSound(value.sound),
    hidden: PARTS.filter((part) => hidden.includes(part)),
    extras,
    layouts,
  };
}

/** Копия страницы без связи с оригиналом, в том числе с реактивным. */
export const copyPage = (page: Page): Page => JSON.parse(JSON.stringify(page)) as Page;

/**
 * Страница в том виде, в каком её получат игроки. Файл страницы может прочитать
 * любой участник, поэтому скрытое мастером в него не попадает.
 */
export function toPlayerPage(source: Page): Page {
  const page = parsePage(copyPage(source)) ?? copyPage(source);
  const isHidden = (part: Part): boolean => page.hidden.includes(part);
  const layout = page.layouts[page.preset];
  return {
    ...page,
    title: isHidden('title') ? 'Стартовая страница' : page.title,
    subtitle: isHidden('title') ? '' : page.subtitle,
    session: isHidden('title') ? 0 : page.session,
    scene: '',
    story: isHidden('story') ? { heading: '', text: '' } : page.story,
    goals: isHidden('goals') ? '' : page.goals,
    letter: isHidden('letter') ? '' : page.letter,
    partyTitle: isHidden('party') ? '' : page.partyTitle,
    ready: isHidden('ready') ? '' : page.ready,
    journal: isHidden('journal') ? readButton(null) : page.journal,
    wait: isHidden('wait') ? '' : page.wait,
    chronicle: isHidden('chronicle') ? [] : page.chronicle,
    layouts: layout ? { [page.preset]: layout } : {},
  };
}

export function createExtra(kind: ExtraKind): Extra {
  const id = createId();
  switch (kind) {
    case 'heading':
      return { id, kind, text: 'Новый заголовок' };
    case 'text':
      return { id, kind, text: 'Новый текст' };
    case 'image':
      return { id, kind, src: '', caption: '' };
    case 'button':
      return { id, kind, label: 'Кнопка', action: 'note', target: '' };
    case 'divider':
      return { id, kind };
  }
}

export interface Goal {
  text: string;
  isDone: boolean;
}

export const parseGoals = (goals: string): Goal[] =>
  goals
    .split(/\r?\n/)
    .map((line) => line.trim())
    .map((line) => ({ isDone: line.startsWith('+'), text: line.replace(/^\+\s*/, '') }))
    .filter(({ text }) => text);

/** Строка под названием. Номер встречи добавляется сам. */
export const describeSession = ({ subtitle, session }: Page): string =>
  [subtitle, session > 0 ? `Встреча ${session}` : ''].filter(Boolean).join(' · ');

/** Готовит страницу к следующей встрече: рассказ уходит в хронику, поле освобождается. */
export function startNextSession(page: Page): void {
  const text = page.story.text.trim();
  const session = Math.max(1, page.session);
  if (text) {
    page.chronicle.unshift({ title: `Встреча ${session}`, text });
    page.chronicle.splice(MAX_CHRONICLE);
  }
  page.session = session + 1;
  page.story.text = '';
}

/** Место блока, которому мастер его ещё не выбрал. */
const defaultPlace = (id: string): Place => ({ id, x: 460, y: 280, width: 520 });

/** Все блоки страницы, которые мастер не скрыл. */
export const listBlockIds = (page: Page): string[] => [
  ...PARTS.filter((part) => !page.hidden.includes(part)),
  ...page.extras.map(({ id }) => id),
];

/** Места видимых блоков в своей расстановке, нижние слои первыми. `null` — стоят по пресету. */
export function listPlaces(page: Page): Place[] | null {
  const layout = page.layouts[page.preset];
  if (!layout) return null;
  const visible = listBlockIds(page);
  const placed = layout.filter(({ id }) => visible.includes(id));
  const missing = visible.filter((id) => !placed.some((place) => place.id === id));
  return [...placed, ...missing.map(defaultPlace)];
}

/** Порядок чтения своей расстановки на узком экране: сверху вниз, в строке слева направо. */
export const sortForReading = (places: readonly Place[]): Place[] => {
  const row = ({ y }: Place): number => Math.round(y / 60);
  return [...places].sort((a, b) => row(a) - row(b) || a.x - b.x);
};

/** Ставит блок на место и поднимает его над остальными. */
export function putPlace(page: Page, place: Place): void {
  const layout = page.layouts[page.preset];
  if (!layout) return;
  page.layouts[page.preset] = [...layout.filter(({ id }) => id !== place.id), fitPlace(place)];
}

export function removeExtra(page: Page, extraId: string): void {
  page.extras = page.extras.filter(({ id }) => id !== extraId);
  for (const preset of PRESETS) {
    const layout = page.layouts[preset];
    if (layout) page.layouts[preset] = layout.filter(({ id }) => id !== extraId);
  }
}

export type NoteLink = { id: string; isHidden?: boolean };

function describeButton({ action, target }: ButtonFields, notes: readonly NoteLink[]) {
  if (action === 'link') {
    return isWebAddress(target) ? null : 'нужен адрес, который начинается с http:// или https://';
  }
  const note = notes.find(({ id }) => id === target);
  if (!note) return 'не выбрана запись журнала';
  return note.isHidden ? 'запись журнала скрыта от игроков' : null;
}

/** Что на странице не сработает у игроков. */
export function findProblems(page: Page, notes: readonly NoteLink[]): string[] {
  const buttons: ButtonFields[] = page.hidden.includes('journal') ? [] : [page.journal];
  const problems: string[] = [];
  for (const extra of page.extras) {
    if (extra.kind === 'button') buttons.push(extra);
    if (extra.kind === 'image' && !extra.src.trim()) problems.push('Картинка: файл не выбран');
  }
  for (const button of buttons) {
    const problem = describeButton(button, notes);
    if (problem) problems.push(`Кнопка «${button.label || 'без подписи'}»: ${problem}`);
  }
  return problems;
}
