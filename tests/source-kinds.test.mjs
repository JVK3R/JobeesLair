// 1.0.2: the source list by what each file is (state/release-kind.js through game/sources.js): only the game itself is
// offered, counted and fallen back to as the game. Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const repo = process.env.JL_REPO || fileURLToPath(new URL('..', import.meta.url));
const load = (rel) => import(pathToFileURL(path.join(repo, rel)).href);
const en = JSON.parse(readFileSync(path.join(repo, 'app/i18n/locales/en.json'), 'utf8'));
(await load('app/i18n/core.js')).configure(() => en, en);
const { copyName, describeSource, fallbacks, preferredRelease, readyLinks, runsHere, sourceOrder, sourceSections } = await load('app/game/sources.js');

const file = (id, label, extra = {}) => ({ id, provider: 'cdn.example.com', url: `https://cdn.example.com/${id}.rar`, format: 'rar', label, sizeBytes: 40e9, ...extra });
const update = file('update', 'USA 9.xx Update 01.003', { format: 'exfat' });
const dlc = file('dlc', 'USA 9.xx DLC (@someone)', { format: 'exfat' });
const backport = file('backport', 'USA 9.xx BackPort 4.xx', { format: 'exfat' });
const game = file('game', 'USA 9.xx Base');
const withDlc = file('with', 'USA 9.xx Game (v01.000)(DLC)');
const list = [update, dlc, backport, game, withDlc];

test('the game leads an update, DLC and a backport, even ones in a better format', () => {
  assert.equal(list[preferredRelease(list)].id, 'game');
  assert.deepEqual(sourceOrder(list).slice(0, 2).map((index) => list[index].id), ['game', 'with']);
  assert.equal(preferredRelease([dlc, { ...game, unavailableReason: 'gone' }]), 1, 'a game that cannot be had is not swapped for its DLC');
});
test('only copies of the game count as links that get it; one with DLC in it is one', () => {
  assert.deepEqual(list.filter(runsHere).map(({ id }) => id), ['game', 'with']);
  assert.equal(readyLinks(list), 2);
});
test('a download falls back to the same kind of file only, whatever their sizes say', () => {
  const mirrors = [file('a', '9.xx'), file('b', '9.xx', { category: 'update' }), file('c', '9.xx', { category: 'dlc' }), file('d', '9.xx', { category: 'backport' }), file('e', '9.xx')];
  assert.deepEqual(fallbacks(mirrors, 0).map(({ id }) => id), ['e']);
  assert.deepEqual(fallbacks([...mirrors, file('f', '9.xx', { category: 'dlc' })], 2).map(({ id }) => id), ['f']);
  assert.deepEqual(fallbacks(mirrors, -1), [], 'nothing picked yet');
});
test('the full list has a section for each, and each row says what it is', () => {
  assert.deepEqual(sourceSections(list).map(({ group, items }) => [group, items.length]), [['direct', 2], ['update', 1], ['dlc', 1], ['backport', 1]]);
  assert.deepEqual(list.map((release) => describeSource(release).detail.split(' · ')[1]), ['Update', 'Add-on', 'Backport', undefined, undefined]);
});
test("a row's name: its label without its region, led by its kind when it says no more than a version", () => {
  assert.deepEqual([game, dlc, file('v', 'v01.021 - Direct'), file('n', ''), file('u', '', { category: 'update', version: '01.04' })].map(copyName), ['9.xx Base', '9.xx DLC (@someone)', 'Game v1.21', 'Game', 'Update v1.4']);
});
