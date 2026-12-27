/** Выполняет действия по порядку. Уже начатое действие само проверяет, когда ему остановиться. */
export function createQueue() {
  let tail = Promise.resolve();
  let isStopped = false;

  return {
    enqueue(action: () => Promise<void>): Promise<void> {
      const result = tail.then(async () => {
        if (isStopped) return;
        try {
          await action();
        } catch (error) {
          if (!isStopped) throw error;
        }
      });
      tail = result.catch(() => {});
      return result;
    },
    stop: () => void (isStopped = true),
  };
}
