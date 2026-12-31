import { typeset } from './type.mjs';
import { paint } from './paint.mjs';

export function createStudio() {
  const layouts = new Map();
  let builds = 0;
  return {
    stats: () => ({ builds }),
    preview(job) {
      const key = JSON.stringify([job.title, job.subtitle, job.width]);
      if (!layouts.has(key)) {
        builds++;
        layouts.set(key, typeset(job));
      }
      return layouts.get(key).map(line => paint(line, job.theme));
    },
  };
}
