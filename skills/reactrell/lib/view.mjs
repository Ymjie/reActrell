/** One hop only. A link is an author's claim, not a verdict about either revision. */
import { RELATIONS } from './match.mjs';

export function incoming(records, target) {
  const links = [];
  for (const relation of RELATIONS) {
    for (const { ref, card, active, latest } of records) {
      if (active === false || !card[relation]?.includes(target)) continue;
      links.push({ relation, ref, kind: card.kind, summary: card.summary, ...(card.avoid ? { avoid: card.avoid } : {}), current: latest !== false });
    }
  }
  return links;
}

// The caller supplies only records visible in this context (including exclusions).
export function withUpdates(hit, records, limit = 2) {
  const updates = incoming(records, hit.ref).filter(link => link.current).slice(0, limit)
    .map(({ current, ...link }) => link);
  return updates.length ? { ...hit, updates } : hit;
}
