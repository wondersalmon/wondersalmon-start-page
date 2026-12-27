import { shallowRef } from 'vue';

import type { PageApi } from './api';
import { createId } from './page';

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

export interface Departure {
  id: string;
  sceneId: string;
}

const MOVED_KEY = 'vttg-start-page:moved';
const RETURN_PATIENCE = 3000;

function readMoved(): string | null {
  try {
    return sessionStorage.getItem(MOVED_KEY);
  } catch {
    return null;
  }
}

function rememberMove(id: string): void {
  try {
    sessionStorage.setItem(MOVED_KEY, id);
  } catch {
    // Переход уже состоялся, даже если браузер не разрешил его запомнить.
  }
}

export function createScreenTravel(api: PageApi, isGM: boolean) {
  const travel = createTravel(api);
  const isTravelling = shallowRef(false);
  let current: string | undefined;
  let stopped = false;

  async function follow({ id, sceneId }: Departure, isLate: boolean): Promise<void> {
    if (readMoved() === id) return;
    if (isLate) {
      const isBack = await travel.settle(RETURN_PATIENCE);
      if (stopped || current !== id || isBack === null) return;
      if (isBack) {
        rememberMove(id);
        return;
      }
    }
    isTravelling.value = true;
    const moved = await travel.go(sceneId);
    if (stopped || current !== id || moved === null) return;
    isTravelling.value = false;
    if (moved) rememberMove(id);
    else api.notifications.info('Сцена не открылась', 'Попросите мастера перенести вас на карту');
  }

  return {
    isTravelling,
    receive(next: Departure | null, isLate: boolean): void {
      if (isGM || stopped || next?.id === current) return;
      current = next?.id;
      travel.cancel();
      isTravelling.value = false;
      if (next) void follow(next, isLate);
    },
    stop(): void {
      stopped = true;
      travel.cancel();
      isTravelling.value = false;
    },
  };
}

/** Открывает сцену игрокам и объявляет перевод для выбранного показа. */
export async function startTravel(
  api: PageApi,
  sceneId: string,
  announce: (departure: Departure) => Promise<boolean>,
  /** Ведёт ли на эту сцену чужой перевод. */
  isSceneUsed: (own: Departure) => boolean,
  isStopped: () => boolean,
): Promise<boolean> {
  const scene = api.scene.getAllScenes().find(({ id }) => id === sceneId);
  if (!scene) throw new Error('Такой сцены больше нет');

  const { visibility } = scene;
  const isClosed = visibility !== 'navigable';
  if (isClosed) api.scene.updateScene(sceneId, { visibility: 'navigable' });
  const departure = { id: createId(), sceneId };
  let moved = false;
  try {
    moved = await announce(departure);
  } finally {
    if (!moved && isClosed && !isSceneUsed(departure)) {
      api.scene.updateScene(sceneId, { visibility: visibility ?? 'hidden' });
    }
  }
  if (!moved || isStopped()) return false;
  // Другой мастер мог откатить свой перевод на эту же сцену.
  api.scene.updateScene(sceneId, { visibility: 'navigable' });
  if (!api.scene.openScene(sceneId)) {
    api.notifications.info('Игроки переведены', 'У вас сцена не открылась, откройте её сами');
  }
  return true;
}
