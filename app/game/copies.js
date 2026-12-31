// Jobee'sLair 1.0.2: a game's copies as the rows of its page (Copies.jsx): the game's own files, its updates, its add-ons
// and its backports, each under its heading, best first in each, and which rows are in view. Another region's files
// wait behind one row. Nothing here draws or reads a file.

import { kindOf } from '../state/release-kind.js';

  var KINDS = ["game", "update", "dlc", "backport"];
  var ROW = 64, HEAD = 40;
  // Files of the United Kingdom's copy go with Europe's; one for the whole world, or with no region said, is anyone's.
  var home = (region) => region === "uk" ? "eu" : region === "world" ? null : region;
  // The rows, top to bottom: a heading over each kind when there is more than one, the copies in `order` (indexes into
  // `releases`, best first), "Other regions", "Check link health", then the links that can't be had, folded until
  // asked for (`all`). `regionFor` gives a copy's region and `selected` is the chosen copy: with a region known for it,
  // the copies of another one are behind "Other regions" (`others`: open).
  function copyRows(releases, order, { regionFor = () => null, selected = -1, others = false, all = false } = {}) {
    const mine = releases[selected] ? home(regionFor(releases[selected])) : null;
    const own = [], away = [], gone = [];
    for (const index of order) {
      const release = releases[index];
      if (!release) continue;
      const region = home(regionFor(release));
      (release.unavailableReason ? gone : mine && region && region !== mine ? away : own).push(index);
    }
    const rows = [];
    const copy = (index, group) => ({ key: `copy:${releases[index].id ?? index}`, kind: "copy", group, index });
    const add = (indexes, part) => {
      const kinds = KINDS.map((group) => [group, indexes.filter((index) => kindOf(releases[index]) === group)]).filter(([, list]) => list.length);
      const headed = kinds.length > 1 || kinds.some(([group]) => group !== "game");
      for (const [group, list] of kinds) {
        if (headed) rows.push({ key: `head:${part}:${group}`, kind: "head", group, count: list.length });
        for (const index of list) rows.push(copy(index, group));
      }
    };
    add(own, "own");
    if (away.length) rows.push({ key: "others", kind: "others", count: away.length, open: others });
    if (away.length && others) add(away, "away");
    rows.push({ key: "check", kind: "check" });
    if (gone.length && (all || !own.length && !away.length)) {
      rows.push({ key: "head:unavailable", kind: "head", group: "unavailable", count: gone.length });
      for (const index of gone) rows.push(copy(index, "unavailable"));
    } else if (gone.length) rows.push({ key: "more", kind: "more", count: gone.length });
    return rows;
  }
  var heightOf = (row) => row.kind === "head" ? HEAD : ROW;
  // The rows in view in `room` px with the one at `at` about the middle: whole rows only, the last ones filling the room
  // at the end, and never a heading alone at the bottom.
  function inView(rows, at, room) {
    const tops = [];
    let total = 0;
    for (const row of rows) {
      tops.push(total);
      total += heightOf(row);
    }
    let first = 0;
    if (total > room) {
      const want = Math.min(tops[at] + ROW / 2 - room / 2, total - room);
      while (first < at && tops[first] < want) first++;
      if (rows[first - 1]?.kind === "head" && tops[at] + ROW - tops[first - 1] <= room) first--;
    }
    let end = first;
    while (end < rows.length && tops[end] + heightOf(rows[end]) - tops[first] <= room) end++;
    while (end > first && rows[end - 1].kind === "head") end--;
    return rows.slice(first, end);
  }
  // The row a step up or down lands on (headings are passed over); null at either end.
  function stepFrom(rows, at, down) {
    let next = at + (down ? 1 : -1);
    while (rows[next]?.kind === "head") next += down ? 1 : -1;
    return rows[next] ?? null;
  }

export { HEAD, ROW, copyRows, inView, stepFrom };
