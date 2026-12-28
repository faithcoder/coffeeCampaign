import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cp, lstat, mkdir, mkdtemp, readFile, readdir, rename, rm } from 'node:fs/promises';
import path from 'node:path';

const releases = path.resolve('private/releases');
const entries = [
  'package.json',
  'package-lock.json',
  'migrations',
  'scripts/ensure-build.mjs',
  'dist/server',
  'dist/web',
];

async function digest(root, paths) {
  const hash = createHash('sha256');
  async function visit(name) {
    const file = path.join(root, name);
    const stat = await lstat(file);
    if (stat.isDirectory()) {
      for (const child of (await readdir(file)).sort()) await visit(path.join(name, child));
    } else {
      assert.ok(stat.isFile(), 'Only regular files can be archived');
      const checksum = createHash('sha256')
        .update(await readFile(file))
        .digest('hex');
      hash.update(JSON.stringify([name, checksum]));
    }
  }
  for (const entry of paths) await visit(entry);
  return hash.digest('hex');
}

export async function archive() {
  process.umask(0o077);
  await mkdir(releases, { recursive: true });
  const staging = await mkdtemp(path.join(releases, 'build-'));
  try {
    for (const entry of entries) await cp(entry, path.join(staging, entry), { recursive: true });
    const id = await digest(staging, ['.']);
    assert.equal(id, await digest('.', entries.slice().sort()));
    const target = path.join(releases, id);
    if ((await readdir(releases)).includes(id)) assert.equal(await digest(target, ['.']), id);
    else await rename(staging, target);
    return id;
  } finally {
    await rm(staging, { force: true, recursive: true });
  }
}

export async function previousBuild(id) {
  assert.match(id ?? '', /^[a-f0-9]{64}$/, 'Pass the archived SHA-256 release ID');
  const dir = path.join(releases, id);
  assert.equal(await digest(dir, ['.']), id, 'Archived release has changed');
  const shared = ['package-lock.json', 'migrations'];
  assert.equal(await digest(dir, shared), await digest('.', shared), 'Dependencies or migrations differ');
  const app = ['dist/server', 'dist/web'];
  assert.notEqual(
    await digest(dir, app),
    await digest('.', app),
    'Build a distinct candidate before rehearsing rollback',
  );
  return dir;
}
