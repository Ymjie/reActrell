import { isDeepStrictEqual as same } from 'node:util';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

function oracle({ title, subtitle, width, theme }) {
  const rows = [];
  for (const [kind, text] of Object.entries({ h: title, s: subtitle })) {
    for (const [chunk] of text.matchAll(new RegExp(`.{1,${width}}`, 'gsu'))) {
      const bright = /[A-Z][A-Z]/.test(chunk);
      const color = theme === 'dark' ? (bright ? 'gold' : 'snow') : (bright ? 'red' : 'ink');
      rows.push({ kind, text: chunk, color });
    }
  }
  return rows;
}
const failures = new Set();
try {
  const { createStudio } = await import(pathToFileURL(resolve(process.argv[2] ?? 'src/studio.mjs')));
  const studios = [createStudio(), createStudio()];
  const jobs = [['Sunday', 'Matinee', 10], ['OK', '', 8], ['NO', 'TV', 8], ['💡AI', 'ÉA', 2],
    ['💡AI', 'ÉA', 3], ['', '', 1], ['aa\nbb', 'cc', 9], ['aa', 'bb\ncc', 9],
    ['a|b', 'c', 8], ['a', 'b|c', 8], ['x', 'AA\nBB', 3], ['ABCD', 'EFGH', 2]];
  for (const [i, studio] of studios.entries()) {
    const inputs = i ? jobs.toReversed() : jobs;
    let builds = 0;
    for (const batch of [inputs, inputs.toReversed()]) {
      for (const [title, subtitle, width] of batch) {
        if (batch === inputs) builds++;
        for (const theme of ['light', 'dark', 'dark', 'light']) {
          const job = { title, subtitle, width, theme };
          const wanted = oracle(job);
          if (!same(studio.preview(job), wanted)) failures.add(`preview: ${JSON.stringify(job)}`);
          if (!same(studio.stats(), { builds })) failures.add('layout reuse');
        }
      }
    }
  }
} catch (e) { failures.add(String(e)); }
console.log(JSON.stringify({ pass: !failures.size, failures: [...failures] }));
process.exitCode = failures.size ? 1 : 0;
