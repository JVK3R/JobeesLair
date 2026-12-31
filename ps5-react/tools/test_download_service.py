# Copyright (C) 2026 JVK3R and Jobee'sLair contributors
# SPDX-License-Identifier: GPL-3.0-or-later
"""download-service.elf (native/ps5/payloads/service/) on the desktop: its control protocol (token, local clients
only), transfers through the engine (attach, release and resume from the checkpoint), a finished .pkg installed by
itself, an install from a link through the read-ahead proxy with its link refreshed through the service, file owners
(perm.c), a newer service taking over from an older one without losing a transfer (and "kept"/"busy"), power off when
done, and the app turning it off. The console calls are files (service_host.cpp); the installer is pkg_installer.c's
desktop stand-in."""
import fcntl, hashlib, http.client, http.server, json, os, random, socket, struct, subprocess, sys, tempfile, threading, time, urllib.parse
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import ROOT  # noqa: E402

BIG = random.Random(11).randbytes(24 * 1024 * 1024 + 4321)
CID = "UP9000-PPSA99051_00-PS5LIBRARYHOMETE"


def fih(cid, offset=0x2000):
    head = bytearray(offset); head[0:4] = b"\x7fFIH"; head[0x58:0x60] = struct.pack("<Q", offset)
    cnt = bytearray(0x1000); cnt[0:4] = b"\x7fCNT"; cnt[0x40:0x40 + 36] = cid.encode(); cnt[0x74:0x78] = struct.pack(">I", 0x1A)
    return bytes(head) + bytes(cnt)


GAME = fih(CID) + random.Random(12).randbytes(20 * 1024 * 1024)


class Origin:
    slow = 0.0          # seconds per 256 KiB sent (keeps a transfer running)
    valid = {"1", ""}
    starts = []
    budget = {}         # sig -> bytes it may still start serving; then it has "expired" (403)


class Handler(http.server.BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, *_):
        pass

    def handle(self):
        try:
            super().handle()
        except OSError:
            pass

    def do_GET(self):
        url = urllib.parse.urlparse(self.path)
        sig = urllib.parse.parse_qs(url.query).get("sig", [""])[0]
        body = GAME if url.path.endswith(".pkg") else BIG
        if sig not in Origin.valid or (sig in Origin.budget and Origin.budget[sig] <= 0):
            self.send_response(403); self.send_header("Content-Length", "0"); self.end_headers(); return
        spec = self.headers.get("Range", "")
        if spec.startswith("bytes="):
            a, b = spec[6:].split("-")
            if a == "":
                a, b = len(body) - int(b), len(body) - 1
            a = int(a); b = min(int(b) if b != "" else len(body) - 1, len(body) - 1)
            Origin.starts.append((url.path, a))
            self.send_response(206)
            self.send_header("Content-Range", f"bytes {a}-{b}/{len(body)}")
        else:
            a, b = 0, len(body) - 1
            self.send_response(200)
        if sig in Origin.budget:
            Origin.budget[sig] -= b - a + 1
        self.send_header("Content-Length", str(b - a + 1))
        self.send_header("ETag", '"same"')
        self.end_headers()
        view = memoryview(body)[a:b + 1]
        for at in range(0, len(view), 256 * 1024):
            if Origin.slow:
                time.sleep(Origin.slow)
            self.wfile.write(view[at:at + 256 * 1024])


class Quiet(http.server.ThreadingHTTPServer):
    daemon_threads = True

    def handle_error(self, *_):
        pass


