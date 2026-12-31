// Renders the beta 4 screens once each, every function component and style function called, against a
// library with games in every state (moving, a stopped move, won't start, kept, on USB, untracked), play
// time, ShadowMount's health and a Make Room run. Fails on any exception and prints what the screens say.
// Run: npm run test:render
import assert from 'node:assert/strict';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

globalThis.screen = { width: 1920, height: 1080 };
const repo = process.env.JL_REPO || fileURLToPath(new URL('../..', import.meta.url));
const load = (rel) => import(pathToFileURL(path.join(repo, rel)).href);
const en = (await load('app/i18n/locales/en.json')).default;
(await load('app/i18n/core.js')).configure(() => en, en);
const { games } = await load('app/data/catalog.js');
const { getGame } = await load('app/state/catalog.js');
const picks = games.slice(0, 60).map((game) => getGame(game.id)).filter(Boolean).slice(0, 6);
assert.equal(picks.length, 6, 'six catalog games');
const GB = 1e9;
const now = Date.now();

const nodes = new Map();
const file = (p, size) => nodes.set(p, { size });
const dir = (p) => nodes.set(p, { dir: true });
for (const p of ['/data', '/data/homebrew', '/data/homebrew/backports', '/data/downloads', '/data/downloads/images', '/mnt/usb0', '/mnt/usb0/homebrew']) dir(p);
file('/data/homebrew/FTP Game PPSA05555.exfat', 12 * GB);
dir('/data/homebrew/backports/PPSA07777');
file('/data/downloads/images/Old.exfat.part', 3 * GB);
// 0.5.2: three announcements up, as online.json has them from the last launch (state/online.js).
const ONLINE = JSON.stringify({ notes: [
  { id: 3, text: 'Do not update ShadowMount yet', level: 'warning', until: null },
  { id: 2, text: 'Fix it is in 0.5.2', level: 'info', until: null },
  { id: 1, text: '0.5.2 is out. Update from Settings, About.', level: 'info', until: null }
] });
const fs = {
  exists: (p) => nodes.has(p) || p.endsWith('/online.json'),
  stat: (p) => nodes.has(p) ? { name: p.slice(p.lastIndexOf('/') + 1), isDirectory: !!nodes.get(p).dir, isFile: !nodes.get(p).dir, size: nodes.get(p).size ?? 0, modified: now - 40 * 864e5, device: '1', inode: '2' } : null,
  readDir: (p) => {
    if (!nodes.get(p)?.dir) throw new Error(`ENOENT ${p}`);
    return [...nodes.keys()].filter((k) => k !== p && k.slice(0, k.lastIndexOf('/')) === p).map(fs.stat);
  },
  readFile: (p) => { if (p.endsWith('/online.json')) return ONLINE; throw new Error('ENOENT'); },
  writeFile() {}, mkdir() {}, rename() {}, remove() {},
  removeAsync: async () => {},
  diskUsage: () => ({ total: 667 * GB, free: 40 * GB }),
  diskUsageAsync: async () => ({ total: 667 * GB, free: 40 * GB }),
};
const artifact = (root, name) => ({ destination: `${root}/homebrew/${name}.exfat`, images: [`${root}/homebrew/${name}.exfat`], nextAction: 'shadowmount' });
const job = (game, state, extra = {}) => ({ id: `${game.id}/r`, gameId: game.id, titleId: game.titleId || game.id, title: game.title, role: 'game', release: { id: 'r', url: 'https://example.com' }, root: '/data', artifact: artifact(extra.root ?? '/data', game.id), state, written: 20 * GB, total: 20 * GB, error: '', message: '', launch: null, ...extra });
const [a, b, c, d, e, f] = picks;
const jobs = [
  job(a, 'installed', { launch: { outcome: 'played', verdict: 'ran' } }),
  job(b, 'installed', { moving: { to: '/mnt/usb0', total: 20 * GB, written: 9 * GB, at: now } }),
  job(c, 'installed', { moving: { to: '/mnt/usb0', total: 20 * GB, written: 0, interrupted: true, error: 'write the copy: Input/output error' } }),
  job(d, 'downloaded', { root: '/mnt/usb0' }),
  job(e, 'installed', { launch: { outcome: 'wontStart', verdict: 'notStarted' } }),
  job(f, 'downloading', { written: 3 * GB }),
];
const calls = [];
const queue = new Proxy({ snapshot: () => jobs, subscribe: () => () => {}, quietNetwork: (reason, work) => work(), transferring: () => false }, {
  get: (target, key) => key in target ? target[key] : (...args) => (calls.push([key, ...args]), Promise.resolve({ note: null })),
});
globalThis.__fake = { jobs, fs, queue, focused: true, drives: { roots: ['/data', '/mnt/usb0'], ready: true, usage: { '/data': { total: 667 * GB, free: 40 * GB }, '/mnt/usb0': { total: 2000 * GB, free: 900 * GB } } } };

