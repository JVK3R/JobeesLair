// Runs every render test (npm run test:render), each in its own process, even when one fails, then reports them all.
// The exit code is 1 when any failed.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const tests = ['links.mjs', 'smoke.mjs', 'update.mjs', 'catalog.mjs'];
const results = tests.map((name) => {
  console.log(`\n=== ${name}`);
  const started = Date.now();
  const run = spawnSync(process.execPath, ['--import', './tests/render/loader.mjs', path.join(here, name)], { stdio: 'inherit', cwd: path.join(here, '..', '..') });
  return { name, code: run.status ?? 1, seconds: ((Date.now() - started) / 1e3).toFixed(1) };
});
console.log('\n=== render tests');
for (const { name, code, seconds } of results) console.log(`${code === 0 ? 'PASS' : `FAIL (exit ${code})`}  ${name}  ${seconds} s`);
process.exitCode = results.every(({ code }) => code === 0) ? 0 : 1;