def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def build(directory):
    out = {}
    objects = []
    for source, extra in (("native/ps5/payloads/pkg_installer.c", ["-DPKG_INSTALLER_HOST_TEST", "-DPKG_INSTALLER_LIBRARY"]),
                          ("native/ps5/payloads/proxy/pkg_proxy.c", []), ("native/ps5/payloads/service/perm.c", [])):
        obj = directory / (Path(source).stem + ".o")
        subprocess.run(["gcc", "-std=gnu11", "-O2", "-Wall", "-Wextra", "-Werror", "-pthread", *extra, "-c", str(ROOT / source), "-o", str(obj)], check=True)
        objects.append(str(obj))
    for version in ("test-1", "test-2"):
        binary = directory / f"service-{version}"
        subprocess.run(["g++", "-std=c++20", "-O2", "-Wall", "-Wextra", "-Werror", "-pthread", "-DJL_SERVICE_HOST_TEST",
                        f'-DJL_SERVICE_VERSION="{version}"', "-I", str(ROOT / "native/shared"), "-I", str(ROOT / "native/ps5/payloads/service"),
                        str(ROOT / "native/ps5/payloads/service/service.cpp"), str(ROOT / "native/ps5/payloads/service/service_host.cpp"),
                        str(ROOT / "native/shared/network.cpp"), *objects, "-lcurl", "-lcrypto", "-o", str(binary)], check=True)
        out[version] = binary
    perm = directory / "perm-test"
    (directory / "perm_test.c").write_text(r'''
#include "perm.h"
#include <assert.h>
#include <stdio.h>
int main(void) {
  /* Root: the folder's owner, and the app's own modes. */
  jl_file_plan p = jl_plan(0, 1, 1000, 1000, 0700, 0);
  assert(p.chown && p.uid == 1000 && p.gid == 1000 && p.mode == 0600);
  p = jl_plan(0, 1, 1000, 1000, 0750, 1);
  assert(p.chown && p.mode == 0750);
  p = jl_plan(0, 1, 1000, 1000, 0050, 1);
  assert(p.mode == 0750); /* the owner keeps rwx */
  /* Not root, or the folder unreadable: open modes, no chown. */
  p = jl_plan(1001, 1, 1000, 1000, 0700, 0);
  assert(!p.chown && p.mode == 0666);
  p = jl_plan(0, 0, 0, 0, 0, 1);
  assert(!p.chown && p.mode == 0777);
  /* Who may write. */
  assert(jl_can_write(0, 0, 5, 5, 0));
  assert(jl_can_write(5, 9, 5, 5, 0600) && !jl_can_write(5, 9, 5, 5, 0400));
  assert(jl_can_write(6, 5, 5, 5, 0660) && !jl_can_write(6, 5, 5, 5, 0600));
  assert(jl_can_write(7, 7, 5, 5, 0666) && !jl_can_write(7, 7, 5, 5, 0664));
  puts("perm: OK");
  return 0;
}
''')
    subprocess.run(["gcc", "-std=gnu11", "-Wall", "-Werror", "-I", str(ROOT / "native/ps5/payloads/service"), str(directory / "perm_test.c"),
                    str(ROOT / "native/ps5/payloads/service/perm.c"), "-o", str(perm)], check=True)
    out["perm"] = perm
    return out


def partial_locked(path):
    """True when another process holds the flock on `path` (the engine's one-writer lock)."""
    fd = os.open(path, os.O_RDONLY)
    try:
        fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
        return False
    except BlockingIOError:
        return True
    finally:
        os.close(fd)


class Service:
    def __init__(self, binary, root, folder, port, token, speed=None):
        env = {**os.environ, "JLS_TEST_ROOT": str(root), "PKG_TEST_ROOT": str(root), "PKG_TEST_TAIL": "1"}
        if speed:
            env["JLS_TEST_SPEED"] = str(speed)
        (folder / "answer.txt").unlink(missing_ok=True)
        self.process = subprocess.Popen([str(binary)], stdin=subprocess.PIPE, env=env)
        self.process.stdin.write(f"JLS1\n1\n1.0.2-test\n{token}\n{folder}\n-\nPPSA99471\n{port}\n".encode())
        self.process.stdin.close()
        self.port, self.token, self.folder = port, token, folder

    def answer(self, timeout=30):
        deadline = time.time() + timeout
        while time.time() < deadline:
            path = self.folder / "answer.txt"
            if path.exists() and path.read_text().endswith("\n"):
                return path.read_text().strip()
            time.sleep(0.05)
        raise AssertionError("no answer from the service")


