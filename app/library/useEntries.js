// The Library's titles as its page shows them: each entry of the shelf (useShelf.js) with its play time, whether it is
// kept on internal storage, how a move of it is going and what ShadowMount's health check says, in the order chosen.
// 1.0.2: an entry nothing changed about is the very object it was, so a game on the move redraws its own tile and no other.

import { useMemo, useRef } from 'react';
import { titleOf } from './make-room.js';
import { useRoomRunner } from './room-runner.js';
import { useShelf } from './useShelf.js';
import { useKeptInternal } from '../state/keep-internal.js';
import { useMounts } from '../state/mount-monitor.js';
import { usePlaytimes } from '../state/playtime.js';

var SORTS = ["recent", "played", "most", "size"];
var lastPlayedOf = (entry) => entry.played?.lastPlayed ?? 0;
var secondsOf = (entry) => entry.played?.seconds ?? 0;
var ORDER = {
  recent: null,
  played: (a, b) => lastPlayedOf(b) - lastPlayedOf(a),
  most: (a, b) => secondsOf(b) - secondsOf(a) || lastPlayedOf(b) - lastPlayedOf(a),
  size: (a, b) => b.size - a.size
};
var hundredth = (fraction) => Math.round((fraction ?? 0) * 100) / 100;
function motionOf(entry, running) {
  const moving = entry.jobs.find((job) => job.moving)?.moving;
  if (running?.kind === "moving") return { ...running, fraction: hundredth(running.fraction) };
  if (!moving) return null;
  return moving.interrupted ? { kind: "stopped", to: moving.to, error: moving.error } : { kind: "moving", to: moving.to, fraction: hundredth(moving.total ? moving.written / moving.total : 0) };
}
var ADDED = ["played", "kept", "health", "removing"];
var sameMotion = (a, b) => a === b || Boolean(a && b) && a.kind === b.kind && a.to === b.to && a.fraction === b.fraction && a.error === b.error;

/** { entries, jobs, drives, ready, mounts, room }: `version` is read again after a change, `sort` one of SORTS. */
function useEntries(version, sort) {
  const { jobs, entries: shelf, drives, ready } = useShelf(version);
  const mounts = useMounts(), playtimes = usePlaytimes(), kept = useKeptInternal(), room = useRoomRunner();
  const before = useRef(new Map());
  const entries = useMemo(() => {
    const now = new Map();
    const list = shelf.map((entry) => {
      const title = titleOf(entry), running = room.entries?.[entry.key];
      const added = { played: playtimes[title] ?? null, kept: kept.has(entry.key), health: mounts.titles?.[title]?.problem ?? null, removing: entry.removing || running?.kind === "removing" };
      const motion = motionOf(entry, running), was = before.current.get(entry.key);
      const same = was?.shelf === entry && sameMotion(was.entry.motion, motion) && ADDED.every((name) => was.entry[name] === added[name]);
      const shown = same ? was.entry : { ...entry, ...added, motion };
      now.set(entry.key, { shelf: entry, entry: shown });
      return shown;
    });
    before.current = now;
    return ORDER[sort] ? list.sort(ORDER[sort]) : list;
  }, [shelf, playtimes, kept, room.entries, mounts.titles, sort]);
  return { entries, jobs, drives, ready, mounts, room };
}

export { SORTS, secondsOf, useEntries };
