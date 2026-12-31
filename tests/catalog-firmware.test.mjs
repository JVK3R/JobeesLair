// 1.0.2: the catalog's "Runs on my firmware" filter: what a game's files say they need (app/state/firmware.js), the
// bundled games' needs worked out once (tools/catalog/firmware.mjs, app/data/firmware.js), and the filter itself
// (app/state/catalog.js), off until picked, keeping every game whose need is not known.
// Run with the repo's stub loader: node --import ./tests/stub-loader.mjs --test tests/catalog-firmware.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const { bothFirmware, gameFirmware, labelFirmware, runsOnFirmware } = await import('../app/state/firmware.js');
const release = (label, extra = {}) => ({ id: label, label, format: 'rar', url: 'https://example.com/x', ...extra });

test("a file's label names its firmware as the game page reads it: the highest, a backport's lowest", () => {
  assert.equal(labelFirmware(release('USA 10.xx Base - 1fichier')), 10);
  assert.equal(labelFirmware(release('Game 7.xx 9.xx - Gofile')), 9);
  assert.equal(labelFirmware(release('EUR 4.03 BackPort 4.xx 5.xx - Mediafire')), 4);
  assert.equal(labelFirmware(release('EUR 4.03 Base - Mediafire')), null, '4.03 is a version, not a firmware family');
  assert.equal(labelFirmware(release('')), null);
});

test("a game's need is its files' lowest, unknown when a file names none, nothing without game files", () => {
  assert.equal(gameFirmware([release('USA 10.xx Base'), release('EUR 4.03 BackPort 4.xx')]), 4);
  assert.equal(gameFirmware([release('USA 10.xx Base'), release('USA 9.xx Update 01.003')]), 10, 'an update runs nothing by itself');
  assert.equal(gameFirmware([release('USA 10.xx Base'), release('Base - Gofile')]), null);
  assert.equal(gameFirmware([release('USA 7.xx Base', { unavailableReason: 'gone' }), release('USA 10.xx Base')]), 10, 'a file that cannot be had is left out');
  assert.equal(gameFirmware([release('USA 9.xx DLC pack')]), undefined);
  assert.equal(gameFirmware([]), undefined);
  assert.equal(bothFirmware(undefined, 5), 5);
  assert.equal(bothFirmware(7, undefined), 7);
  assert.equal(bothFirmware(7, 5), 5);
  assert.equal(bothFirmware(7, null), null);
  assert.equal(bothFirmware(null, undefined), null);
});

test('a game runs unless the console is on a lower firmware than it needs; unknown either side runs', () => {
  assert.equal(runsOnFirmware(10, [10, 1]), true);
  assert.equal(runsOnFirmware(10, [9, 60]), false);
  assert.equal(runsOnFirmware(4, [13, 0]), true);
  assert.equal(runsOnFirmware(null, [1, 0]), true);
  assert.equal(runsOnFirmware(10, null), true);
});

test('data/firmware.js is current with the bundled releases (run tools/catalog/firmware.mjs)', async () => {
  const { buildFirmware, firmwareModule } = await import('../tools/catalog/firmware.mjs');
  const shipped = readFileSync(new URL('../app/data/firmware.js', import.meta.url), 'utf8');
  assert.equal(shipped.replace(/\r\n/g, '\n'), firmwareModule(buildFirmware()));
});

const catalog = await import('../app/state/catalog.js');
const { FACETS, NO_FILTERS, facetCounts, filterGames, runsHere } = catalog;
const { games } = await import('../app/data/catalog.js');
const { firmware } = await import('../app/data/firmware.js');

test('the filter is in the sheet, off until picked, with its own label', () => {
  const facet = FACETS.find((item) => item.key === 'firmware');
  assert.ok(facet);
  assert.deepEqual(facet.options.map((option) => [option.value, option.label]), [['runs', 'filters.firmware.runs']]);
  assert.deepEqual(NO_FILTERS.firmware, []);
  const english = JSON.parse(readFileSync(new URL('../app/i18n/locales/en.json', import.meta.url), 'utf8'));
  assert.equal(english['filters.firmware.runs'], 'Runs on my firmware');
  assert.equal(english['filters.facet.firmware'], 'Firmware');
});

test("each game carries its need: the bundled list's, unknown for a bundled game it does not list", () => {
  let known = 0;
  for (const game of games) {
    const listed = firmware[game.id];
    if (game.feedPage) continue;
    assert.equal(game.needsFirmware, listed ?? null, game.id);
    if (listed) known++;
  }
  assert.ok(known > 100, `${known} games with a known need`);
});

test('on a console firmware, the games that need newer leave and every unknown one stays', () => {
  const here = [4, 3];
  const kept = games.filter((game) => runsHere(game, here));
  const gone = games.filter((game) => !runsHere(game, here));
  assert.ok(gone.length > 0 && kept.length > gone.length);
  for (const game of gone) assert.ok(game.needsFirmware > 4, `${game.id} needs ${game.needsFirmware}`);
  for (const game of games.filter((item) => item.needsFirmware == null)) assert.ok(kept.includes(game));
  assert.equal(games.filter((game) => runsHere(game, [99, 0])).length, games.length);
});

test('where the console does not say its firmware (here, under the tests), picking the filter keeps every game', () => {
  const filters = { ...NO_FILTERS, firmware: ['runs'] };
  assert.equal(filterGames({ filters, query: '', wishlist: [] }).length, games.length);
  const counts = facetCounts({ filters: NO_FILTERS, query: '', wishlist: [] }, FACETS.find((item) => item.key === 'firmware'));
  assert.deepEqual(counts, { runs: games.length });
});
