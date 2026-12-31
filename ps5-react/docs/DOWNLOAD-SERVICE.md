# The download service and install while downloading (Jobee'sLair 1.0.2, Experimental)

Both are off by default. Settings > Downloads > Experimental turns them on:

- **Keep downloading when the app is closed**: `download-service.elf`, a loader payload, runs the transfers
  (and installs finished `.pkg` files) so they keep going after the app closes or while a game runs.
- **Install packages while they download**: for a `.pkg` copy the game page asks "Download, then install" or
  "Install while downloading". The second hands the console's installer a `127.0.0.1` link served by a
  read-ahead proxy; nothing is written to the drive. Any failure downloads the package the usual way.

"When downloads finish" (stay on, rest mode, power off) is not Experimental; it needs the payload loader, since
only a payload can turn the console off.

## Who does what

| | App (QuickJS) | Service (payload) |
|---|---|---|
| Queue decisions: copies, parts, retries, fail-over, folders | yes | no |
| Transfers | its engine (`network.cpp`) when the service is off or refuses | the same `network.cpp` |
| Installing a finished `.pkg` | when open | yes, if the app marked it `thenInstall` |
| Extraction, ShadowMount, payload checks | yes | no: archives wait, downloaded, for the app |
| Install while downloading | `pkg-stream.elf` when the service is off | in the service |
| Power off when done | asks the service | countdown, notification, the console's call |

The app's side is `app/state/download-service.js`: it wraps the engine's `Downloads` and `Packages` so the
queue gets tasks of the same shape (snapshot, subscribe, done, cancel) whichever side runs them. Anything that goes
wrong before or during a service job falls back to the app's engine with the same options. Both sides share one
checkpoint format, so the transfer carries on from where the other left it.

## Files

- `native/ps5/payloads/service/`: `service.cpp` (control server, jobs, state, handover, when done),
  `service_ps5.cpp` / `service_host.cpp` (console calls; desktop stand-ins), `perm.c` (file owners),
  `json_lite.hpp`.
- `native/ps5/payloads/proxy/pkg_proxy.c`: the read-ahead proxy (ring, ranges, HEAD, relink).
- `native/ps5/payloads/pkg_installer.c`: `PKI2` (from a link) beside `PKI1` (a file); built three ways:
  `pkg-installer.elf` (no proxy, as before), `pkg-stream.elf` (with it), and inside the service.
- `tools/service_build.py`: builds the two new payloads (libcurl and OpenSSL from the pinned network ports).

## Control protocol (protocol 1)

HTTP/1.1, JSON, `127.0.0.1:34200` only, one request per connection. Every request carries
`X-JL-Token: <32 hex>`; a request with an `Origin` header or another `Host` gets 403, a wrong token 401.
The token is new each time the app starts a service (so at least once a boot); the app keeps it in
`settings.json` and writes it to `<folder>/token`, which the service reads again when a token does not match.

Launch (standard input from the loader): `JLS1`, protocol, app version, token, folder, certificate file (`-`),
title ID, port. Answer in `<folder>/answer.txt`: `ready <version> <pid>`, `kept <version>`, `busy <version>`,
`error <reason>`.

| Call | Body | Answer |
|---|---|---|
| `GET /v1/hello` | | `{service, protocol, version, pid, handingOver}` |
| `GET /v1/state` | | transfers, installs, `whenDone` |
| `POST /v1/transfers` | `Downloads.enqueue` options + `thenInstall`, `thenName` | the transfer, `attached` |
| `GET /v1/transfers/<id>` | | `{state, received, written, total, bytesPerSecond, connections, retries, status, error, installId}` |
| `POST /v1/transfers/<id>/cancel` | | cancelled (checkpoint kept) |
| `POST /v1/transfers/<id>/release` | | paused, for the app to carry on |
| `POST /v1/installs` | `{path, name}` or `{url, key, name, size, headers, connections, ringMiB}` | the install, `attached` |
| `GET /v1/installs/<id>` | | `{state, written, total, status, contentId, error, needsLink, served, fetched, relinks}` |
| `POST /v1/installs/<id>/link` | `{url}` | a fresh link for an install that asked (`needsLink`) |
| `POST /v1/installs/<id>/cancel` | | stops reporting (the console keeps what it accepted) |
| `POST /v1/limit` | `{bytesPerSecond}` | the speed limit |
| `POST /v1/whendone` | `{action: none/rest/off, pending, busy, notice, worked}` | `{action, pending, countdown}` |
| `POST /v1/handover` | | the old service stops its transfers, writes `handover.json`, exits; 409 while installing |
| `POST /v1/stop` | | transfers released (paused), exits once no install runs |

