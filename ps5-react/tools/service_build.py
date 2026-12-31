# Copyright (C) 2026 JVK3R and Jobee'sLair contributors
# SPDX-License-Identifier: GPL-3.0-or-later
"""Jobee'sLair 1.0.2 (Experimental, off in the app by default): the two loader payloads that carry downloads past the
app's own life, built for apps with networking.

- pkg-stream.elf: pkg_installer.c with the read-ahead proxy (install while downloading, when the service is off).
- download-service.elf: the download service (native/ps5/payloads/service/), with the app's own transfer engine
  (native/shared/network.cpp) and pkg_installer.c's install code.

Both link the pinned network ports' libcurl and OpenSSL (the same archives the app links). Names resolve through the
payload SDK's own getaddrinfo (its libc, on libSceNet's resolver)."""
import re

CURL = ("libcurl.a", "libssl.a", "libcrypto.a", "libz.a", "libzstd.a", "libpsl.a")


def service_version(config):
    """The app's version as its User-Agent names it ("JobeesLair/1.0.2-pre.3 (PS5)" -> "1.0.2-pre.3")."""
    found = re.search(r"/([0-9][^ ]*)", config.get("userAgent", ""))
    return found.group(1) if found else "0.0.0"


def build(root, sdk, ports, builtins, generated, config, out, env, run):
    payloads = root / "native/ps5/payloads"
    service, proxy = payloads / "service", payloads / "proxy"
    libs = [ports / "lib" / name for name in CURL]
    warnings = ["-Wall", "-Wextra", "-Werror"]
    stream = out / "pkg-stream.elf"
    run([sdk / "bin/prospero-clang", "-std=gnu11", "-O2", *warnings, "-DJL_PROXY_IPV4", "-I", ports / "include", "-o", stream,
         payloads / "pkg_installer.c", proxy / "pkg_proxy.c", *libs, builtins,
         "-lkernel_sys", "-lSceUserService", "-lSceNet"], env=env, log=out / "pkg-stream.log")

    objects = out / "download-service.obj"
    objects.mkdir(parents=True, exist_ok=True)
    built = []
    c_sources = [(payloads / "pkg_installer.c", ["-DPKG_INSTALLER_LIBRARY"]), (proxy / "pkg_proxy.c", ["-DJL_PROXY_IPV4"]),
                 (service / "perm.c", [])]
    for source, extra in c_sources:
        obj = objects / (source.stem + ".o")
        run([sdk / "bin/prospero-clang", "-std=gnu11", "-O2", *warnings, *extra, "-I", ports / "include", "-c", source, "-o", obj],
            env=env, log=out / f"download-service-{source.stem}.log")
        built.append(obj)
    version = service_version(config)
    cxx = [sdk / "bin/prospero-clang++", "-std=c++20", "-O2", *warnings, "-fno-exceptions", "-DPROSPERO=1", "-DJL_SERVICE=1",
           f'-DJL_SERVICE_VERSION="{version}"', "-I", generated, "-I", root / "native/shared", "-I", service, "-I", ports / "include"]
    for source in (service / "service.cpp", service / "service_ps5.cpp", root / "native/shared/network.cpp"):
        obj = objects / (source.stem + ".o")
        run([*cxx, "-c", source, "-o", obj], env=env, log=out / f"download-service-{source.stem}.log")
        built.append(obj)
    elf = out / "download-service.elf"
    run([sdk / "bin/prospero-clang++", "-o", elf, *built, *libs, builtins, "-lkernel_sys", "-lSceUserService",
         "-lSceSystemService", "-lSceNet"], env=env, log=out / "download-service-link.log")
    return stream, elf
