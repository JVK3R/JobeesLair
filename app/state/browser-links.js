// From Overdrive 1.0.6 (github.com/MyLuxy/overdrive, MyLuxy), whose capture adapts Orbit Store's (GPL-3.0-or-later).
// ../pub-game-store/native/state/browser-links.js

import { webURL } from './download-sources.js';

  // A host whose check only the console browser can pass: the app arms a capture on the page's
  // own URL and takes the file link out of the browser once it appears. The link is the game's
  // own file when its name carries the title id, or when it sits on a host known to serve files.
  var LINK_PREFIX = "https://";
  var FILE_HOSTS = [
    "akirabox.com", "akirabox.to", "buzzheavier.com", "bzzhr.co", "bzzhr.to", "datanodes.co", "datanodes.to",
    "datavaults.co", "fileditchfiles.st", "itsfileditchfiles.st", "filekeeper.net", "mediafire.com", "rootz.so",
    "vikingfile.com", "vik1ngfile.site", "vik1ngf1le.online", "bhs.io.cloud.ovh.net", "r2.cloudflarestorage.com"
  ];
  var FILE_EXTENSIONS = /\.(?:7z|rar|zip|pkg|exfat|ffpkg|ffpfsc|ffpfs|bin|iso|img)(?=[?#&/]|$)/i;
  var CATALOG_SLACK = 2 ** 30;
  var plainLink = (url) => url.replace(/&amp;/gi, "&").replace(/&#0*38;/g, "&");
  function captureAnchor(titleId) {
    const anchor = String(titleId || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
    return anchor.length >= 4 && anchor.length <= 32 ? anchor : "";
  }
  function knownFileHost(host) {
    return FILE_HOSTS.some((domain) => host === domain || host.endsWith(`.${domain}`));
  }
  // Generated file routes with no file name of their own (Orbit Store 1.3.5): 1fichier's
  // a-<n>.1fichier.com/<token> and Datanodes' tunnel<n>.dlproxy.uk gateway. The payload's
  // browser_url.c holds the same rules.
  function opaqueFileRoute(host, path) {
    if (/^a-[a-z0-9-]+\.1fichier\.com$/.test(host)) return /^\/[A-Za-z0-9]{10,256}$/.test(path);
    // Buzzheavier's file server, as its Download button's hx-redirect names it.
    if (/^[a-z0-9-]+\.buzzheavier\.com$/.test(host) && !host.startsWith("www.")) return /^\/d\/[A-Za-z0-9]{8,32}\?v=[A-Za-z0-9_-]{32,1024}$/.test(path);
    if (/^tunnel\d+\.dlproxy\.uk$/.test(host)) return /^\/[^/?]{8}\/[^/?]{32,1024}\?sig=[^&]+$/.test(path) && /^[!-~]+$/.test(path) && !path.includes("\\");
    return false;
  }
  // A host's own page is never its file, even when it names the archive: LinkVault lists the
  // mirrors' pages and each page links itself, so a page address would end the capture early.
  function hostPage(host, path) {
    const bare = host.replace(/^www\./, "");
    if (bare === "link-vault.org" || host.endsWith(".link-vault.org") || bare === "mediafire.com") return true;
    if (bare === "akirabox.com" || bare === "akirabox.to") return !path.startsWith("/download/");
    if (bare === "vikingfile.com" || bare === "vik1ngfile.site" || bare === "vik1ngf1le.online") return path.startsWith("/f/");
    if (["datanodes.to", "datanodes.co", "filekeeper.net", "datavaults.co"].includes(bare)) return /^\/[a-z0-9]{12}(?:[/?]|$)/.test(path);
    return false;
  }
  // The hosts the catalog's sources come from, each with its own domains. A link on one of them is
  // that source's file: on a capture for another source it is an earlier download's link still in
  // the browser's memory (a Vikingfile link for the same game, taken on a DataVaults capture), never
  // the chosen host's file. A host's own link is kept however old, so a capture restarted on the same
  // host takes the link it hands out again. Shared gateways (dlproxy.uk) and unknown CDNs belong to none.
  var SOURCE_HOSTS = [
    ["vikingfile.com", "vik1ngfile.site", "vik1ngf1le.online"], ["mediafire.com"], ["archive.org"], ["akirabox.com", "akirabox.to"],
    ["datanodes.to", "datanodes.co"], ["datavaults.co"], ["filekeeper.net"], ["buzzheavier.com", "bzzhr.co", "bzzhr.to"], ["1fichier.com"], ["pixeldrain.com"],
    ["fileditchfiles.st", "itsfileditchfiles.st", "theditch.st"], ["gofile.io"], ["rootz.so"]
  ];
  // A vault's link names its mirror (#DataNodes), or its label does ("Dump - Filek").
  var VAULT_MIRRORS = { VikingFile: "vikingfile.com", AkiraBox: "akirabox.com", DataNodes: "datanodes.to", DataVaults: "datavaults.co", FileKeeper: "filekeeper.net", Filek: "filekeeper.net", FileDitch: "fileditchfiles.st" };
  var hostFamily = (host) => SOURCE_HOSTS.find((domains) => domains.some((domain) => host === domain || host.endsWith(`.${domain}`)));
  function otherSourceLink(url, source) {
    try {
      const family = hostFamily(webURL(plainLink(url)).host.toLowerCase());
      if (!family) return false;
      const page = source.browserUrl || source.url;
      let host = webURL(page).host.toLowerCase();
      if (host === "link-vault.org") host = VAULT_MIRRORS[page.split("#")[1] || (source.label || "").split(" - ").pop()] || "";
      const chosen = hostFamily(host);
      return Boolean(chosen) && chosen !== family;
    } catch {
      return false;
    }
  }
  // Whether a captured link sits where the chosen source's files do: on the source's own host (a vault's mirror's), on a
  // host known to serve files, or on a generated file route. Any other link was matched by its name alone, and a name
  // is something any page the browser has open can write.
  function placedLink(url, source) {
    try {
      const parsed = webURL(plainLink(url));
      const host = parsed.host.toLowerCase();
      if (knownFileHost(host) || opaqueFileRoute(host, parsed.path)) return true;
      if (!source) return false;
      const page = source.browserUrl || source.url;
      let chosen = webURL(page).host.toLowerCase().replace(/^www\./, "");
      if (chosen === "link-vault.org") chosen = VAULT_MIRRORS[page.split("#")[1] || (source.label || "").split(" - ").pop()] || "";
      if (!chosen) return false;
      const family = hostFamily(host);
      return host === chosen || host.endsWith(`.${chosen}`) || Boolean(family) && hostFamily(chosen) === family;
    } catch {
      return false;
    }
  }
  function matchingLink(url, anchor) {
    try {
      const parsed = webURL(url);
      const host = parsed.host.toLowerCase();
      if (!url.startsWith("https://") || parsed.origin !== `https://${parsed.host}` || url.includes("#") ||
          !host.includes("."))
        return false;
      if (opaqueFileRoute(host, parsed.path)) return true;
      if (hostPage(host, parsed.path) || !FILE_EXTENSIONS.test(url)) return false;
      const name = parsed.path.split("?")[0].split("/").pop() || "";
      if (name && FILE_EXTENSIONS.test(name) && anchor && name.toLowerCase().includes(anchor.toLowerCase())) return true;
      return knownFileHost(parsed.host);
    } catch {
      return false;
    }
  }
  // 12-30: a server that ignores the range and sends the whole file fails the request at its 8 KiB cap, before its
  // headers can be read (1.0.1: "response exceeds maxBytes" on AkiraBox, DataVaults, FileDitch and DataNodes links,
  // 255 refusals: the page never handed a link on). The same link is then asked for its headers alone.
  var OVER_CAP = /exceeds maxBytes/;
  async function rangeProbe(http, url, signal) {
    for (let redirects = 0; redirects <= 5; redirects++) {
      let response;
      try {
        response = await http.request(url, {
          method: "GET",
          headers: { Range: "bytes=0-0" },
          signal,
          maxBytes: 8192,
          followRedirects: false
        });
      } catch (error) {
        if (signal?.aborted || !OVER_CAP.test(error?.message || "")) throw error;
        console.log("[browser-capture] the server sent more than the range asked for; asking for its headers");
        response = await http.request(url, { method: "HEAD", signal, maxBytes: 8192, followRedirects: false });
        if (![301, 302, 303, 307, 308].includes(response.status)) return { ...response, headOnly: true, headers: response.headers, status: response.status, ok: response.ok };
      }
      if (![301, 302, 303, 307, 308].includes(response.status)) return response;
      const location2 = response.headers?.location;
      if (!location2 || redirects === 5) throw new Error("Captured file exceeded its redirect limit.");
      url = location2.startsWith("/") && !location2.startsWith("//") ? webURL(url).origin + location2 : location2;
      if (!url.startsWith("https://")) throw new Error("Captured file redirected to an unsupported download host.");
    }
  }
  // The file name a server declares: RFC 6266's filename*, else filename.
  function dispositionName(value) {
    const encoded = /filename\*\s*=\s*[^']*'[^']*'([^;]+)/i.exec(value || "");
    if (encoded) {
      try {
        return decodeURIComponent(encoded[1].trim().replace(/^"|"$/g, ""));
      } catch {
      }
    }
    const plain = /filename\s*=\s*(?:"([^"]*)"|([^;]+))/i.exec(value || "");
    return (plain?.[1] ?? plain?.[2] ?? "").trim();
  }
  function decodedName(name) {
    try {
      return decodeURIComponent(name.replace(/\+/g, " "));
    } catch {
      return name;
    }
  }
  // What the log says about a captured link: its host and file name, never a token or signature,
  // so a log can be pasted into an issue.
  function linkForLog(url) {
    try {
      const { host, path } = webURL(plainLink(url));
      const segments = path.split("?")[0].split("/").filter(Boolean);
      const name = segments.pop() || "";
      const shown = FILE_EXTENSIONS.test(name) ? name : `<${name.length} characters>`;
      return `${host}/${segments.length ? ".../" : ""}${shown}${path.includes("?") ? " (+query)" : ""}`;
    } catch {
      return "<unreadable link>";
    }
  }
  async function validateCapturedLink(http, url, metadata, signal) {
    const link = plainLink(url);
    if (!matchingLink(link, metadata.anchor))
      throw new Error("Captured link does not name this game's file. Enter the final file link.");
    const response = await rangeProbe(http, link, signal);
    const ranged = response.status === 206 && !response.headOnly;
    const range = /^bytes 0-0\/(\d+)$/i.exec(response.headers?.["content-range"] || "");
    const length = Number(response.headers?.["content-length"]);
    const bytes = Number(range?.[1]) || length;
    const type = response.headers?.["content-type"] || "";
    // 12-30: which check refused it goes to the log (1.0.1 said only "failed validation" for 203 captures).
    const refusal = !response.ok ? `HTTP ${response.status}` : !Number.isInteger(length) || length <= 0 ? `length ${response.headers?.["content-length"] ?? "none"}` :
      ranged && length !== 1 ? `a range of ${length} bytes` : /html|json|xml|text\//i.test(type) ? `type ${type}` :
      ranged && (await response.text()).length !== 1 ? "a range body that is not one byte" : !Number.isSafeInteger(bytes) || bytes <= 0 ? "no size" : "";
    if (refusal) {
      console.log(`[browser-capture] ${linkForLog(link)} refused: ${refusal}`);
      throw new Error("Captured file failed validation or expired. Reopen the page and retry.");
    }
    // Bound to the game when its own name, or the one the server declares, carries the title id:
    // that outweighs the catalog's size, which is rounded on FileKeeper, the whole vault's on
    // LinkVault and the extracted game's on some Datanodes sources (Black Myth Wukong: 168 GB for a
    // 90 GB archive). Only a file that names no game is held to that size, and one with no size to
    // compare could be any file the browser fetched, so the player confirms it before it downloads.
    const urlName = webURL(link).path.split("?")[0].split("/").pop() || "";
    const filename = dispositionName(response.headers?.["content-disposition"]) || (FILE_EXTENSIONS.test(urlName) ? decodedName(urlName) : "");
    const anchor = (metadata.anchor || "").toLowerCase();
    const bound = Boolean(anchor) && [urlName, filename].some((name) => name.toLowerCase().includes(anchor));
    if (!bound && metadata.sizeBytes && (bytes + CATALOG_SLACK < metadata.sizeBytes || bytes > metadata.sizeBytes + CATALOG_SLACK))
      throw new Error("Captured file is not the size of the selected release. Reopen the page and retry.");
    // A link matched by its name alone, on a host that is neither the source's nor one known to serve files, is shown
    // to the player first (with its host), like a file that names no game.
    const placed = placedLink(link, metadata.source);
    return { url: link, expectedBytes: bytes, filename, host: webURL(link).host, unbound: !placed || !bound && !metadata.sizeBytes };
  }

export { LINK_PREFIX, captureAnchor, linkForLog, matchingLink, otherSourceLink, placedLink, validateCapturedLink };
