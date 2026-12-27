const CHANNEL = 'vttg-start-page:ready:';

/**
 * Общая отметка готовности у вкладок одного участника. Канал не выходит за пределы
 * браузера, поэтому, в отличие от сокета, другой игрок в него не напишет.
 */
export function createTabs(
  userId: string,
  read: () => string | null,
  receive: (ready: string | null) => void,
) {
  if (typeof BroadcastChannel === 'undefined') return null;

  const channel = new BroadcastChannel(CHANNEL + userId);
  const share = (ready: string | null) => channel.postMessage({ ready });
  channel.onmessage = ({ data }: MessageEvent<{ ready?: unknown } | null>) => {
    const ready = data?.ready;
    if (ready === null || typeof ready === 'string') receive(ready);
    // Без отметки пишет новая вкладка: она спрашивает.
    else if (read() !== null) share(read());
  };
  channel.postMessage({});

  return { share, stop: () => channel.close() };
}
