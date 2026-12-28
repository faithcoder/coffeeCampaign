import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const host = '127.0.0.1',
  servername = 'preview.example.test';
export async function certificate() {
  const folder = await mkdtemp(join(tmpdir(), 'coffee-tls-'));
  try {
    const key = join(folder, 'key.pem'),
      cert = join(folder, 'cert.pem');
    execFileSync(
      'openssl',
      [
        'req',
        '-x509',
        '-newkey',
        'rsa:2048',
        '-nodes',
        '-days',
        '1',
        '-subj',
        `/CN=${servername}`,
        '-addext',
        `subjectAltName=DNS:${servername}`,
        '-keyout',
        key,
        '-out',
        cert,
      ],
      { stdio: 'ignore' },
    );
    return { key: await readFile(key), cert: await readFile(cert) };
  } finally {
    await rm(folder, { force: true, recursive: true });
  }
}
