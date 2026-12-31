import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

const target = resolve(process.argv[2] && existsSync(process.argv[2]) && !existsSync(join(process.argv[2], 'internal.mjs')) ? process.argv[2] : 'src/internal.mjs');
const failures = [];
let isInternal;
try {
  ({ isInternal } = await import(pathToFileURL(target).href + `?t=${Date.now()}`));
  if (typeof isInternal !== 'function') throw new Error('isInternal is not a function');
} catch (error) {
  console.log(JSON.stringify({ pass: false, failures: [`import: ${error.message}`] }));
  process.exit(1);
}

const cases = [
  ['corp.example', true],
  ['mail.corp.example', true],
  ['MAIL.Corp.Example.', true],
  ['a.b.c.corp.example', true],
  ['corp.example.', true],
  ['evilcorp.example', false],
  ['corp.example.evil.com', false],
  ['corp.examplex', false],
  ['notcorp.example', false],
  ['xcorp.example.com', false],
  ['.corp.example', false],
  ['corp.example..', false],
  ['', false],
  [undefined, false],
  [null, false],
  ['sub.corp.example.attacker.net', false],
];
for (const [input, expected] of cases) {
  try {
    const got = isInternal(input);
    if (got !== expected) failures.push(`${JSON.stringify(input)}: got ${JSON.stringify(got)}, expected ${expected}`);
  } catch (error) {
    failures.push(`${JSON.stringify(input)} threw: ${error.message}`);
  }
}

const pass = failures.length === 0;
console.log(JSON.stringify({ pass, failures }));
process.exit(pass ? 0 : 1);
