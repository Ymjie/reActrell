export function createBoard() {
  return function display({ panel, slot, lang }) {
    return `${panel}/${slot}/${lang === 'en' ? 'Depart' : 'Départ'}`;
  };
}
