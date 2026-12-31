export function services(store) {
  return {
    lookup({ sku, market, edition }) {
      return { store, sku, market, edition, parts: [{ text: sku }] };
    },
    layout(item, { lang = 'en', tags, caption }) {
      return { item, lang, tags: [...new Set(tags)].sort(),
        heading: caption === undefined ? { auto: true } : { text: caption } };
    },
    stamp(page, copies) { return { page, copies }; },
  };
}
