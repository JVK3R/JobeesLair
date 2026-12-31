# Copyright (C) 2026 half144 and PS5 React contributors
# SPDX-License-Identifier: GPL-3.0-or-later
# Additional attribution term: see LICENSE-ATTRIBUTION.
"""pkg-installer.elf (native/ps5/payloads/pkg_installer.c) on the desktop, with a stand-in install service: PS4 and
PS5 packages, files that only look like one, and paths it must not touch."""
import os,re,struct,subprocess,sys,tempfile
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parent))
from common import ROOT  # noqa: E402

CID="UP9000-PPSA99051_00-PS5LIBRARYHOMETE"

def cnt(cid,kind=0x1A):
 """A PS4 package's start: \\x7FCNT, its content ID at 0x40 and its content type at 0x74 (0x1A a game, 0x1B a DLC,
 0x1C a license-only DLC)."""
 head=bytearray(0x1000);head[0:4]=b"\x7fCNT";head[0x40:0x40+36]=cid.encode();head[0x74:0x78]=struct.pack(">I",kind)
 return bytes(head)

def fih(cid,offset=0x2000):
 """A PS5 package: \\x7FFIH, the offset of the CNT header it carries at 0x58 (little-endian), that header there."""
 head=bytearray(offset);head[0:4]=b"\x7fFIH";head[6:8]=struct.pack("<H",3);head[0x58:0x60]=struct.pack("<Q",offset)
 return bytes(head)+cnt(cid)

