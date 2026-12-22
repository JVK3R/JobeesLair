<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/readme/logo-dark.svg">
    <img src=".github/readme/logo-light.svg" alt="TEa.G3" width="440">
  </picture>
</p>

<p align="center">
  <b>English</b> ·
  <a href="README.ru.md">Русский</a>
</p>

<p align="center">
  <b>Arabic-first homebrew and game-library manager for PS4 and PS5.</b><br>
  PS5 Title ID <code>PPSA99473</code> · PS4 Title ID <code>TEAG30001</code><br>
  Maintained by TEaG3; based on the open-source Jobee'sLair project by JVK3R.
</p>

<p align="center">
  <a href="https://github.com/TEaG3/TeaG3.ps4/releases"><img src="https://img.shields.io/github/v/release/TEaG3/TeaG3.ps4?style=for-the-badge&label=Download&color=e5322d" alt="Download the newest release"></a>
  <a href="https://github.com/TEaG3/TeaG3.ps4/releases"><img src="https://img.shields.io/github/downloads/TEaG3/TeaG3.ps4/total?style=for-the-badge&label=Downloads&color=2b3240" alt="Total downloads"></a>
  <a href="https://github.com/TEaG3/TeaG3.ps4/issues"><img src="https://img.shields.io/badge/Support-Issues-2b3240?style=for-the-badge&logo=github&logoColor=white" alt="TEa.G3 support and issues"></a>
</p>

<p align="center">
  <a href="INSTALLATION-GUIDE.md">Install guide</a> ·
  <a href="CHANGELOG.md">Changelog</a> ·
  <a href="FEEDS.md">Catalog feeds</a> ·
  <a href="https://jobees.org">jobees.org</a> ·
  <a href="https://github.com/JVK3R/JobeesLair-PS4">Upstream PS4 source</a>
</p>

