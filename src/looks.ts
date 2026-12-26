import type { Page, Preset } from './page';

/** Цвета, которые предлагает редактор. Свой тоже можно. */
export const ACCENTS = [
  { value: '#d4a24e', name: 'Золотой' },
  { value: '#7fc4c9', name: 'Ледяной' },
  { value: '#e0705c', name: 'Алый' },
  { value: '#93b86a', name: 'Зелёный' },
] as const;

/** Фон и цвет, задуманные для пресета. */
const LOOKS: Record<Preset, { background: string; accent: string }> = {
  poster: { background: 'hills', accent: '#d4a24e' },
  desk: { background: 'wood', accent: '#d4a24e' },
  book: { background: 'hills', accent: '#e0705c' },
  column: { background: 'stars', accent: '#7fc4c9' },
  campfire: { background: 'forest', accent: '#d4a24e' },
};

/** Меняет пресет. Фон и цвет меняет вместе с ним, только если мастер их не трогал. */
export function applyPreset(page: Page, preset: Preset): void {
  const before = LOOKS[page.preset];
  if (page.background === before.background) page.background = LOOKS[preset].background;
  if (page.accent === before.accent) page.accent = LOOKS[preset].accent;
  page.preset = preset;
}
