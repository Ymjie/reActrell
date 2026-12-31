export function createCounter({ load }) {
  let cached;
  let loads = 0;
  return {
    get() {
      if (cached !== undefined) return cached;
      loads++;
      cached = load();
      return cached;
    },
    invalidate() { cached = undefined; },
    stats() { return { loads }; },
  };
}
