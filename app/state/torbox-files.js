// 1.0.2 cycle 2: TorBox "My files" (Overdrive 1.2.0 has it, their #191): what is already finished in the player's TorBox
// account, listed from Settings, and one of its files downloaded like any copy. The API key is the one in Settings >
// Debrid (state/debrid.js); TorBox gives a direct link for the file (requestdl, open for 3 hours), and the queue routes it
// by its name's kind (a .pkg is installed, an archive unpacked, an image placed for ShadowMount, anything else sniffed).
// The download is the player's own: it never speaks for a catalog link (download-queue.js sharedLink, `personal`).

import { getGame } from './catalog.js';
import { torboxClient } from './debrid.js';
import { MARGIN2 } from './space.js';
import { t } from '../i18n/core.js';

  var FORMATS = /* @__PURE__ */ new Set(["pkg", "fpkg", "ffpfsc", "ffpfs", "ffpkg", "exfat", "rar", "7z", "zip"]);
  var formatOf = (name) => {
    const extension = /\.([a-z0-9]+)$/i.exec(name)?.[1].toLowerCase();
    return FORMATS.has(extension) ? extension : "binary";
  };
  var TITLE = /(PPSA|CUSA)[-_ ]?(\d{5})/i;
  /** The release a TorBox file downloads as, with `url` its direct link. */
  function releaseOf(file, url) {
    return {
      id: `torbox-${file.kind}-${file.id}-${file.fileId}`,
      provider: "TorBox",
      label: file.name,
      url,
      filename: file.name,
      format: formatOf(file.name),
      sizeBytes: Number.isSafeInteger(file.size) && file.size > 0 ? file.size : null,
      category: "game",
      personal: true,
      // Pre Release 5: which file it is, for a new link on Retry or Resume (the queue's relinkPersonal).
      torboxFile: { kind: file.kind, id: file.id, fileId: file.fileId ?? null }
    };
  }
  /** The game a file belongs to: the catalog's by the title ID in its name, else one named after the file. */
  function gameOf(file, find = getGame) {
    const match = TITLE.exec(`${file.name} ${file.item ?? ""}`);
    const titleId = match ? `${match[1].toUpperCase()}${match[2]}` : null;
    const known = titleId ? find(titleId) : null;
    if (known) return known;
    return { id: titleId ?? "TORBOX", titleId: titleId ?? "TORBOX", title: file.item || file.name };
  }
  /** The account's finished files (services/torbox.js myFiles). */
  var torboxFiles = ({ signal } = {}) => torboxClient().myFiles({ signal });
  /**
   * Asks TorBox for `file`'s link and queues it in `queue` on the first of `roots` with room for it by `free(root)` (the
   * queue checks the room itself too). Resolves with the queue's id.
   */
  async function startTorBoxFile(file, { client = torboxClient(), queue, roots, free, find = getGame }) {
    if (!roots.length) throw new Error(t("settings.torboxFilesNoDrive"));
    const url = await client.getUnrestrictedLink(file.kind, file.id, file.fileId);
    const release = releaseOf(file, url);
    const index = Math.max(0, roots.findIndex((root) => !release.sizeBytes || (free(root) ?? 0) >= release.sizeBytes + MARGIN2));
    return queue.enqueue(gameOf(file, find), release, roots[index]);
  }

export { gameOf, releaseOf, startTorBoxFile, torboxFiles };