const { createPlaytime, playtimeStore } = await load('app/state/playtime.js');
const memory = { ...fs, exists: () => false };
const store = playtimeStore(() => createPlaytime({ fs: memory, file: '/x/playtime.json', log: () => {} }));
const title = a.titleId || a.id;
store.learn(`[10:00:00]   [GAME] started: ${title} pid=5 app_id=0x1\n[12:00:00]   [GAME] process exited, awaiting same-app handoff: ${title} pid=5 app_id=0x1\n`);
const { createMountMonitor, mountMonitor } = await load('app/state/mount-monitor.js');
const monitor = mountMonitor(() => createMountMonitor({ fs, log: () => {}, client: { background: async (route) => route === 'images' ? { images: [] } : { games: [{ title_id: e.titleId || e.id, path: '/data/homebrew/missing.exfat', source_type: 'image', managed: true }] } } }));
await monitor.refresh();

const texts = [];
let rendered = 0;
function walk(node) {
  if (node == null || typeof node !== 'object') {
    if (typeof node === 'string' && node.trim()) texts.push(node);
    return;
  }
  if (Array.isArray(node)) return node.forEach(walk);
  const { type, props = {} } = node;
  if (typeof props.style === 'function') props.style({ focused: true, pressed: false });
  if (typeof type === 'function') {
    rendered++;
    return walk(type(props));
  }
  if (type === 'Text') {
    const children = [props.children].flat().filter((child) => typeof child === 'string' || typeof child === 'number');
    if (children.length) texts.push(children.join(''));
    return;
  }
  walk(props.children);
}
const screen = async (name, element) => {
  texts.length = 0;
  walk(element);
  console.log(`--- ${name} (${rendered} components so far)\n${[...new Set(texts)].join('\n')}`);
  return [...texts];
};

