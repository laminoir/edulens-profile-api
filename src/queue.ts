export type RunInOrder = <T>(key: string, task: () => Promise<T>) => Promise<T>;

// Runs tasks with the same key one after another, in the order they were added.
// Different keys do not wait for each other.
export function createOrderedQueue(): RunInOrder {
  const lastTask = new Map<string, Promise<void>>();

  return (key, task) => {
    const result = (lastTask.get(key) ?? Promise.resolve()).then(task);
    // The next task waits for this one, whether it succeeds or fails.
    const settled = result.then(() => {}, () => {});
    lastTask.set(key, settled);
    void settled.then(() => {
      if (lastTask.get(key) === settled) lastTask.delete(key);
    });
    return result;
  };
}

export async function withTimeout<T>(work: Promise<T>, ms: number, onTimeout: () => Error): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(onTimeout()), ms);
  });
  try {
    return await Promise.race([work, timeout]);
  } finally {
    clearTimeout(timer);
  }
}
