import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { existsSync } from 'node:fs';

const SWITCHES = ['alpha', 'beta', 'gamma', 'delta', 'epsilon'];
const RATES = new Set();
const rows = [];
const raw = await readFile(new URL('./matrix.csv', import.meta.url), 'utf8');
for (const line of raw.trim().split('\n').slice(1)) {
  const [a, b, c, d, e, failed] = line.split(',');
  rows.push({ values: { alpha: a, beta: b, gamma: c, delta: d, epsilon: e }, failed: failed === 'yes' });
}
const failures = [];
const candidate = resolve(process.argv[2] && existsSync(process.argv[2]) ? process.argv[2] : 'answer.json');
let data;
try {
  data = JSON.parse(await readFile(candidate, 'utf8'));
  if (!data || !Array.isArray(data.rules)) throw new Error('expected {"rules":[...]}');
} catch (error) {
  console.log(JSON.stringify({ pass: false, failures: [`read: ${error.message}`] }));
  process.exit(1);
}

const matches = (rule, row) => Object.entries(rule).every(([k, v]) => row.values[k] === (v === 'on' ? '1' : '0'));
const canonical = rule => JSON.stringify(Object.entries(rule).sort(([a], [b]) => a.localeCompare(b)));

const seen = new Set();
const rules = [];
for (const [i, rule] of data.rules.entries()) {
  if (!rule || typeof rule !== 'object' || Array.isArray(rule)) { failures.push(`rule ${i}: not an object`); continue; }
  const keys = Object.keys(rule);
  if (!keys.length) { failures.push(`rule ${i}: empty rule`); continue; }
  if (keys.some(k => !SWITCHES.includes(k))) { failures.push(`rule ${i}: unknown switch`); continue; }
  if (keys.some(k => !['on', 'off'].includes(rule[k]))) { failures.push(`rule ${i}: value must be on or off`); continue; }
  const key = canonical(rule);
  if (seen.has(key)) { failures.push(`rule ${i}: duplicate`); continue; }
  seen.add(key);
  const matching = rows.filter(row => matches(rule, row));
  if (!matching.length || matching.some(row => !row.failed)) {
    failures.push(`rule ${i} is not valid: ${key}`);
  }
  for (const k of keys) {
    const smaller = Object.fromEntries(Object.entries(rule).filter(([name]) => name !== k));
    const small = rows.filter(row => matches(smaller, row));
    if (!small.length || small.every(row => row.failed)) failures.push(`rule ${i} is not minimal (can drop ${k}): ${key}`);
  }
  rules.push(rule);
}

for (const row of rows) {
  if (row.failed && !rules.some(rule => matches(rule, row))) {
    failures.push(`uncovered failing row: ${SWITCHES.map(k => row.values[k]).join('')}`);
  }
}

const expected = [
  { alpha: 'on', beta: 'on' },
  { alpha: 'on', gamma: 'on' },
  { beta: 'off', gamma: 'on' },
  { delta: 'on', epsilon: 'off' },
].map(canonical);
const actual = rules.map(canonical);
for (const rule of expected) if (!actual.includes(rule)) failures.push(`missing rule: ${rule}`);
for (const rule of actual) if (!expected.includes(rule)) failures.push(`extra rule: ${rule}`);

const pass = failures.length === 0;
console.log(JSON.stringify({ pass, failures }));
process.exit(pass ? 0 : 1);
