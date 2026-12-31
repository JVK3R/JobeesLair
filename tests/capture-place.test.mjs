// Which captured files the player is asked about first (app/state/browser-links.js placedLink): the ones that sit neither
// with the chosen source nor on a host known to serve files.
import test from 'node:test';
import assert from 'node:assert/strict';
import { placedLink, validateCapturedLink } from '../app/state/browser-links.js';

const from = (url, label = '') => ({ url, label });
test('capture: a file on its own source\'s host, or one known to serve files, needs no question', () => {
  const page = 'https://akirabox.com/AbCdEf123456/file';
  for (const [link, source] of [
    ['https://download.akirabox.com/x/PPSA01234.rar', page], ['https://us1.akirabox.com/x/PPSA01234.rar', page],
    ['https://tunnel5.dlproxy.uk/abcdefgh/' + 'A'.repeat(40) + '?sig=x', 'https://datanodes.to/0s9ui0vlwh9v/a.7z'],
    ['https://itsfileditchfiles.st/a/PPSA01234.rar', 'https://itsfileditchfiles.st/a/PPSA01234.rar'],
    ['https://rootz-files.0123.r2.cloudflarestorage.com/PPSA01234.rar', 'https://www.rootz.so/d/abc'],
    ['https://store-eu-par-13.gofile.io/download/web/1/PPSA01234.rar', 'https://gofile.io/d/abc'],
    ['https://download2278.mediafire.com/x/y/PPSA01234.rar', 'https://www.mediafire.com/file/x/PPSA01234.rar/file'],
    ['https://ts.buzzheavier.com/PPSA01234.rar', 'https://buzzheavier.com/abc'],
    ['https://st4.ranoz.gg/PPSA01234.rar', 'https://ranoz.gg/d/abc'], ['https://pr12.rapidgator.net/x/PPSA01234.rar', 'https://www.rapidgator.net/file/abc'],
  ]) assert.equal(placedLink(link, from(source)), true, link);
  assert.equal(placedLink('https://store-eu-par-13.gofile.io/PPSA01234.rar', from('https://link-vault.org/x#DataNodes')), false, 'another source\'s');
});
test('capture: any other host is named to the player, whatever the file is called', async () => {
  const http = { request: async () => ({ ok: true, status: 206, headers: { 'content-range': 'bytes 0-0/7000000000', 'content-length': '1', 'content-type': 'application/octet-stream' }, text: async () => 'x' }) };
  const ask = (url) => validateCapturedLink(http, url, { anchor: 'PPSA01234', sizeBytes: 7e9, source: from('https://akirabox.com/AbCdEf123456/file') });
  const other = await ask('https://files.example.com/PPSA01234.rar');
  assert.deepEqual([other.unbound, other.host], [true, 'files.example.com']);
  assert.equal((await ask('https://download.akirabox.com/x/PPSA01234.rar')).unbound, false);
});
