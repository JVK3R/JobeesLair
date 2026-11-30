// '@ps5-react/core' (and 'react') for the feed memory benchmark, under QuickJS: files go to a real folder, so a cache
// written is not held in the script heap, and a file read is buffered outside it, as on the console; Http.request
// answers with the feed file named by FEED_BODY, wrapped as runtime/js/native.js wraps the host's answer (the response keeps the body, text() returns it).
import * as std from 'qjs:std';
import * as os from 'qjs:os';

var ROOT = std.getenv('FEED_BENCH_DATA');
var BODY = std.getenv('FEED_BODY');
var requests = 0;
export var requestCount = () => requests;

function mkdirs(path) {
  let at = '';
  for (const part of path.split('/').filter(Boolean)) {
    at += `/${part}`;
    os.mkdir(at);
  }
}
function write(path, text, mode) {
  const file = std.open(path, mode);
  if (!file) throw new Error(`cannot open ${path}`);
  file.puts(String(text));
  file.close();
}

export const FileSystem = {
  dataDir: ROOT,
  exists: (path) => os.stat(path)[1] === 0,
  readFile(path) {
    const text = __readFile(path);
    if (text == null) throw new Error(`no such file: ${path}`);
    return text;
  },
  writeFile: (path, text) => write(path, text, 'w'),
  appendFile: (path, text) => write(path, text, 'a'),
  mkdir: (path) => mkdirs(path),
  rename(from, to) {
    if (os.rename(from, to)) throw new Error(`cannot rename ${from}`);
  },
  remove: (path) => os.remove(path),
  stat: () => null,
  readDir: () => []
};

export const Http = {
  async request(url, options = {}) {
    requests++;
    const response = await new Promise((resolve) => os.setTimeout(() => resolve({ status: 200, url, headers: {}, body: __readFile(BODY) }), 0));
    const read = { text: async () => response.body, json: async () => JSON.parse(response.body) };
    return Object.freeze({ status: response.status, ok: response.status >= 200 && response.status < 300,
      url: response.url || url, headers: Object.freeze({ ...response.headers }), ...read });
  }
};

export const useState = (value) => [typeof value === 'function' ? value() : value, () => {}];
export const useEffect = () => {};
export default {};
