#!/usr/bin/env node
// 1.0.1: copies the catalog's edits and details (ps5/edits.jlx, ps5/meta.jlx in the lists' clone) into app/data/lists,
// where a console with no copy of its own yet (a fresh install) reads them, so its first launch already shows the
// Discover pins, the details and the copied pictures. The app's own refresh replaces them from the next launch on.
//
//   git -C ~/.jobeeslair/JobeesLair-Lists pull, then: node tools/catalog/snapshot.mjs
//
// Run it before each release build.

import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { LISTS_DIR } from './lists-dir.mjs';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const { readJlx } = await import(pathToFileURL(path.join(repo, 'app/state/jlx.js')).href);
const out = path.join(repo, 'app/data/lists');
fs.mkdirSync(out, { recursive: true });
for (const name of ['edits.jlx', 'meta.jlx']) {
  const text = fs.readFileSync(path.join(LISTS_DIR, 'ps5', name), 'utf8');
  const document = JSON.parse(readJlx(text));
  if (!document || document.version !== 1) throw new Error(`${name}: not version 1`);
  fs.writeFileSync(path.join(out, name), text);
  console.log(`${name}: ${text.length} characters`);
}
// When the lists were as copied (their last commit): a console's own copy fetched before that is older than these, and
// the app takes these instead (app/state/feeds.js), so an update brings the newest without a second launch.
const at = execFileSync('git', ['-C', LISTS_DIR, 'log', '-1', '--format=%cI'], { encoding: 'utf8' }).trim();
if (!Number.isFinite(Date.parse(at))) throw new Error(`the lists' last commit has no time: ${at}`);
fs.writeFileSync(path.join(out, 'stamp.json'), `${JSON.stringify({ at: new Date(at).toISOString() })}\n`);
console.log(`as of ${new Date(at).toISOString()}`);
