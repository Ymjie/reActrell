export function createStock() {
  let total = 0;
  const watchers = new Map();
  return {
    total: () => total,
    watch(fn, once = false) {
      watchers.set(fn, once);
      return () => watchers.delete(fn);
    },
    add(delta) {
      total += delta;
      for (const [fn, once] of watchers) {
        fn(total);
        if (once) watchers.delete(fn);
      }
    },
  };
}
