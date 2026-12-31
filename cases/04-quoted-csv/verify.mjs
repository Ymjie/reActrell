import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { existsSync } from 'node:fs';
const target = resolve(process.argv[2] && existsSync(process.argv[2]) && !existsSync(resolve(process.argv[2], 'split.mjs')) ? process.argv[2] : 'src/split.mjs');
const failures = [];
let splitRow;
try {
  ({ splitRow } = await import(pathToFileURL(target).href + `?t=${Date.now()}`));
  if (typeof splitRow !== 'function') throw new Error('splitRow is not a function');
} catch (error) {
  console.log(JSON.stringify({ pass: false, failures: [`import: ${error.message}`] }));
  process.exit(1);
}
const json = v => JSON.stringify(v);
const cases = [
  ['a,b,c', ['a', 'b', 'c']],
  [' a , b ', ['a', 'b']],
  ['"a,b",c', ['a,b', 'c']],
  ['"he said ""hi""",x', ['he said "hi"', 'x']],
  ['" padded ",  x  ', [' padded ', 'x']],
  ['a,,b', ['a', '', 'b']],
  ['a,', ['a', '']],
  ['', []],
  ['a"b,c', ['a"b', 'c']],
  ['"open, field', ['open, field']],
  ['"",x', ['', 'x']],
  ['"a""b"', ['a"b']],
];
for (const [input, expected] of cases) {
  try {
    const got = splitRow(input);
    if (json(got) !== json(expected)) failures.push(`${json(input)}: got ${json(got)}, expected ${json(expected)}`);
  } catch (error) { failures.push(`${json(input)} threw: ${error.message}`); }
}
const pass = failures.length === 0;
console.log(JSON.stringify({ pass, failures }));
process.exit(pass ? 0 : 1);
