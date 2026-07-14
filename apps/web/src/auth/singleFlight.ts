export interface KeyedSingleFlight<T> {
  run(key: string, task: () => Promise<T>): Promise<T>;
}

export function createKeyedSingleFlight<T>(): KeyedSingleFlight<T> {
  let current: { readonly key: string; readonly promise: Promise<T> } | null = null;

  return {
    run(key, task) {
      if (!current || current.key !== key) {
        current = { key, promise: task() };
      }
      return current.promise;
    },
  };
}