def main():
 with tempfile.TemporaryDirectory(prefix="ps5-react-pkg-") as tmp:
  root=Path(tmp);binary=root/"pkg-installer"
  # Both compilers must take it; the binary that runs is the last.
  for compiler in ("gcc","clang"):
   # pkg-installer.elf as it ships (no proxy), and 1.0.2's pkg-stream.elf (the same source with the read-ahead proxy).
   subprocess.run([compiler,"-std=gnu11","-O2","-Wall","-Wextra","-Werror","-DPKG_INSTALLER_HOST_TEST","-DPKG_INSTALLER_NO_STREAM",str(ROOT/"native/ps5/payloads/pkg_installer.c"),"-o",str(binary)],check=True)
   subprocess.run([compiler,"-std=gnu11","-O2","-Wall","-Wextra","-Werror","-pthread","-DPKG_INSTALLER_HOST_TEST",str(ROOT/"native/ps5/payloads/pkg_installer.c"),str(ROOT/"native/ps5/payloads/proxy/pkg_proxy.c"),"-lcurl","-o",str(root/"pkg-stream")],check=True)
  (root/"data/downloads").mkdir(parents=True)
  # The games installed: a finished install is looked for in its folder.
  for title in ("CUSA00000","PPSA99051"):(root/"user/app"/title).mkdir(parents=True)
  def run(path,data=None,**env):
   """The payload's lines for one request, and what the install service was handed (None: not called)."""
   if data is not None:(root/path.lstrip("/")).write_bytes(data)
   (root/"install.txt").unlink(missing_ok=True);(root/"waits.txt").unlink(missing_ok=True)
   done=subprocess.run([str(binary)],input=f"PKI1\n{path}\nTest App\n".encode(),capture_output=True,timeout=30,env={**os.environ,"PKG_TEST_ROOT":str(root),**env})
   # One dict per call of the install service, in order (1.0.2: a refusal for want of room calls it twice).
   calls=[]
   for line in (root/"install.txt").read_text().splitlines() if (root/"install.txt").exists() else []:
    key,value=line.split("=",1)
    if key=="uri":calls.append({})
    calls[-1][key]=value
   run.calls=calls
   run.waits=[int(w) for w in (root/"waits.txt").read_text().split()] if (root/"waits.txt").exists() else []
   handed=None if not calls else {key:value for key,value in calls[-1].items() if not key.startswith("probe_")}
   return done.stdout.decode().splitlines(),handed
  # A PS4 package: its content ID goes to the install service, and the install is followed until it plays.
  lines,handed=run("/data/downloads/ps4.pkg",cnt("EP0000-CUSA00000_00-PS4PACKAGE000000"))
  assert lines==["ready","started EP0000-CUSA00000_00-PS4PACKAGE000000","p 100 100 playable","p 100 100 verified","ok"],lines
  assert handed=={"uri":"/user/data/downloads/ps4.pkg","content_id":"EP0000-CUSA00000_00-PS4PACKAGE000000","name":"Test App"},handed
  # A PS5 package: its ID comes from the CNT header inside it, and it goes in with none, as ezRemote's installer hands them.
  lines,handed=run("/data/downloads/ps5.pkg",fih(CID))
  assert lines==["ready",f"started {CID}","p 100 100 playable","p 100 100 verified","ok"],lines
  assert handed=={"uri":"/user/data/downloads/ps5.pkg","content_id":"","name":"Test App"},handed
  assert run.waits==[],run.waits
  # The ID the service reports is the one followed.
  lines,_=run("/data/downloads/ps5.pkg",PKG_TEST_CONTENT_ID="UP9000-PPSA99051_00-REPORTEDBYSONY00")
  assert lines[1]=="started UP9000-PPSA99051_00-REPORTEDBYSONY00",lines
  # Not packages: the 4-byte "soon", a web page, PS5 headers whose offset points past the file, into the header
  # itself, or at something that is not a CNT header.
  into=bytes(fih(CID)[:0x58])+struct.pack("<Q",0x10)+bytes(0x2000)
  for name,data in (("soon.pkg",b"soon"),("page.pkg",b"<!DOCTYPE html>"+b" "*200),("past.pkg",fih(CID)[:0x100]),
                    ("into.pkg",into),("nothing.pkg",fih(CID)[:0x2000]+bytes(0x1000))):
   lines,handed=run(f"/data/downloads/{name}",data)
   assert lines==["fail 00000000 The file is not a PS4 or PS5 package."],(name,lines)
   assert handed is None,name
  # Refused by the console: its code comes back with the reason, named for every code known, general for the rest.
  lines,_=run("/data/downloads/ps5.pkg",PKG_TEST_INSTALL="80B2116A")
  assert lines==["ready","fail 80b2116a The base game must be fully installed first."],lines
  assert len(run.calls)==1,run.calls
  lines,_=run("/data/downloads/ps5.pkg",PKG_TEST_INSTALL="80B2FFFF")
  assert lines==["ready","fail 80b2ffff The console refused the package."],lines
  # A busy service (no install slot, not ready, no answer in time) is asked again after 0, 2 and 5 seconds, "ready"
  # said before each try; still busy, its own reason comes back.
  for code in ("80B2116F","80B2100D","80B2100E"):
   lines,_=run("/data/downloads/ps5.pkg",PKG_TEST_INSTALL=code)
   retry=["ready",f"p 0 0 retry-{code.lower()}"]
   assert lines[:7]==["ready",*retry*3] and lines[7].startswith(f"fail {code.lower()} The console") and len(lines)==8,(code,lines)
   assert len(run.calls)==4 and run.waits==[0,2,5],(code,run.calls,run.waits)
  assert lines[7]=="fail 80b2100e The console's installer did not answer in time.",lines
  # Busy, then taken: the install goes on as if the first try had been.
  lines,_=run("/data/downloads/ps5.pkg",PKG_TEST_INSTALL="80B2100D,80B2116F,0")
  assert lines==["ready","ready","p 0 0 retry-80b2100d","ready","p 0 0 retry-80b2116f",f"started {CID}","p 100 100 playable","p 100 100 verified","ok"],lines
  assert len(run.calls)==3 and run.waits==[0,2],(run.calls,run.waits)
  # Busy, then no room: still handed over by 127.0.0.1.
  lines,_=run("/data/downloads/ps5.pkg",PKG_TEST_INSTALL="80B2116F,80B21104")
  assert lines==["ready","ready","p 0 0 retry-80b2116f","ready","p 0 0 http",f"started {CID}","p 100 100 playable","p 100 100 verified","ok"],lines
  assert len(run.calls)==3 and run.calls[2]["uri"].startswith("http://127.0.0.1:"),run.calls
  # Only a .pkg or .fpkg named plainly under a drive's root.
  for path in ("/tmp/x.pkg","/data/../etc/x.pkg","/data/downloads/x.exe","/data//x.pkg"):
   lines,handed=run(path)
   assert lines==["fail 00000000 The package path is not allowed."] and handed is None,(path,lines)
  # 1.0.2: refused for want of room (PlayGo's 0x80B21104, the app installer's 0x80A30002), the package is handed over
  # once more by a 127.0.0.1 address this program serves: it answers ranges and HEAD, and only its own path.
  for code in ("80B21104","80A30002"):
   lines,handed=run("/data/downloads/ps5.pkg",fih(CID),PKG_TEST_INSTALL=code)
   assert lines==["ready","ready","p 0 0 http",f"started {CID}","p 100 100 playable","p 100 100 verified","ok"],(code,lines)
   first,second=run.calls
   assert first["uri"]=="/user/data/downloads/ps5.pkg",first
   assert re.fullmatch(r"http://127\.0\.0\.1:\d+/[0-9a-f]{16}/package\.pkg",second["uri"]),second
   assert second["content_id"]=="" and second["name"]=="Test App",second
   assert second["probe_other"]=="HTTP/1.1 404 Not Found|",second
   assert second["probe_range"]=="HTTP/1.1 206 Partial Content|7f464948",second
   assert second["probe_past"]=="HTTP/1.1 416 Range Not Satisfiable|",second
   assert second["probe_head"]=="HTTP/1.1 200 OK|",second
  # A PS4 package is served under its content ID.
  run("/data/downloads/ps4.pkg",cnt("EP0000-CUSA00000_00-PS4PACKAGE000000"),PKG_TEST_INSTALL="80B21104")
  assert run.calls[1]["uri"].endswith("/EP0000-CUSA00000_00-PS4PACKAGE000000.pkg"),run.calls
  # Refused that way too: the first answer is the one reported, the second only named for the log.
  lines,_=run("/data/downloads/ps5.pkg",PKG_TEST_INSTALL="80B21104",PKG_TEST_INSTALL_HTTP="80B21121")
  assert lines==["ready","ready","p 0 0 http","p 0 0 http-80b21121","fail 80b21104 The console has too little free space to install it."],lines
  # Any other refusal is not tried again (one call only).
  run("/data/downloads/ps5.pkg",PKG_TEST_INSTALL="80B21164")
  assert len(run.calls)==1,run.calls
  # "Playable" before every byte is in: a package read from its path is done then; one served from here is served
  # until the console has all of it.
  lines,_=run("/data/downloads/ps5.pkg",PKG_TEST_PARTIAL="1")
  assert lines==["ready",f"started {CID}","p 50 100 playable","p 50 100 verified","ok"],lines
  lines,_=run("/data/downloads/ps5.pkg",PKG_TEST_INSTALL="80B21104",PKG_TEST_PARTIAL="1")
  assert lines==["ready","ready","p 0 0 http",f"started {CID}","p 50 100 playable","p 100 100 playable","p 100 100 verified","ok"],lines
  # Called done, but its folder is nowhere after ten seconds: the bytes are said to be none, so the app keeps its copy.
  lines,_=run("/data/downloads/ps5.pkg",PKG_TEST_CONTENT_ID="UP9000-PPSA11111_00-NOTONTHEDRIVE000")
  assert lines==["ready","started UP9000-PPSA11111_00-NOTONTHEDRIVE000","p 100 100 playable","p 0 100 unverified","ok"],lines
  assert run.waits==[1]*10,run.waits
  # Found in the console's records of it, or on an extended drive.
  (root/"user/appmeta/PPSA22222").mkdir(parents=True)
  lines,_=run("/data/downloads/ps5.pkg",PKG_TEST_CONTENT_ID="UP9000-PPSA22222_00-INTHERECORDS0000")
  assert lines[-2:]==["p 100 100 verified","ok"],lines
  (root/"mnt/ext1/user/app/PPSA33333").mkdir(parents=True)
  lines,_=run("/data/downloads/ps5.pkg",PKG_TEST_CONTENT_ID="UP9000-PPSA33333_00-ONTHEM2DRIVE0000")
  assert lines[-2:]==["p 100 100 verified","ok"],lines
  # A DLC is looked for under its own label, not its game's folder; a license-only DLC has no folder to look for.
  dlc="EP0000-CUSA00000_00-DLCLABEL00000000"
  lines,_=run("/data/downloads/dlc.pkg",cnt(dlc,0x1B))
  assert lines==["ready",f"started {dlc}","p 100 100 playable","p 0 100 unverified","ok"],lines
  (root/"user/addcont/CUSA00000/DLCLABEL00000000").mkdir(parents=True)
  lines,_=run("/data/downloads/dlc.pkg")
  assert lines[-2:]==["p 100 100 verified","ok"],lines
  lines,_=run("/data/downloads/unlock.pkg",cnt("EP0000-CUSA00000_00-UNLOCKER00000000",0x1C))
  assert lines==["ready","started EP0000-CUSA00000_00-UNLOCKER00000000","p 100 100 playable","ok"] and run.waits==[],lines
  lines,_=run("/data/downloads/missing.pkg")
  assert lines==["fail 00000000 The package could not be opened."],lines
  # The shipped installer refuses a link: only pkg-stream.elf reads one.
  done=subprocess.run([str(binary)],input=b"PKI2\nhttp://127.0.0.1:1/x.pkg\nX\n0\n4\n64\n-\nUA\n0\n",capture_output=True,timeout=30,env={**os.environ,"PKG_TEST_ROOT":str(root)})
  assert done.stdout.decode().splitlines()==["fail 00000000 This installer installs files only."],done.stdout
  stream(root/"pkg-stream",root)
 print("PASS: PS4 and PS5 packages install with their content IDs; known codes are named; a busy service is asked again after 0, 2 and 5 s; a refusal for room is tried again over 127.0.0.1; finished installs are looked for on the drive; stand-ins, bad offsets and other paths are refused; a link installs through the read-ahead proxy (PKI2)")

