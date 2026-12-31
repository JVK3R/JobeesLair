// 1.0.2 (overnight A2): the app's side of the download service (app/state/download-service.js): off it changes nothing;
// on it starts the service through the payload loader with a token, sends transfers and installs there, keeps the
// engine's task shape, falls back to the app's engine on any refusal or silence, routes relinks, turns the service off,
// and asks it to power off when the queue is done. The service itself is tested by ps5-react/tools/test_download_service.py.
// Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const repo = process.env.JL_REPO || fileURLToPath(new URL('..', import.meta.url));
const load = (rel) => import(pathToFileURL(path.join(repo, rel)).href);
const { createDownloadService, engineSnapshot, SERVICE_ELF, SERVICE_PORT } = await load('app/state/download-service.js');

const tick = () => new Promise((resolve) => setImmediate(resolve));

function memoryFs() {
  const files = new Map();
  return {
    files,
    exists: (p) => files.has(p),
    readFile: (p) => { if (!files.has(p)) throw new Error(`ENOENT ${p}`); return files.get(p); },
    writeFile: (p, text) => files.set(p, text),
    remove: (p) => files.delete(p),
    mkdir() {},
  };
}

// A fake service on 127.0.0.1: `state` holds its jobs; each GET of a job moves it one step through `script`.
function fakeService({ fs, folder, version = '1.0.2-test', running = true } = {}) {
  const service = {
    running, version, token: null, requests: [], transfers: new Map(), installs: new Map(), next: 1,
    script: ['downloading', 'downloading', 'completed'], refuse: null, silent: false, whenDone: null, limit: null,
  };
  const reply = (status, data) => ({ status, ok: status < 300, json: async () => data });
  service.http = {
    async request(url, options) {
      assert.ok(url.startsWith(`http://127.0.0.1:${SERVICE_PORT}/`), url);
      const route = url.slice(`http://127.0.0.1:${SERVICE_PORT}`.length);
      const body = options.body ? JSON.parse(options.body) : undefined;
      service.requests.push({ method: options.method, route, body, token: options.headers['X-JL-Token'] });
      if (!service.running || service.silent) throw new Error('Http.request: connection refused');
      const token = fs.files.get(`${folder}/token`)?.trim() ?? service.token;
      if (options.headers['X-JL-Token'] !== token) return reply(401, { error: 'token' });
      if (route === '/v1/hello') return reply(200, { service: 'jl-download-service', protocol: 1, version: service.version, handingOver: false });
      if (route === '/v1/limit') { service.limit = body.bytesPerSecond; return reply(200, {}); }
      if (route === '/v1/whendone') { service.whenDone = body; return reply(200, { action: body.action }); }
      if (route === '/v1/stop') { service.stopped = true; for (const job of service.transfers.values()) job.state = 'paused'; return reply(200, { ok: true }); }
      if (route === '/v1/transfers' || route === '/v1/installs') {
        if (service.refuse) return reply(service.refuse.status, { error: service.refuse.error });
        const id = `${route === '/v1/transfers' ? 't' : 'i'}${service.next++}`;
        const job = { id, state: 'queued', written: 0, total: 100, step: 0, body };
        (route === '/v1/transfers' ? service.transfers : service.installs).set(id, job);
        return reply(200, { ...job, attached: false });
      }
      const match = /^\/v1\/(transfers|installs)\/([^/]+)(\/(cancel|link))?$/.exec(route);
      if (match) {
        const job = (match[1] === 'transfers' ? service.transfers : service.installs).get(match[2]);
        if (!job) return reply(404, { error: 'no such job' });
        if (match[4] === 'cancel') { job.state = 'cancelled'; return reply(200, job); }
        if (match[4] === 'link') { job.link = body.url; job.needsLink = false; return reply(200, job); }
        if (!['completed', 'cancelled', 'failed', 'paused'].includes(job.state)) {
          job.state = service.script[Math.min(job.step++, service.script.length - 1)];
          job.written = job.state === 'completed' ? 100 : 50;
        }
        return reply(200, { id: job.id, state: job.state, written: job.written, total: job.total, received: job.written, bytesPerSecond: 10, connections: 2, retries: 0, error: job.error || (job.state === 'failed' && service.failError) || '', needsLink: job.needsLink, status: job.state === 'completed' ? 'completed' : undefined });
      }
      return reply(404, {});
    },
  };
  service.payloads = {
    sent: [],
    send(elf, { request }) {
      service.payloads.sent.push({ elf, request });
      const lines = request.split('\n');
      service.token = lines[3];
      service.running = true;
      fs.files.set(`${folder}/answer.txt`, `ready ${service.version} 42\n`);
      return { ok: true };
    },
  };
  return service;
}

