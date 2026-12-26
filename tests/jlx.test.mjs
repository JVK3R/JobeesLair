// 0.5.7: the JLX1 catalog file format (app/state/jlx.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const { encodeJlx, decodeJlx, isJlx, readJlx, readJlxAsync, JLX_MARK } = await import('../app/state/jlx.js');
const { PS5_LIVE, PS5_NAMES } = await import('../tools/catalog/lists-dir.mjs');

test('JLX1: any JSON comes back exactly, as printable ASCII with nothing readable left', async () => {
  const value = {
    url: 'https://vikingfile.com/f/abcdefghij', title: 'Pokémon “Café” 日本語 😀', quote: 'a "b" \\ c', tab: 'x\ty\n',
    nums: [0, -1.5, 1e21, null, true], end: 'ends in spaces   ',
  };
  const text = encodeJlx(value);
  assert.ok(text.startsWith(JLX_MARK));
  assert.match(text, /^[\x20-\x7e]*$/, 'printable ASCII only');
  assert.doesNotMatch(text, /vikingfile|https?:\/\/|Pok/i);
  assert.deepEqual(JSON.parse(decodeJlx(text)), value);
  assert.deepEqual(JSON.parse(decodeJlx(`${text}\n`)), value, 'a file ends in a line break');
  assert.deepEqual(JSON.parse(decodeJlx(`${text}\r\n`)), value);
  assert.equal(encodeJlx(JSON.stringify(value)), text, 'a JSON text encodes like its value');
  // 1.0: decoded in steps, with a frame each time the step's time budget has gone by (a slow pause makes it pass).
  let pauses = 0;
  const big = encodeJlx({ games: Array.from({ length: 3000 }, (_, i) => ({ id: `PPSA${String(i).padStart(5, '0')}`, url: `https://h.example/${i}` })) });
  const slowPause = async () => { pauses++; const until = Date.now() + 5; while (Date.now() < until); };
  const realNow = Date.now;
  let clock = realNow();
  Date.now = () => (clock += 3);
  try {
    assert.equal(await readJlxAsync(big, slowPause), decodeJlx(big));
  } finally {
    Date.now = realNow;
  }
  assert.ok(pauses > 1, 'a big text is decoded in steps, with frames between');
  assert.equal(readJlx('{"plain":1}'), '{"plain":1}', 'a plain file is read as it is');
  assert.equal(await readJlxAsync('[1]'), '[1]');
  assert.equal(isJlx('[]'), false);
  assert.throws(() => decodeJlx('[]'));
});

test('the bundled releases and the live catalog are JLX1, and the data folders hold no plain host link', () => {
  const dir = new URL('../app/data/releases/', import.meta.url);
  const names = readdirSync(dir).filter((name) => name.endsWith('.json'));
  assert.ok(names.length > 2000);
  for (const name of names) {
    const text = readFileSync(new URL(name, dir), 'utf8');
    assert.ok(isJlx(text), `${name} is encoded`);
    assert.ok(Array.isArray(JSON.parse(readJlx(text))), `${name} decodes to its releases`);
  }
  // The live catalog lives in the lists clone (tools/catalog/lists-dir.mjs), not here: checked when the clone is there.
  for (const file of [PS5_LIVE, PS5_NAMES]) if (existsSync(file)) assert.ok(isJlx(readFileSync(file, 'utf8')), file);
  // Every file git tracks under the data folders and catalog/ (cover pictures are fine).
  const HOST_LINK = /https?:\/\/[^"\s]*(vikingfile|akirabox|1fichier|rootz|datanodes|mediafire|gofile|pixeldrain|filekeeper|link-vault)\./i;
  const GAME_FILE = /https?:\/\/archive\.org\/download\/[^"\s]+\.(pkg|ffpfsc|ffpfs|ffpkg|exfat|rar|7z|zip)\b/i;
  const tracked = execFileSync('git', ['ls-files', 'app/data', 'catalog', 'tests/fixtures'], { cwd: new URL('..', import.meta.url), encoding: 'utf8' }).split('\n').filter(Boolean);
  assert.deepEqual(tracked.filter((file) => /^catalog\/(live|names)\./.test(file)), [], 'the live catalog lives in the lists repository, not here');
  const plain = tracked.filter((file) => existsSync(new URL(`../${file}`, import.meta.url))).filter((file) => {
    const text = readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
    return HOST_LINK.test(text) || GAME_FILE.test(text);
  });
  assert.deepEqual(plain, []);
});
