import { existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
if (!existsSync('dist/server/index.js') || !existsSync('dist/web/index.html')) {
  console.warn('Missing build output. Running the campaign build before starting.');
  execFileSync('npm', ['run', 'build'], { stdio: 'inherit' });
}
