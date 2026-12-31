import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cp, readFile, readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { project, repo } from './util.mjs';

const casesDir = join(repo, 'cases');
const manifestPath = join(casesDir, 'MANIFEST.sha256');

function verify(caseDir, cwd) {
  const args = [join(caseDir, 'verify.mjs')];
  const env = { ...process.env, TMPDIR: cwd, TEMP: cwd, TMP: cwd };
  delete env.NODE_TEST_CONTEXT; // a nested `node --test` otherwise reports to the outer runner and exits 0
  const run = spawnSync(process.execPath, args, { cwd, encoding: 'utf8', timeout: 20000, env });
  assert.ifError(run.error);
  assert.ok([0, 1].includes(run.status), run.stderr);
  const result = JSON.parse(run.stdout);
  assert.equal(result.pass, run.status === 0, run.stderr);
  assert.ok(Array.isArray(result.failures));
  assert.equal(result.failures.length === 0, result.pass);
  return result;
}

async function listFiles(dir, prefix = '') {
  const out = [];
  for (const entry of (await readdir(dir, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
    if (entry.name.startsWith('.')) continue;
    const rel = prefix + entry.name;
    if (entry.isDirectory()) out.push(...await listFiles(join(dir, entry.name), rel + '/'));
    else out.push(rel);
  }
  return out;
}

function digest(text) {
  return createHash('sha256').update(text).digest('hex');
}

test('frozen cases: every reference solution passes and every initial state fails', async t => {
  const names = (await readdir(casesDir, { withFileTypes: true })).filter(e => e.isDirectory()).map(e => e.name).sort();
  assert.ok(names.length >= 3, 'expected at least three frozen cases');
  for (const name of names) {
    const dir = join(casesDir, name);
    await t.test(name, async sub => {
      const copied = await project(sub);
      await cp(dir, copied, { recursive: true, filter: path =>
        path !== join(dir, 'solution') && path !== join(dir, 'verify.mjs') });
      assert.equal(verify(dir, copied).pass, false, 'initial state must fail, or the case is trivial');
      await cp(join(dir, 'solution'), copied, { recursive: true });
      const solved = verify(dir, copied);
      assert.equal(solved.pass, true, `solution must pass: ${JSON.stringify(solved.failures)}`);
    });
  }
});

test('frozen cases match MANIFEST.sha256; edits require re-freezing with a note', async () => {
  const manifest = await readFile(manifestPath, 'utf8');
  const recorded = new Map(manifest.trim().split('\n').filter(Boolean).map(line => {
    const [hash, rel] = [line.slice(0, 64), line.slice(66)];
    return [rel, hash];
  }));
  const actual = new Map();
  for (const name of (await readdir(casesDir, { withFileTypes: true })).filter(e => e.isDirectory()).map(e => e.name)) {
    for (const file of await listFiles(join(casesDir, name))) {
      const rel = `cases/${name}/${file}`;
      actual.set(rel, digest(await readFile(join(casesDir, name, file))));
    }
  }
  for (const name of ['README.md']) actual.set(`cases/${name}`, digest(await readFile(join(casesDir, name))));
  for (const file of await listFiles(join(repo, 'holdout'))) {
    actual.set(`holdout/${file}`, digest(await readFile(join(repo, 'holdout', file))));
  }
  const changed = [...actual].filter(([rel, hash]) => recorded.get(rel) !== hash).map(([rel]) => rel);
  const missing = [...recorded.keys()].filter(rel => !actual.has(rel));
  assert.deepEqual(changed, [], 'files changed or unlisted in the frozen manifest');
  assert.deepEqual(missing, [], 'manifest lists files that no longer exist');
});

test('holdout cases keep a fixed shape', async () => {
  const data = JSON.parse(await readFile(join(repo, 'holdout/cases.json'), 'utf8'));
  assert.ok(Array.isArray(data.cases) && data.cases.length >= 3);
  for (const item of data.cases) {
    assert.match(item.id, /^[a-z0-9-]+$/);
    assert.equal(typeof item.prompt, 'string');
    assert.equal(typeof item.setup, 'string');
    assert.deepEqual(Object.keys(item.rubric).sort(), ['0', '1', '2']);
  }
  assert.ok(data.cases.some(c => c.id === 'transfer-wording'));
  assert.ok(data.cases.some(c => c.id === 'misleading-analogy'));
});
