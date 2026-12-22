import test from 'node:test';
import assert from 'node:assert/strict';
import { requestWithDeadline } from '../app/state/http-deadline.js';

test('requestWithDeadline forwards the request options and its abort signal', async () => {
  let received;
  const http = {
    async request(url, options) {
      received = { url, options };
      return { ok: true, status: 200 };
    }
  };
  const response = await requestWithDeadline(http, 'https://example.test/index.json', { maxBytes: 2048 }, 1000);
  assert.equal(response.ok, true);
  assert.equal(received.url, 'https://example.test/index.json');
  assert.equal(received.options.maxBytes, 2048);
  assert.equal(received.options.signal.aborted, false);
});

test('requestWithDeadline aborts a request that exceeds its deadline', async () => {
  const http = {
    request(_url, { signal }) {
      return new Promise((resolve, reject) => {
        signal.addEventListener('abort', () => reject(new Error('aborted')));
      });
    }
  };
  await assert.rejects(
    requestWithDeadline(http, 'https://example.test/slow.json', {}, 10),
    /aborted/
  );
});
