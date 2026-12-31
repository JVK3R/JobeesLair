// The console's facts that do not change while the app runs (system language, firmware, model), read once.
// DeviceInfo.get() also reads both temperature sensors, the CPU clock, free memory and process time on
// every call: on the PS5 those are kernel and sensor calls on the render thread. Settings asked for it
// on each draw of its language card, the source picker on each of its draws; nothing in a render does
// now.
// MODIFIED (1.0.2 cycle 2): `firmware` is the console's true system software ("14.40"). The engine's reading
// (sceKernelGetSystemSwVersion) is the SDK branch the firmware was built on: every PS5 report ever had one of 7 values,
// all "x.090.001" or "x.590.001" (1,152 consoles said "14.090.001" while their players said 14.00 to 14.42), so the
// backport advice compared the wrong minors and reports could not tell 14.42 from 14.23. The sandbox sweeper, a
// payload, reads the kernel's own number (kernel_get_fw_version() >> 16, as the jailbreak service does) at every
// launch and writes "fw 0x1440" to /data/ps5-react/<TITLE_ID>/firmware.txt (beside its sandbox.log); the old reading stays as `sdkFirmware` and stands in for
// `firmware` until that file is there (the first launch of this version, its first second or so).

import { DeviceInfo, FileSystem, Platform } from '@ps5-react/core';
import { TITLE_ID } from '../version.js';

  var EMPTY = { language: null, firmware: null, sdkFirmware: null, model: null };
  var FIRMWARE_FILE = `/data/ps5-react/${TITLE_ID}/firmware.txt`;
  // How often the file is looked for again while it is not there (the sweeper writes it as the app starts).
  var LOOK_MS = 2e3;
  var known = null;
  var real = null;
  var lookedAt = -Infinity;
  /** "fw 0x1440" (the kernel's number, its BCD digits) -> "14.40"; null for anything else. */
  function firmwareFromFile(text) {
    const match = /^fw 0x([0-9]{3,4})\s*$/.exec(typeof text === "string" ? text : "");
    if (!match) return null;
    const digits = match[1].padStart(4, "0");
    const major = Number(digits.slice(0, 2));
    return major > 0 ? `${major}.${digits.slice(2)}` : null;
  }
  function readReal(now) {
    if (real || Platform.OS !== "ps5" || now - lookedAt < LOOK_MS) return real;
    lookedAt = now;
    try {
      if (FileSystem.exists(FIRMWARE_FILE)) real = firmwareFromFile(FileSystem.readFile(FIRMWARE_FILE));
    } catch {
    }
    return real;
  }
  function deviceFacts(now = Date.now()) {
    if (!known) {
      try {
        const info = DeviceInfo.get();
        known = { language: info?.language || null, firmware: info?.firmware || null, sdkFirmware: info?.firmware || null, model: info?.model || null };
      } catch {
        return EMPTY;
      }
    }
    if (known.firmware === known.sdkFirmware) {
      const found = readReal(now);
      if (found) {
        known = { ...known, firmware: found };
        console.log(`[device] system software ${found} (the engine reads ${known.sdkFirmware ?? "nothing"})`);
      }
    }
    return known;
  }
  // Tests: forget what was read.
  function resetDeviceFacts() {
    known = null;
    real = null;
    lookedAt = -Infinity;
  }

export { FIRMWARE_FILE, deviceFacts, firmwareFromFile, resetDeviceFacts };