def stream(binary,root):
 """1.0.2 "install while downloading" (PKI2): the package is read from a link through the read-ahead proxy, which the
 stand-in install service reads back as the console would (a path it does not serve, a range, past the end, a HEAD)."""
 import http.server,threading
 package=fih(CID)+bytes(range(256))*4096
 seen={"head":0,"ranges":0}
 class Origin(http.server.BaseHTTPRequestHandler):
  protocol_version="HTTP/1.1"
  def log_message(self,*_):pass
  def handle_error(self,*_):pass
  def do_HEAD(self):
   seen["head"]+=1;self.send_response(403);self.send_header("Content-Length","0");self.end_headers()
  def do_GET(self):
   spec=self.headers.get("Range","")
   if not spec.startswith("bytes=") or self.headers.get("Cookie")!="k=v":
    self.send_response(403);self.send_header("Content-Length","0");self.end_headers();return
   a,b=spec[6:].split("-");a=int(a);b=min(int(b) if b else len(package)-1,len(package)-1)
   seen["ranges"]+=1
   self.send_response(206);self.send_header("Content-Range",f"bytes {a}-{b}/{len(package)}");self.send_header("Content-Length",str(b-a+1));self.end_headers()
   try:self.wfile.write(package[a:b+1])
   except OSError:pass
 class Quiet(http.server.ThreadingHTTPServer):
  daemon_threads=True
  def handle_error(self,*_):pass
 server=Quiet(("127.0.0.1",0),Origin);threading.Thread(target=server.serve_forever,daemon=True).start()
 link=f"http://127.0.0.1:{server.server_port}/game.pkg?X-Amz-Signature=abc"
 def go(url,size,extra="",**env):
  (root/"install.txt").unlink(missing_ok=True)
  request=f"PKI2\n{url}\nTest App\n{size}\n4\n64\n-\nJobeesLair-test\n1\nCookie: k=v\n{extra}"
  done=subprocess.run([str(binary)],input=request.encode(),capture_output=True,timeout=60,env={**os.environ,"PKG_TEST_ROOT":str(root),**env})
  calls=[]
  for line in (root/"install.txt").read_text().splitlines() if (root/"install.txt").exists() else []:
   key,value=line.split("=",1)
   if key=="uri":calls.append({})
   calls[-1][key]=value
  return [l for l in done.stdout.decode().splitlines() if not l.startswith(("p 0 0 log ","stream "))],calls,done.stdout.decode()
 lines,calls,raw=go(link,len(package))
 assert lines==["p 0 0 stream","ready",f"started {CID}","p 100 100 playable","p 100 100 verified","ok"],lines
 assert len(calls)==1 and re.fullmatch(r"http://127\.0\.0\.1:\d+/[0-9a-f]{32}/package\.pkg",calls[0]["uri"]),calls
 assert calls[0]["content_id"]=="" and calls[0]["name"]=="Test App",calls
 assert calls[0]["probe_other"]=="HTTP/1.1 404 Not Found|",calls
 assert calls[0]["probe_range"]=="HTTP/1.1 206 Partial Content|7f464948",calls
 assert calls[0]["probe_past"]=="HTTP/1.1 416 Range Not Satisfiable|",calls
 assert calls[0]["probe_head"]=="HTTP/1.1 200 OK|",calls
 assert seen["head"]==0 and seen["ranges"]>=1,seen
 assert re.search(r"^stream \d+ \d+ \d+ 0$",raw,re.M),raw
 # The console refuses it: the reason is named, and the app falls back to downloading it.
 lines,_,_=go(link,len(package),PKG_TEST_INSTALL_HTTP="80b21164")
 assert lines==["p 0 0 stream","ready","fail 80b21164 The package's content ID is not one the console accepts."],lines
 # A link whose server refuses it, a wrong size, a link that is no web address: refused before the install service.
 lines,calls,_=go(link.replace("game.pkg","game.pkg").replace("Signature=abc","Signature=abc"),len(package)+1)
 assert lines[0]=="p 0 0 stream" and lines[1].startswith("fail 00000000 The package link could not be read ahead: the server's file is"),lines
 assert calls==[],calls
 lines,_,_=go("ftp://127.0.0.1/x.pkg",0)
 assert lines==["fail 00000000 The package link is not a web address."],lines
 # Not a package behind the link.
 package_was=package
 package=b"<html>"+bytes(70000)
 lines,_,_=go(link,0)
 assert lines==["p 0 0 stream","fail 00000000 The file is not a PS4 or PS5 package."],lines
 package=package_was
 server.shutdown()

if __name__=="__main__":main()
