// ../pub-game-store/native/state/download-sources.js
// reconstructed from the esbuild bundle in eboot.bin
// MODIFIED: archiveRefusal, so an Archive.org 401/403 is a dead link, not a browser check.
// MODIFIED (from Overdrive 1.0.6, MyLuxy): Vikingfile's own file links are direct and its pages give theirs;
// FileKeeper's file was had without the browser until 0.5.8; it refuses the app's own requests now, so its page opens
// in the browser.
// MODIFIED: a source marked `debrid` (state/debrid.js) is of kind "debrid": the resolver hands it to the
// debrid provider given to it, which answers with that service's direct link.
// MODIFIED (0.5.1): a magnet link is of kind "torrent": it downloads only through a debrid service (which
// fetches the torrent, then hands out a direct link), so unmarked it says to add one. A debrid answer may
// name the bytes' own size (expectedBytes; null when unknown) and say they are a repack of the listing
// (a torrent's files as one zip), so the listed size and checksum are not held against them.


  function webURL(value) {
    if (typeof value !== "string" || value.length > 8192 || /[\s\\\x00-\x1f]/.test(value)) throw new Error("Invalid HTTP URL.");
    const match = /^(https?):\/\/([a-z0-9.-]+)(:\d{1,5})?([/?#].*)?$/i.exec(value);
    if (!match || !match[2] || match[2].startsWith(".")) throw new Error("Invalid HTTP URL.");
    return { url: value, host: match[2].toLowerCase(), origin: `${match[1].toLowerCase()}://${match[2]}${match[3] || ""}`, path: match[4] || "/" };
  }
  // A magnet link with a BitTorrent info hash (40 hex or 32 base32 characters), as a feed may list one.
  var isMagnetLink = (value) => typeof value === "string" && value.length <= 8192 && !/[\s\x00-\x1f]/.test(value) && /^magnet:\?(?:[^&]*&)*xt=urn:btih:(?:[0-9a-f]{40}|[a-z2-7]{32})(?:&|$)/i.test(value);
  var hosts2 = {
    mediafire: ["mediafire.com"],
    // 1.0.2: Buzzheavier's short domains and VikingFile's newer mirror domain.
    buzzheavier: ["buzzheavier.com", "bzzhr.co", "bzzhr.to"],
    vikingfile: ["vikingfile.com", "vik1ngfile.site", "vik1ngf1le.online"],
    datanodes: ["datanodes.to"],
    filekeeper: ["filekeeper.net"],
    rootz: ["rootz.so"],
    pixeldrain: ["pixeldrain.com"]
  };
  // The hosts this resolver reaches the file of without the browser, whatever the catalog says.
  var RESOLVED_KINDS = /* @__PURE__ */ new Set(["rootz", "pixeldrain"]);
  // 1.0.2: a host's refusal that another try won't change (Pixeldrain's captcha or free limit): the queue moves to the
  // game's next copy, and the message says to choose another one.
  var HostRefused = class extends Error {
    constructor(message) {
      super(message);
      this.name = "HostRefused";
    }
  };
  // Base64 (standard or URL-safe) to text, for MediaFire's scrambled button; null when it isn't base64. The console's
  // engine has no atob.
  var B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  function fromBase64(value) {
    const clean = String(value || "").replace(/-/g, "+").replace(/_/g, "/").replace(/=+$/, "");
    if (!clean || /[^A-Za-z0-9+/]/.test(clean) || clean.length % 4 === 1) return null;
    let bits = 0, count = 0, out = "";
    for (const char of clean) {
      bits = bits << 6 | B64.indexOf(char);
      count += 6;
      if (count >= 8) {
        count -= 8;
        out += String.fromCharCode(bits >> count & 255);
      }
    }
    try {
      return decodeURIComponent(out.replace(/[\x80-\xff]/g, (c) => `%${c.charCodeAt(0).toString(16)}`));
    } catch {
      return out;
    }
  }
  var isHost = (host2, domain) => host2 === domain || host2.endsWith(`.${domain}`);
  // Archive.org answers 401 for a restricted item and 403 for one taken down. Neither is a
  // check a browser can pass: a login there gives the app no access, it only stays in the
  // console's browser. The status, when it is that refusal, else null.
  function archiveRefusal(release, message) {
    try {
      if (!isHost(webURL(release.browserUrl || release.url).host, "archive.org")) return null;
    } catch {
      return null;
    }
    return /\bHTTP (401|403)\b/.exec(message)?.[1] ?? null;
  }
  function sourceKind(release) {
    if (release.debrid) return "debrid";
    if (release.manifestUrl) return "manifest";
    const value = release.browserUrl || release.url;
    if (!value) return "unavailable";
    if (isMagnetLink(value)) return "torrent";
    const { host: host2, path } = webURL(value);
    const provider = Object.keys(hosts2).find((name) => hosts2[name].some((domain) => isHost(host2, domain)));
    if (provider === "mediafire" && host2.startsWith("download")) return "direct";
    if (provider === "vikingfile" && /^\/d\//.test(path) && !release.browserUrl) return "direct";
    if (provider) return provider;
    if (host2 === "archive.org" && path.startsWith("/download/") || host2 === "github.com" && path.includes("/releases/download/") || /\.(?:ffpfsc|ffpfs|ffpkg|exfat|pkg|zip|rar|7z)(?:[?#]|$)/i.test(path)) return "direct";
    if (release.requiresBrowser || release.source?.startsWith("pegasus")) return "browser";
    return "direct";
  }
  var decode = (value) => value.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'");
  function absolute(value, base) {
    value = decode(value);
    if (value.startsWith("//")) value = `${webURL(base).origin.split(":")[0]}:${value}`;
    else if (value.startsWith("/")) value = webURL(base).origin + value;
    else if (!/^https?:/i.test(value)) value = base.split(/[?#]/)[0].replace(/[^/]*$/, "") + value;
    webURL(value);
    if (base.startsWith("https:") && !value.startsWith("https:")) throw new Error("Provider attempted an insecure redirect.");
    return value;
  }
  function attribute(tag, key) {
    return new RegExp(`(?:^|\\s)${key}\\s*=\\s*["']([^"']*)["']`, "i").exec(tag)?.[1];
  }
  function anchorTag(html, id) {
    return (html.match(/<a\b[^>]*>/gi) || []).find((value) => attribute(value, "id") === id);
  }
  function anchor(html, id) {
    const tag = anchorTag(html, id);
    return tag && attribute(tag, "href");
  }
  // 1.0.2: MediaFire's Download button may carry its link only base64-scrambled (data-scrambled-url), its href then a
  // placeholder ("javascript:void(0)" or "#"). The plain href wins when it is a web address.
  function mediafireButton(html) {
    const tag = anchorTag(html, "downloadButton");
    if (!tag) return void 0;
    const href = attribute(tag, "href");
    if (href && /^(?:https?:)?\/\//i.test(decode(href))) return href;
    const scrambled = fromBase64(attribute(tag, "data-scrambled-url"));
    return scrambled && /^https?:\/\//i.test(scrambled) ? scrambled : href;
  }
  // MediaFire's file key, from /file/<key>/..., /file_premium/<key>/... or ?<key>.
  var mediafireKey = (url) => /\/(?:file|file_premium|view|download)\/([a-z0-9]{10,20})(?:[/?#]|$)/i.exec(webURL(url).path)?.[1] ?? /^\/\?([a-z0-9]{10,20})$/i.exec(webURL(url).path)?.[1] ?? null;
  var BrowserRequired = class extends Error {
    constructor(url, message = "Browser verification required. Open the source, then enter its final file URL.") {
      super(message);
      this.name = "BrowserRequired";
      this.url = webURL(url).url;
    }
  };
  var htmlResponse = (response) => /(?:text\/html|application\/xhtml)/i.test(response.headers?.["content-type"] || "");
  // `debrid`: { resolve(source, { signal }) -> { url } } for sources marked `debrid` (state/debrid.js).
  function createSourceResolver({ http, debrid = null }) {
    async function request(url, options = {}) {
      webURL(url);
      const response = await http.request(url, { maxBytes: 1024 * 1024, ...options });
      if (response.status === 404 || response.status === 410) throw new Error(`Source unavailable: HTTP ${response.status}. Choose another source.`);
      if ([401, 403, 429].includes(response.status)) throw new BrowserRequired(url);
      if (!response.ok && !(response.status >= 300 && response.status < 400)) throw new Error(`Provider HTTP ${response.status}.`);
      return response;
    }
    async function direct(url, signal, headers) {
      webURL(url);
      const response = await request(url, { method: "HEAD", signal, headers });
      if (htmlResponse(response)) throw new BrowserRequired(url);
      if (response.status >= 300) throw new BrowserRequired(url, "The final file redirects with custom headers. Choose another source.");
      return { url: webURL(response.url || url).url, headers, rejectHtml: true };
    }
    // 0.5.8: FileKeeper refuses Jobee'sLair's own requests (its Cloudflare answers 403 to the app since 2026-12), so the
    // app no longer asks it for the file itself: its page opens in the console's browser like any host page, the
    // player waits its countdown there, and the file link is caught as on the other hosts.
    // 0.5.1: Rootz's page (/d/<id>) is a script that sends the browser to /api/files/proxy-download/<id>,
    // which redirects to the file on its CDN (cdn-files.alcyone.so) with no check of any kind. The console
    // browser seldom got that far, so the address is asked for here. A missing file answers 404; a
    // DDoS-Guard challenge (403) falls back to the browser.
    // 1.0.2: Rootz's own API names the file, its CDN link and its size in one answer (/api/files/download-by-short/<id>,
    // {data: {fileName, url, size}}); the redirect below stays as the way when that answer is missing or unusable.
    async function rootzByShort(id, signal) {
      try {
        // Any refusal here (a 404 too: the route may move) leaves it to the redirect, which says whether the file is gone.
        const response = await http.request(`https://www.rootz.so/api/files/download-by-short/${id}`, { maxBytes: 64 * 1024, signal });
        if (!response.ok) return null;
        const data = (await response.json())?.data;
        const file = typeof data?.url === "string" ? absolute(data.url, "https://www.rootz.so/") : null;
        if (!file || !file.startsWith("https:")) return null;
        const bytes = Number(data.size);
        console.log("[sources] rootz", id, "named its file on", webURL(file).host);
        return { url: webURL(file).url, rejectHtml: true, ...Number.isSafeInteger(bytes) && bytes > 0 ? { expectedBytes: bytes } : {} };
      } catch (error) {
        if (signal?.aborted) throw error;
        console.log("[sources] rootz", id, "API answer not used:", error?.message || error);
        return null;
      }
    }
    // 1.0.2: Pixeldrain's API names a file's size and whether it can be had now (availability: empty, or a reason such
    // as "..._captcha_required" or "..._limit_exceeded"); the file is /api/file/<id>?download. A captcha or used-up
    // limit is Pixeldrain's to ask of a person in its own page, never passed here: the game's next copy is used.
    async function pixeldrain(url, signal) {
      const { path } = webURL(url);
      const id = /^\/(?:u|api\/file)\/([A-Za-z0-9]{4,32})(?:[/?#]|$)/.exec(path)?.[1];
      if (!id) throw new BrowserRequired(url);
      const response = await http.request(`https://pixeldrain.com/api/file/${id}/info`, { maxBytes: 64 * 1024, signal });
      if (response.status === 404 || response.status === 410) throw new Error(`Source unavailable: HTTP ${response.status}. Choose another source.`);
      const info = await response.json().catch(() => null);
      const availability = String(info?.availability || "");
      if (/captcha|limit/i.test(availability) || response.status === 403 || response.status === 429)
        throw new HostRefused("Pixeldrain won't hand this file to the app right now (it asks for a captcha or its free limit is used up). Choose another copy.");
      if (availability) throw new Error(`Source unavailable: Pixeldrain says ${availability}. Choose another source.`);
      if (!response.ok || !info) throw new Error(`Provider HTTP ${response.status}.`);
      const bytes = Number(info.size);
      return { url: `https://pixeldrain.com/api/file/${id}?download`, rejectHtml: true, ...Number.isSafeInteger(bytes) && bytes > 0 ? { expectedBytes: bytes } : {} };
    }
    // 1.0.2: MediaFire's API names a file's size without the page (get_info.php); asked once the button gave a link, and
    // nothing is lost when it doesn't answer.
    async function mediafireSize(url, signal) {
      try {
        const key = mediafireKey(url);
        if (!key) return {};
        const response = await http.request(`https://www.mediafire.com/api/1.4/file/get_info.php?quick_key=${key}&response_format=json`, { maxBytes: 64 * 1024, signal });
        const info = response.ok ? (await response.json())?.response : null;
        const bytes = info?.result === "Success" ? Number(info.file_info?.size) : NaN;
        return Number.isSafeInteger(bytes) && bytes > 0 ? { expectedBytes: bytes } : {};
      } catch (error) {
        if (signal?.aborted) throw error;
        return {};
      }
    }
    async function rootz(url, signal) {
      const id = /^\/d\/([A-Za-z0-9_-]{4,32})(?:[/?#]|$)/.exec(webURL(url).path)?.[1];
      if (!id) throw new BrowserRequired(url);
      const named = await rootzByShort(id, signal);
      if (named) return named;
      const next = await request(`https://www.rootz.so/api/files/proxy-download/${id}`, { signal, followRedirects: false, headers: { Referer: url } });
      const location2 = next.headers?.location;
      console.log("[sources] rootz", id, "answered HTTP", next.status, location2 ? `with ${webURL(absolute(location2, url)).host}` : "without a file");
      if (!location2) throw new BrowserRequired(url);
      const file = absolute(location2, url);
      // 1.0: Rootz's files are on Cloudflare R2 now, behind links signed for GET alone: a HEAD is refused (403), which
      // read as "needs the browser". One byte is asked for instead, and its range names the file's exact size.
      const first = await request(file, { headers: { Range: "bytes=0-0" }, binary: true, maxBytes: 8192, signal });
      if (htmlResponse(first) || first.status >= 300) throw new BrowserRequired(url);
      const bytes = Number(first.status === 206 ? /\/(\d+)\s*$/.exec(first.headers?.["content-range"] || "")?.[1] : first.headers?.["content-length"]);
      return { url: webURL(first.url || file).url, rejectHtml: true, ...Number.isSafeInteger(bytes) && bytes > 0 ? { expectedBytes: bytes } : {} };
    }
    async function resolve2(release, { signal, directURL } = {}) {
      if (directURL) return direct(directURL, signal);
      const url = release.browserUrl || release.url;
      const kind = sourceKind(release);
      if (kind === "unavailable") throw new Error("Source unavailable: no download URL.");
      if (kind === "torrent") throw new Error("This source is a torrent. Add a TorBox or AllDebrid API key in Settings to download it, or choose another source.");
      if (kind === "direct") return { url: webURL(url).url, rejectHtml: true };
      if (kind === "manifest") throw new Error("Split manifests must be resolved by the queue.");
      if (kind === "debrid") {
        if (!debrid) throw new Error("No debrid service is set up. Add a TorBox or AllDebrid API key in Settings, or choose another source.");
        const { url: link, expectedBytes, repacked, maxConnections } = await debrid.resolve(release, { signal });
        // 1.0.2: which service it went through and the most connections it allows, for the queue (state/link-policy.js).
        return { url: webURL(link).url, rejectHtml: true, ...expectedBytes === null || Number.isSafeInteger(expectedBytes) && expectedBytes > 0 ? { expectedBytes } : {}, ...repacked ? { repacked: true } : {}, debridService: release.debrid?.service || "torbox", ...Number.isSafeInteger(maxConnections) && maxConnections > 0 ? { maxConnections } : {} };
      }
      if (kind === "browser" || kind === "datanodes") throw new BrowserRequired(url);
      if (kind === "filekeeper") throw new BrowserRequired(url);
      if (kind === "rootz") return rootz(url, signal);
      if (kind === "pixeldrain") return pixeldrain(url, signal);
      const response = await request(url, { signal });
      const base = response.url || url;
      if (response.headers?.["content-disposition"]?.includes("attachment")) return direct(base, signal);
      const html = await response.text();
      let candidate;
      if (kind === "mediafire") candidate = mediafireButton(html);
      if (kind === "vikingfile") candidate = anchor(html, "download-link");
      if (kind === "buzzheavier") {
        const button = (html.match(/<[a-z]+\b[^>]*>/gi) || []).find((tag) => attribute(tag, "hx-get")?.includes("/download"));
        const route = button && attribute(button, "hx-get");
        if (route) {
          const next = await request(absolute(route, base), {
            signal,
            followRedirects: false,
            headers: { "HX-Request": "true", "HX-Current-URL": base }
          });
          candidate = next.headers?.["hx-redirect"] || next.headers?.location;
        }
      }
      if (!candidate) throw new BrowserRequired(url);
      const found = await direct(absolute(candidate, base), signal);
      return kind === "mediafire" ? { ...found, ...await mediafireSize(url, signal) } : found;
    }
    // 1.0.2: drops what the debrid provider keeps of `source`'s last link (a refused or run-out one).
    function forget(source) {
      try {
        if (source?.debrid) debrid?.forget?.(source);
      } catch {
      }
    }
    return { resolve: resolve2, forget };
  }
  function cancellation() {
    const listeners4 = /* @__PURE__ */ new Set();
    const signal = { aborted: false, addEventListener: (_, fn) => listeners4.add(fn), removeEventListener: (_, fn) => listeners4.delete(fn) };
    return { signal, cancel() {
      signal.aborted = true;
      for (const fn of listeners4) fn();
      listeners4.clear();
    } };
  }

export { archiveRefusal, BrowserRequired, HostRefused, RESOLVED_KINDS, fromBase64, cancellation, createSourceResolver, isMagnetLink, sourceKind, webURL };
