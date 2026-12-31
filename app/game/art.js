// ../pub-game-store/native/game/art.js
// reconstructed from the esbuild bundle in eboot.bin

import { Image } from '@ps5-react/core';

  // 1.0.2: the page's cover, large and square, as the PS4 app's (its own backdrop and logo went).
  var COVER = { width: 448, height: 448, borderRadius: 16 };
  var SHOT = { width: 1308, height: 735 };
  var THUMB = { width: 192, height: 108 };
  var VIEW = { width: 1920, height: 1080 };
  var ignore = () => {
  };
  function prefetchGameArt(game) {
    const { art: art2 } = game;
    if (art2.cover) Image.prefetch(art2.cover, COVER).catch(ignore);
    for (const shot of game.shots.slice(0, 1)) Image.prefetch(shot.url, SHOT).catch(ignore);
    for (const shot of game.shots) Image.prefetch(shot.thumb, THUMB).catch(ignore);
  }
  var settle = null;
  function prefetchWhenSettled(game) {
    clearTimeout(settle);
    settle = setTimeout(() => prefetchGameArt(game), 300);
  }

export { COVER, SHOT, THUMB, VIEW, prefetchWhenSettled };