function engineTask(result = { written: 100, total: 100 }) {
  const engine = {
    requests: [], installs: [], streams: [], relinks: [],
    enqueue(options) { engine.requests.push(options); return engine.make({ ...result, destination: options.destination }); },
    install(options) { engine.installs.push(options); return engine.make({ status: 'completed' }); },
    installStream(options) { engine.streams.push(options); return engine.make({ status: 'completed' }); },
    relink(id, url) { engine.relinks.push([id, url]); return true; },
    setRateLimit(bytes) { engine.limit = bytes; },
    make(value) {
      const done = Promise.resolve({ state: 'completed', ...value });
      return { id: 99, done, cancel() {}, snapshot: {}, subscribe(fn) { fn({ state: 'queued' }); return () => {}; } };
    },
  };
  return engine;
}

function setup({ on = true, stream = false, whenDone, version, running, settings: start = {}, randomHex } = {}) {
  const fs = memoryFs();
  const folder = '/data/ps5-react/PPSA99471/service';
  const service = fakeService({ fs, folder, version, running });
  let settings = { backgroundDownloads: on, streamInstall: stream, ...whenDone && { whenDone }, ...start };
  let pending = 0;
  const lines = [];
  const client = createDownloadService({
    fs, http: service.http, payloads: service.payloads, platform: 'ps5', version: '1.0.2-test', title: 'PPSA99471', folder,
    settings: { load: () => settings, save: (next) => { settings = next; } }, rateLimit: () => 5 * 1024 ** 2, pending: () => pending,
    t: (key, values) => `${key}:${values?.seconds ?? ''}`, wait: async () => { await tick(); }, random: () => 0.5, randomHex, say: (line) => lines.push(line),
  });
  return { fs, folder, service, client, lines, settings: () => settings, setPending: (n) => { pending = n; } };
}

test('off: the engine itself, unchanged (the queue-only marks are taken off)', async () => {
  const { client, service } = setup({ on: false });
  const engine = engineTask();
  const downloads = client.downloads(engine);
  const task = downloads.enqueue({ url: 'https://h/x.pkg', destination: '/data/downloads/packages/x.pkg', thenInstall: true, thenName: 'X' });
  assert.equal(engine.requests.length, 1);
  assert.deepEqual(engine.requests[0], { url: 'https://h/x.pkg', destination: '/data/downloads/packages/x.pkg' });
  assert.equal(task.id, 99);
  const packages = client.packages(engine);
  packages.install({ path: '/data/x.pkg', name: 'X' });
  assert.equal(engine.installs.length, 1);
  assert.equal(service.requests.length, 0, 'the service is never asked');
  // Not the PS5: off whatever the settings say.
  const desktop = createDownloadService({ fs: memoryFs(), http: service.http, payloads: service.payloads, platform: 'desktop', version: 'x', title: 'T', folder: '/f', settings: { load: () => ({ backgroundDownloads: true }), save() {} } });
  assert.equal(desktop.enabled(), false);
  assert.equal(await desktop.ensure(), false);
});

