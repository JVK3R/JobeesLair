// 0.5.4: on the PS4, pictures from Sony's servers come through Jobee'sLair online's /v1/picture (tools/online): a
// jailbroken PS4's network usually blocks Sony so that it cannot update, and most covers and screenshots live there.
// MODIFIED (1.0.2 cycle 2): on the PS5, once one of Sony's picture hosts refused (51% of 1.0.1's consoles block them by
// DNS; each picture asked again, 6 to 103 failures a log), the engine asks none of them again this session
// (image_loader.cpp start_fetch), and the screens skip their pictures: a cover goes to its next copy (art.jobees.org,
// the catalog's fallbacks) or its tint, and a game's screenshots from Sony leave the strip, which hides when empty.

import { useEffect, useState } from 'react';
import { Image } from '@ps5-react/core';
import { ONLINE_URL } from './online.js';
import { PS4 } from './ps4.js';

  var SONY = /^https:\/\/(?:image\.api\.playstation\.com|poseidon\.dl\.playstation\.net)\//;
  var pictureRoute = (uri) => SONY.test(uri) ? `${ONLINE_URL}/v1/picture?u=${encodeURIComponent(uri)}` : null;
  if (PS4) Image.setRouter?.(pictureRoute);

  // Any of Sony's hosts (the engine's sony_host list).
  var SONY_PICTURE = /^https?:\/\/(?:[^/?#@]*@)?(?:[^/?#:@]+\.)?(?:playstation\.(?:net|com|org)|sony\.(?:com|net)|sonyentertainmentnetwork\.com|scea\.com)\.?(?::\d+)?(?:[/?#]|$)/i;
  // What a DNS that blocks Sony gives (a name that doesn't resolve, a refused or failed connection), or the engine's
  // own word that it didn't ask.
  var REFUSAL = /not asked|resolve|connect|SSL|timed out|timeout|Got nothing|unreachable/i;
  var refused = false;
  var listeners = new Set();
  var isSony = (uri) => SONY_PICTURE.test(typeof uri === "string" ? uri : "");
  /** An <Image>'s error (its nativeEvent.error, or a prefetch's message) for `uri`: a Sony refusal ends Sony's pictures. */
  function noteImageError(uri, error) {
    if (refused || PS4 || !isSony(uri) || !REFUSAL.test(String(error ?? ""))) return;
    refused = true;
    console.log(`[pictures] Sony's picture hosts refused (${String(error).slice(0, 160)}); their pictures are skipped until the app restarts`);
    for (const listener of listeners) listener(true);
  }
  /** Whether a picture is worth asking for: not one of Sony's once they refused. */
  var usablePicture = (uri) => !(refused && isSony(uri));
  var sonyRefused = () => refused;
  /** Draws again once Sony's hosts refuse. */
  function useSonyRefused() {
    const [value, setValue] = (0, useState)(refused);
    (0, useEffect)(() => {
      if (refused !== value) setValue(refused);
      listeners.add(setValue);
      return () => listeners.delete(setValue);
    }, []);
    return value;
  }
  // Tests.
  function resetPictures() {
    refused = false;
  }

export { isSony, noteImageError, pictureRoute, resetPictures, sonyRefused, usablePicture, useSonyRefused };
