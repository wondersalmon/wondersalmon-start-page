import { runCleanups } from './cleanup';

/**
 * Запускает функцию модуля так, чтобы она всегда убирала за собой: `setup`
 * складывает действия уборки, а сбой посреди запуска снимает уже сделанное.
 */
export function withCleanups(
  setup: (onStop: (cleanup: () => void) => void) => void,
): () => void {
  const cleanups: Array<() => void> = [];
  const stop = () => runCleanups(cleanups.splice(0).reverse());

  try {
    setup((cleanup) => cleanups.push(cleanup));
  } catch (error) {
    stop();
    throw error;
  }
  return stop;
}
