export function createCache(loadAsync) {
  const values = new Map();
  const loads = new Map();
  return {
    async get(key) {
      if (values.has(key)) return values.get(key);
      loads.set(key, (loads.get(key) ?? 0) + 1);
      const value = await loadAsync(key);
      values.set(key, value);
      return value;
    },
    invalidate(key) { values.delete(key); },
    stats(key) { return { loads: loads.get(key) ?? 0 }; },
  };
}