> [!IMPORTANT]
> **TEa.G3 support and issue tracking:**
> [Issues](https://github.com/TEaG3/TeaG3.ps4/issues) · [Discussions](https://github.com/TEaG3/TeaG3.ps4/discussions)

> [!WARNING]
> **You are responsible for what you download.** Only download content you legally own or have
> permission to access: your own backups, homebrew, freeware. TEa.G3 hosts and distributes
> nothing; see the [Content Neutrality & DMCA Notice](#content-neutrality--dmca-notice).

<p align="center">
  <img src=".github/readme/ps5-discover.webp" alt="The TEa.G3 home screen: the navigation bar, a featured game and the Featured row" width="100%">
</p>

> [!TIP]
> **TEa.G3 is free to use.** No donations, paid features or payment requests are part of this project.
> The original Jobee'sLair developers retain credit for the upstream code; see the About screen for attribution.

TEa.G3 is the TEaG3-maintained Arabic edition of the open-source Jobee'sLair catalog browser and download manager, with separate PS4 and PS5 builds.

**Catalog service architecture:** TEa.G3 uses Jobee's existing services as its upstream source for catalog data: the published lists are read from Jobee's lists repository, the app discovers a changed lists location through `api.jobees.org`, and the Homebrew index is read from Jobee's Homebrew repository. TEa.G3 supplies the Arabic interface and app identity; it does not replace Jobee's catalog infrastructure or claim those upstream services as its own. Release records retain their own source URLs, and the app's download resolver follows the listed source rather than treating the catalog API as a file host. Only download content you own or are authorized to access. The PS5 edition runs on a jailbroken PS5 with
[ShadowMount+](https://github.com/drakmor/ShadowMountPlus). The PS4 edition is built separately as an OpenOrbis PKG; its CI package has passed automated metadata checks but has not yet been tested on a real console. It is open source so it can't be locked away
or disappear: anyone can read, build, fix and fork it.

## What it does

- **Homebrew, its own section:** 300+ open-source PS5 apps, emulators, ports and payloads, each with its
  own art, installed and kept up to date straight from its author's GitHub release (nothing is rehosted).
  Apps land in `homebrew/` for ShadowMount+; payloads run through your ELF loader with one button.
- **Browse and download** a bundled catalog of games, plus up to 4 catalog feeds of your own
  (with mirror addresses, so a feed survives its domain going down). Downloads go straight to internal
  storage or a USB drive, and the drive you picked is remembered.
- **Labels every source** before you download: what it is (Folder Dump, .exfat Image, FFPKG, Backport),
  whether it runs on firmware 13.60 (**13.60 Ready**), and whether its link still works (**Broken link**,
  **Offline**). A link that stops working for other players is flagged for you too. Nothing is hidden, only ranked.
- **Downloads that look after themselves:** a download that fails part-way retries by itself, and archives
  are unpacked for you, even an archive inside an archive.
- **Catches file links from the console's browser** for you, so there is no typing links with a
  controller, and **learns which hosts work** on your console (**Auto-capture** / **Rarely works here**).
- **TorBox and AllDebrid (optional):** add your key in Settings and supported hosts download at full speed
  with no browser step.
- **Library, play time and Make Room:** see what's installed and how long you played it, free up space
  safely, move games between drives, and find out **why a game won't start**, with how often it starts for
  other players.
- **Phone companion:** a live dashboard, the queue, games and homebrew (install, update, run, remove), your
  library with Fix it, and a remote, from your phone, in the console's language. Downloads and installs move on
  the phone as they happen. Off until you turn it on, and you choose its 6-digit PIN. Experimental: it can stay
  reachable while TEa.G3 is closed, to open the app or run a payload.
- **Types on the PS5's own keyboard** for searches, links and keys, in your language (or the store's own keys,
  with results as you type, if you prefer them).
- **Updates from the app**, a **download speed limit**, six accent colors, DualSense light-bar status,
  and 14 languages.

<p align="center">
  <img src=".github/readme/ps5-homebrew.webp" alt="The Homebrew section: a spotlighted emulator and the categories" width="49%">
  <img src=".github/readme/ps5-homebrew-lists.webp" alt="Homebrew lists: most popular apps and fresh releases" width="49%">
</p>

<p align="center">
  <img src=".github/readme/ps5-companion.webp" alt="Settings: the phone companion with its QR code, address and PIN" width="49%">
  <img src=".github/readme/ps5-about.webp" alt="Settings, About & credits: the version and update check" width="49%">
</p>

## Install

Full steps are in the **[installation guide](INSTALLATION-GUIDE.md)**. In short:

1. Have a **jailbroken PS5** running **ShadowMount+**.
2. Copy `TEa.G3-PS5.exfat` into a folder named `homebrew` on an exFAT USB drive (or `/data/homebrew`).
3. Plug it in. ShadowMount+ installs it. Open **TEa.G3** from the home screen.

For PS4, a CI-built `TEa.G3-PS4.pkg` is available as a test artifact. It has passed automated package-metadata checks, but it is not yet a published release or verified on a real console.

> [!IMPORTANT]
> The phone companion asks you to choose a PIN before it turns on. Pick one you don't use elsewhere, and
> keep the companion off on a shared or public network.

## Content Neutrality & DMCA Notice

TEa.G3 is a user-driven download tool, not a content service.

- **No copyrighted files are hosted here:** not on a project server, not in this repository, not in the app
  image. Your console fetches files directly from the third-party addresses you choose.
- **The bundled catalog** (`app/data/`) is an index of titles, descriptions, cover links and references to
  third-party addresses. It is not the files, and the project does not run or vouch for those servers.
- **Your feeds and mirrors are yours.** They are fetched and read on your console. The project runs no feed
  server and does not see what you add or download.

**To report an infringing catalog entry, feed or mirror,** open a
[takedown issue](https://github.com/JVK3R/JobeesLair/issues/new?template=takedown.yml) or use GitHub's
[DMCA process](https://docs.github.com/en/site-policy/content-removal-policies/dmca-takedown-policy), naming
this repository. Include the work and its owner, where the entry is (its file and title ID, or the exact
address), your contact details, a good-faith statement that the use is not authorized, and a statement under
penalty of perjury that the notice is accurate and you are the owner or authorized to act. A complete notice
is reviewed promptly and the entries it identifies are removed in a following release. A feed hosted by
someone else is outside the project's control; send the notice to its host too. A counter-notice is handled
as the DMCA and GitHub's process provide.

This notice is not legal advice and does not change the [LICENSE](LICENSE).

## Build it yourself

<details>
<summary><b>Repository layout and platform build steps</b></summary>
<br>

| Path | What it is |
| --- | --- |
| `app/` | TEa.G3 application, Arabic-first UI, platform identities and app metadata |
| `ps5-react/` | Framework based on [JVK3R/ps5-react](https://github.com/JVK3R/ps5-react), originally created by half144 |
| `release/platform-identities.json` | Provisional PS4/PS5 IDs and release contract |
| `.github/workflows/build.yml` | PS5 exFAT image build and validation |
| `.github/workflows/build-ps4.yml` | Independent OpenOrbis PS4 PKG build and SFO validation |
| `tests/` | Logic, locale, UI and platform update-feed tests |
| `packaging/` | TEa.G3 artwork, staging and packaging tools |

### PS5 build

On Linux with clang/LLVM 18, CMake, Ninja, Node.js 22+, Python and Pillow:

```sh
python3 packaging/brand/make_brand_art.py
cd ps5-react
python3 tools/build_ps5.py --app-dir ../app --llvm /usr/bin
cd ..
cp -a ps5-react/dist/PPSA99473 stage
bash packaging/stage-docs.sh stage
sudo bash packaging/make-exfat.sh stage TEa.G3-PS5.exfat TEAG3
```

The build also produces `ps5-react/dist/PPSA99473.zip`, which is published as `update.zip` with the PS5 image.

### PS4 build

Use OpenOrbis PS4 Toolchain **v0.5.4**, clang/LLVM 18, Python/Pillow, .NET Core runtime 3.1.32 and the OpenSSL 1.1 compatibility library required by PkgTool:

```sh
export OO_PS4_TOOLCHAIN=/path/to/OpenOrbis/PS4Toolchain
python3 packaging/brand/make_brand_art.py
python3 ps5-react/tools/build_ps4.py \
  --app-dir "$PWD/app" \
  --toolchain "$OO_PS4_TOOLCHAIN" \
  --llvm /usr/lib/llvm-18/bin \
  --network sce
```

The expected package is `ps5-react/dist/ps4/IV0000-TEAG30001_00-TEAG3APP00000001.pkg`; CI verifies its SFO identity and the staged `eboot.bin` before naming the artifact `TEa.G3-PS4.pkg`.

### Tests and releases

Run `npm run test:all` with Node.js 22+. CI tests the Arabic locale, UI screens, and platform-separated update feeds.

PS5 releases use `ps5-vX.Y.Z` and include `TEa.G3-PS5.exfat` plus `update.zip`. PS4 releases use `ps4-vX.Y.Z` and include `TEa.G3-PS4.pkg`. Branch builds upload artifacts only; a manual workflow run creates a draft release for review.

**Build verification is not a console test.** The current CI checks metadata and executable structure, but the packages still need installation and runtime testing on real PS4/PS5 hardware before being described as device-tested.

The Homebrew catalog still reads the upstream [JVK3R/JobeesLair-Homebrew](https://github.com/JVK3R/JobeesLair-Homebrew) source. The separate upstream Homebrew-only standalone edition is retained as legacy source and is not emitted by the TEa.G3 platform workflows.

</details>

## Credits

- **TEaG3**, maintainer of the Arabic TEa.G3 edition and the PS4/PS5 build workflows
- **JVK3R**, creator of the upstream Jobee'sLair project
- **drakmor** ([ShadowMount+](https://github.com/drakmor/ShadowMountPlus))
- **nexgen999** ([PS5 Repository List](https://github.com/nexgen999/PS5-Repository-List)): the Homebrew section's
  list comes from it, with their permission, and grows with it
- **Every homebrew developer** whose work the Homebrew section lists
- **PS5 React — created by half144 and PS5 React contributors.**
  The original repository is gone; the framework continues at
  [github.com/JVK3R/ps5-react](https://github.com/JVK3R/ps5-react), where the changes made for Jobee'sLair live.
- **Nick** and **all testers**: thank you

Distributed under the GPL-3.0-or-later ([LICENSE](LICENSE)). Third-party notices are in `notices/` inside the
app and in `ps5-react/docs/DEPENDENCIES.md`.
