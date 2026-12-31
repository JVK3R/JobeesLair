// How fast each stretch of a download came, for its bar (Trace.jsx): the whole in SLICES stretches, each with the mean
// speed it came at while the app was open. Kept here, not in the page, so the bar is whole however late it is opened
// (useDownloadAlerts.js, up as long as the app is, hands every queue's word on).

var SLICES = 64;
var traces = new Map(); // a job's id: { speeds, counts, written }
var sliceOf = (written, total) => Math.min(SLICES - 1, Math.max(0, Math.floor(written / total * SLICES)));

function recordTraces(jobs) {
  for (const job of jobs) {
    if (job.state !== "downloading" || !(job.total > 0) || !(job.bytesPerSecond > 0)) continue;
    let trace = traces.get(job.id);
    // A download started over is a new bar.
    if (!trace || job.written < trace.written) traces.set(job.id, trace = { speeds: new Array(SLICES).fill(0), counts: new Array(SLICES).fill(0), written: 0 });
    const slice = sliceOf(job.written, job.total), n = ++trace.counts[slice];
    trace.speeds[slice] += (job.bytesPerSecond - trace.speeds[slice]) / n;
    trace.written = job.written;
  }
  if (traces.size > jobs.length) for (const id of traces.keys()) if (!jobs.some((job) => job.id === id)) traces.delete(id);
}
var NONE = new Array(SLICES).fill(0);
var traceOf = (id) => traces.get(id)?.speeds ?? NONE;

/**
 * What the bar draws up to slice `head`: `bars` ({ at, height 0..1 }) where a speed is known, and `plain`
 * ({ from, count }), the runs where none is. The slice coming now is left to the bar's white head.
 */
function barsOf(speeds, head) {
  let peak = 0;
  for (let k = 0; k <= head; k++) peak = Math.max(peak, speeds[k]);
  const bars = [], plain = [];
  for (let k = 0; k < head; k++) {
    if (speeds[k] > 0) bars.push({ at: k, height: Math.max(0.1, speeds[k] / peak) });
    else if (plain.length && plain[plain.length - 1].from + plain[plain.length - 1].count === k) plain[plain.length - 1].count++;
    else plain.push({ from: k, count: 1 });
  }
  return { bars, plain, head: { at: head, height: peak ? Math.max(0.1, speeds[head] / peak) : 0.1 } };
}

// A stretch's height in the bar (Trace.jsx), in whole pixels: LOW for none, TALL for the fastest.
var TALL = 44, LOW = 5;
var tallOf = (height) => Math.round(LOW + (TALL - LOW) * height);
/**
 * 1.0.2: what the bar of job `id` looks like at `written` of `total`, as a string: the same string, the same pixels. The
 * chosen download's bar (JobHero.jsx) is drawn again only when it changes, not for every number under it.
 */
function traceLook(id, written, total, held) {
  const head = total ? sliceOf(written, total) : 0;
  const { bars, plain, head: now } = barsOf(traceOf(id), head);
  return `${held ? 1 : 0}|${total ? 1 : 0}|${head}:${tallOf(now.height)}|${bars.map((bar) => `${bar.at}:${tallOf(bar.height)}`).join(",")}|${plain.map((run) => `${run.from}+${run.count}`).join(",")}`;
}

export { LOW, SLICES, TALL, barsOf, recordTraces, sliceOf, tallOf, traceLook, traceOf };
