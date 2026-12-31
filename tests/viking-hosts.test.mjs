// 1.0.2: the servers a VikingFile capture may be sent on to (app/state/viking-capture.js). VikingFile began sending
// files from OVH's Strasbourg storage in December 2026 (.s3.sbg.), which 1.0.1 refused ("Viking files not working").
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { vikingTransferHost } from '../app/state/viking-capture.js';

test('VikingFile captures go on to its own servers and its storage, nowhere else', () => {
  const taken = ['vikingfile.com', 'ar.vikingfile.com', 'cdn3.vikingfile.com', 'vik1ngfile.site', 'dl.vik1ngfile.site',
    'vf-files.s3.bhs.io.cloud.ovh.net', 'vf-files.s3.sbg.io.cloud.ovh.net', 'a.b.s3.gra.io.cloud.ovh.net', 'abc123.r2.cloudflarestorage.com', 'files.abc123.r2.cloudflarestorage.com'];
  for (const host of taken) assert.ok(vikingTransferHost(host), host);
  const refused = ['evil.com', 'vikingfile.com.evil.com', 'notvikingfile.com', 'vikingfile.co', 's3.sbg.io.cloud.ovh.net.evil.com',
    'x.s3.sbg.io.cloud.ovh.net.evil.com', 'evil.com/.s3.sbg.io.cloud.ovh.net', 'r2.cloudflarestorage.com', 'files.abc.r2.cloudflarestorage.com.evil.com', ''];
  for (const host of refused) assert.ok(!vikingTransferHost(host), host);
});
