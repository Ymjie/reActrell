export function createPrinter(stages) {
  const items = new Map(), pages = new Map();
  return function print(job) {
    const itemKey = JSON.stringify([job.sku, job.market, job.edition]);
    if (!items.has(itemKey)) items.set(itemKey, stages.lookup(job));
    const layoutKey = JSON.stringify([itemKey, job.lang ?? 'en', [...new Set(job.tags)].sort(), job.caption]);
    if (!pages.has(layoutKey)) pages.set(layoutKey, stages.layout(items.get(itemKey), job));
    return stages.stamp(structuredClone(pages.get(layoutKey)), job.copies);
  };
}
