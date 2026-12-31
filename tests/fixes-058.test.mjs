// 0.5.8: TorBox's download servers get 4 connections (GitHub #13), FileKeeper's links are listed as unavailable with the
// reason (it refuses the app's downloads), and the live catalog's cache text stays one byte a character.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const repo = process.env.JL_REPO || fileURLToPath(new URL('..', import.meta.url));
const load = (rel) => import(pathToFileURL(path.join(repo, rel)).href);
const { torboxCdn, connectionsFor } = await load('app/state/download-queue.js');
const { releaseSets, FILEKEEPER_REFUSES, onFileKeeper } = await load('app/state/release-sets.js');
const format = await load('app/state/feed-format.js');

test('TorBox: its CDN nodes and torbox.app are told apart from every other host', () => {
  for (const url of ['https://nexus-370.neur.tb-cdn.st/dl/x', 'https://a.tb-cdn.io/f', 'https://tb-cdn.pw/f', 'https://torbox.app/fakedl/x', 'https://store-1.torbox.app/x'])
    assert.equal(torboxCdn(url), true, url);
  for (const url of ['https://tb-cdnx.st/f', 'https://notb-cdn.example.com/f', 'https://example.com/tb-cdn/f', 'https://mytorbox.app/x', 'https://vikingfile.com/f/x', 'not a url'])
    assert.equal(torboxCdn(url), false, url);
  assert.equal(connectionsFor('https://nexus-180.neur.tb-cdn.st/dl/x'), 8, "1.0.2: TorBox's servers get 8 (with 128 MiB ranges)");
  assert.equal(connectionsFor('https://download1234.mediafire.com/x/file.rar'), 64, 'every other host as before');
});

test('FileKeeper: its links and a LinkVault vault on it are unavailable, with the reason; the rest are untouched', () => {
  const single = { id: 'a', provider: 'FileKeeper', url: 'https://filekeeper.net/7um1ocsu74fe', label: 'USA 12.xx Base - FileKeeper' };
  const vault = { id: 'b', provider: 'LinkVault', url: 'https://link-vault.org/c/x#FileKeeper', label: 'Dump - Filek' };
  const viking = { id: 'c', provider: 'VikingFile', url: 'https://vikingfile.com/f/abc', label: 'USA 12.xx Base - VikingFile' };
  const parts = [1, 2].map((n) => ({ id: `d-${n}`, record: 'd', provider: 'FileKeeper', url: `https://filekeeper.net/abcdefghijk${n}/x.part${n}.rar`, label: `Game part ${n}` }));
  const out = releaseSets([single, vault, viking, ...parts]);
  assert.equal(out.find((r) => r.id === 'a').unavailableReason, FILEKEEPER_REFUSES);
  assert.equal(out.find((r) => r.id === 'b').unavailableReason, FILEKEEPER_REFUSES);
  assert.equal(out.find((r) => r.id === 'c').unavailableReason, undefined, 'another host is left as it was');
  const set = out.find((r) => r.parts);
  assert.equal(set.unavailableReason, FILEKEEPER_REFUSES, 'a set of FileKeeper parts too');
  assert.equal(onFileKeeper({ url: 'https://filekeepers.net/x' }), false);
  assert.equal(onFileKeeper({ url: 'https://link-vault.org/c/x#VikingFile', label: 'Dump - Viki' }), false);
});

test("the live catalog's cache text: one byte a character (a wider one escaped), and it reads back the same", () => {
  const feed = {
    version: 1, name: 'Feed ★', mirrors: [],
    games: [
      { id: 'PPSA10001', title: 'ファイナルファンタジー', releases: [{ name: 'Game v1.00', url: 'https://example.com/1.exfat', size: '1 GB' }] },
      { id: 'PPSA10002', title: 'Pokémon-like 🎮', releases: [{ name: 'Game v1.00', url: 'https://example.com/2.exfat', size: '1 GB' }] },
    ],
  };
  const parsed = format.parseFeed(feed, 'https://example.com/feed.json');
  const text = format.feedDocumentText(parsed);
  assert.ok(![...text].some((c) => c.charCodeAt(0) > 0xff), 'nothing past U+00FF in the text');
  assert.ok(text.includes('é'), 'a Latin-1 letter stays as it is');
  assert.deepEqual(JSON.parse(text), JSON.parse(JSON.stringify(format.feedDocument(parsed))), 'the same document');
  assert.deepEqual(format.parseFeed(JSON.parse(text), 'https://example.com/feed.json'), parsed, 'and the same feed read from it');
});
