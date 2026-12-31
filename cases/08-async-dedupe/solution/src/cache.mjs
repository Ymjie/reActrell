export function createCache(loadAsync) {
  const values = new Map();
  const inFlight = new Map();
  const loads = new Map();
  return {
    get(key) {
      if (values.has(key)) return Promise.resolve(values.get(key));
      const pending = inFlight.get(key);
      if (pending) return pending;
      loads.set(key, (loads.get(key) ?? 0) + 1);
      const promise = Promise.resolve()
        .then(() => loadAsync(key))
        .then(value => {
          if (inFlight.get(key) === promise) {
            inFlight.delete(key);
            values.set(key, value);
          }
          return value;
        }, error => {
          if (inFlight.get(key) === promise) inFlight.delete(key);
          throw error;
        });
      inFlight.set(key, promise);
      return promise;
    },
    invalidate(key) {
      values.delete(key);
      inFlight.delete(key);
    },
    stats(key) { return { loads: loads.get(key) ?? 0 }; },
  };
}