test('on: the service is started through the payload loader with a token, and a transfer runs there to completion', async () => {
  const { client, service, fs, folder, settings } = setup({ running: false });
  const engine = engineTask();
  const task = client.downloads(engine).enqueue({ url: 'https://h/x.pkg', destination: '/data/downloads/packages/x.pkg', storageRoot: '/data', connections: 64, thenInstall: true, thenName: 'X' });
  const seen = [];
  task.subscribe((snapshot) => seen.push(snapshot.state));
  const result = await task.done;
  assert.equal(result.state, 'completed');
  assert.equal(result.destination, '/data/downloads/packages/x.pkg');
  assert.equal(result.total, 100);
  assert.equal(engine.requests.length, 0, 'the app engine was not used');
  assert.equal(service.payloads.sent.length, 1);
  const { elf, request } = service.payloads.sent[0];
  assert.equal(elf, SERVICE_ELF);
  const lines = request.split('\n');
  assert.deepEqual([lines[0], lines[1], lines[2], lines[4], lines[5], lines[6], lines[7]], ['JLS1', '1', '1.0.2-test', folder, '-', 'PPSA99471', String(SERVICE_PORT)]);
  assert.match(lines[3], /^[0-9a-f]{32}$/);
  assert.equal(fs.files.get(`${folder}/token`).trim(), lines[3], 'the token is in the service folder');
  assert.equal(settings().serviceToken, lines[3], 'and in settings.json');
  const posted = service.requests.find((r) => r.route === '/v1/transfers');
  assert.equal(posted.body.thenInstall, true);
  assert.equal(posted.body.thenName, 'X');
  assert.equal(posted.body.connections, 64);
  assert.ok(service.requests.every((r) => r.token === lines[3] || r.route === '/v1/hello'), 'every call carries the token');
  assert.equal(service.limit, 5 * 1024 ** 2, 'the speed limit goes to the service');
  assert.ok(seen.includes('downloading'));
  assert.equal(client.status().state, 'running');
});

test('a service of this version already running is used as it is; another version is replaced', async () => {
  const same = setup({ settings: { serviceToken: 'a'.repeat(32) } });
  same.service.token = 'a'.repeat(32);
  assert.equal(await same.client.ensure(), true);
  assert.equal(same.service.payloads.sent.length, 0);
  const other = setup({ version: '1.0.1', settings: { serviceToken: 'b'.repeat(32) } });
  other.service.token = 'b'.repeat(32);
  other.service.payloads.send = (elf, { request }) => {
    other.service.version = '1.0.2-test';
    other.service.token = request.split('\n')[3];
    other.fs.files.set(`${other.folder}/answer.txt`, 'ready 1.0.2-test 7\n');
    return { ok: true };
  };
  assert.equal(await other.client.ensure(), true);
  assert.equal(other.service.version, '1.0.2-test');
});

