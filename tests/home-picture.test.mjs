// The home screen's picture after an update (app/state/home-picture.js), on a console folder made of a Map.
import test from 'node:test';
import assert from 'node:assert/strict';
import { oldPictures, refreshHomePicture } from '../app/state/home-picture.js';

const ID = 'PPSA99471', THERE = `/user/appmeta/${ID}`;
function consoleWith(files, fail = () => false) {
  const disk = new Map(Object.entries(files)), order = [];
  const need = (path) => { if (!disk.has(path)) throw new Error(`${path}: No such file`); };
  return { disk, order,
    exists: (path) => disk.has(path),
    stat: (path) => (need(path), { size: disk.get(path).length }),
    remove: (path) => { need(path); disk.delete(path); },
    chmod: (path, mode) => { need(path); order.push(`chmod ${path} ${mode.toString(8)}`); },
    rename: (from, to) => { need(from); disk.set(to, disk.get(from)); disk.delete(from); order.push(to); },
    copyAsync: (from, to) => ({ done: (async () => {
      need(from);
      if (disk.has(to)) throw new Error(`${to}: File exists`);
      if (fail(to)) { disk.set(`${to}.partial`, 'half'); throw new Error(`${to}: No space left on device`); }
      disk.set(to, disk.get(from));
    })() }),
  };
}
const own = { '/app0/sce_sys/pic0.dds': 'NEW0', '/app0/sce_sys/pic0.png': 'new zero', '/app0/sce_sys/pic1.dds': 'NEW1', '/app0/sce_sys/pic1.png': 'new one!!' };
const old = { [`${THERE}/pic0.dds`]: 'OLD0', [`${THERE}/pic0.png`]: 'old', [`${THERE}/pic1.dds`]: 'OLD1', [`${THERE}/pic1.png`]: 'older', [`${THERE}/icon0.png`]: 'icon', [`${THERE}/param.json`]: '{}' };

test('home picture: an update puts its own pictures there, once, and touches nothing else', async () => {
  const fs = consoleWith({ ...own, ...old }), lines = [];
  assert.deepEqual(await refreshHomePicture(fs, ID, (line) => lines.push(line)), ['pic0', 'pic1']);
  for (const name of ['pic0.dds', 'pic0.png', 'pic1.dds', 'pic1.png']) assert.equal(fs.disk.get(`${THERE}/${name}`), own[`/app0/sce_sys/${name}`]);
  assert.equal(fs.disk.get(`${THERE}/icon0.png`), 'icon');
  assert.equal(fs.disk.get(`${THERE}/param.json`), '{}');
  assert.equal(fs.disk.size, Object.keys({ ...own, ...old }).length, 'nothing left beside them');
  assert.equal(lines.length, 1);
  assert.deepEqual(await refreshHomePicture(fs, ID, (line) => lines.push(line)), [], 'the next launch has nothing to do');
  assert.equal(lines.length, 1, 'and says nothing');
});
test('home picture: a swap cut short keeps the old picture whole and is done at the next launch', async () => {
  let full = true;
  const fs = consoleWith({ ...own, ...old }, (to) => full && to.includes('pic0.png')), lines = [];
  assert.deepEqual(await refreshHomePicture(fs, ID, (line) => lines.push(line)), []);
  assert.equal(fs.disk.get(`${THERE}/pic0.png`), 'old');
  assert.match(lines[0], /not replaced.*No space/);
  assert.deepEqual(oldPictures(fs, ID), ['pic0', 'pic1'], 'still to do');
  full = false;
  assert.deepEqual(await refreshHomePicture(fs, ID, () => {}), ['pic0', 'pic1']);
  assert.equal(fs.disk.size, Object.keys({ ...own, ...old }).length, 'the half copy is gone');
});
test('home picture: nothing is made where the console has no folder of its own for the app, or it can not be read', async () => {
  const fs = consoleWith(own);
  assert.deepEqual(await refreshHomePicture(fs, ID, assert.fail), []);
  assert.equal(fs.disk.size, 4);
  const refused = { ...consoleWith({ ...own, ...old }), stat() { throw new Error('Permission denied'); } };
  assert.deepEqual(await refreshHomePicture(refused, ID, assert.fail), []);
});
