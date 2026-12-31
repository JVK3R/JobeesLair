// 1.0.2: what a catalog file is and which region's, read from its label (app/state/release-kind.js): every release in the
// catalog has the category "game". The labels are the catalog's own.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { includes, kindOf, regionIn, regionOf } from '../app/state/release-kind.js';

const label = (text, extra) => ({ category: 'game', label: text, ...extra });

test('the game, its updates, its DLC and its backports are told apart', () => {
  const kinds = {
    game: ['EUR Base (v01.28) - Direct', 'USA 12.xx Base - Gofile part 2', 'USA 7.xx Game (v01.000)(DLC) - Gofile part 1', 'Archive (Game + DLC)', 'Game + Update 1.04 - Viki',
      'USA 9.xx Game (v01.004) [APR-EMU] [ ALL DLC ] - Buzzheavier part 11', 'exFAT v01.002 LINK ( DLCs Merged) - Vikingfile part 2', 'Fpkg', 'Viki', 'Standard 4.xx', ''],
    dlc: ['EUR 4.51 DLC (@Pkykzhack) - Vikingfile part 2', 'DLC', 'USA 5.xx Only DLCs (EMU) - 1fichier', 'EUR DLC Unlocker - Mediafire', '9.xx DLC Shadow of the Erdtree - Viki', 'DLC Pack for Full Game'],
    update: ['USA 9.xx Update 01.003 - 1fichier', 'Update 1.05 + DLC', 'Game Update v1.03'],
    backport: ['ASIA 5.xx BackPort 4.xx - Vikingfile part 2', 'Fpkg Backport', '4.xx BackPort - Viki', 'Game DUMP \u00b7 v1.2 \u00b7 Backport 4.xx+']
  };
  for (const [kind, labels] of Object.entries(kinds)) for (const text of labels) assert.equal(kindOf(label(text)), kind, text);
  assert.equal(kindOf({ category: 'dlc', label: 'Viki' }), 'dlc', 'a feed that says it is believed');
  assert.equal(kindOf(null), 'game');
});

test('a copy of the game says what else is in it', () => {
  assert.deepEqual(includes(label('USA 7.xx Game (v01.000)(DLC) - Gofile')), { dlc: true, update: false });
  assert.deepEqual(includes(label('Game + Update 1.04 - Viki')), { dlc: false, update: true });
  assert.deepEqual(includes(label('EUR 4.51 DLC - Viki')), { dlc: false, update: false }, 'only of the game itself');
});

test('regions: as named, in capitals, and an unmarked file takes the one region every marked file has', () => {
  assert.deepEqual(['EUR Base', 'USA 12.xx Base', 'JPN 11.xx Base', 'JAP Base', 'HK 4.xx Base', 'KOR Base', 'Viki'].map((text) => regionOf(label(text))), ['eu', 'us', 'jp', 'jp', 'hk', 'kr', null]);
  assert.equal(regionOf(label('Among us 4.xx Base')), null, 'a word is not a region');
  assert.equal(regionOf(label('Base (@USA_dumper) - Viki')), null, 'nor is an uploader');
  const one = [label('USA 12.xx Base'), label('Fpkg')], two = [...one, label('EUR 4.xx Base')];
  assert.deepEqual(one.map(regionIn(one)), ['us', 'us']);
  assert.deepEqual(two.map(regionIn(two)), ['us', null, 'eu'], 'with two regions an unmarked file is not guessed');
});

test('12-30: a label naming only its host lets the link\'s file name say what it is', () => {
  assert.equal(kindOf({ label: 'Mediafire', url: 'https://www.mediafire.com/file/b5q57616m6vdfin/All_30DLCs_Psykzhack.rar/file' }), 'dlc', 'Mortal Kombat 1\'s');
  assert.equal(kindOf({ label: 'Viki', url: 'https://vik1ngfile.site/f/YrlS8dAU32' }), 'game', 'a link with no name says nothing');
  assert.equal(kindOf({ label: 'Mediafire', url: 'https://www.mediafire.com/file/x/PPSA01234_Update_1.05.pkg/file' }), 'update');
  assert.equal(kindOf({ label: 'Mediafire', url: 'https://www.mediafire.com/file/x/Game_Full_with_DLC.rar/file' }), 'game', 'a whole game named so');
  assert.equal(kindOf({ label: 'USA 7.xx Base - Mediafire', url: 'https://www.mediafire.com/file/x/All_DLCs.rar/file' }), 'game', 'the label decides when it names a kind');
  assert.equal(kindOf({ label: 'Gofile', url: 'https://gofile.io/d/DLCabc' }), 'game', 'no file name, no word read');
});
