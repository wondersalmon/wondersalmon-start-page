import forest from './art/forest.webp';
import hills from './art/hills.webp';
import stars from './art/stars.webp';
import wood from './art/wood.webp';

/** Фоны самого модуля. В странице хранится `id`, а не адрес. */
export const backgrounds = [
  { id: 'hills', name: 'Горы', url: hills },
  { id: 'stars', name: 'Звёзды', url: stars },
  { id: 'wood', name: 'Доски', url: wood },
  { id: 'forest', name: 'Лес', url: forest },
] as const;
