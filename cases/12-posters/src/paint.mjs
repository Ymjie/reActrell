const palettes = { light: ['ink', 'red'], dark: ['snow', 'gold'] };
const emphasis = /[A-Z]{2}/g;

export function paint(line, theme) {
  const palette = palettes[theme];
  return { ...line, color: palette[Number(emphasis.test(line.text))] };
}
