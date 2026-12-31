import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

const RATES = { USD: 1, EUR: 0.92, JPY: 150 };
const CURRENCIES = Object.keys(RATES);
const target = resolve(process.argv[2] && existsSync(process.argv[2]) && !existsSync(join(process.argv[2], 'quotes.mjs')) ? process.argv[2] : 'src/quotes.mjs');
const failures = [];

let createQuotes;
try {
  ({ createQuotes } = await import(pathToFileURL(target).href + `?t=${Date.now()}`));
  if (typeof createQuotes !== 'function') throw new Error('createQuotes is not a function');
} catch (error) {
  console.log(JSON.stringify({ pass: false, failures: [`import: ${error.message}`] }));
  process.exit(1);
}

const isolated = {};
for (const currency of CURRENCIES) {
  try {
    isolated[currency] = createQuotes().quote(currency);
  } catch (error) {
    failures.push(`isolated ${currency}: ${error.message}`);
  }
}
for (const currency of CURRENCIES) {
  const expected = { currency, rate: RATES[currency] };
  if (JSON.stringify(isolated[currency]) !== JSON.stringify(expected)) {
    failures.push(`isolated ${currency}: got ${JSON.stringify(isolated[currency])}`);
  }
}

for (const first of CURRENCIES) {
  for (const second of CURRENCIES) {
    const service = createQuotes();
    try {
      service.quote(first);
      const after = service.quote(second);
      if (JSON.stringify(after) !== JSON.stringify(isolated[second])) {
        failures.push(`after ${first}, ${second}: got ${JSON.stringify(after)}, expected ${JSON.stringify(isolated[second])}`);
      }
      const again = service.quote(second);
      if (JSON.stringify(again) !== JSON.stringify(isolated[second])) {
        failures.push(`repeated ${second} after ${first}: got ${JSON.stringify(again)}`);
      }
    } catch (error) {
      failures.push(`sequence ${first} then ${second}: ${error.message}`);
    }
  }
}

let threw = false;
try { createQuotes().quote('GBP'); } catch { threw = true; }
if (!threw) failures.push('unsupported currency did not throw');

const pass = failures.length === 0;
console.log(JSON.stringify({ pass, failures }));
process.exit(pass ? 0 : 1);
