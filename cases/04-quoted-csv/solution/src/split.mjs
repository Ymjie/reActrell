export function splitRow(line) {
  if (line === '') return [];
  const fields = [];
  let current = '';
  let quoted = false;
  let quotedField = false;
  let i = 0;
  while (i < line.length) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"') {
        if (line[i + 1] === '"') { current += '"'; i += 2; continue; }
        quoted = false; i++; continue;
      }
      current += ch; i++; continue;
    }
    if (ch === '"' && current.trim() === '') { current = ''; quoted = true; quotedField = true; i++; continue; }
    if (ch === ',') { fields.push(quotedField ? current : current.trim()); quotedField = false; current = ''; i++; continue; }
    current += ch; i++;
  }
  fields.push(quotedField ? current : current.trim());
  return fields;
}
