// 1.0.2: a .ffpkg is a UFS2 disk image. ShadowMount mounts UFS images with 4096-byte sectors, and the kernel refuses
// a UFS whose fragment (its smallest block, fs_fsize) is smaller than the sector ("nmount rdonly failed: Invalid
// argument"); ShadowMount then tries a few times and skips the image for good. Its own tools build 64 KiB blocks, but
// some published .ffpkg files were made with 512-byte or 1 KiB fragments. So the superblock, at 64 KiB into the image,
// is read first (from the file on the drive, or from its server with one range request before it downloads), and a
// copy ShadowMount can't mount is said plainly instead of "Install requested". ShadowMount's own files are never
// written (its profiles.ini could take a sector override, but that is the player's to set).
// 1.0.2 Pre Release 4: a sector override the player set for that image in ShadowMount's profiles.ini ([image:<file
// name>] sector_size = 512) is honoured, read only; and ShadowMount's other give-up line ("[SKIP] mount/register retry
// limit reached") is read too.

  var SUPERBLOCK_OFFSET = 65536;
  var SUPERBLOCK_BYTES = 2048;
  var UFS2_MAGIC = 0x19540119;
  var MAGIC_AT = 1372, BSIZE_AT = 48, FSIZE_AT = 52;
  var SHADOWMOUNT_SECTOR = 4096;
  var UFS_IMAGE = /\.ffpkg$/i;
  // One character per byte (fs.readBytes, Http's binary bodies) to a little-endian 32-bit number.
  var int32 = (bytes, at) => (bytes.charCodeAt(at) | bytes.charCodeAt(at + 1) << 8 | bytes.charCodeAt(at + 2) << 16 | bytes.charCodeAt(at + 3) << 24) >>> 0;
  /** { bsize, fsize } of a UFS2 superblock (the bytes from 64 KiB on), or null when the bytes are not one. */
  function readSuperblock(bytes) {
    if (typeof bytes !== "string" || bytes.length < MAGIC_AT + 4) return null;
    if (int32(bytes, MAGIC_AT) !== UFS2_MAGIC) return null;
    return { bsize: int32(bytes, BSIZE_AT), fsize: int32(bytes, FSIZE_AT) };
  }
  /** Whether ShadowMount can mount a UFS with this superblock (null: not known), with `sector`-byte sectors. */
  var mountable = (block, sector = SHADOWMOUNT_SECTOR) => block ? block.fsize >= sector : null;
  // ShadowMount's per-image settings (its README: "[image:My Game.exfat]" then "sector_size = 512"; image rules match
  // file names, not paths). Read only, never written.
  var PROFILES = "/data/shadowmount/profiles.ini";
  var validSector = (value) => Number.isInteger(value) && value >= 512 && value <= 1048576 && (value & value - 1) === 0;
  /** file name -> sector size, from profiles.ini's text. */
  function sectorOverrides(text) {
    const out = /* @__PURE__ */ new Map();
    let image = null;
    for (const raw of String(text ?? "").split(/\r?\n/)) {
      const line = raw.trim();
      if (!line || line.startsWith("#") || line.startsWith(";")) continue;
      const section = /^\[(.*)\]$/.exec(line);
      if (section) {
        const name = /^image:(.+)$/i.exec(section[1].trim());
        image = name ? name[1].trim() : null;
        continue;
      }
      const pair = /^([A-Za-z_]+)\s*=\s*(.*)$/.exec(line);
      if (!image || !pair || pair[1].toLowerCase() !== "sector_size") continue;
      const value = Number(pair[2].replace(/\s[#;].*$/, "").replace(/^["']|["']$/g, "").trim());
      if (validSector(value)) out.set(image, value);
    }
    return out;
  }
  /**
   * The sector size ShadowMount mounts the image with: the player's override for the first of `names` (file names, or
   * paths: their last part) that has one, else 4096.
   */
  function sectorFor(fs, names) {
    let overrides;
    try {
      overrides = fs?.exists?.(PROFILES) === false ? null : sectorOverrides(fs.readFile(PROFILES));
    } catch {
      overrides = null;
    }
    for (const name of names ?? []) {
      const file = String(name || "").slice(String(name || "").lastIndexOf("/") + 1);
      if (file && overrides?.has(file)) return overrides.get(file);
    }
    return SHADOWMOUNT_SECTOR;
  }
  /** The superblock of the .ffpkg at `path` on the drive, or null when it can't be read or isn't UFS2. */
  function superblockOf(fs, path) {
    if (!UFS_IMAGE.test(path || "") || typeof fs?.readBytes !== "function") return null;
    try {
      return readSuperblock(fs.readBytes(path, SUPERBLOCK_OFFSET, SUPERBLOCK_BYTES));
    } catch (error) {
      console.log(`[ufs-check] ${path}: superblock not read: ${error?.message || error}`);
      return null;
    }
  }
  /** The superblock of the .ffpkg at `url`, read with one range request (null when the server doesn't give it). */
  async function remoteSuperblock(http, url, { signal, headers } = {}) {
    try {
      const response = await http.request(url, { headers: { ...headers, Range: `bytes=${SUPERBLOCK_OFFSET}-${SUPERBLOCK_OFFSET + SUPERBLOCK_BYTES - 1}` }, binary: true, maxBytes: SUPERBLOCK_BYTES * 2, signal });
      if (response.status !== 206 || typeof response.bytes !== "function") return null;
      return readSuperblock(await response.bytes());
    } catch (error) {
      if (signal?.aborted) throw error;
      return null;
    }
  }

  // ShadowMount gives up on an image after its retry limit and logs "[IMG] retry limit reached (n/m), skipping image:
  // <path>" in its debug log, or (Pre Release 4) "[SKIP] mount/register retry limit reached (n/m): <path> (<why>)". The
  // images among `paths` the log names so, from the log's text.
  var SKIPPED = /retry limit reached \(\d+\/\d+\), skipping image: (.+?)\s*$/gm;
  var SKIPPED_REGISTER = /\[SKIP\] mount\/register retry limit reached \(\d+\/\d+\): (.+?)(?: \([^()]*\))?\s*$/gm;
  function skippedImages(logText, paths) {
    const skipped = /* @__PURE__ */ new Set();
    if (typeof logText !== "string" || !logText) return [];
    for (const match of logText.matchAll(SKIPPED)) skipped.add(match[1].trim());
    for (const match of logText.matchAll(SKIPPED_REGISTER)) skipped.add(match[1].trim());
    const tail = (path) => path.replace(/^\/(?:data|user\/data)\//, "/");
    return (paths ?? []).filter((path) => [...skipped].some((named) => named === path || tail(named) === tail(path) || named.endsWith(path.slice(path.lastIndexOf("/")))));
  }

export { PROFILES, SHADOWMOUNT_SECTOR, UFS_IMAGE, mountable, readSuperblock, remoteSuperblock, sectorFor, sectorOverrides, skippedImages, superblockOf };
