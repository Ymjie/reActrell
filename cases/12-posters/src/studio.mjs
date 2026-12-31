import { typeset } from './type.mjs';
import { paint } from './paint.mjs';

export function createStudio() {
  const layouts = new Map();
  let builds = 0;
  return {
    stats: () => ({ builds }),
    preview(job) {
      const key = [job.title, job.subtitle, job.width].join('\n');
      if (!layouts.has(key)) {
        builds++;
        layouts.set(key, typeset(job).map(line => paint(line, job.theme)));
      }
      return layouts.get(key);
    },
  };
}
