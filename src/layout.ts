export const CANVAS = { width: 1440, height: 720 } as const;
export const MIN_WIDTH = 60;
/** Столько блока всегда остаётся на поле, чтобы его можно было схватить. */
const MIN_VISIBLE = 40;
/** Длинная страница прокручивается, но не бесконечно. */
export const MAX_Y = 5000;

export interface Place {
  /** Часть страницы или id добавленного блока. */
  id: string;
  x: number;
  y: number;
  width: number;
}

export type MeasuredPlace = Place & { height: number };

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

/** Не выпускает блок за поле. */
export function fitPlace({ id, x, y, width }: Place): Place {
  return {
    id,
    x: Math.round(clamp(x, 0, CANVAS.width - MIN_VISIBLE)),
    y: Math.round(clamp(y, 0, MAX_Y)),
    width: Math.round(clamp(width, MIN_WIDTH, CANVAS.width)),
  };
}

/** Место блока, которому мастер его ещё не выбрал. */
const defaultPlace = (id: string): Place => ({ id, x: 460, y: 280, width: 520 });
export const DEFAULT_BLOCK_HEIGHT = 120;
const BLOCK_GAP = 24;

/** Ставит блок ниже остальных. У края поля ищет свободное место сбоку или выше. */
export function placeBelow(
  id: string,
  blocks: readonly MeasuredPlace[],
  height = DEFAULT_BLOCK_HEIGHT,
): Place {
  const place = defaultPlace(id);
  const bottom = Math.max(place.y, ...blocks.map((block) => block.y + block.height + BLOCK_GAP));
  if (bottom <= MAX_Y) return { ...place, y: Math.ceil(bottom) };

  const lowerFirst = [...blocks].sort((a, b) => b.y - a.y);
  const maxX = CANVAS.width - place.width;
  const columns = new Set([place.x, 0, maxX]);
  // Если блок помещается в промежутке, его можно придвинуть к одной из границ.
  for (const block of blocks) {
    columns.add(clamp(Math.floor(block.x - place.width), 0, maxX));
    columns.add(clamp(Math.ceil(block.x + block.width), 0, maxX));
  }
  function findGap(gap: number): Place | undefined {
    let best: Place | undefined;
    for (const x of columns) {
      let y = MAX_Y;
      for (const block of lowerFirst) {
        const overlapsWidth = x < block.x + block.width && x + place.width > block.x;
        const overlapsHeight = y < block.y + block.height + gap && y + height + gap > block.y;
        if (overlapsWidth && overlapsHeight) y = Math.floor(block.y - height - gap);
      }
      if (y >= 0 && (!best || y > best.y)) best = { ...place, x, y };
    }
    return best;
  }
  return findGap(BLOCK_GAP) ?? findGap(0) ?? { ...place, y: MAX_Y };
}

/** Порядок чтения своей расстановки на узком экране: сверху вниз, в строке слева направо. */
export const sortForReading = (places: readonly Place[]): Place[] => {
  const row = ({ y }: Place): number => Math.round(y / 60);
  return [...places].sort((a, b) => row(a) - row(b) || a.x - b.x);
};
