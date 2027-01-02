import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, mkdir, mkdtemp, open, readdir, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';

export function requireThat(ok, message) {
  if (!ok) throw new Error(message);
}

export async function stat(path) {
  try { return await lstat(path); }
  catch (e) { if (e.code === 'ENOENT') return null; throw e; }
}

// Never create a directory through a symlink in a managed project path.
export async function directory(root, sub, create = false) {
  const rel = relative(root, resolve(root, sub));
  requireThat(!isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + sep), `Outside project: ${sub}`);
  let path = root;
  for (const name of rel.split(sep).filter(Boolean)) {
    path = join(path, name);
    if (create) {
      try { await mkdir(path); }
      catch (e) { if (e.code !== 'EEXIST') throw e; }
    }
    const info = await stat(path);
    if (!info) return null;
    requireThat(info.isDirectory(), `Expected a regular directory, not a link: ${path}`);
  }
  return path;
}

export async function rootAt(path) {
  const root = await realpath(path);
  requireThat((await lstat(root)).isDirectory(), `Not a directory: ${path}`);
  return root;
}

export function projectPath(root, path) {
  if (typeof path !== 'string' || !path || path.length > 4096 || path.includes('\0')) return;
  const rel = relative(root, resolve(root, path));
  if (!rel || rel === '..' || rel.startsWith('..' + sep) || isAbsolute(rel)) return;
  return rel.split(sep).join('/');
}

export function isWorkshopPath(path) {
  return path === '.actrell' || !!path?.startsWith('.actrell/');
}

// A tool may report an absolute path under an alias, or a path not on disk yet.
// Resolve its nearest existing parent; do not treat a broken link as a missing path.
export async function canonicalProjectPath(root, cwd, path) {
  if (typeof path !== 'string' || !path || path.length > 4096 || path.includes('\0')) return;
  let cursor = resolve(cwd, path);
  const missing = [];
  try {
    while (true) {
      try {
        const actual = await realpath(cursor);
        if (missing.length && !(await lstat(actual)).isDirectory()) return;
        return projectPath(root, join(actual, ...missing.reverse()));
      } catch (e) {
        if (e.code !== 'ENOENT' || await stat(cursor)) return;
        const parent = dirname(cursor);
        if (parent === cursor) return;
        missing.push(relative(parent, cursor));
        cursor = parent;
      }
    }
  } catch {
    // Fail quietly when the path is inaccessible or changed during resolution.
    return undefined;
  }
}

export async function bytes(path, max) {
  function validate(info) {
    requireThat(info.isFile(), `Expected a regular file (not a symlink or directory): ${path}`);
    requireThat(info.nlink === 1, `Hard links are not supported (${info.nlink} links): ${path}`);
    requireThat(info.size <= max, `File exceeds byte limit (${info.size} > ${max}): ${path}`);
  }
  validate(await lstat(path));
  const file = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
  try {
    const info = await file.stat();
    validate(info);
    const data = Buffer.allocUnsafe(info.size + 1);
    let size = 0;
    while (size < data.length) {
      const { bytesRead } = await file.read(data, size, data.length - size);
      if (!bytesRead) break;
      size += bytesRead;
    }
    const after = await file.stat();
    requireThat(size === info.size && after.mtimeMs === info.mtimeMs && after.ctimeMs === info.ctimeMs,
      `File changed during read: ${path}`);
    return data.subarray(0, size);
  } finally {
    await file.close();
  }
}

export function hash(data) {
  return createHash('sha256').update(data).digest('hex');
}

// A small source bundle, not a copy of the working tree. Reject ambiguous omissions.
export async function bundle(root) {
  const files = new Map();
  let remaining = 8 * 1024 * 1024;
  let folders = 0;
  async function walk(folder, prefix, depth) {
    requireThat(++folders <= 128, 'Bundle exceeds 128 directories');
    const entries = await readdir(folder, { withFileTypes: true });
    entries.sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
    for (const entry of entries) {
      const name = entry.name;
      requireThat(!name.startsWith('.') && !/[/\\:\x00-\x1f]/.test(name) &&
        !/^(node_modules|__pycache__|id_rsa|id_ed25519|credentials\.json)$|\.(pem|key|p12)$/i.test(name),
        `Remove hidden, generated or sensitive files before publishing: ${prefix}${name}`);
      const path = join(folder, name);
      if (entry.isDirectory()) {
        requireThat(depth < 12, 'Bundle nesting exceeds 12');
        await walk(path, prefix + name + '/', depth + 1);
      } else {
        requireThat(files.size < 128, 'Bundle exceeds 128 files');
        const data = await bytes(path, remaining);
        files.set(prefix + name, data);
        remaining -= data.length;
      }
    }
  }
  await walk(root, '', 0);
  return files;
}

export function manifest(files) {
  return Object.fromEntries([...files.keys()].sort().map(name => [name, hash(files.get(name))]));
}

export async function writeBundle(folder, files) {
  for (const [name, data] of files) {
    requireThat(!isAbsolute(name) && !name.split(/[\\/]/).some(s => !s || s === '.' || s === '..'), `Unsafe bundle name: ${name}`);
    const path = join(folder, name);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, data, { flag: 'wx' });
  }
}

// Every managed publication has at least one file. Concurrent renames to the same
// revision cannot replace a nonempty directory. Incomplete stages aren't visible.
export async function putDirectory(root, target, files) {
  const dest = resolve(root, target);
  const rel = relative(root, dest);
  requireThat(rel && !isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + sep), `Outside project: ${target}`);
  const parent = await directory(root, dirname(target), true);
  requireThat(files.size > 0 && !(await stat(dest)), `Already exists: ${target}`);
  const stage = await mkdtemp(join(parent, '.reactrell-'));
  try {
    await writeBundle(stage, files);
    requireThat(!(await stat(dest)), `Already exists: ${target}`);
    await rename(stage, dest);
  } finally {
    await rm(stage, { recursive: true, force: true });
  }
}
