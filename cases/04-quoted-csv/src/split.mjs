export function splitRow(line) {
  return line.split(',').map(field => field.trim());
}