`pending` is every download in the app's queue with work still coming by itself (queued, resolving a link, a set
between its parts, downloading, extracting, installing, a failed one waiting for its own next try, a next part whose
page opens by itself); `busy: true` says the same as one. While the app runs and says there is any, the countdown never
starts (and stops if it ran); the app's work counts as work, so once it reaches 0 the console turns off. With the app
closed its queue can't go on, so the count is not waited for. Never while a game runs.

One writer per partial file: the engine (the app's and the service's, the same code) holds an advisory `flock` on a
`.part` for as long as its transfer has it open, and refuses one another process holds ("partial file is in use by
another download"; the service answers 409). The app's engine, taking a download back, asks again each second for up
to two minutes until the service has let it go.

A second `POST /v1/transfers` for the same destination attaches to the one running (or completed, if its file is
still there), or restarts a stopped one from its checkpoint. A second install of the same path, the same file under
another name (same inode, after the queue renames it for the console) or the same stream key attaches to one running
or finished in the last six hours.

## A newer app, an older service

The app compares `hello.version` with its own. Another version is replaced without a reboot: the new service finds
the port taken, asks the old one's version, then `POST /v1/handover`. The old one cancels its transfers (each writes
its checkpoint), writes them to `handover.json` once they have stopped (one still stopping after 25 s is handed over
paused, never resumed while the old one may write it), frees the port and exits; the new one takes the port and resumes
those transfers under the same ids. An old service in the middle of an install answers 409: the new one answers
`busy` and exits, the app keeps using the old one (same protocol) and tries again later.

## File owners (firmware 14: the app and a payload are different users)

A file or folder the service creates goes to the owner of the folder it is made in (the app made the downloads
folders), with the modes the app's engine uses (files 0600). Where that is not allowed (the service is not root,
or the drive keeps no owners), files get 0666 and folders 0777. Before it takes over a download the app began, the
service checks it may write the partial file and its folder; if not it answers 409 `permission` and the app keeps
the download. State files follow the same rule.

## The read-ahead proxy

`GET`/`HEAD` with one range (`a-b`, `a-`, `-n`), 206/416/200, on one path with a 128-bit random token, read-only,
loopback only. `HEAD` is answered from the size the proxy learned with a one-byte range (signed S3/R2 links refuse
`HEAD`). Origin connections fill a ring of fixed chunks (8 MiB, `ringMiB / 8` of them): RAM never goes above it.
A refusal of 400/401/403/404/410 asks for a new link (`relink`, then `url <link>` on the installer's input, or
`POST .../link` in the service), checks it has the same size, and carries on. A server that ignores ranges is
refused at the start (the app downloads normally).

## Disk throughput (measure only)

`network.cpp` logs one `disk-measure:` line per 256 MiB written and a summary per download, with the writer named
(`writer=app` in `app.log`, `writer=service` in `<folder>/service.log`). Compare the same download both ways:

    grep "disk-measure" app.log
    grep "disk-measure" service.log

Each slice line has its MB/s, how busy `pwrite` was and the network bytes meanwhile, to tell a slow disk from a
slow line. Nothing about how a download runs changes.

## Tests

- `python3 tools/test_download_service.py` (as a user and as root): protocol, auth, attach, release and resume,
  permissions, then-install, stream install with a relink, handover (`kept`, `busy`), power off, stop.
- `python3 tools/test_pkg_proxy.py`: ranges, HEAD, ring bounds, relink, a relink to another file, no ranges.
- `python3 tools/test_pkg_installer.py`: `PKI1` as before, `PKI2` through the proxy.
- `npm test`: `tests/download-service.test.mjs` (the app's side) and the queue's marks and stream path
  (`tests/app.test.mjs`).
