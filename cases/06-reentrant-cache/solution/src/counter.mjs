export function createCounter({ load }) {
  let cached;
  let hasCache = false;
  let loads = 0;
  let generation = 0;
  return {
    get() {
      if (hasCache) return cached;
      loads++;
      const myGeneration = generation;
      const value = load();
      if (generation === myGeneration) { cached = value; hasCache = true; }
      return value;
    },
    invalidate() { cached = undefined; hasCache = false; generation++; },
    stats() { return { loads }; },
  };
}