const { LibraryScreen } = await load('app/library/LibraryScreen.jsx');
const library = await screen('Library', { type: LibraryScreen, props: { onBack() {}, onOpenGame() {} } });
assert.ok(library.includes('Fix it'), "0.5.2: a game that won't start is first, and offers Fix it on ✕");
// 1.0.2: the title in focus says all of it, the tiles only a mark: each title in focus in turn.
const { useEntries } = await load('app/library/useEntries.js');
const { EntryHero } = await load('app/library/EntryHero.jsx');
const each = [];
for (const entry of useEntries(0, 'recent').entries) each.push(...await screen(`Library: ${entry.game.title}`, { type: EntryHero, props: { entry, armed: false, notice: { text: '' }, handlers: { focus() {} } } }));
assert.ok(each.some((text) => /Moving to USB drive 1 · 45/.test(text)), 'a moving game shows its progress');
assert.ok(each.some((text) => /Move to USB drive 1 stopped/.test(text)), 'a stopped move says so');
assert.ok(each.includes('Resume') && each.some((text) => /Input\/output error/.test(text)), 'and why, with the way on');
assert.ok(each.some((text) => /2 hours played · Last played (today|yesterday)/.test(text)), 'play time of the title');
assert.ok(each.some((text) => /ShadowMount can't find its file/.test(text)), "the health check's finding");

const { DiagnosisSheet } = await load('app/game/DiagnosisSheet.jsx');
const why = await screen("Why won't it start? (a Homebrew app, by its title ID)", { type: DiagnosisSheet, props: { title: 'PS5X360', titleId: 'PPSA50011', folders: ['/data/homebrew/PPSA50011'], root: '/data', onClose() {} } });
assert.ok(why.some((text) => /^Reading ShadowMount's logs/.test(text)), why.join('|'));
const { SubmitSheet } = await load('app/homebrew/HomebrewScreen.jsx');
const submit = await screen('Submit your app (Homebrew)', { type: SubmitSheet, props: { onClose() {} } });
assert.ok(submit.some((text) => text.includes('jobees.org/submit')), 'the address is there to type too');

const { RemoveSheet } = await load('app/homebrew/RemoveSheet.jsx');
const ask = await screen('Remove an app that saved things (0.5.2)', { type: RemoveSheet, props: { name: 'PS5X360', saved: { whole: false, keptAt: '/data/homebrew-saves/brinootk__ps5x360', paths: ['saves'] }, onClose() {}, onChoose() {} } });
assert.ok(ask.includes('Remove PS5X360?') && ask.includes('Keep what it saved') && ask.includes('Delete everything'), ask.join('|'));
assert.ok(ask.some((text) => text.includes('/data/homebrew-saves/brinootk__ps5x360')), 'it says where they will be');

const { MakeRoomSheet } = await load('app/library/MakeRoomSheet.jsx');
const sheet = await screen('Make Room (library)', { type: MakeRoomSheet, props: { onClose() {} } });
assert.ok(sheet.includes('Reclaim') && sheet.includes('Move to another drive') && sheet.includes('Delete'));
assert.ok(sheet.some((text) => /Leftover download file/.test(text)));
const asked = await screen('Make Room (for a download)', { type: MakeRoomSheet, props: { target: '/data', need: 120 * GB, then: { game: f, release: { id: 'r', sizeBytes: 80 * GB }, root: '/data' }, onClose() {} } });
assert.ok(asked.some((text) => /needs 80 GB more on Internal storage/.test(text)), asked.join('|'));

const { runner } = await load('app/library/services.js');
const { planRoom, ticked0 } = await load('app/library/make-room.js');
const plan = planRoom({ target: '/data', need: 60 * GB, drives: globalThis.__fake.drives.usage, leftovers: [{ id: 'orphan:x', kind: 'orphan', root: '/data', path: '/data/downloads/images/Old.exfat.part', bytes: 3 * GB, title: 'Old.exfat', action: { type: 'path', path: '/data/downloads/images/Old.exfat.part' } }] });
await runner().run({ plan, ticked: ticked0(plan), entries: new Map() });
const done = await screen('Make Room (finished)', { type: MakeRoomSheet, props: { onClose() {} } });
assert.ok(done.some((text) => /^Freed .* on Internal storage\.$/.test(text)), done.join('|'));
runner().dismiss();

const { GameFacts } = await load('app/game/GameFacts.jsx');
const facts = await screen('Game facts', { type: GameFacts, props: { game: a } });
assert.ok(facts.includes('Play time') && facts.includes('2 hours played') && (facts.includes('Today') || facts.includes('Yesterday')));
const { SettingsScreen } = await load('app/ui/Settings.jsx');
const settingsHome = await screen('Settings', { type: SettingsScreen, props: { onBack() {} } });
assert.ok(settingsHome.includes('Phone companion') && settingsHome.includes('Downloads') && settingsHome.includes('About & credits'), settingsHome.join('|'));
const settings = await screen('Settings (About)', { type: SettingsScreen, props: { onBack() {}, start: 'about' } });
await screen('Settings (Downloads)', { type: SettingsScreen, props: { onBack() {}, start: 'downloads' } });
assert.ok(settings.includes('Support development') && settings.includes('Optional. Every feature stays free either way.'), settings.join('|'));
assert.ok(!settings.some((text) => /buymeacoffee/.test(text)), 'the QR code and address show only once the row is opened');
assert.ok(settings.includes("From Jobee'sLair: Fix it is in 0.5.2"), 'every announcement up, whole, in About');
const { AnnouncementBar } = await load('app/ui/AnnouncementBar.jsx');
const bar = await screen('Announcements (0.5.2)', { type: AnnouncementBar, props: {} });
assert.deepEqual(bar, ['Do not update ShadowMount yet'], 'the first up, warnings first');
const { SearchScreen } = await load('app/search/index.jsx');
const search = await screen('Search', { type: SearchScreen, props: { onBack() {} } });
assert.ok(search.includes('Space') && search.includes('q') && search.includes('Search games'), `the store's keys are up when the page opens and the console's keyboard is not there: ${search.join('|')}`);
// 1.0.2: what narrows a search stands where the store's keys are while they are up.
const { Keyboard } = await import('@ps5-react/core');
Keyboard.available = true;
const narrow = await screen('Search (typed on the console keyboard)', { type: SearchScreen, props: { onBack() {} } });
Keyboard.available = false;
assert.ok(!narrow.includes('13.60 Ready') && narrow.includes('.exfat Image') && narrow.includes('Filters') && narrow.includes('Favorites') && narrow.includes('Homebrew') && !narrow.includes('Space'), narrow.join('|'));
// 1.0.2: a shelf (app/browse/Shelf.jsx) is one focusable element that moves its own selection: Left and Right along the
// row and no further than its ends, Up and Down to the shelf before or after, and only the tiles near the screen mounted.
const { Shelf, STEP, scrollFor } = await load('app/browse/Shelf.jsx');
const focusable = [];
let covers = 0;
const { Cover } = await load('app/ui/Cover.jsx');
const collect = (node) => {
  if (node == null || typeof node !== 'object') return;
  if (Array.isArray(node)) return node.forEach(collect);
  const { type, props = {} } = node;
  if (type === Cover) covers += 1;
  if (typeof type === 'function') return collect(type(props));
  if (props.focusKey) focusable.push(props);
  collect(props.children);
};
const every = games.map((game) => getGame(game.id));
const moved = [], turned = [];
const shelfAt = (at) => {
  focusable.length = covers = 0;
  collect({ type: Shelf, props: { list: every, at, top: 806, focusKey: 'shelf:row', onMove: (to) => moved.push(to), onTurn: (down) => (turned.push(down), down), onPress() {} } });
  assert.deepEqual(focusable.map((props) => props.focusKey), ['shelf:row'], 'the row is one element');
  return focusable[0].onMove;
};
let press = shelfAt(0);
assert.equal(press('left'), false, 'nothing before the first');
assert.ok(covers > 9 && covers < 16, `${covers} of ${every.length} covers mounted`);
press('right');
assert.equal(press('down'), true);
assert.equal(press('up'), false, 'no shelf above: focus leaves for the bar');
press = shelfAt(every.length - 1);
assert.equal(press('right'), false, 'nothing after the last');
assert.ok(covers > 9 && covers < 16, `${covers} covers mounted at the far end`);
press('left');
assert.deepEqual({ moved, turned }, { moved: [1, every.length - 2], turned: [true, false] });
assert.equal(scrollFor(3, 500), 3 * STEP, 'the one in focus is held at the left');
assert.equal(scrollFor(2, 5), 0, 'a short shelf does not move');
// 1.0.2: a game's copies on its page (app/game/Copies.jsx): one focusable element that moves its own row, headings passed
// over, only the rows in view mounted, and a press picks the copy it is on.
const { Copies } = await load('app/game/Copies.jsx');
const { copyRows, inView, stepFrom, HEAD, ROW } = await load('app/game/copies.js');
const { sourceOrder } = await load('app/game/sources.js');
const { regionIn } = await load('app/state/release-kind.js');
const copy = (id, extra = {}) => ({ id, provider: 'cdn.example.com', url: `https://cdn.example.com/${id}.exfat`, format: 'exfat', label: `USA Base ${id}`, ...extra });
const copies = [
  copy('b0', { label: 'USA BackPort 4.xx' }), copy('d0', { label: 'USA 7.xx DLC Pack' }), copy('u0', { label: 'USA 9.xx Update 01.003' }),
  ...Array.from({ length: 12 }, (_, i) => copy(`c${i}`)),
  copy('w0', { label: 'USA 7.xx Game (v01.000)(DLC)' }),
  copy('e0', { label: 'EUR 7.xx Base' }), copy('e1', { label: 'EUR 7.xx DLC' }),
  copy('x0', { unavailableReason: 'part 2 is missing' }),
];
const order = sourceOrder(copies);
assert.equal(copies[order[0]].id, 'c0', 'the game leads, whatever is listed first');
const how = { regionFor: regionIn(copies), selected: order[0] };
const rows = copyRows(copies, order, how);
assert.deepEqual(rows.filter((row) => row.kind !== 'copy').map((row) => [row.key, row.count]), [['head:own:game', 13], ['head:own:update', 1], ['head:own:dlc', 1], ['head:own:backport', 1], ['others', 2], ['check', undefined], ['more', 1]], 'the game, its updates, its DLC and its backports apart, the other region behind one row');
const count = (options) => copyRows(copies, order, { ...how, ...options }).filter((row) => row.kind === 'copy').length;
assert.deepEqual([count({}), count({ others: true }), count({ others: true, all: true })], [16, 18, 19], 'every copy has a row once asked for');
const europe = copyRows(copies, order, { ...how, selected: copies.findIndex((item) => item.id === 'e0') });
assert.deepEqual(europe.filter((row) => row.kind === 'copy').map((row) => copies[row.index].id), ['e0', 'e1'], "the chosen copy's region comes first");
const plain = [copy('v1', { label: 'v1.2 - Direct' }), copy('v2', { label: 'v1.3 - Direct' })];
assert.deepEqual(copyRows(plain, [0, 1], { regionFor: regionIn(plain), selected: 0 }).map((row) => row.kind), ['copy', 'copy', 'check'], 'no region known: all shown, and the game alone needs no heading');
assert.equal(copyRows([copies.at(-1)], [0]).filter((row) => row.kind === 'copy').length, 1, 'one that cannot be had is shown at once when there is nothing else');
for (let at = 0; at < rows.length; at++) {
  if (rows[at].kind === 'head') continue;
  const seen = inView(rows, at, 448);
  assert.ok(seen.includes(rows[at]), `row ${at} is in view when it is in focus`);
  assert.ok(seen.reduce((sum, row) => sum + (row.kind === 'head' ? HEAD : ROW), 0) <= 448 && seen.at(-1).kind !== 'head');
}
assert.equal(stepFrom(rows, 13, true).key, 'copy:u0', 'a heading is passed over');
assert.equal(stepFrom(rows, 1, false), null, 'nothing above the first');
const picked = [];
focusable.length = 0;
globalThis.__fake.focused = false;
const listOf = { game: a, releases: copies, order, selected: order[0], viaDebrid: false, open: true, focusKey: 'copies', mainKey: 'main' };
collect({ type: Copies, props: { ...listOf, acts: { pick: (index, debrid) => picked.push([index, debrid]), debrid() {}, check() {}, leave: () => picked.push('main button') } } });
assert.deepEqual(focusable.map((props) => props.focusKey), ['copies'], 'the list is one element');
assert.equal(focusable[0].onMove('up'), false, 'Up leaves it from the first row');
assert.equal(focusable[0].onMove('down'), true);
assert.equal(focusable[0].onMove('left'), false, 'Left goes back to the main button');
focusable[0].onPress();
assert.deepEqual(picked, [[order[0], false], 'main button']);
const seenRows = await screen("A game's copies", { type: Copies, props: { ...listOf, acts: {} } });
for (const said of ['File', 'Region', 'Size', 'Base c0', 'US', 'cdn.example.com']) assert.ok(seenRows.includes(said), `${said}: ${seenRows.join('|')}`);
// The main button never takes an update, DLC or backport by itself, and says which it will fetch once one is picked.
const { DownloadButton } = await load('app/game/DownloadButton.jsx');
const withOnly = (list) => screen('The main button', { type: DownloadButton, props: { game: { ...a, id: 'PPSA00001', title: 'Test', releases: list }, onDownloaded() {}, onRequestDialog() {} } });
const noGame = await withOnly(copies.slice(0, 3));
assert.ok(noGame.includes('Download source') && !noGame.includes('Download'), noGame.join('|'));
const mixed = await withOnly(copies);
assert.ok(mixed.includes('Download') && mixed.some((text) => /^Game · Base c0 · US · /.test(text)), mixed.join('|'));
console.log(`\nOK: ${rendered} components rendered without an exception`);
