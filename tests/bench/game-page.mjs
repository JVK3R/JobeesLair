// Times opening a game page in plain Node (every component of GameScreen rendered once, as the render smoke test does),
// for real catalog games, cold then warm, and says where the time goes per part. Node is many times faster than the
// console's interpreter: compare runs with each other, not with the console.
//   node --import ./tests/render/loader.mjs tests/bench/game-page.mjs [--prof]
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { readFileSync, existsSync } from 'node:fs';

globalThis.screen = { width: 1920, height: 1080 };
const repo = process.env.JL_REPO || fileURLToPath(new URL('../..', import.meta.url));
const load = (rel) => import(pathToFileURL(path.join(repo, rel)).href);
const en = (await load('app/i18n/locales/en.json')).default;
(await load('app/i18n/core.js')).configure(() => en, en);
// the bundled release files and pages, as /app0 has them on the console
const fs = {
  exists: (p) => p.startsWith('/app0/') && existsSync(path.join(repo, 'app', p.slice(6))),
  stat: () => null,
  readFile: (p) => { if (p.startsWith('/app0/')) return readFileSync(path.join(repo, 'app', p.slice(6)), 'utf8'); throw new Error(`ENOENT ${p}`); },
  readDir: () => [], writeFile() {}, mkdir() {}, rename() {}, remove() {}, diskUsage: () => ({ free: 1e12, total: 2e12 }),
};
globalThis.__fake = { os: 'ps5', fs, arms: [], exits: [], jobs: [], focused: false,
  queue: { snapshot: () => [], subscribe: () => () => {}, lendNetwork: () => null, transferring: () => false, quietNetwork: (r, work) => work() },
  drives: { roots: ['/data'], ready: true, usage: { '/data': { free: 1e12, total: 2e12 } } } };

const timing = new Map();
const skipped = new Set();
function render(element) {
  let rendered = 0;
  (function walk(node) {
    if (node == null || typeof node !== 'object') return;
    if (Array.isArray(node)) return node.forEach(walk);
    const { type, props = {} } = node;
    if (typeof props.style === 'function') props.style({ focused: false, pressed: false });
    if (typeof type === 'function') {
      rendered++;
      const start = performance.now();
      let out;
      try {
        out = type(props);
      } catch {
        // a part that needs the navigation stack the stand-ins don't have (the back link): skipped
        skipped.add(type.name || 'anonymous');
        return;
      }
      const own = performance.now() - start;
      const name = type.name || 'anonymous';
      timing.set(name, (timing.get(name) ?? 0) + own);
      return walk(out);
    }
    walk(props.children);
  })(element);
  return rendered;
}
const t0 = performance.now();
const { games } = await load('app/data/catalog.js');
const catalog = await load('app/state/catalog.js');
const tCatalog = performance.now() - t0;
const { GameScreen } = await load('app/game/index.jsx');
const ids = ['PPSA03753', 'PPSA31246', ...games.slice(100, 108).map((g) => g.id)];
const rows = [];
for (const [pass, list] of [['cold', ids], ['warm', ids]]) {
  for (const id of list) {
    const game = catalog.getGame(id);
    if (!game) continue;
    const start = performance.now();
    const n = render({ type: GameScreen, props: { game, download: null, onBack() {}, onOpenGame() {} } });
    rows.push({ pass, id, ms: performance.now() - start, components: n, releases: game.releases.length });
  }
}
console.log(`catalog load: ${tCatalog.toFixed(0)} ms; skipped: ${[...skipped].join(', ') || 'none'}`);
for (const pass of ['cold', 'warm']) {
  const r = rows.filter((row) => row.pass === pass);
  console.log(`${pass}: ${r.map((row) => `${row.id} ${row.ms.toFixed(1)}ms (${row.components} comps, ${row.releases} rel)`).join('; ')}`);
}
// per component, own time (its function body, children excluded), all passes
console.log('own time by component (ms):', [...timing].sort((a, b) => b[1] - a[1]).slice(0, 15).map(([n, ms]) => `${n} ${ms.toFixed(1)}`).join(', '));
