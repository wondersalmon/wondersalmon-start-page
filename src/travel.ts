import type { PageApi } from './api';

const RETRY_DELAY = 300;
/** Сцену игрок получает не сразу: сервер присылает её после того, как мастер её открыл. */
const PATIENCE = 20_000;

const wait = (delay: number) => new Promise<void>((resolve) => setTimeout(resolve, delay));

function tryOpen(api: PageApi, sceneId: string): boolean {
  if (!api.scene.getAllScenes().some(({ id }) => id === sceneId)) return false;
  try {
    return api.scene.openScene(sceneId);
  } catch {
    return false;
  }
}

/**
 * Переводит этого участника на сцену. Перенести других VTTG модулю не даёт,
 * поэтому каждый переходит сам, когда мастер подаст сигнал.
 */
export function createTravel(api: PageApi) {
  let turn = 0;

  return {
    /** `null` — переход отменили, `false` — сцена так и не открылась. */
    async go(sceneId: string): Promise<boolean | null> {
      turn += 1;
      const own = turn;
      const deadline = Date.now() + PATIENCE;
      while (Date.now() < deadline) {
        if (tryOpen(api, sceneId)) return true;
        await wait(RETRY_DELAY);
        if (turn !== own) return null;
      }
      // Вкладка могла проспать весь срок, а сцена тем временем пришла.
      return tryOpen(api, sceneId);
    },
    /** Ждёт, пока VTTG вернёт участника на прежнюю сцену. `true` — вернул. */
    async settle(patience: number): Promise<boolean | null> {
      turn += 1;
      const own = turn;
      const deadline = Date.now() + patience;
      while (api.scene.getCurrentScene() === null) {
        if (Date.now() >= deadline) return false;
        await wait(RETRY_DELAY);
        if (turn !== own) return null;
      }
      return true;
    },
    cancel(): void {
      turn += 1;
    },
  };
}
