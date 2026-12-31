# Copyright (C) 2026 JVK3R and Jobee'sLair contributors
# SPDX-License-Identifier: GPL-3.0-or-later
"""The read-ahead proxy for "install while downloading" (native/ps5/payloads/proxy/pkg_proxy.c) on the desktop, against
a local origin that signs its links like S3 (HEAD refused, links that expire): ranges, HEAD answered locally, the RAM
ring's bound, a link refreshed mid-read, a refresh to another file refused, an origin without ranges refused, the
origin's connection count, and readers in parallel."""
import hashlib, http.client, http.server, os, random, subprocess, sys, tempfile, threading, time, urllib.parse
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import ROOT  # noqa: E402

SIZE = 40 * 1024 * 1024 + 12345
BLOB = random.Random(7).randbytes(SIZE)
OTHER = random.Random(8).randbytes(SIZE - 1)


class Origin:
    valid = {"1"}          # signatures that work
    heads = 0
    gets = []              # (sig, first, last)
    active = 0
    peak = 0
    no_ranges = False
    lock = threading.Lock()


class Handler(http.server.BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, *_):
        pass

    def do_HEAD(self):
        Origin.heads += 1
        # A link signed for GET: its server refuses a HEAD, as S3 and R2 do.
        self.send_response(403)
        self.send_header("Content-Length", "0")
        self.end_headers()

    def do_GET(self):
        with Origin.lock:
            Origin.active += 1
            Origin.peak = max(Origin.peak, Origin.active)
        try:
            self.serve()
        finally:
            with Origin.lock:
                Origin.active -= 1

    def serve(self):
        url = urllib.parse.urlparse(self.path)
        sig = urllib.parse.parse_qs(url.query).get("sig", [""])[0]
        body = OTHER if url.path == "/other.pkg" else BLOB
        if sig not in Origin.valid:
            self.send_response(403)
            self.send_header("Content-Length", "0")
            self.end_headers()
            return
        if self.headers.get("X-Test") != "kept":
            self.send_response(400)
            self.send_header("Content-Length", "0")
            self.end_headers()
            return
        spec = self.headers.get("Range", "")
        if Origin.no_ranges or not spec.startswith("bytes="):
            self.send_response(200)
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            try:
                self.wfile.write(body[:1024 * 1024])
            except OSError:
                pass
            self.close_connection = True
            return
        first, last = spec[6:].split("-")
        first = int(first)
        last = min(int(last) if last else len(body) - 1, len(body) - 1)
        Origin.gets.append((sig, first, last))
        self.send_response(206)
        self.send_header("Content-Range", f"bytes {first}-{last}/{len(body)}")
        self.send_header("Content-Length", str(last - first + 1))
        self.end_headers()
        view = memoryview(body)[first:last + 1]
        try:
            for at in range(0, len(view), 64 * 1024):
                self.wfile.write(view[at:at + 64 * 1024])
        except OSError:
            pass


class Driver:
    def __init__(self, binary, url, size=0, connections=4, chunk=1024 * 1024, ring=6, headers=("X-Test: kept",)):
        self.process = subprocess.Popen([str(binary), url, str(size), str(connections), str(chunk), str(ring), *headers],
                                        stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, bufsize=1)
        self.lines = []
        self.cond = threading.Condition()
        self.relinks = []
        self.answer = None
        threading.Thread(target=self.read, daemon=True).start()
        threading.Thread(target=self.drain, daemon=True).start()
        first = self.wait(lambda line: line.startswith(("uri ", "error ")))
        self.error = first[6:] if first.startswith("error ") else None
        self.uri = first[4:] if first.startswith("uri ") else None

    def drain(self):
        self.log = []
        for line in self.process.stderr:
            self.log.append(line.rstrip())

    def read(self):
        for line in self.process.stdout:
            line = line.rstrip("\n")
            if line.startswith("relink "):
                self.relinks.append(line[7:])
                answer = self.answer(line[7:]) if self.answer else None
                self.send(f"link {answer}" if answer else "nolink")
                continue
            with self.cond:
                self.lines.append(line)
                self.cond.notify_all()

    def send(self, text):
        self.process.stdin.write(text + "\n")
        self.process.stdin.flush()

    def wait(self, match, timeout=30):
        deadline = time.time() + timeout
        with self.cond:
            while True:
                for i, line in enumerate(self.lines):
                    if match(line):
                        del self.lines[i]
                        return line
                left = deadline - time.time()
                assert left > 0, f"no matching line; have {self.lines}"
                self.cond.wait(left)

    def stats(self):
        self.send("stats")
        line = self.wait(lambda l: l.startswith("stats "))
        return {k: int(v) for k, v in (part.split("=") for part in line.split()[1:])}

    def stop(self):
        if self.process.poll() is None:
            self.send("quit")
            self.wait(lambda l: l == "stopped")
            self.process.wait(timeout=20)

    def request(self, method="GET", path=None, headers=None):
        address = urllib.parse.urlparse(self.uri)
        connection = http.client.HTTPConnection(address.hostname, address.port, timeout=60)
        connection.request(method, path or address.path, headers=headers or {})
        response = connection.getresponse()
        body = response.read()
        connection.close()
        return response.status, dict(response.getheaders()), body


