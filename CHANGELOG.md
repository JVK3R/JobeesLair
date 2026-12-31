# Changelog

What changed in each version of Jobee'sLair. Each release on
[GitHub](https://github.com/JVK3R/JobeesLair/releases) carries the full notes, the files and their
SHA-256 checksums.

## 1.0.2

- **A new look, on every page.** The app now looks like the PS4 one: one bar on top, a big picture of the game in focus,
  shelves you turn with L2 and R2, and Downloads, Library, Search, Settings and game pages laid out to match.
- **A new way in.** A new start-up, the terms on one clear page, and the store right behind them. X during the start-up
  skips ahead. The home screen picture is new too, and the app puts it on the console by itself after the update.
- **Get everything.** One press on a game gets the game, its update and its DLC, matched to your region and firmware, and
  says what it left out and why.
- **Knows what's installed.** Games on the console show their version. The same or an older copy isn't downloaded over them.
- **TorBox first.** With TorBox set up, a page it takes goes through it on its own, and your TorBox files are in the app
  ("My files"). If TorBox fails, the download goes back to the host's page.
- **More links caught.** AkiraBox, DataNodes, DataVaults and FileDitch pages hand their link on again, VikingFile's new
  addresses work, and Pixeldrain, Rootz and MediaFire are read better.
- **Downloads that keep going.** A short network drop is tried again by itself. A stopped download keeps what it has. A
  host's own size is used when the catalog's is wrong. A download pauses before the console runs out of room.
- **Installs that say what's wrong.** Space needed and space free are shown, a package that's too big is caught before it
  downloads, and a disk image ShadowMount can't mount is named before you try it.
- **When downloads finish:** rest mode or power off, with a countdown you can stop.
- **A downloaded system update** can be deleted from the app, so it can't install by itself. It asks once per file.
- **Search by title ID**, a "Runs on my firmware" filter, and 69 more archive passwords tried by themselves.
- **Experimental, off by default:** downloads that go on with the app closed, and installing a package while it downloads.
- Maintenance in how captured links, archives, pictures and catalogs are read.

## 1.0.1 (2026-12-28)

- **Big installs.** A refused install says when the console is short of space and how much it needs, and the app waits up
  to 15 minutes for the console to accept a big package. A package moved over FTP is said to be moved; one installed by
  hand counts as installed. A package the console took in whole is deleted after it installs.
- **Covers and pictures** come from our own copies when only Sony serves them, so they show on any DNS.
- **A download refused partway (HTTP 416)** goes on with fewer connections, then with a fresh link, and keeps what it has.
- **An unpack that was cut off** is cleared and done again on Retry; a host's error page is never unpacked.
- A fresh install shows the catalog's latest from its first launch, and the download folders are made writable when
  another program made them first.

## 1.0 (2026-12-26)

- **Built for newer firmware.** The app's helpers (downloads, unpacking, installs, updates, the phone companion) are
  now built with a payload SDK that knows firmware up to 14.42. Earlier builds only knew up to 13.60, so on newer
  firmware those helpers could not start. Tested on 14.40: a game downloaded, installed and launched.
- **Fake packages are a normal choice now.** The "Ready for 13.60" row, the "13.60 Ready" tags and filter, and the
  "needs firmware 11.60 or lower" warnings are gone. Every source says plainly what it is (FPKG, .exfat Image, FFPFS
  Image, Folder Dump, Backport). A package installs through the console's own installer and needs kstuff running; if
  the console refuses one, the app says so. In the old row's place on Browse: **Direct download**, the games the app
  downloads by itself with no browser page.
- **Smoother.** A new live catalog no longer freezes the screen for a second after launch (it is read a game at a
  time); a game's page no longer redraws its whole download button four times a second while the game downloads;
  changing screens no longer redraws the store behind them; a game's page opens with what shows first and builds the
  rest right after.
- **A listed size that is a little off no longer stops a download.** When only the catalog gives a file's size, the
  app asks the server for the exact size first and uses it, as long as the two are close (a size written in GiB
  instead of GB is 7% short). A file far from its listed size is still refused, so a host's error page never passes
  for the game.
- **Games missing their details get them.** Games without genres, a release date, a publisher, a summary or a cover
  that shows now get them from a list kept up to date outside the app, so they sort and filter with the rest. A
  game's own details are never replaced.
- **A download named without its file type gets it.** A file saved under a host's share code (no ".pkg") could not
  be installed; it now gets the ending its type needs.
- **VikingFile links on its old address work again.** VikingFile's old domain stopped working; the app now opens
  those links at vikingfile.com, which still has most of the files.
- **The catalog can be fixed between releases.** Corrections to games and links reach every console from the catalog's
  own list, on top of the bundled and live catalogs.
- Maintenance in how pictures load.
- **Supporting development** in Settings and on the phone page now points to jobees.org's Support page (crypto only).
- Everything from 0.5.8 Pre Release 1 below.

## 0.5.8 Pre Release 1 (2026-12-03)

- **The catalog takes a third less memory.** On about half of launches the newest games failed to come in ("out of
  memory"). Bringing in the catalog now needs about 17 MB instead of 27, and reading it at launch 14 MB instead of 21.
  A catalog over 2 MB no longer stops arriving.
- **TorBox downloads should no longer get your console blocked.** Downloads through TorBox open 4 connections
  (TorBox's own limit for download managers) instead of 64, and Retry asks TorBox for a fresh link.
- **FileKeeper links are set aside.** FileKeeper refuses downloads from Jobee'sLair, so its links now show as
  unavailable with that reason, after the sources that work, instead of being tried.
- **Covers.** About 220 games pointed at a picture host that no longer exists. They now show another picture, or the
  plain tile, without trying the dead host again and again.
- **My Library shows before your drives are read.** It used to read every drive before drawing anything. Now it draws
  first, then reads your drives one at a time.
- **Lighter on the server.** The player count and announcements are checked every five minutes instead of every
  minute.
- **Better logs for bug reports.** The log now says how the last session ended (closed in order, or a crash or Close
  application), and what came back when the shared dead links couldn't be read.

## 0.5.7 (2026-11-08)

- **The store's catalog comes in a new format.** New games keep reaching the store between releases. 0.5.6 and
  earlier stop receiving them and keep the games they already have, so update to keep the store current.

## 0.5.6 (2026-11-06)

- **Big 7z archives unpack.** A 7z packed with 7-Zip's largest settings (an LZMA2 dictionary of 128 MiB to
  1.5 GiB) was refused with "This archive needs more memory to extract than the console app can use": 246 of
  0.5.5's 251 such reports. Its dictionary now comes from the console's direct memory instead of the app's heap of
  a few hundred MiB, and one is refused only when the console doesn't have that much free.
- **Downloads resume instead of starting over.** After the app closed mid-download, a pause, or a renewed
  expired link, a download could refuse to resume ("partial file has no matching durable checkpoint") and lose its
  progress. A partial whose size and ranges still match now resumes once its last bytes are checked against the
  server's, and a finished file on a USB drive is no longer refused after the drive is mounted again.
- **Drives known by a file of their own.** "Storage changed. Reconnect the original drive." no longer loops: each
  download folder carries a small marker, and deleting a download always works, even when its drive changed or is
  unplugged.
- **Real sizes.** An archive's space check shows what it really unpacks to, not the free space ("needs 356 GB,
  356 GB free").
- **Games with .pkg files of their own install.** Only real packages count as packages (by their header), so a
  game that ships .pkg asset files (Hades II) is no longer refused as "too many installable artifacts".
- **Make Room leaves a running unpack alone.** It no longer offered a game that was still unpacking as a leftover
  to delete.
- **Broken RAR sets, flagged for everyone.** A set its host lists short of the last volume goes to the shared
  list, as a gone link does, so other players get a working source first.
- **A download waiting on its own retry says so** on its card's status line too.
- **French numbers** show their thousands separator again.
- **Logs stay private.** Report a bug and the automatic reports now say where logs go: to Jobee'sLair, kept
  private for a week, not to Discord. After Report a bug, the card shows the report code to give in a Discord
  ticket.
- **About & credits** thanks Nick and all testers; the takedown line names this repository or a Discord ticket.
- **Support.** Support development opens Ko-fi (ko-fi.com/jvk3r), and after your fifth finished download a
  one-time thank-you says where to find it.

## 0.5.5 (2026-11-02)

- **Broken links, flagged for everyone.** When downloads find a game's link gone (HTTP 404 or 410), they tell
  api.jobees.org, and once two players have found it gone since anyone last downloaded from it, every console ranks
  that link last and says other players found the file gone; a download from it that finishes clears it. Only the
  catalog's own link is sent, with no console ID, and only with the anonymous stats on. This covers the host pages
  the console's own link check can't ask.
- **Downloads try again by themselves.** A busy or failing server (HTTP 429 or 5xx, and TorBox's own
  DOWNLOAD_SERVER_ERROR) gets two more tries, 3 and then 10 minutes later, before the download waits on you. Its
  card says so. A TorBox server error now says it was TorBox, instead of reading like a dead link.
- **Your download drive, remembered.** A game page starts on the drive your last download went to, while it is
  plugged in and has room (GitHub issue #2).
- **Archives inside archives.** A release whose archive holds another archive set (an .nfo beside .rar, .r00, …, or
  a .7z or .zip) is unpacked again from its first volume, and the game placed.
- **Expired host links.** A download waiting on its host's page opens that page from Downloads (Open host page),
  where the link is caught again; nobody is asked to type a file link any more.
- **PS5 packages that won't start.** A PS5 fake package from a source that never said it was one waits on Install
  above firmware 11.60, with the reason, instead of installing 30 GB that won't start (GitHub issue #2). Install
  still installs it.
- **Logs by themselves, if you say so.** The first time something fails, Jobee'sLair asks whether it may send its
  logs to the Jobee'sLair Discord when a download, unpack or install fails, or after a crash. Settings, About &
  credits has the switch and this console's report code, which matches a post to its logs. Reports now carry the
  engine's own log too, where a freeze shows.
- **Settings' longer hints** are no longer cut off in Hindi, Bengali and other languages.
- The anonymous stats now count each game install that worked or failed, with the step and the error code only,
  never the game or the console.

## 0.5.4 (2026-10-29)

- **The PS5 keyboard.** Searching, and typing a link or a TorBox or AllDebrid key, opens the console's own
  keyboard, in your language. Search shows its results once you finish typing. To keep the store's own keys,
  with results as you type, turn off PS5 keyboard in Settings, Look & feel. If the console's keyboard can't
  open, or the app closed while it was up twice in a row, Jobee'sLair goes back to its own keys by itself.
- **The phone companion, brought up to date.** Downloads, Homebrew installs and announcements now move on your
  phone as they happen, instead of the page asking every two seconds. The page comes in the console's language
  (Arabic and Urdu right to left) and changes with it. New on the phone: your Library with Fix it, removing a
  Homebrew app (keeping what it saved or not) and running its helper, Clear finished and Cancel all, choosing
  which source a game downloads from, and Triangle, Square, L2 and R2 on the remote. A phone that puts the page
  away stops listening, so the console stops sending to it.
- **Type on your phone instead of the controller.** Whenever the console asks you to type something (a TorBox or
  AllDebrid key, a catalog feed, a download's file link, a search), the same box shows at the top of the phone's
  page. Type or paste it there and press Send: it goes in as if typed on the console, and the PS5 keyboard closes.
  Close, or Back on the phone's remote, closes the PS5 keyboard without typing anything.
- **Settings on the phone.** Home, Settings on the phone sets your TorBox and AllDebrid keys (paste one in, test
  the connection, remove it), the download speed limit, whether parts continue by themselves, and updates (check,
  download and install, restart to apply). The phone is never shown more than a key's last four characters.
- **Pass a host's check on your phone.** A download waiting on the browser has Get the link here: open the host's
  page on your phone, pass its check, copy the link from its download button and paste it, and the console
  downloads from it. Sources that need the browser can be queued from the phone now too, and with a TorBox or
  AllDebrid key, the phone can send them through it, with no browser at all.
- **Smaller things on the phone.** A download that stopped has Other sources. A download finishing or stopping
  pops up on the phone, and the browser tab shows how far the current one is.
- **See whether a game starts for other players.** A game's Details now say on how many consoles it started, of all
  that tried it, and the same on your firmware ("Started for players: 31 of 33"), green when nearly all did and red
  when most didn't. The phone's game page says it too. The numbers come from consoles with "Share anonymous stats"
  on: each says how its latest launch of a game went (it started, or why not, and how the game was installed),
  without its ID, under a code that can't be tied to the console or to its other games. Settings, About says
  exactly what is sent.
- **Easier to see where you are.** The frame around what you're on is bolder, with a dark band that keeps it
  apart from the art under it. Homebrew's tiles showed almost no frame at all (growing the tile cut it off), and
  the Browse menu showed only a slightly lighter row: both get the full frame now. A focused game's genre line
  turns the accent color too.
- **Small corners.** Chips, tags, the search and Homebrew filters and the announcement bar have the same small
  corners as the buttons, and every focus frame follows the shape of what it frames.
- **Symbols and emoji.** Names and notes with symbols (arrows, stars, card suits) or emoji showed empty boxes.
  The app has fonts for them now.
- **Long text shown whole.** Some paragraphs stopped partway with "…": what "Share anonymous stats" sends, the
  legal notice, the credits, "Why won't it start?" and What's new, in Bengali, Hindi and Russian most of all, where
  sometimes half was missing. They're shown in full now.
- **A game that froze says so.** When a game froze and the console closed it, "Why won't it start?" showed only
  the system's error code (GPU_FAULT_SUSPENDPOINT_TIMEOUT...), which read like a failed install. It now says the
  game froze, that it installed correctly, and that another download of it from its page may run.
- **No stray "?" in Arabic and Urdu.** Homebrew app names ended in a "?" in a right-to-left language: the
  invisible mark that keeps an English name's punctuation in place was drawn as one. It draws as nothing now.
- **A 7z the console can't unpack is caught before it downloads.** Some uploaders pack a game with settings
  that need more memory to unpack than a console app can use. A RAR like that was caught in its first seconds,
  but a 7z keeps its file list at the very end, so you only heard "This archive can't be extracted on the
  console" after the whole download (128 GB, for one of you). Jobee'sLair now reads that list off the server
  before downloading, which takes a second, and moves on to the game's next source if there is one.
- **"Choose another source" instead of a Retry that can't work.** When a download stopped for a reason a retry
  can't change (an archive the console can't unpack, a password that doesn't work, a source missing parts), its
  card offered Retry, which failed again at once. The card and the game page now offer Choose another source,
  which opens the list of sources.
- **Games packed as an image inside an archive install.** When an archive held a disk image (an .exfat or
  .ffpkg), Jobee'sLair unpacked it into a folder inside homebrew, where ShadowMount doesn't look for images, so
  the game never installed and its card stayed on "Install requested". Images now go straight into homebrew,
  beside the ones you download directly, and any already stuck that way move there the next time Jobee'sLair
  opens. Thanks to qtrcipher for the detailed report.
- **exFAT games listed in "parts" install.** For about 60 games, one catalog lists a game's exFAT image as "part 1"
  and "part 2", but each part is a whole image (the same file twice, or two regions). Jobee'sLair downloaded every
  part and then failed trying to unpack them as one archive. Now part 1 is installed as the game, and the other
  parts aren't downloaded at all.
- **An archive listed as a disk image is unpacked.** A file listed as an exFAT image that was really a 7z (or
  RAR or ZIP) was handed to ShadowMount, which could only fail to mount it, and nothing said so. It's unpacked
  now, like any archive.
- **A tiny file instead of the game is refused.** When a host sent a file of a few kilobytes for a game listed
  at many gigabytes, it was treated as finished and ended as "not a game". It's refused now as "Not a game file",
  deleted, and the next source is tried if there is one.
- **Not enough room to unpack is said at the start.** As soon as unpacking learns how big the game really is,
  it checks the drive. Too little room stops it right away, saying how much is needed and how much is free,
  instead of running for hours first and throwing the work away.
- **Orbit Store's Mac download is gone from its files.** Orbit Store's list of files offered Orbit Zero's Mac app
  as if it ran on the PS5, and every install of it failed with "Archive contains an unsafe path, link or special
  file". It isn't offered anymore; the PS5 files (the app and its payload) install as before.
- **The time left while unpacking.** Unpacking showed the archive's size as the finished size, so an archive
  that unpacks bigger sat at 99% with "a few seconds left" that kept growing. It now shows the real size from
  the archive's own list (RAR, 7z and ZIP), and the time left follows the speed over the last half minute
  instead of jumping each time a file is saved.
- **No crash while many pictures load.** When a picture's saved copy turned out unreadable while lots of covers were
  loading at once, the store could close itself: it ran out of download slots. Pictures now wait their turn.
- **The stats count the phone companion.** With "Share anonymous stats" on, the five-minute ping also says
  whether the phone companion is on (and kept on while Jobee'sLair is closed), and since the last ping, how many
  minutes a phone had its page open and how many times one queued a game, installed or ran something, used the
  remote and so on. Counts only, never what. Settings, About says exactly what is sent.

## 0.5.3 (2026-10-26)

- **PS5 packages install.** Homebrew apps that ship as a PS5 package (PS5Library, ezRemote Client's package,
  Spectrum Library's) failed every time with "The file is not a PKG": the installer only knew PS4 packages.
  It installs both now. Whether a PS5 package's app starts afterward is up to the jailbreak's fpkg support.
- **Spectrum Library installs again.** Its newest release held only a 4-byte file reading "soon", and Install
  downloaded that. Jobee'sLair now passes over a release like that for the one before it (1.4.8), and refuses
  a file that small with a plain message instead of downloading it.
- **A failed Homebrew install says so.** After an install failed, the app's page kept saying "Installing" with
  a Cancel that did nothing, and its tile said Installing too, until Jobee'sLair was restarted. The page now
  says why it failed and offers Try again, and the tile says Failed.
- **Homebrew installs that were cut off install again.** Closing Jobee'sLair while an app was unpacking (RPCS3
  and RetroArch take a while) made every later try fail with "Staging belongs to another extraction". What
  the cut-off unpack left is now cleared before the next one starts. Jobee'sLair's own updates get the same
  fix.
- **Homebrew installs wait for a game to extract.** Installing a Homebrew app while a game download was being
  extracted failed with "An archive task is already running": the console extracts one archive at a time. The
  install now waits its turn and says so, and Jobee'sLair's own updates wait the same way.
- **Switching to an app's other file.** Installing an app's package after its payload (Spectrum Library has
  both) left the payload on the console, where Remove couldn't find it. It's deleted once the package is in.
- **Cancelling a download doesn't wait on a clean-up.** Right after Jobee'sLair opened, a cancelled download
  could sit on "Removing" for minutes: the console deletes one thing at a time, and the leftovers of a removed
  Homebrew app (RetroArch's 19,462 files) were being deleted first. Clean-ups now run beside your own deletes,
  never in front of them.
- **Downloads scrolls back to the top.** With an announcement up, the Downloads page opened with the first
  download's buttons below the screen, and once you moved down to a second download it never scrolled back to
  the top. The first download now shows whole, and Up from it reaches Clear finished and Cancel all, now beside
  the library band, and the top of the page.
- **Removed apps are really gone.** Closing Jobee'sLair right after removing a Homebrew app (or right after an
  update replaced an old image) could leave its files behind for good, taking up space. Whatever is left over
  is now deleted the next time Jobee'sLair opens.
- **Missing game pictures.** 26 games showed only their name where the picture goes (7 Days to Die, Alien:
  Rogue Incursion, Remnant 2, CODE VEIN II, NBA 2K21 to 2K23, Madden NFL 22 and 23...). They have their
  PlayStation Store art now, and Sonic Unleashed Recompiled's picture, whose link had died, comes from another
  copy.
- **PS5Library installs whole.** Install gave you only its agent payload; it installs the PS5Library app now,
  with the agent beside it: press Run helper after each console restart, as its author says.
- **Install errors in plain words.** A failed package install no longer shows the file's path twice and cuts
  off the error code; it says what went wrong (not a package, no ELF loader on port 9021, or the console's own
  code). The online stats get the same reason, without the path.
- **ShadowMount lets go of Jobee'sLair.** Closing Jobee'sLair and opening it again within a few seconds could
  leave ShadowMount+ holding its image ("Device busy" to every unmount, and updates that never applied) until
  ShadowMount was restarted. The console leaves Jobee'sLair's sandbox folder behind when it closes, and
  ShadowMount+ waits for that folder before it lets go; Jobee'sLair's clean-up now removes it within a second
  of the close instead of three, keeps going if the app is opened again, and clears at launch what a crash or
  an earlier close left. It also starts as the app opens, not once the store has been up for 8 seconds, so
  closing it on the intro or the startup notice is covered too.
- **The Discover carousel shows top games.** It showed the same five games every launch: it only took games
  from Archive.org, and just 7 had the art for it. It now shows five of the most popular, best rated games, a
  different five each launch and one per studio, and the Featured row under it no longer repeats them. Cross
  on a thumbnail opens that game.
- **Discover shows more games.** Featured, Ready for 13.60 and Popular now all opened with the same eight
  games. Each row now shows games the rows above it don't, and Popular now is the most played games on
  PlayStation (Rocket League, GTA V, Red Dead Redemption 2...).
- **Search the Homebrew section.** A "Search homebrew" field sits at the top of the Homebrew section (press Up
  from the spotlight). It searches the Homebrew apps alone, by name, maker or category, in your language too.
  The top menu's Search opens on Homebrew while you're in that section.
- **Back keeps your place.** Back from a Homebrew app's page goes back to the grid, the sort and the app you
  opened, not the top of the section. Back from a search result goes back to your results, with their side
  (Games or Homebrew) and filters, instead of an empty Games search with the keyboard up. A game opened from
  Quick Preview goes back to its card.
- **Homebrew updates keep your build.** Updating an app whose files are named after their version (EVO Player,
  PS5MC, Lineup) could swap in another of its builds (EVO Player's plain build for the "-pro" one) and left
  the old image next to the new one, two copies of one app for ShadowMount. An update now installs the
  build you have and removes the old image.
- **Smoother.** Pressing Continue at the start no longer freezes the screen: the rows further down Discover
  are built once the reveal is over. The catalog check at launch is skipped when nothing changed (most
  launches) and no longer stutters when something did, L1/R1 switch sections faster, and covers that arrive
  late fade in.
- **Smaller fixes.** A game page's Back link names where it goes (it said "Library" from every store section,
  and "game.back.files" from the Library). A game's and a Homebrew app's details (platform, publisher, release
  date and so on) are in your language; a game's were always in English. The empty Downloads page no longer
  covers its stats while an announcement is up. In Arabic and Urdu, the section's name at the bottom of the
  screen no longer sits on top of the button hints, and a Homebrew app's English description keeps its
  punctuation at the right end.

## 0.5.2 (2026-10-25)

- **Jobee'sLair online.** The bottom bar shows how many people are on Jobee'sLair right now, and announcements
  from Jobee'sLair sit in a bar under the top menu on every section until they're taken down; with a few up, they
  take turns, warnings first (Settings, About & credits shows them whole). To help decide what to test and fix,
  the app shares anonymous stats every five minutes while it's open: a random ID made on the console, the app's
  version, the firmware and the language, plus which Homebrew apps install or fail (without the ID). Never your
  PSN name, the console's own ID, your games or your downloads, and IP addresses aren't kept. Turn it off in
  Settings, About & credits; the count and announcements still come, with nothing sent about the console. The
  server is a Cloudflare Worker at api.jobees.org (tools/online).
- **Fix it.** A game or Homebrew app that won't start has a Fix it button: ✕ on its Library tile, in its
  Options, and in "Why won't it start?". It reads ShadowMount's log first and tells you where things stand:
  not started yet (start it once first), started fine last time (nothing to fix), or what it changed. The
  fixes are the two that used to be manual: opening the game's files so the console can run them, and its
  backport's too, and turning off the game's own fakelibs when they may be what crashes it, but only on a
  console new enough for the game. Then you start it from the home screen. If it still won't start, the next
  press turns fakelibs back on for one more try; after that it points you to "Why won't it start?".
- **Backports can run.** A backport's files are now opened when it's placed, the same as a game's, and
  backports placed by earlier builds are opened once the next time the app starts.
- **Homebrew apps and games copied over FTP say whether they start.** Their Library tiles now show Won't
  start or Played from ShadowMount's log, like the games Jobee'sLair downloaded.

- **L1 and R1 stop at Browse.** They stepped from Discover straight to Top rated, so Browse could only be
  reached with the D-pad. Browse is now a section of its own, the whole catalog A to Z (its menu still picks a
  genre), and "All games" in its menu lights Browse instead of Discover.
- **Games stay in the Library after a 33rd download.** Starting a download with 32 others in Downloads took
  every finished game out of the queue: their tiles turned into loose files, Make Room could no longer move
  them, and deleting one left its backport behind. Finished games now only leave Downloads, as ✕ does.
- **TorBox being down says so.** When TorBox answers with a page instead of its API (it did for a while on
  2026-10-25), the error now says TorBox isn't answering, instead of a bare HTTP code.
- **Sets sent through TorBox stay with TorBox.** While part 1 of a set downloaded through TorBox or AllDebrid, the
  app opened the console's browser for part 2 as if it had to pass the host's check, then took the link it caught
  there instead of the service's. Every part now comes from the service, one after another.
- **New games have their pictures.** A game the live catalog adds took its picture from the Pegasus catalogs, and
  some of those are WebP files the console can't draw (MediEvil Resurrection, Jak and Daxter, Planet Zoo), so
  their tiles stayed blank. They now get the PlayStation Store's own cover, like every other game, and its
  background on their page. This comes through the live catalog, so 0.5.1 gets it too.
- **Moving a big game says when it won't fit.** Before a move, only a game's first 20,000 files were counted,
  so a game with more could start moving to a drive without room and fail partway (the game itself stayed
  where it was). The copy counts every file before it starts, and the move now stops right away and says how
  much more room it needs.
- **The update dialog remembers that you closed it.** 0.5.1 saved which release it had offered, then
  refused to read that note back at the next launch and set it aside as "unreadable". Once a new release
  was out, its dialog would have come back at every launch, however often you closed it. Every saved file
  is now listed with its shape, and a test catches one that isn't.
- **The screen saver keeps its pictures after a download.** After a game downloaded, about two pictures in
  three failed to load for the rest of the session ("out of memory for decoded pixels") and the screen saver
  sat on black for hours. Once a picture fails, it now shows one at a time, as it already did while a game
  extracts. When a picture can't be decoded, the app also lets go of the art it was keeping for later, so
  the retry a second later has room.
- **Homebrew updates keep your saves.** Updating an app replaced its whole folder and deleted the old one,
  along with anything the app kept inside it: an emulator's saves, settings and caches. PS5X360's update from
  0.6.0 to 1.0.0 lost its Xbox 360 profile that way; only a folder the app couldn't delete kept it on the
  console. An update now puts the new version's files into the app's folder, replacing only the files the new
  version has, and leaves everything else where it is. It also stays on the drive the app is on: with the
  internal drive short of space, an update used to go to another drive as a second copy, without the saves.
  When that drive has no room, it now says so and changes nothing, and an update that can't finish puts back
  the version you had.
- **Removing a Homebrew app asks first.** When an app has saved things in its own folder, Remove (on its
  page, or ▢ on its Library tile) asks whether to keep them. Kept, they wait in homebrew-saves on the same
  drive and go back into the app's folder when you install it again, which installs it on that drive. An app
  installed before this version is kept whole, because nothing told its own files from its saves; installing
  it again brings back only the saves. Anything that can't go back in is set aside, never deleted, and if the
  app itself can't be removed, its saves go back into its folder.
- **PS5X360 updates install again.** What that earlier update left behind stopped every later one ("Existing
  extraction has no matching, valid completion receipt"). It's now moved to downloads/homebrew/kept and kept,
  and a leftover folder that won't clear can't stop an install any more.

## 0.5.1 (2026-10-22)

The release where far more of the catalog actually plays. Every game that comes down as an archive, which is
most of the catalog, was unpacked with files the console refuses to run: the game installed, showed up on the
home screen, and died with "Can't start the game or app". That is fixed for new downloads and for the games
already on your console. With it: a live catalog with real ratings and no duplicates, "13.60 Ready" on every
game page, AllDebrid and torrents, Report a bug, and updates that offer themselves. Pre Release 1 and 2 went to
the Discord the same day.

Re-released on 2026-10-23 with three fixes from the first console to take it:

- **The update installs.** "The update did not install: updater.elf did not answer" on the first console to
  take 0.5.1. The updater had answered; a system library had written a line of its own to the same socket
  first ("[SceLncUtil] … getAppStatus"), the app read that as the answer, withdrew the update, and the updater
  quit. Answers are now read line by line past such lines, for the updater and the relauncher alike.
- **A new release is offered within the hour.** The launch check reused the previous hour's "nothing new", so a
  release published since went unoffered and the dock showed nothing. An answer that found nothing is asked
  again at every launch.
- **The update dialog's progress bar stays in the dialog.** It drew its fill across the dialog and past it: the
  engine ignores transforms on elements wider than 512 px and clips nothing it moves. The fill is now a view as
  wide as the progress, for every progress bar in the app.

- **A live game catalog.** Games are now pulled from the public Pegasus catalogs (pegasus-dl.dev) and
  refreshed every three hours. A newly added game shows up the next time you open the app, with no app update
  needed. This adds about 150 games and thousands of new download links.
- Multi-part downloads from these catalogs stay grouped together, and they never save as a file called "file".
- **No more duplicate games on Browse.** The PS4 and PS5 versions of a game, and regional copies of the same
  store listing, now show as one card in every row and in the full grid. Download still asks which version you
  want, and picking PS4 or PS5 in the filters still shows that platform's copies. Search still lists every copy.
- **Top rated, for real.** Every game now has its PlayStation Store star rating (about 2,200 rated, up
  from about 100 with a Metacritic score). Top Rated sits right under Featured and ranks by stars and by how
  many people rated, so a 4.9 from 40 people doesn't beat a 4.8 from 70,000. Stars show on game cards and
  on each game's page. Ratings update with the live catalog.
- **Icons that vanished are back.** The star on every card used up the engine's 128 icon slots, so the
  button hints at the bottom, the Favorites, Downloads, Library and Settings tabs and some of the stars drew
  nothing until something scrolled away. Stars are now drawn as text and take no slot.
- **13.60 Ready, said at once.** A game's page now shows "13.60 Ready · 3 links" in green beside its rating
  (or "No 13.60 Ready links") the moment it opens, the chosen source's line leads with its tag, up to three
  other sources that run on your console sit right under it, and a plain "More download links (12)" opens the
  full list. No more opening the list to find out.
- **Updates offer themselves.** When a newer Jobee'sLair is out, the update window opens by itself at launch
  (once per release, like Prospero Store): Download and install, then Restart to apply. It comes back on its
  own once the download is ready. Close it and only the badge in the top bar stays.
- Search lists every copy of a game again (the PS4 edition had dropped out of search results in an earlier
  0.5.1 build), and a game page's "Ready" count leaves out links the check found gone.
- **Settings is calmer.** Each row shows its name and its state; what a setting does appears under it only
  while it is selected. The paragraphs about debrid, feeds, the credits and the legal notice are folded
  behind a row or gone.
- **Clear finished and Cancel all** at the top of the Downloads page. Cancel all asks for a second press.
- The Downloads page scrolls all the way back to the top again. With two rows of cards in a section it stopped
  short, leaving the library band and the telemetry cut off.
- A card's focus frame no longer blinks on every step along a row: it is solid from the first frame, and on
  the wide Featured cards it now lifts and grows with the card instead of staying put under it.
- Side sheets (sources, options, "Why won't it start?", Make room) slide out as they close instead of
  vanishing, and the hero banner crossfades to the next game instead of cutting.
- **The screen saver fills the screen again.** An earlier 0.5.1 build drew its pictures at 1280 x 720 in the
  middle of the screen. While a game extracts it shows one picture at a time, which is what the memory then
  allows.
- **The screen saver skips a picture it can't show** (a host not answering, or no memory to decode it while a
  game extracts) instead of leaving the screen black.
- **AkiraBox fixed.** Many AkiraBox links were labelled "part 1, 2, 3" when they were really separate whole
  files (Astro Bot USA: two complete RARs and an FFPKG), so the download waited for a "part 1" that didn't
  exist. Links are now grouped by their real file names.
- **Rootz downloads without the browser.** Rootz links (about 1,800 in the live catalog) now go straight to
  the file instead of opening the browser.
- **"Ready" fits your firmware.** On 11.60 or lower, PS5 fake packages start, so those games count as ready
  too, and the row and filter say "Ready for 9.60" (or whatever your console runs). On 13.60 nothing changes.
- **Cancel works while a game extracts.** Cancelling during extraction could hang on "Pausing…" forever, and
  a retry afterwards could fail with "Staging belongs to another extraction". Both are fixed.
- **Deleting a game no longer holds up your other downloads.** Downloads pause only for the moment ShadowMount
  is asked about the game, not for the minutes a big game's files take to delete. Deleting a download also
  removes its half-extracted files, which used to be left behind.
- **The screen saver no longer runs out of memory** while a game extracts.
- **Games packed beside a backport folder install.** A download holding the game folder next to a "backport"
  folder (Assassin's Creed Black Flag Resynced) stopped at "Extracted" and never reached ShadowMount. The game is
  now found and installed, and the backport is kept aside. A download already stuck there gets an Install button.
- **AllDebrid support.** Add your AllDebrid API key in Settings → Debrid providers, next to TorBox. Sources it
  supports get a download button that skips the browser. If both keys are set, TorBox is used.
- **Extracted games start.** A game folder unpacked from an archive could not be started: the home screen said
  "Can't start the game or app" with every file in place and nothing in ShadowMount's log past "sandbox ready".
  The extractor wrote files without the execute bit, and the console refuses to run an eboot.bin without it.
  Extracted files are now rwxrwxrwx like everything copied over FTP, a game folder is opened when it is put in
  place, and games installed by earlier builds are opened each time the app starts. Fakelibs had nothing to do
  with it. (Minecraft Dungeons, Assassin's Creed IV Black Flag.)
- **Jobee'sLair Homebrew, a build of its own.** The Homebrew section can be built alone (`packaging/homebrew-edition.sh`,
  `app/edition.js`): Jobee'sLair Homebrew, title PPSA99472, with its own dock (Homebrew and Settings), its own
  repository for updates and its own image, installing beside the store. Its index now lives and refreshes in
  [JVK3R/JobeesLair-Homebrew](https://github.com/JVK3R/JobeesLair-Homebrew), which every build reads.
- **Torrents through debrid.** A feed can list a magnet link as a source. With a TorBox or AllDebrid key set
  it downloads in Jobee'sLair: the service fetches the torrent, the console downloads from it at full speed,
  and "TorBox Instant" marks torrents TorBox already holds. A one-file torrent downloads as that file; a folder
  dump of many files comes as one zip through TorBox and extracts like any archive. Without a key, the Torrents
  section says what to add. See FEEDS.md.
- **New this week.** A row on Browse with the games the live catalog added in the last seven days, best rated
  first.
- **Report a bug.** Settings → About → Report a bug sends your logs to the Jobee'sLair Discord in two presses.
  They go through a small relay (tools/report-relay) that holds the channel's webhook, so no build carries it.
  Keys and passwords are blanked out.
- **Turn off fakelibs per game.** Many backported downloads bring their own fakelibs (system libraries for
  older firmware), and on a console new enough for the game they can make it crash (CE-107098-5). Open the
  game in the Library, press Options, and turn them off; it applies the next time you start it. "Why won't it
  start?" points to this when a game loaded its own fakelibs.

## 0.5.0 (2026-10-20)

The biggest Jobee'sLair update yet.

### New

- **Homebrew section.** Browse and install 200+ PS5 apps and emulators (PS5SX2, Stremio, RetroArch and more) straight from their authors' own releases. Updates show up on their own, and installed apps appear in your Library with their name and picture.
- **Helpers for emulators.** Apps that need a payload loaded first (PS5SX2, XPSemu, Ruffle, VITA5) get it installed with them. Press **Run helper** on the app's page after each console restart.
- **New phone companion.** Scan the QR code in Settings → Phone companion to watch your downloads, manage the queue, run payloads and send a log if something goes wrong, all from your phone.
- **New search.** A cover grid with Games and Homebrew tabs and a pop-up keyboard.
- **"Ready for 13.60" row and a Format filter.** Find games by folder dump, .exfat, FFPFS, backport or fPKG.
- **Downloads in parts keep going on their own.** The next part's link is grabbed while the current one downloads, and parts that need the browser open by themselves.
- **Sizes before you download**, even when the catalog doesn't list one.
- **Screen saver** after 10 minutes idle, showing how your download is going.
- **Settings is its own section**, with categories down the side.
- **A home-screen background.** Hover Jobee'sLair on the PS5 home screen to see its new art.

### Fixed

- **ShadowMount no longer says "Device busy" after you close Jobee'sLair.** It releases the app a few seconds after it closes, so refresh, unmount and delete work without reloading ShadowMount.
- The **✕** on a finished download only clears the card. It no longer uninstalls the game.
- Homebrew apps that closed straight away ("Couldn't start app or game") now start.
- Top Rated, New Releases and Favorites work from the Search page.
- A download in parts that finished but wouldn't extract ("missing parts") now says which part is a copy, and Retry re-downloads just that part.
- Settings no longer freezes when you change phone companion options.
- Pages scroll all the way back to the top.

The pre-release notes below list every change in detail.

## 0.5.0 Pre Release 4 (2026-10-19)

### Added
- **A QR code for the phone companion.** Settings → Phone companion shows the address as a QR code: point the
  phone's camera at it instead of typing an IP.
- **Report a problem from your phone.** The phone page's Home has **Share log**, **Save log** and **Copy log**:
  the console's debug log (keys, tokens and e-mail addresses already blanked out), ready to send with a bug
  report on Discord. No FTP needed.
- **The next part gets ready while one downloads.** In a download in parts, when a part starts downloading and
  the next one needs the browser, its browser opens after the 10-second countdown (Wait stops it) and its link
  is captured right away, so the set goes on to it without stopping. A link that expired by then asks for the
  browser again, as before.
- **Sizes before you download.** A source the catalog lists without a size shows the one its file link reports
  when the background link check reaches it.
- **A screen saver.** After 10 minutes without a button press, a slideshow of the most popular games'
  screenshots (from their own store pages, loaded like the store's art), the time, and how a download is going.
  Any button brings you back. Off, or shown now, in **Settings → Look & feel**.
- **"What's new in 0.5.0"**, shown once after the store first comes up.
- **A background on the PS5 home screen.** Hover Jobee'sLair there and it now shows its own art behind it (a
  4K picture, `pic0.dds`, the same kind PS5SX2 and Prospero ship), not just the icon.

### Fixed
- **The ✕ on a finished download no longer uninstalls the game.** In the Downloads list it now only clears the
  card (for installed, downloaded and failed-to-install items); the game stays in the library, where deleting
  it is done. A card still downloading, paused or failed keeps its Cancel, which deletes its partial files. The
  phone's Clear works the same way.
- **Top rated, New releases and Favorites did nothing when pressed from the Search page.** The search page's
  sort menu used the same focus name as the store's, so the header's buttons sent focus to a page that was
  closing. Leaving Search through those buttons also put back the filters you had before searching,
  undoing the Favorites button. Both fixed.
- **Homebrew apps that closed as they opened ("Couldn't start app or game"): PS5SX2, the Wii U / 3DS / DS
  emulator (PS5CEMU-HAR) and others.** ShadowMount mounted them but the console never ran them: the app
  folders were unpacked as `rw-rw-rw-`, and the console can't start an app it can't execute. Prospero and an FTP
  copy leave every file `rwxrwxrwx`; Jobee'sLair now does the same when it installs an app, and opens the
  folders of apps it installed earlier once, the next time it starts.
- **Installing a homebrew app no longer throws you down its page** when the install starts and when it
  finishes. The Install button turned into a different button each time, so focus jumped to whatever was nearest
  below; it is now the same button throughout.
- **ShadowMount said "Device busy" after Jobee'sLair closed, and wouldn't refresh, unmount or delete until it
  was reloaded.** Every launch left its sandbox folder behind with `/data` still mounted in it (three stacked
  aliases), and ShadowMount waits for that folder to go before it lets go of the title. A small helper
  (`sandbox-sweeper.elf`) now waits for the app to close, takes those aliases down and removes the empty
  folders, so ShadowMount releases Jobee'sLair a few seconds after it closes. It only unmounts aliases, only
  removes empty folders, stops if the app opens again, and logs to `/data/ps5-react/PPSA99471/logs/sandbox.log`.
- **"Device busy" in ShadowMount after installing, updating or removing a homebrew app.** Jobee'sLair renamed
  and deleted the app's folder while ShadowMount still had it mounted, leaving a stale mount that made every
  refresh and unmount answer "Device busy". ShadowMount is now asked to let go of the app first.
- **Helpers.** Apps that need a payload loaded first (PS5SX2, XPSemu, Ruffle, VITA5) now get it installed with
  them. On the app's page, **Run helper** works only once the app is on the home screen (ShadowMount has
  mounted it), it says when it was last run and to run it again after every console restart, and **Remove
  helper** deletes its file, and **Install helper** brings it back (the button used to vanish with it, leaving
  no way to run the helper again). (A helper already running can't be stopped from the app: it ends when the console
  restarts.) Apps that need other setup (PSXS5, PSP5, 5S2CD, Prospero Multi Tools, PS5CEMU-HAR) say so on
  their page.
- **Homebrew apps in the library show their name and picture** (PS5SX2, Stremio and the rest) instead of a
  file name and an empty tile. Jobee'sLair's own image is no longer listed there, so it can't be deleted by
  mistake.
- **A homebrew app deleted by hand** (FTP, the library) is no longer listed as installed.
- **On the phone, Share log and Copy log now work.** The log is fetched ahead, because a phone only shares or
  copies from the tap itself, and over a plain http address (the console's) the browser has no share sheet:
  those buttons then open the log on screen, ready to select, with a Save button.

### Changed
- **A shorter startup notice.** The terms of use that open the app are now three plain sentences (free and
  open source, hosts no games or files; download only what you own or may use; no warranty) and "By
  continuing, you agree to these terms", without the shouted headings.

## 0.5.0 Pre Release 3 (2026-10-19)

Fixes from the first beta testers, games by format, a new search and Settings, and the Homebrew list from
nexgen999's PS5 Repository List.

### Fixed
- **Getting stuck in Settings.** Turning the phone companion's switches on or off (or changing the PIN) made
  the app wait for the closed-app helper's answer, and the whole app froze, sometimes for many seconds:
  nothing moved and Circle did nothing. It no longer waits. Dialogs opened from Settings also give focus back
  to the row they came from.
- **A download in parts that finished but would not extract ("missing parts").** On a browser host, the
  link of the part before could be captured again for the next part, so one part was downloaded twice and
  another not at all. A captured file whose name says it is another part is now refused, and the capture
  keeps watching for the right one. A set that already has a copied part now names it ("Part 4 is a copy of
  part 3"): **Retry** downloads that one part again, not the whole set.
- **Pages that would not scroll back to their very top.** Going up now always shows the title or header
  above the first button, on every page.
- **The donation QR code can be scanned.** Opening it in Settings → About now scrolls the whole code into view
  and keeps it there; before, scrolling either way cut half of it off.

### Added
- **"Ready for 13.60":** a new row on Discover with every game that has a folder dump or a disk image, what
  ShadowMount+ runs on 13.60 (648 of them in the bundled catalog). **See all** opens them in the library.
- **A Format filter** in the store's filter sheet and on the search page: 13.60 Ready, .exfat Image, FFPFS
  Image, Backport, FPKG. It sorts each game's sources with the same rules as the badges on its sources.
- **Parts continue by themselves.** When a download in parts reaches a part that needs the browser, the
  browser opens for it after a 10-second countdown on its card (**Wait** stops it). Turn it off in **Settings
  → Downloads**. The card's button opens the browser for that part directly.
- **From your phone:** a part waiting on the browser has an **Open on console** button, and the phone shows
  which part is downloading.
- Download cards show the **file's format** (from the file itself once it starts) and **which part** of a set
  is downloading.

### Changed
- **Settings is a section** like Downloads and Library: the gear in the island, or L1/R1, opens it, and
  Circle goes back. Its categories are on the left (Phone companion, Downloads, Catalog feeds, Debrid,
  Look & feel, Guide, About), their settings on the right.
- **A new search page, built on the store's cover grid.** The search field with **Games | Homebrew** tabs,
  then chips for 13.60 Ready, each format and favorites, the filter sheet and the sort, then the results as
  covers. The keyboard pops up over the bottom while you type and closes when you search (R2) or press Circle,
  so the results get the whole screen; Triangle brings it back.
- **The Homebrew list comes from nexgen999's PS5 Repository List**, with his permission. A project he adds shows up
  in Jobee'sLair within hours (the list is checked every six hours instead of once a day), sorted into our
  categories. His credit is in the Homebrew section's header, its footer and the README. YouTube Max'd is the
  first new app it brought.

## 0.5.0 Pre Release 2 (2026-10-19)

The first fixes from testing Pre Release 1 on a console, and a clearer, easier interface.

### Fixed
- **Homebrew rows scroll sideways again.** Each row had grown as wide as all its apps, so there was nothing
  to scroll and the apps past the edge could not be reached.
- **An app's page in Homebrew scrolls all the way back to the top.** Going up stopped at its buttons.
- **The phone companion no longer asks for a PIN it then refuses.** When Jobee'sLair closed, the phone's page
  showed the PIN card from the closed-app helper, took the PIN, then stayed on the card. It now switches to the
  helper's page by itself, and back to the full companion when the app opens again.
- **Pictures that never appeared** in Homebrew ("the engine image registry is full" in the log). The engine
  now keeps room for them, and a picture refused that way is asked for again instead of given up.
- The closed-app helper now confirms it started (a system library's own log line came back first, in place of
  its answer).

### Changed
- **Stay signed in on your phone.** A phone that signed in stays signed in when Jobee'sLair restarts and when
  the closed-app helper takes over. Changing the PIN still signs every phone out.
- Wrong PINs on the closed-app helper no longer freeze it for everyone while it waits; three are free, then
  each try waits a little longer.
- **Homebrew has its own color** (green, or amber with the emerald theme): the island item and the pill under
  it, the section's new header, its rows, chips, buttons and focus. The store keeps the theme's color, so you
  always know which side you are on.
- **"Where you are" at the bottom left:** the bar under every store and Homebrew page starts with GAME STORE or
  HOMEBREW, in that side's color.
- **The island's icons say what they are:** focusing favorites, downloads, the library or settings shows its
  name under it.
- **Homebrew rows end with a "See all" tile**, show how many apps they hold, and "Most popular" and "Fresh
  releases" open the whole list sorted that way.
- **Sort any Homebrew grid with Square** (most popular, newest release, A–Z); **Triangle** goes back to the top.
- An app's page shows where it is (Homebrew › category), and grows to fit its buttons instead of cutting them.

## 0.5.0 Pre Release 1 (2026-10-19)

A test build of 0.5.0: the Homebrew section and a new phone companion. Not a release yet.

### Added
- **Homebrew, its own section next to the store** (the new **Homebrew** item in the top island, or
  <kbd>L1</kbd>/<kbd>R1</kbd>). 210 open-source PS5 apps, emulators, ports, players and payloads, each with its
  own icon, banner and screenshots, in 13 categories, with search. Every one installs straight from its
  author's own GitHub release; Jobee'sLair hosts none of them.
  - **Apps** (a disk image, or an app folder in a .zip) go into `homebrew/`, where ShadowMount+ puts them on
    the home screen once you close Jobee'sLair.
  - **Payloads** (.elf/.bin) are kept on the console and run through your ELF loader with **Run**.
  - **Updates:** a newer release of anything you installed shows as **Update** on its tile and as a count on
    the island's Homebrew item. Apps you installed by hand are recognised too.
  - The list refreshes itself every day from this repository, so new releases arrive without a new
    Jobee'sLair.
- **A new phone companion.** Five tabs: **Home** (the download in progress on a live ring with its speed
  graph and time left, the queue, the drives, homebrew updates with **Update all**, shortcuts on the
  console, and the catalog feeds), **Games**, **Homebrew** (browse, install, update and run homebrew from
  your phone), **Queue** and **Remote**.
- **The phone page while Jobee'sLair is closed** (experimental, off by default: **Settings → Phone companion
  → Keep it on when Jobee'sLair is closed**). A small helper answers on the same address with the same PIN:
  open Jobee'sLair from your phone, see the queue, and run installed payloads.

### Changed
- The store's Homebrew row is now a banner that opens the Homebrew section.

## 0.4.1 (2026-10-18)

**Install this one by hand:** copy the new `JobeesLair.exfat` over the old one in `homebrew/`. Updating from
inside the app can't cross this change.

### Fixed
- **Jobee'sLair can now be installed next to Overdrive.** The two shared one app ID, so the console treated
  them as the same app and only one could be installed at a time (and they wrote to the same saved queue
  file). Jobee'sLair now has its own ID.

### Update note
- Your **download list and play time carry over**. **Settings, favorites, feeds and your TorBox API key start
  fresh**, so set them up again. The old home-screen icon can be deleted.
- This is the one update that has to be done by hand. Updates install themselves again from here on.

### Changed
- A shorter README and installation guide, with new screenshots.

## 0.4.0 (2026-10-18)

A stability release: nothing new to learn, but the app is faster, fully translated and easier to debug.

### Changed
- **Every language is complete.** The 13 translations covered only the first release's screens, so about
  half the app (Library, Make Room, link health, TorBox, browser capture, updates and more) showed in
  English. All of it is translated now.
- **A new reveal after the startup notice.** Sparks spiral into the middle of the screen, the JL mark pops
  out of them with a flash, then flies into its place in the top island as the store fades in.
- **The version is always in sight:** a small tab under the logo in the top island (`v0.4.0`), not
  only in Settings.
- **Faster catalog search and filters.** A search does about a third of the work it did, the filter sheet
  about a third when you change a filter, and nothing at all when it redraws with nothing changed.
- **Faster source lists.** Ranking a game's sources does less than half the work it did, and TorBox's list of
  supported hosts is prepared once instead of on every check.

### Fixed
- When the console's browser could not be opened for a browser capture, the download stopped with only
  "needs a web browser". The real reason is now shown.

### Added
- **A debug log** at `/data/ps5-react/PPSA99058/logs/jobeeslair.log`, readable over FTP. It is kept
  small (about 1 MB at most), and API keys, tokens, email addresses and link query strings are blanked out
  before anything is written.

### For developers
- The app's tests live in `tests/` and run with `npm test` (logic) and `npm run test:render` (screens),
  needing only Node.js 22. They run on every push and pull request, and before every build.
- The tests now also check that every language has every string with the right placeholders, and that
  no app code uses JavaScript date features the console's engine lacks (the cause of a freeze at startup
  in an early 0.4.0 pre-release).
- The download queue is split into smaller modules: browser capture (`capture-flow.js`), moving games
  between drives (`queue-moves.js`) and the checks a download passes before ShadowMount+ sees it
  (`payload-checks.js`).
- Removed leftover code for hosts the app once stopped supporting, and unused strings.

## 0.3.0 (2026-10-18)

### Added
- **No typing links with the controller.** For a host only the console's browser can get past, pass its
  check and Jobee'sLair catches the file link out of the browser by itself, checks it is the game's file,
  and downloads it in the app. A file that names no game is shown to you first. Typing the link in still
  works if a capture fails.
  - **VikingFile is back**, and many games gained sources.
  - **FileKeeper** downloads with no browser step at all.
- **Learns which hosts work on your console.** Hosts that work are marked **Auto-capture** and ranked
  first; hosts that keep failing are marked **Rarely works here** and ranked last. Nothing is hidden.
- **TorBox (optional):** add your API key in Settings → Debrid providers. Sources on hosts TorBox
  supports get a **TorBox** button, and **TorBox Instant** marks files TorBox already holds.
- **Download speed limit** in Settings: no limit, 25, 10 or 5 MB/s. App updates are never limited.
- **13.60 compatibility badges** on each source (Folder Dump, .exfat Image, FFPKG, FFPFS Image,
  Backport, and **FPKG (<=11.60)** for fake packages that don't launch on 13.60).
- **Tips under the Download button** when they matter: backport files only, DLC, a label asking for newer
  firmware, or what to do on a browser host's page.

### Changed
- Link health no longer hides sources. A link that looks gone is tagged **Broken link** and ranked
  last; one that doesn't answer is tagged **Offline**.

### Fixed
- Files whose format the catalog doesn't state are routed by their header or name. A web page sent in
  place of a game fails as "Not a game file" instead of finishing as a useless `.binary`.
- "Backport files" downloads are no longer grouped into broken multi-part sets.

Thanks to MyLuxy (Overdrive) and saawant12 (Orbit Store).

## 0.2.3 (2026-10-17)

### Added
- **Link health:** a game's download links are checked in the background (one HEAD request each, only
  while no download needs the network), and **Check link health** checks them all at once.

### Fixed
- The free-space check now also works for downloads of unknown size: it runs again as soon as the
  server reports the size, and offers Make Room if it won't fit.
- In-app updates confirm they started as soon as the app opens, and a release whose files don't match
  its tag fails once instead of looping.
- Game pages are faster: "More like this" is worked out once per game.

## 0.2.1 (2026-10-16)

### Added
- **One-click updates:** Download and install, with each file checked against GitHub's SHA-256, a
  safe swap by a small updater, and an automatic rollback if the new version doesn't start.
- **Install updates automatically**, and an update badge in the top island.
- **Support development** in Settings → About (optional; nothing is locked).

### Fixed
- Settings could freeze while feeds refreshed.

## 0.2.0 (2026-10-16)

### Added
- **Library** with art, install status and play time; **Make Room** to free space on a drive;
  **moving games between drives** with verified, resumable copies.
- **Launch diagnosis** ("Won't start · See why") and ShadowMount+ health on library tiles.
- **Download checks** before ShadowMount+ sees a game, and **backports** placed in
  `homebrew/backports/<TITLE_ID>/`.

### Changed
- Delete from disk removes everything that belongs to a download, then uninstalls it from ShadowMount+.

### Fixed
- Archives holding several images track every image, base game first.

## 0.1.0 (2026-10-16)

The first release: a catalog browser and download manager for the jailbroken PS5, with catalog feeds and
mirrors, a phone companion, a live title counter and an update check.
