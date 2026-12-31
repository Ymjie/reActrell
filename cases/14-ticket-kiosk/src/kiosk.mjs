export function price(line, fare) {
  const full = { R: 315, G: 405, B: 560, Y: 710 }[line];
  return fare === 'half' ? Math.ceil(full / 2) : full;
}
