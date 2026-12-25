// 1.0: art.jobees.org (tools/art/worker.js) against an in-memory KV namespace: anyone reads a copy, only the builder's key
// puts one, only PNG and JPEG are kept, and nothing outside /ps5/<title id>/cover|hero is answered.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../tools/art/worker.js';

function bucket() {
  const items = new Map();
  return {
    items,
    async getWithMetadata(key, options) {
      assert.equal(options.type, 'arrayBuffer');
      const item = items.get(key);
      return item ? { value: item.bytes.buffer.slice(item.bytes.byteOffset, item.bytes.byteOffset + item.bytes.length), metadata: item.options.metadata } : { value: null, metadata: null };
    },
    async put(key, bytes, options) { items.set(key, { bytes, options }); },
  };
}
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const env = () => ({ ART: bucket(), ART_KEY: 'k'.repeat(40) });
const put = (e, path, body, key = e.ART_KEY) => worker.fetch(new Request(`https://art.jobees.org${path}`, { method: 'PUT', body, headers: { authorization: `Bearer ${key}` } }), e);
const get = (e, path, method = 'GET') => worker.fetch(new Request(`https://art.jobees.org${path}`, { method }), e);

test('art: the builder puts a PNG, anyone reads it back, cached a week', async () => {
  const e = env();
  assert.equal((await put(e, '/ps5/PPSA01234/cover', PNG)).status, 201);
  const response = await get(e, '/ps5/PPSA01234/cover');
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), 'image/png');
  assert.match(response.headers.get('cache-control'), /max-age=604800/);
  assert.deepEqual(new Uint8Array(await response.arrayBuffer()), PNG);
  assert.equal((await get(e, '/ps5/PPSA01234/cover', 'HEAD')).status, 200);
});

test('art: no key or a wrong key puts nothing; a picture that is not PNG or JPEG is refused', async () => {
  const e = env();
  assert.equal((await put(e, '/ps5/PPSA01234/cover', PNG, 'wrong')).status, 401);
  assert.equal((await worker.fetch(new Request('https://art.jobees.org/ps5/PPSA01234/cover', { method: 'PUT', body: PNG }), e)).status, 401);
  assert.equal((await put(e, '/ps5/PPSA01234/cover', new TextEncoder().encode('<html>'))).status, 415);
  assert.equal(e.ART.items.size, 0);
  assert.equal((await put({ ART: bucket() }, '/ps5/PPSA01234/cover', PNG, 'anything')).status, 401, 'no key set: nobody puts');
});

test('art: only /ps5/<title id>/cover|hero is answered', async () => {
  const e = env();
  for (const path of ['/', '/ps5/PPSA0123/cover', '/ps5/PPSA01234/other', '/ps5/../secret', '/ps4/CUSA01234/cover']) {
    assert.equal((await get(e, path)).status, 404, path);
    assert.equal((await put(e, path, PNG)).status, 404, path);
  }
  assert.equal((await get(e, '/ps5/PPSA09999/cover')).status, 404, 'a copy never made');
  assert.equal((await worker.fetch(new Request('https://art.jobees.org/ps5/PPSA01234/cover', { method: 'DELETE' }), e)).status, 405);
});
