// 1.0.2: the picture behind the app on the PS5's home screen, and its splash. The console shows its own copies, in
// /user/appmeta/<TITLE ID>, made when the app was first added; ShadowMount leaves them as they are when a newer image takes
// the old one's place, so an update's new pictures never showed. Once a while after launch, the app puts its own there.
// Only pictures already there are replaced, one at a time: copied beside the old one, read back against the app's, then
// renamed over it, so the console never finds half a picture. Nothing else in the folder is touched.

var OWN = "/app0/sce_sys", APPMETA = "/user/appmeta";
// The .dds is what the home screen draws, always the same size; its .png tells one picture from another by its size. So
// the .png goes last: a swap cut short is done again at the next launch.
var PICTURES = ["pic0", "pic1"];
var MODE = 0o666;

var sizeOf = (fs, path) => {
  try {
    return fs.exists(path) ? Number(fs.stat(path).size) || 0 : 0;
  } catch {
    return 0;
  }
};
/** The pictures whose copy on the console isn't this build's. */
function oldPictures(fs, titleId) {
  return PICTURES.filter((name) => {
    const [mine, theirs] = [OWN, `${APPMETA}/${titleId}`].map((dir) => ["dds", "png"].map((kind) => sizeOf(fs, `${dir}/${name}.${kind}`)));
    return mine.every(Boolean) && theirs.every(Boolean) && mine[1] !== theirs[1];
  });
}
async function replace(fs, from, to) {
  const beside = `${to}.jlnew`;
  for (const left of [beside, `${beside}.partial`]) if (fs.exists(left)) fs.remove(left);
  await fs.copyAsync(from, beside, { verify: true, resume: false }).done;
  fs.chmod(beside, MODE);
  fs.rename(beside, to);
}
/** Puts this build's pictures in the console's folder. Resolves to the names replaced; a failure is logged, never thrown. */
async function refreshHomePicture(fs, titleId, log = console.log) {
  const done = [];
  try {
    for (const name of oldPictures(fs, titleId)) {
      for (const kind of ["dds", "png"]) await replace(fs, `${OWN}/${name}.${kind}`, `${APPMETA}/${titleId}/${name}.${kind}`);
      done.push(name);
    }
    if (done.length) log(`home picture: ${done.join(" and ")} replaced with this version's`);
  } catch (error) {
    log(`home picture: not replaced: ${error?.message ?? error}`);
  }
  return done;
}

export { oldPictures, refreshHomePicture };
