export function createStock() {
  let total = 0;
  const watchers = new Set(), queue = [];
  return {
    total: () => total,
    watch(fn, once = false) {
      const sub = { fn, once };
      watchers.add(sub);
      return () => watchers.delete(sub);
    },
    add(delta) {
      total += delta;
      const recipients = [...watchers];
      for (const sub of recipients) if (sub.once) watchers.delete(sub);
      queue.push({ total, recipients });
      if (queue.length > 1) return;
      const errors = [];
      for (const event of queue) {
        for (const { fn } of event.recipients) {
          try { fn(event.total); } catch (e) { errors.push(e); }
        }
      }
      queue.length = 0;
      if (errors.length) throw new AggregateError(errors);
    },
  };
}
