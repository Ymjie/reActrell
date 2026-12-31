import { createStudio } from './src/studio.mjs';
const studio = createStudio();
const poster = { title: 'Sunday', subtitle: 'Matinee', width: 10, theme: 'light' };
console.log(studio.preview(poster));
console.log(studio.preview({ ...poster, theme: 'dark' }));