test('refused (permission, a manifest), unreachable, or silent: the app engine takes the job with the same options', async () => {
  const refused = setup();
  refused.service.refuse = { status: 409, error: 'permission' };
  const engine = engineTask();
  const options = { url: 'https://h/x.bin', destination: '/data/downloads/x.bin', thenInstall: true, thenName: 'X' };
  await refused.client.downloads(engine).enqueue(options).done;
  assert.deepEqual(engine.requests, [{ url: 'https://h/x.bin', destination: '/data/downloads/x.bin' }]);
  assert.ok(refused.lines.some((line) => /app's own engine takes it \(permission\)/.test(line)), refused.lines.join('\n'));

  const manifest = setup();
  const engine2 = engineTask();
  manifest.client.downloads(engine2).enqueue({ url: 'https://h/x', destination: '/data/x', pieces: [{}] });
  assert.equal(engine2.requests.length, 1, 'pieces stay with the app engine at once');

  const down = setup({ running: false });
  down.service.payloads.send = () => ({ ok: false, error: 'the payload loader on port 9021 did not answer' });
  const engine3 = engineTask();
  await down.client.downloads(engine3).enqueue({ url: 'https://h/x', destination: '/data/x' }).done;
  assert.equal(engine3.requests.length, 1);
  assert.equal(down.client.status().state, 'failed');
  assert.match(down.client.status().error, /9021/);

  const silent = setup();
  const engine4 = engineTask();
  silent.service.script = ['downloading'];
  const task = silent.client.downloads(engine4).enqueue({ url: 'https://h/x', destination: '/data/x' });
  for (let i = 0; i < 10; i++) await tick();
  silent.service.silent = true;
  await task.done;
  assert.equal(engine4.requests.length, 1, 'carried on by the app after the service went quiet');
});

test('1.0.2 pre.4: one writer: the app engine waits while the service still holds the partial, then carries it on', async () => {
  const IN_USE = 'partial file is in use by another download; wait until it stops';
  const inUse = (destination) => Promise.reject(new Error(`Downloads.enqueue ${destination}: ${IN_USE}`));
  // The service went quiet mid-handover; its partial is still open for three more tries of the app's engine.
  const quiet = setup();
  quiet.service.refuse = { status: 409, error: 'permission' };
  const engine = engineTask();
  let held = 3;
  const make = engine.enqueue.bind(engine);
  engine.enqueue = (options) => {
    if (held-- > 0) {
      engine.requests.push(options);
      const done = inUse(options.destination); done.catch(() => {});
      return { id: 9, done, cancel() {}, snapshot: {}, subscribe(fn) { fn({ state: 'failed', error: IN_USE }); return () => {}; } };
    }
    return make(options);
  };
  const seen = [];
  const task = quiet.client.downloads(engine).enqueue({ url: 'https://h/x.bin', destination: '/data/x.bin' });
  task.subscribe((snapshot) => seen.push(snapshot.state));
  const value = await task.done;
  assert.equal(value.state, 'completed');
  assert.equal(engine.requests.length, 4, 'asked again until the file was let go');
  assert.ok(!seen.includes('failed'), 'the wait is not shown as a failure');
  assert.ok(quiet.lines.some((line) => /waiting for it to let go/.test(line)), quiet.lines.join('\n'));

  // The service itself found the partial in use when it went to resume it: the app's engine takes it.
  const busy = setup();
  busy.service.script = ['failed'];
  busy.service.failError = IN_USE;
  const engine2 = engineTask();
  await busy.client.downloads(engine2).enqueue({ url: 'https://h/y', destination: '/data/y' }).done;
  assert.equal(engine2.requests.length, 1);

  // Cancelled while it waits: ends as a cancelled task.
  const gone = setup();
  gone.service.refuse = { status: 409, error: 'permission' };
  const engine3 = engineTask();
  engine3.enqueue = (options) => { engine3.requests.push(options); const done = inUse(options.destination); done.catch(() => {}); return { id: 9, done, cancel() {}, snapshot: {}, subscribe() { return () => {}; } }; };
  const task3 = gone.client.downloads(engine3).enqueue({ url: 'https://h/z', destination: '/data/z' });
  for (let i = 0; i < 10; i++) await tick();
  task3.cancel();
  const error = await task3.done.then(() => null, (failure) => failure);
  assert.equal(error?.name, 'AbortError');
});

test('1.0.2 pre.4: the token comes from the engine\'s cryptographic source when it has one', async () => {
  const secure = setup({ running: false, randomHex: (bytes) => 'ab'.repeat(bytes) });
  assert.ok(await secure.client.ensure());
  assert.equal(secure.settings().serviceToken, 'ab'.repeat(16));
  assert.equal(secure.service.payloads.sent[0].request.split('\n')[3], 'ab'.repeat(16));
  // An older engine (no source, or a bad answer): the old way, still 32 hex digits.
  for (const randomHex of [() => null, () => 'not hex', () => { throw new Error('no'); }]) {
    const old = setup({ running: false, randomHex });
    assert.ok(await old.client.ensure());
    assert.match(old.settings().serviceToken, /^[0-9a-f]{32}$/);
  }
});

test('cancel: the service is told, and the task ends as the engine ends a cancelled one (AbortError)', async () => {
  const { client, service } = setup();
  service.script = ['downloading'];
  const task = client.downloads(engineTask()).enqueue({ url: 'https://h/x', destination: '/data/x' });
  for (let i = 0; i < 10; i++) await tick();
  task.cancel();
  const error = await task.done.then(() => null, (failure) => failure);
  assert.equal(error?.name, 'AbortError');
  assert.match(error.message, /^Downloads\.enqueue \/data\/x: /);
  assert.ok(service.requests.some((r) => r.route.endsWith('/cancel')));
});

test('a failed transfer fails with the engine\'s words; one the service let go (turned off) goes on in the app', async () => {
  const failed = setup();
  failed.service.script = ['failed'];
  const task = failed.client.downloads(engineTask()).enqueue({ url: 'https://h/x', destination: '/data/x' });
  failed.service.transfers.forEach(() => {});
  const error = await task.done.then(() => null, (failure) => failure);
  assert.ok(error && error.name !== 'AbortError');

  const off = setup();
  off.service.script = ['downloading'];
  const engine = engineTask();
  const running = off.client.downloads(engine).enqueue({ url: 'https://h/y', destination: '/data/y' });
  for (let i = 0; i < 10; i++) await tick();
  await off.client.setEnabled(false);
  assert.equal(off.service.stopped, true);
  await running.done;
  assert.equal(engine.requests.length, 1, 'the app engine resumed it');
  assert.equal(off.client.status().state, 'off');
});

test('installs: through the service, relinks to the service for its jobs and to the engine for the engine\'s', async () => {
  const { client, service } = setup({ stream: true });
  const engine = engineTask();
  const packages = client.packages(engine);
  const result = await packages.install({ path: '/data/downloads/packages/x.pkg', name: 'X' }).done;
  assert.equal(result.status, 'completed');
  assert.equal(engine.installs.length, 0);
  service.script = ['installing', 'installing', 'installing', 'completed'];
  const stream = packages.installStream({ url: 'https://h/x.pkg?sig=1', key: '/data/downloads/packages/s.pkg', name: 'S', size: 100, headers: ['Cookie: a=b'] });
  for (let i = 0; i < 6; i++) await tick();
  const posted = service.requests.filter((r) => r.route === '/v1/installs').at(-1).body;
  assert.deepEqual([posted.url, posted.key, posted.size, posted.headers], ['https://h/x.pkg?sig=1', '/data/downloads/packages/s.pkg', 100, { Cookie: 'a=b' }]);
  packages.relink(stream.id, 'https://h/x.pkg?sig=2');
  for (let i = 0; i < 3; i++) await tick();
  assert.equal([...service.installs.values()].at(-1).link, 'https://h/x.pkg?sig=2');
  await stream.done;
  assert.equal(client.streamOn(), true);
  packages.relink(99, 'https://h/z');
  assert.deepEqual(engine.relinks, [[99, 'https://h/z']]);
  // Off: the engine's installStream; an engine without one says so.
  const off = setup({ on: false });
  const old = engineTask();
  delete old.installStream;
  assert.throws(() => off.client.packages(old).installStream({ url: 'https://h/x.pkg' }), /newer engine/);
});

test('when downloads finish: with the service on, the queue\'s waiting count goes to it; off, it is started once the queue is done', async () => {
  const on = setup({ whenDone: 'off', settings: { serviceToken: 'c'.repeat(32) } });
  on.service.token = 'c'.repeat(32);
  on.setPending(2);
  await on.client.queueChanged(true);
  assert.deepEqual(on.service.whenDone, { action: 'off', pending: 2, notice: 'downloads.whenDone.notice.off:{seconds}' });
  on.client.setWhenDone('none');
  await tick(); await tick();
  assert.equal(on.service.whenDone.action, 'none');

  const local = setup({ on: false, whenDone: 'rest', running: false });
  await local.client.queueChanged(true);
  assert.equal(local.service.payloads.sent.length, 0, 'nothing while it works');
  await local.client.queueChanged(false);
  assert.equal(local.service.payloads.sent.length, 1, 'started for the power call');
  assert.deepEqual(local.service.whenDone, { action: 'rest', pending: 0, worked: true, notice: 'downloads.whenDone.notice.rest:{seconds}' });
  await local.client.queueChanged(false);
  assert.equal(local.service.requests.filter((r) => r.route === '/v1/whendone').length, 1, 'asked once per finish');
  // Stay on (the default): never asked.
  const none = setup({ on: false });
  await none.client.queueChanged(true);
  await none.client.queueChanged(false);
  assert.equal(none.service.requests.length, 0);
});

test('the engine snapshot shape: what the queue reads from a task', () => {
  const s = engineSnapshot({ id: 't1', state: 'downloading', written: 5, total: 10, received: 6, bytesPerSecond: 3, connections: 2, retries: 1, error: '' }, '/d');
  assert.deepEqual(s, { id: 't1', destination: '/d', state: 'downloading', received: 6, written: 5, total: 10, bytesPerSecond: 3, connections: 2, retries: 1, bufferedBytes: 0 });
  const i = engineSnapshot({ id: 'i1', state: 'installing', written: 1, total: null, status: 'playable', contentId: 'C', needsLink: true, served: 9, fetched: 10, relinks: 1 }, '/p');
  assert.equal(i.needsLink, true);
  assert.equal(i.status, 'playable');
  assert.equal(i.served, 9);
});
