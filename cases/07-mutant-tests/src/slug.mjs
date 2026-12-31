export function slugify(text) {
  const folded = String(text).normalize('NFD').replace(/\p{Diacritic}/gu, '');
  return folded
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}
