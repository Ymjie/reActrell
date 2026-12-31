export function typeset({ title, subtitle, width }) {
  const lines = [];
  for (const [kind, value] of [['h', title], ['s', subtitle]]) {
    const chars = [...value];
    for (let i = 0; i < chars.length; i += width) {
      lines.push({ kind, text: chars.slice(i, i + width).join('') });
    }
  }
  return lines;
}