def compile_driver(directory):
    binary = directory / "proxy-driver"
    for compiler in ("gcc", "clang"):
        subprocess.run([compiler, "-std=gnu11", "-O2", "-Wall", "-Wextra", "-Werror", "-pthread",
                        str(ROOT / "native/ps5/payloads/proxy/pkg_proxy.c"), str(ROOT / "tools/tests/pkg_proxy_driver.c"),
                        "-lcurl", "-o", str(binary)], check=True)
    return binary


def main():
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    server.daemon_threads = True
    threading.Thread(target=server.serve_forever, daemon=True).start()
    origin = f"http://127.0.0.1:{server.server_port}"
    with tempfile.TemporaryDirectory(prefix="jl-proxy-") as temporary:
        binary = compile_driver(Path(temporary))

        # HEAD is answered by the proxy (the origin refuses one), with the size the one-byte probe learned.
        d = Driver(binary, f"{origin}/game.pkg?sig=1", size=SIZE)
        assert d.error is None, d.error
        assert d.uri.startswith("http://127.0.0.1:") and d.uri.endswith("/TEST00000.pkg"), d.uri
        assert len(urllib.parse.urlparse(d.uri).path.split("/")[1]) == 32, d.uri
        status, headers, body = d.request("HEAD")
        assert status == 200 and int(headers["Content-Length"]) == SIZE and headers["Accept-Ranges"] == "bytes" and body == b"", (status, headers)
        assert Origin.heads == 0, "a HEAD went to the origin"
        # Ranges: a-b, a-, -n, one past the end, and a request without one (the whole file).
        for spec, first, last in (("bytes=0-3", 0, 3), ("bytes=1048570-1048585", 1048570, 1048585), (f"bytes={SIZE-100}-", SIZE - 100, SIZE - 1),
                                  ("bytes=-10", SIZE - 10, SIZE - 1), (f"bytes=5-{SIZE*2}", 5, SIZE - 1)):
            status, headers, body = d.request(headers={"Range": spec})
            assert status == 206 and headers["Content-Range"] == f"bytes {first}-{last}/{SIZE}" and body == BLOB[first:last + 1], (spec, status, headers.get("Content-Range"))
        status, headers, _ = d.request(headers={"Range": f"bytes={SIZE}-"})
        assert status == 416 and headers["Content-Range"] == f"bytes */{SIZE}", (status, headers)
        status, _, body = d.request()
        assert status == 200 and hashlib.sha256(body).digest() == hashlib.sha256(BLOB).digest(), status
        # Read-only, one path: another path is 404, any other method 405; the token is part of the path.
        assert d.request(path="/elsewhere.pkg")[0] == 404
        assert d.request(path="/" + "0" * 32 + "/TEST00000.pkg")[0] == 404
        assert d.request("POST")[0] == 405 and d.request("PUT")[0] == 405 and d.request("DELETE")[0] == 405
        # The header read through the ring (pkg_installer reads its CNT header this way).
        d.send("read 1048570 16")
        assert d.wait(lambda l: l.startswith("read ")) == "read " + BLOB[1048570:1048586].hex()
        # The ring stays within its bound after reading 40 MiB, and the origin saw at most 4 connections at once.
        s = d.stats()
        assert s["limit"] == 6 * 1024 * 1024 and s["peak"] <= s["limit"] and s["ring"] <= s["limit"], s
        assert Origin.peak <= 4 + 1, Origin.peak  # +1: the one-byte probe may still be closing
        assert s["heads"] == 1 and s["failed"] == 0 and s["relinks"] == 0, s

        # Four readers at once over different parts, as an installer with several connections reads.
        results = {}

        def reader(index):
            first = index * 9 * 1024 * 1024 + 777
            last = first + 6 * 1024 * 1024
            results[index] = d.request(headers={"Range": f"bytes={first}-{last}"})[2] == BLOB[first:last + 1]
        threads = [threading.Thread(target=reader, args=(i,)) for i in range(4)]
        for t in threads: t.start()
        for t in threads: t.join()
        assert all(results.values()) and len(results) == 4, results
        s = d.stats()
        assert s["peak"] <= s["limit"], s
        d.stop()

        # A tiny ring (2 x 256 KiB) still serves the whole file and never holds more than 512 KiB.
        Origin.peak = 0
        d = Driver(binary, f"{origin}/game.pkg?sig=1", connections=2, chunk=256 * 1024, ring=2)
        status, _, body = d.request(headers={"Range": "bytes=0-"})
        assert status == 206 and body == BLOB, status
        s = d.stats()
        assert s["peak"] <= 512 * 1024 and s["limit"] == 512 * 1024, s
        d.stop()

        # The link expires mid-read: the proxy asks for a new one, checks its size, and the read carries on whole.
        Origin.gets.clear()
        d = Driver(binary, f"{origin}/game.pkg?sig=1", chunk=1024 * 1024, ring=4)
        d.answer = lambda old: f"{origin}/game.pkg?sig=2"
        first_half = d.request(headers={"Range": "bytes=0-8388607"})[2]
        assert first_half == BLOB[:8388608]
        Origin.valid = {"2"}
        status, _, body = d.request(headers={"Range": "bytes=8388608-"})
        assert status == 206 and body == BLOB[8388608:], status
        s = d.stats()
        assert s["relinks"] == 1 and d.relinks == [f"{origin}/game.pkg?sig=1"] and s["failed"] == 0, (s, d.relinks)
        assert any(g[0] == "2" for g in Origin.gets), "the new link was not used"
        d.stop()

        # A new link to another file (a different size) is refused: the read ends instead of mixing files.
        Origin.valid = {"3"}
        d = Driver(binary, f"{origin}/game.pkg?sig=3", chunk=1024 * 1024, ring=4)
        d.answer = lambda old: f"{origin}/other.pkg?sig=4"
        assert d.request(headers={"Range": "bytes=0-1048575"})[2] == BLOB[:1048576]
        Origin.valid = {"4"}
        status, headers, body = d.request(headers={"Range": "bytes=20971520-20971600"})
        assert status == 503 and body == b"", (status, len(body))
        s = d.stats()
        assert s["failed"] == 1 and s["relinks"] == 0, s
        d.stop()

        # Expired already when handed over: asked for once at the start.
        Origin.valid = {"6"}
        d = Driver(binary, f"{origin}/game.pkg?sig=5", size=SIZE)
        assert d.error is not None  # no answer queued in time: the driver's relink waits on stdin
        d.process.kill()
        # (the same with an answer: the constructor's own relink is answered before the uri line)
        proc = subprocess.Popen([str(binary), f"{origin}/game.pkg?sig=5", str(SIZE), "4", str(1 << 20), "4", "X-Test: kept"],
                                stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True, bufsize=1)
        assert proc.stdout.readline().startswith("relink ")
        proc.stdin.write(f"link {origin}/game.pkg?sig=6\n"); proc.stdin.flush()
        assert proc.stdout.readline().startswith("uri ")
        proc.stdin.write("stats\n"); proc.stdin.flush()
        assert " relinks=1 " in proc.stdout.readline()
        proc.stdin.write("quit\n"); proc.stdin.flush(); proc.wait(timeout=20)

        # An origin that ignores ranges cannot be read ahead: refused at the start (the app downloads normally).
        Origin.valid = {"1"}
        Origin.no_ranges = True
        d = Driver(binary, f"{origin}/game.pkg?sig=1")
        assert d.error and "byte ranges" in d.error, d.error
        d.process.wait(timeout=10)
        Origin.no_ranges = False
        # A size that does not match the catalog's is refused too, and so is a link that is no web address.
        d = Driver(binary, f"{origin}/game.pkg?sig=1", size=SIZE + 1)
        assert d.error and "not" in d.error, d.error
        d = Driver(binary, "ftp://127.0.0.1/x.pkg")
        assert d.error, d.error
        # Headers the job carries (cookies, referer) go with every origin request: without them the origin says 400.
        d = Driver(binary, f"{origin}/game.pkg?sig=1", headers=())
        assert d.error and "400" in d.error, d.error
    server.shutdown()
    print("pkg proxy: OK")


if __name__ == "__main__":
    main()
