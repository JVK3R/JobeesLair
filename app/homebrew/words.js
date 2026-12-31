// What the Homebrew section says about an app, the same on its shelf, its page and in Search.

import { formatNumber2 } from '../i18n/core.js';
import { formatDate3 } from '../state/catalog.js';
import { isoDate } from '../state/clock.js';

var SEP = "  \u00b7  ";
// A category's name: this language's, or the index's English one.
function categoryName(t2, category) {
  const key = `homebrew.category.${category.id}`;
  const translated = t2(key);
  return translated === key ? category.name : translated;
}
function categoryOf(t2, index, app) {
  const category = index.categories.find((one) => one.id === app.category);
  return category ? categoryName(t2, category) : "";
}
// "1,557 stars", and with `version` "1,557 stars", "v1.2": the byline without its maker, who is named beside it.
var starsOf = (t2, app, version = "") => t2("homebrew.byline", { author: "", stars: formatNumber2(app.stars), version }).split(" \u00b7 ").map((part) => part.trim()).filter(Boolean);
function whenOf(t2, ms) {
  if (!ms) return "";
  const days = Math.max(0, Math.floor((Date.now() - ms) / 864e5));
  if (days === 0) return t2("homebrew.today");
  return days < 45 ? t2("homebrew.daysAgo", { count: days }) : formatDate3(isoDate(ms));
}
// "Released today": the word (not a date's month) inside a line.
function releasedOf(t2, app) {
  const { date } = app.release;
  const when = whenOf(t2, date);
  return when ? `${t2("homebrew.facts.released")} ${Date.now() - date < 45 * 864e5 ? when[0].toLowerCase() : when[0]}${when.slice(1)}` : "";
}
// The picture that lights the room: its icon, else what stands in for one.
var lightOf = (app) => app.iconFromAvatar ? app.logo ?? app.hero ?? app.icon : app.icon ?? app.logo ?? app.hero;

// The first line of an app's release notes that says something: not a heading, a version or a link.
var MARKS = /^[\s>#*\u2022\u2013\u2014+-]+|^\d+[.)]\s+|\*\*|__|`/g;
var HEADING = /^(what['\u2019]?s (new|changed)|change ?log|full changelog|release notes|changes|highlights|new|fixed|fixes|added|notes?)\b[^.]{0,24}$/i;
var news = new WeakMap();
function newsOf(app) {
  if (!news.has(app)) {
    const { notes, title, tag } = app.release;
    let from = 0, said = "";
    while (from < notes.length && !said) {
      let end = notes.indexOf("\n", from);
      if (end < 0) end = notes.length;
      const text = notes.slice(from, end).replace(MARKS, "").trim();
      from = end + 1;
      const heading = text.length < 14 || text.endsWith(":") || HEADING.test(text) || text === title || text.length < 60 && tag && text.includes(tag);
      if (!heading && !/^(https?:|\[|!|<|\|)|\?$/.test(text)) said = text;
    }
    news.set(app, said);
  }
  return news.get(app);
}

// Where an install stands, in the words on its button.
function taskWords(t2, task) {
  if (task.phase === "waiting") return t2(task.waitFor === "unpack" ? "homebrew.phase.waitingUnpack" : "homebrew.phase.waiting");
  if (task.phase === "downloading") return t2("homebrew.phase.downloading", { percent: task.total ? Math.min(100, Math.floor(task.written / task.total * 100)) : 0 });
  return t2(task.phase === "extracting" ? "homebrew.phase.extracting" : "homebrew.phase.installing");
}
// Where the app stands on this console, or null: { label, lit }.
function standing(t2, status) {
  if (status.task) return { label: taskWords(t2, status.task), lit: true };
  if (status.failed) return { label: t2("homebrew.badge.failed") };
  if (status.update) return { label: t2("homebrew.updateFrom", { version: status.record.tag }), lit: true };
  if (status.record) return { label: t2("homebrew.installedVersion", { version: status.record.tag }) };
  return status.outside ? { label: t2("homebrew.foundOnConsole") } : null;
}

export { SEP, categoryName, categoryOf, lightOf, newsOf, releasedOf, standing, starsOf, taskWords, whenOf };