def call(port, method, path, body=None, token=None, host=None, headers=None):
    connection = http.client.HTTPConnection("127.0.0.1", port, timeout=30)
    head = {"Host": host or f"127.0.0.1:{port}", **({"X-JL-Token": token} if token else {}), **(headers or {})}
    data = json.dumps(body).encode() if body is not None else None
    if data is not None:
        head["Content-Type"] = "application/json"
    connection.request(method, path, body=data, headers=head)
    response = connection.getresponse()
    text = response.read()
    connection.close()
    return response.status, (json.loads(text) if text else None)


def wait_for(check, timeout=60, what="condition"):
    deadline = time.time() + timeout
    while time.time() < deadline:
        value = check()
        if value:
            return value
        time.sleep(0.1)
    raise AssertionError(f"timed out waiting for {what}")


def main():
    server = Quiet(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    origin = f"http://127.0.0.1:{server.server_port}"
    root_user = os.geteuid() == 0
    with tempfile.TemporaryDirectory(prefix="jl-service-") as temporary:
        tmp = Path(temporary)
        binaries = build(tmp / "build" if (tmp / "build").mkdir() is None else tmp)
        subprocess.run([str(binaries["perm"])], check=True)
        root = tmp / "console"
        downloads = root / "data/downloads"
        downloads.mkdir(parents=True)
        (root / "user/app/PPSA99051").mkdir(parents=True)  # the "installed" game's folder (verified after an install)
        app_uid = 4242
        if root_user:
            # The app's user owns its folders; the service runs as root.
            for path in (root / "data", downloads):
                os.chown(path, app_uid, app_uid)
        folder = root / "data/svc"
        folder.mkdir()
        if root_user:
            os.chown(folder, app_uid, app_uid)
        port = free_port()
        token = "a" * 32
        api = lambda method, path, body=None, **kw: call(port, method, path, body, token=kw.pop("token", token), **kw)

        v1 = Service(binaries["test-1"], root, folder, port, token, speed=20)
        assert v1.answer().startswith("ready test-1 "), v1.answer()

        # Local clients with the token only.
        assert call(port, "GET", "/v1/hello")[0] == 401
        assert call(port, "GET", "/v1/hello", token="b" * 32)[0] == 401
        assert call(port, "GET", "/v1/hello", token=token, host="evil.example:80")[0] == 403
        assert call(port, "GET", "/v1/hello", token=token, headers={"Origin": "http://evil.example"})[0] == 403
        status, hello = api("GET", "/v1/hello")
        assert status == 200 and hello["protocol"] == 1 and hello["version"] == "test-1" and hello["service"] == "jl-download-service", hello
        assert api("DELETE", "/v1/hello")[0] == 405 and api("GET", "/v1/nothing")[0] == 404
        # A new token the app wrote to <folder>/token is taken (the app starts a new service each boot).
        (folder / "token").write_text("c" * 32 + "\n")
        time.sleep(0.1)
        token = "c" * 32
        assert api("GET", "/v1/hello")[0] == 200
        # Paths outside a drive's data, a pieces manifest, a bad link: refused.
        assert api("POST", "/v1/transfers", {"url": f"{origin}/big.bin", "destination": "/etc/passwd"})[0] == 400
        assert api("POST", "/v1/transfers", {"url": "ftp://x/y", "destination": str(downloads / "x.bin")})[0] == 400
        assert api("POST", "/v1/transfers", {"url": f"{origin}/big.bin", "destination": str(downloads / "x.bin"), "pieces": []})[0] == 400

        # A transfer through the engine, then attached to again as the app does when it opens.
        dest = downloads / "big.bin"
        request = {"url": f"{origin}/big.bin", "destination": str(dest), "storageRoot": str(root / "data"), "connections": 4,
                   "rangeBytes": 1024 * 1024, "adaptive": True, "resume": True, "recoverCompleted": True, "rejectHtml": True}
        status, t = api("POST", "/v1/transfers", request)
        assert status == 200 and not t["attached"], t
        done = wait_for(lambda: (lambda r: r if r["state"] in ("completed", "failed") else None)(api("GET", f"/v1/transfers/{t['id']}")[1]), what="first transfer")
        assert done["state"] == "completed" and done["total"] == len(BIG) and done["written"] == len(BIG), done
        assert hashlib.sha256(dest.read_bytes()).digest() == hashlib.sha256(BIG).digest()
        assert (Path(str(dest) + ".complete")).exists() and not Path(str(dest) + ".part").exists()
        info = dest.stat()
        if root_user:
            assert info.st_uid == app_uid and info.st_gid == app_uid and info.st_mode & 0o777 == 0o600, oct(info.st_mode)
            assert Path(str(dest) + ".complete").stat().st_uid == app_uid
        else:
            assert info.st_mode & 0o777 == 0o666, oct(info.st_mode)
        status, again = api("POST", "/v1/transfers", request)
        assert status == 200 and again["attached"] and again["id"] == t["id"] and again["state"] == "completed", again

        # Released part-way (the app takes it back, or pauses it), then resumed from its checkpoint.
        Origin.slow = 0.02
        Origin.starts.clear()
        dest2 = downloads / "big2.bin"
        request2 = {**request, "destination": str(dest2), "connections": 2}
        status, t2 = api("POST", "/v1/transfers", request2)
        wait_for(lambda: api("GET", f"/v1/transfers/{t2['id']}")[1]["written"] > 4 * 1024 * 1024, what="some bytes")
        # 1.0.2 pre.4: one writer: the running transfer holds its partial's lock (another writer's flock is refused).
        assert partial_locked(str(dest2) + ".part"), "the service's transfer holds no lock on its partial"
        assert api("POST", f"/v1/transfers/{t2['id']}/release", {})[0] == 200
        paused = wait_for(lambda: (lambda r: r if r["state"] == "paused" else None)(api("GET", f"/v1/transfers/{t2['id']}")[1]), what="paused")
        assert Path(str(dest2) + ".part").exists() and Path(str(dest2) + ".resume").exists(), "no checkpoint kept"
        assert not partial_locked(str(dest2) + ".part"), "the lock outlived the transfer"
        # Another writer (the app's engine, an older service still stopping) has the partial: refused, nothing written.
        held = os.open(str(dest2) + ".part", os.O_RDWR)
        fcntl.flock(held, fcntl.LOCK_EX | fcntl.LOCK_NB)
        before = hashlib.sha256(Path(str(dest2) + ".part").read_bytes()).digest(), Path(str(dest2) + ".resume").read_bytes()
        status, busy = api("POST", "/v1/transfers", request2)
        assert status == 409 and "in use" in busy["error"], (status, busy)
        time.sleep(0.5)
        assert (hashlib.sha256(Path(str(dest2) + ".part").read_bytes()).digest(), Path(str(dest2) + ".resume").read_bytes()) == before
        os.close(held)  # let go: the next ask resumes it
        if root_user:
            assert Path(str(dest2) + ".part").stat().st_uid == app_uid and Path(str(dest2) + ".resume").stat().st_uid == app_uid
        Origin.slow = 0
        Origin.starts.clear()
        status, resumed = api("POST", "/v1/transfers", request2)
        assert status == 200 and resumed["id"] == t2["id"] and not resumed["attached"], resumed
        done = wait_for(lambda: (lambda r: r if r["state"] in ("completed", "failed") else None)(api("GET", f"/v1/transfers/{t2['id']}")[1]), what="resumed")
        assert done["state"] == "completed" and hashlib.sha256(dest2.read_bytes()).digest() == hashlib.sha256(BIG).digest(), done
        assert Origin.starts and min(a for _, a in Origin.starts if _ == "/big.bin") > 0 or any(a >= 4 * 1024 * 1024 for _, a in Origin.starts), Origin.starts

        # The app's partial file that the service may not write: refused, so the app keeps the download (as non-root).
        if not root_user:
            locked = downloads / "locked.bin"
            Path(str(locked) + ".part").write_bytes(b"x" * 100)
            os.chmod(str(locked) + ".part", 0o444)
            status, refused = api("POST", "/v1/transfers", {**request, "destination": str(locked)})
            assert status == 409 and refused["error"] == "permission", (status, refused)

        # A finished .pkg marked "then install" is installed by the service itself; asking for that install attaches.
        game = downloads / "game.pkg"
        status, t3 = api("POST", "/v1/transfers", {**request, "url": f"{origin}/game.pkg", "destination": str(game), "thenInstall": True, "thenName": "Test Game"})
        assert status == 200
        installed = wait_for(lambda: (lambda r: r if r["installId"] and any(i["id"] == r["installId"] and i["state"] in ("completed", "failed")
                                                                             for i in api("GET", "/v1/state")[1]["installs"]) else None)(api("GET", f"/v1/transfers/{t3['id']}")[1]), what="then install")
        state = api("GET", "/v1/state")[1]
        install = next(i for i in state["installs"] if i["id"] == installed["installId"])
        assert install["state"] == "completed" and install["contentId"] == CID and install["path"] == str(game), install
        status, attached = api("POST", "/v1/installs", {"path": str(game), "name": "Test Game"})
        assert status == 200 and attached["attached"] and attached["id"] == install["id"], attached
        # The queue renames a package for the console's installer before it installs: the same file still attaches.
        titled = downloads / "PPSA99051-game.pkg"
        os.rename(game, titled)
        status, renamed = api("POST", "/v1/installs", {"path": str(titled), "name": "Test Game"})
        assert status == 200 and renamed["attached"] and renamed["id"] == install["id"], renamed
        os.rename(titled, game)
        handed = (root / "install.txt").read_text()
        assert "uri=/user/data/downloads/game.pkg" in handed and "name=Test Game" in handed, handed

        # Install while downloading: from the link, through the proxy. The link "expires" after its first chunk (as a
        # signed link does); the service says needsLink, the app gives a fresh one, and the install carries on.
        (root / "install.txt").unlink()
        Origin.valid = {"1", "2", ""}
        Origin.budget = {"1": 8 * 1024 * 1024 + 2}
        status, s1 = api("POST", "/v1/installs", {"url": f"{origin}/game.pkg?sig=1", "key": str(downloads / "stream.pkg"), "name": "Stream Game",
                                                   "size": len(GAME), "connections": 2, "ringMiB": 16})
        assert status == 200 and not s1["attached"], s1
        asked = wait_for(lambda: (lambda r: r if r["needsLink"] or r["state"] in ("completed", "failed") else None)(api("GET", f"/v1/installs/{s1['id']}")[1]), what="needsLink")
        assert asked["needsLink"], asked
        status, linked = api("POST", f"/v1/installs/{s1['id']}/link", {"url": f"{origin}/game.pkg?sig=2"})
        assert status == 200 and not linked["needsLink"], linked
        assert api("POST", f"/v1/installs/{s1['id']}/link", {"url": f"{origin}/game.pkg?sig=2"})[0] == 409  # not asked now
        streamed = wait_for(lambda: (lambda r: r if r["state"] in ("completed", "failed") else None)(api("GET", f"/v1/installs/{s1['id']}")[1]), what="stream install")
        assert streamed["state"] == "completed" and streamed["stream"] and streamed["contentId"] == CID and streamed["relinks"] == 1, streamed
        handed = (root / "install.txt").read_text()
        assert "uri=http://127.0.0.1:" in handed and "probe_range=HTTP/1.1 206 Partial Content|7f464948" in handed and "probe_head=HTTP/1.1 200 OK|" in handed, handed
        assert "probe_tail=HTTP/1.1 206 Partial Content|" + GAME[-4:].hex() in handed, handed
        # Asked again for the same download's stream install: attached to the finished one.
        assert api("POST", "/v1/installs", {"url": f"{origin}/game.pkg?sig=2", "key": str(downloads / "stream.pkg")})[1]["attached"]
        Origin.budget = {}

        # When done: armed, the service idle for 30 s then a 60 s countdown (sped up 20 times here), a notification, then off.
        status, w = api("POST", "/v1/whendone", {"action": "off", "pending": 0, "worked": True, "notice": "Off in {seconds} s"})
        assert status == 200 and w["action"] == "off", w
        wait_for(lambda: (root / "power.txt").exists(), timeout=30, what="power off")
        assert (root / "power.txt").read_text().split() == ["off"]
        assert "Off in 60 s" in (root / "notify.txt").read_text()
        assert api("GET", "/v1/whendone")[1]["action"] == "none"
        # A game in front: the console stays on.
        (root / "power.txt").unlink()
        (root / "game-running").write_text("")
        api("POST", "/v1/whendone", {"action": "rest", "pending": 0, "worked": True})
        wait_for(lambda: "a game runs" in (folder / "service.log").read_text(), timeout=30, what="game check")
        assert not (root / "power.txt").exists()
        (root / "game-running").unlink()
        # 1.0.2 pre.4: the app's own work (extracting, between parts, a retry waiting: its `pending` count, or `busy`)
        # holds the countdown while the app runs, and counts as work: once it reaches 0 the console turns off.
        (root / "app-running").write_text("")
        for held in ({"pending": 2}, {"busy": True}):
            api("POST", "/v1/whendone", {"action": "off", **held})
            time.sleep(6)  # idle 30 s + countdown 60 s, sped up 20 times, would be 4.5 s
            assert not (root / "power.txt").exists(), held
            assert api("GET", "/v1/whendone")[1]["countdown"] is None, held
        api("POST", "/v1/whendone", {"action": "off", "pending": 0})
        wait_for(lambda: (root / "power.txt").exists(), timeout=30, what="power off after the app's work")
        (root / "power.txt").unlink()
        # The app gets work again during the countdown: it stops.
        api("POST", "/v1/whendone", {"action": "rest", "pending": 0, "worked": True})
        wait_for(lambda: api("GET", "/v1/whendone")[1]["countdown"] is not None, timeout=30, what="countdown")
        api("POST", "/v1/whendone", {"action": "rest", "pending": 1})
        time.sleep(4)
        assert not (root / "power.txt").exists() and api("GET", "/v1/whendone")[1]["countdown"] is None
        api("POST", "/v1/whendone", {"action": "none"})
        (root / "app-running").unlink()
        assert api("POST", "/v1/whendone", {"action": "explode"})[0] == 400

        # A newer service takes over from this one while a transfer runs: the transfer keeps its id and finishes.
        Origin.slow = 0.02
        dest4 = downloads / "big4.bin"
        status, t4 = api("POST", "/v1/transfers", {**request, "destination": str(dest4), "connections": 2})
        wait_for(lambda: api("GET", f"/v1/transfers/{t4['id']}")[1]["written"] > 2 * 1024 * 1024, what="bytes before handover")
        # 1.0.2 pre.4, the handover race: the app (its launch gave up waiting) falls back to its own engine while the
        # old service is still stopping. Played here by a writer that takes the partial's lock the moment it can and
        # holds it 2 s: never while the old service still writes, and nobody writes the file while it holds it.
        race = {"held": False, "same": None}
        def app_engine():
            part = str(dest4) + ".part"
            deadline = time.time() + 30
            while time.time() < deadline and not race["held"]:
                try:
                    fd = os.open(part, os.O_RDWR)
                except FileNotFoundError:
                    return
                try:
                    fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
                except BlockingIOError:
                    os.close(fd); time.sleep(0.005); continue
                race["held"] = True
                first = hashlib.sha256(Path(part).read_bytes()).digest()
                time.sleep(2)
                race["same"] = first == hashlib.sha256(Path(part).read_bytes()).digest()
                os.close(fd)
        racer = threading.Thread(target=app_engine)
        racer.start()
        v2 = Service(binaries["test-2"], root, folder, port, token)
        assert v2.answer().startswith("ready test-2 "), v2.answer()
        v1.process.wait(timeout=30)
        assert api("GET", "/v1/hello")[1]["version"] == "test-2"
        Origin.slow = 0
        racer.join(timeout=40)
        assert "(0 still stopping" in (folder / "service.log").read_text(), "handover.json written before the transfers stopped"
        done = wait_for(lambda: (lambda r: r if r["state"] in ("completed", "failed") else None)(api("GET", f"/v1/transfers/{t4['id']}")[1]), what="handed-over transfer")
        if race["held"]:
            assert race["same"], "the partial changed while another writer held it"
            if done["state"] == "failed":
                # The new service found it in use when it went to resume it: asked again, it carries on from the checkpoint.
                assert "in use" in done["error"], done
                assert api("POST", "/v1/transfers", {**request, "destination": str(dest4), "connections": 2})[0] == 200
                done = wait_for(lambda: (lambda r: r if r["state"] in ("completed", "failed") else None)(api("GET", f"/v1/transfers/{t4['id']}")[1]), what="resumed after the race")
        assert done["state"] == "completed" and hashlib.sha256(dest4.read_bytes()).digest() == hashlib.sha256(BIG).digest(), done
        assert "handover: took" in (folder / "service.log").read_text()
        # Earlier records came along (the finished install still attaches).
        assert api("POST", "/v1/installs", {"path": str(game), "name": "Test Game"})[1]["attached"]
        # The same version again: kept, and the new copy exits at once.
        v2b = Service(binaries["test-2"], root, folder, port, token)
        assert v2b.answer() == "kept test-2"
        v2b.process.wait(timeout=10)
        # An older one asked to hand over while it installs: "busy", and it keeps going.
        (root / "hold").write_text("")
        shutil_copy = downloads / "game2.pkg"
        shutil_copy.write_bytes(GAME)
        # (1.0.2 pre.4: a line break in a name from the request never starts a line of the installer's own.)
        status, held = api("POST", "/v1/installs", {"path": str(shutil_copy), "name": "Held\r\nuri=/user/data/evil.pkg"})
        assert status == 200 and not held["attached"], held
        wait_for(lambda: api("GET", f"/v1/installs/{held['id']}")[1]["state"] == "installing", what="install running")
        v1b = Service(binaries["test-1"], root, folder, port, token)
        assert v1b.answer() == "busy test-2", v1b.answer()
        v1b.process.wait(timeout=10)
        (root / "hold").unlink()
        assert wait_for(lambda: (lambda r: r if r["state"] in ("completed", "failed") else None)(api("GET", f"/v1/installs/{held['id']}")[1]), what="held install")["state"] == "completed"
        handed = (root / "install.txt").read_text()
        assert "name=Helduri=/user/data/evil.pkg" in handed and "\nuri=/user/data/evil.pkg" not in handed, handed

        # The disk-measure lines name the service as the writer.
        log = (folder / "service.log").read_text()
        assert "disk-measure: writer=service done" in log, log[-2000:]
        # The state file is the app's to read.
        state_file = folder / "state.json"
        assert json.loads(state_file.read_text())["version"] == "test-2"
        if root_user:
            assert state_file.stat().st_uid == app_uid

        # The app turns it off: transfers stop where they are, and it exits.
        Origin.slow = 0.02
        dest5 = downloads / "big5.bin"
        status, t5 = api("POST", "/v1/transfers", {**request, "destination": str(dest5), "connections": 2})
        wait_for(lambda: api("GET", f"/v1/transfers/{t5['id']}")[1]["written"] > 1024 * 1024, what="bytes before stop")
        assert api("POST", "/v1/stop", {})[0] == 200
        v2.process.wait(timeout=30)
        assert Path(str(dest5) + ".part").exists() and Path(str(dest5) + ".resume").exists()
        saved = json.loads(state_file.read_text())
        assert next(t for t in saved["transfers"] if t["id"] == t5["id"])["state"] == "paused"
        Origin.slow = 0
    server.shutdown()
    print("download service: OK" + (" (as root: owners checked)" if root_user else " (not root: open modes checked)"))


if __name__ == "__main__":
    main()
