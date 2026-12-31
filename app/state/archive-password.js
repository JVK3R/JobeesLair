// ../pub-game-store/native/state/archive-password.js
// reconstructed from the esbuild bundle in eboot.bin
// MODIFIED (1.0.2): the passwords an archive is tried with, in order (passwordCandidates).

import { ARCHIVE_PASSWORDS } from '../data/archive-passwords.js';


  function archivePassword(release) {
    const sources = [release, ...(release.parts || []).flatMap((part) => part.sources)];
    const passwords = /* @__PURE__ */ new Set();
    for (const source2 of sources) {
      const value = source2.archivePassword;
      if (value == null || value === "") continue;
      if (typeof value !== "string" || value.length > 1024 || value.includes("\0"))
        throw new Error("Invalid archive password metadata.");
      passwords.add(value);
    }
    if (passwords.size > 1) throw new Error("Archive volumes have conflicting passwords. Choose another complete source.");
    return passwords.values().next().value;
  }

  /**
   * 1.0.2: the passwords to try, in order, none twice: the catalog's (undefined first when it names none: an archive
   * with no password), then the title's own number and ID (one site publishes PS5 games under their PPSA number,
   * "21218" for PPSA21218), then the published list (data/archive-passwords.js, each with its source).
   */
  function passwordCandidates(listed, titleId) {
    const own = /^(?:PPSA|CUSA)(\d{5})$/i.exec(String(titleId || "").trim());
    const all = [listed, ...own ? [own[1], own[0].toUpperCase()] : [], ...ARCHIVE_PASSWORDS.map(([password]) => password)];
    return all.filter((password, index) => all.indexOf(password) === index);
  }

export { archivePassword, passwordCandidates };
