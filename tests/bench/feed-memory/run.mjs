// The feed refresh's peak script heap, measured on QuickJS (ps5-react's own copy, the console's engine) with every
// allocation counted. Runs scenario.mjs against app/state as it is in the working tree or at a git revision, a few
// times, and prints each step's peak. The feed is the live catalog as this repository last held it (1177 games).
//
// Run: node tests/bench/feed-memory/run.mjs [--ref <git revision>] [--runs N] [--feed <file>]
// Needs a C compiler and ps5-react/.deps/quickjsSource (fetched by ps5-react's build).
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '../../..');
const args = process.argv.slice(2);
const option = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
const ref = option('--ref', null);
const runs = Number(option('--runs', 3));
const FEED_REVISION = 'a12fcab:catalog/live.jlx';

const quickjs = path.join(repo, 'ps5-react/.deps/quickjsSource');
if (!existsSync(path.join(quickjs, 'quickjs.c'))) throw new Error(`no QuickJS source at ${quickjs}: build ps5-react once first`);
const work = path.join(tmpdir(), 'jobeeslair-feed-memory');
mkdirSync(work, { recursive: true });
const runner = path.join(work, 'peak-heap');
const runnerSource = path.join(here, 'peak-heap.c');
const stamp = createHash('sha256').update(readFileSync(runnerSource)).update(readFileSync(path.join(quickjs, 'quickjs.c'))).digest('hex').slice(0, 16);
if (!existsSync(`${runner}.${stamp}`)) {
  execFileSync('cc', ['-O2', '-D_GNU_SOURCE', '-DQJS_BUILD_LIBC', `-I${quickjs}`, '-o', `${runner}.${stamp}`, runnerSource,
    ...['quickjs.c', 'quickjs-libc.c', 'libregexp.c', 'libunicode.c', 'dtoa.c'].map((file) => path.join(quickjs, file)),
    '-lm', '-lpthread', '-ldl'], { stdio: ['ignore', 'ignore', 'inherit'] });
}

const feed = option('--feed', null) ?? path.join(work, 'live.jlx');
if (!option('--feed', null)) writeFileSync(feed, execFileSync('git', ['-C', repo, 'show', FEED_REVISION], { maxBuffer: 64 << 20 }));

// app/state's modules the feeds need, with 'react' and '@ps5-react/core' pointed at the stub.
const MODULES = ['feeds.js', 'feed-format.js', 'clock.js', 'jlx.js', 'lists-home.js', 'data-dir.js', 'download-sources.js', 'saved.js', 'read-json.js'];
const stage = mkdtempSync(path.join(work, 'stage-'));
for (const name of MODULES) {
  const source = ref ? execFileSync('git', ['-C', repo, 'show', `${ref}:app/state/${name}`], { encoding: 'utf8' })
    : readFileSync(path.join(repo, 'app/state', name), 'utf8');
  writeFileSync(path.join(stage, name), source.replace(/from '(?:react|@ps5-react\/core)'/g, "from './core-stub.js'"));
}
for (const name of ['core-stub.js', 'scenario.mjs']) writeFileSync(path.join(stage, name), readFileSync(path.join(here, name)));

const mib = (bytes) => `${(bytes / 1048576).toFixed(2)} MiB`;
const results = [];
let cache = null;
for (let run = 0; run < runs; run++) {
  const data = mkdtempSync(path.join(work, 'data-'));
  const line = execFileSync(`${runner}.${stamp}`, [path.join(stage, 'scenario.mjs')],
    { env: { ...process.env, FEED_BENCH_DATA: data, FEED_BODY: feed }, encoding: 'utf8' }).trim().split('\n').at(-1);
  results.push(JSON.parse(line));
  const dir = path.join(data, 'JobeesLair/feeds');
  // The file's bytes, but for the time it was written.
  const written = readdirSync(dir).map((file) => readFileSync(path.join(dir, file), 'latin1').replace(/"fetchedAt":"[^"]*"/, '"fetchedAt":""'));
  const digest = createHash('sha256').update(written.join('\n'), 'latin1').digest('hex');
  if (cache && cache !== digest) throw new Error('the cache written differs between runs');
  cache = digest;
  rmSync(data, { recursive: true, force: true });
}
rmSync(stage, { recursive: true, force: true });

const first = results[0];
const same = results.every((result) => JSON.stringify(result) === JSON.stringify(first));
console.log(`app/state from ${ref ?? 'the working tree'}; feed ${path.basename(feed)} (${readFileSync(feed).length} bytes, ${first.games} games); ${runs} runs${same ? ', identical' : ''}`);
for (const [name, label] of [['refresh', 'refresh, no cache'], ['reload', 'cache read at launch'], ['refreshWithCatalog', 'refresh, catalog held']]) {
  const peaks = results.map((result) => result[name].peak);
  console.log(`  ${label.padEnd(24)} peak +${mib(Math.max(...peaks))}${same ? '' : ` (min +${mib(Math.min(...peaks))})`}, retained ${mib(first[name].retained)}`);
}
console.log(`  heap held before the second refresh: ${mib(first.refreshWithCatalog.heldBefore)}`);
console.log(`  cache file sha256 ${cache} (its fetchedAt blanked)`);
if (args.includes('--json')) console.log(JSON.stringify(results));
