// A cancellable deadline for bounded metadata requests. The native transport accepts a
// compatible AbortSignal and cancels a request even when it is queued behind another task.
function deadline(ms) {
  const listeners = new Set();
  const signal = {
    aborted: false,
    addEventListener(type, listener) {
      if (type !== "abort") return;
      if (signal.aborted) listener();
      else listeners.add(listener);
    },
    removeEventListener(type, listener) {
      if (type === "abort") listeners.delete(listener);
    }
  };
  const timer = setTimeout(() => {
    signal.aborted = true;
    for (const listener of [...listeners]) listener();
    listeners.clear();
  }, ms);
  return {
    signal,
    clear() {
      clearTimeout(timer);
      listeners.clear();
    }
  };
}

async function requestWithDeadline(http, url, options = {}, timeoutMs = 10000) {
  const timer = deadline(timeoutMs);
  try {
    const response = await http.request(url, { ...options, signal: timer.signal });
    if (timer.signal.aborted) {
      throw Object.assign(new Error(`Request timed out after ${timeoutMs} ms: ${url}`), { timedOut: true });
    }
    return response;
  } finally {
    timer.clear();
  }
}

export { deadline, requestWithDeadline };
