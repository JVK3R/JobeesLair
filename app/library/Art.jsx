// The picture of a game or app at any square size: its cover, a Homebrew app's own art (homebrew/HomebrewArt.jsx), or a
// disc on glass for a file that is no game of the lists (its name is under the row, never cut up on the tile).

import { jsx } from 'react/jsx-runtime';
import { memo } from 'react';
import { View } from '@ps5-react/core';
import { HomebrewArt } from '../homebrew/HomebrewArt.jsx';
import { Cover } from '../ui/Cover.jsx';
import { Icon } from '../ui/Icon.jsx';
import { colors } from '../ui/colors.js';

var Art = memo(function Art2({ game, size, round, style }) {
  const box = { width: size, height: size, borderRadius: round };
  if (game.homebrewApp) return jsx(View, { style: [box, style], children: jsx(HomebrewArt, { app: game.homebrewApp, size, round }) });
  if (game.art?.cover) return jsx(Cover, { game, label: false, style: [box, style] });
  return jsx(View, { style: [box, { alignItems: "center", justifyContent: "center", backgroundColor: colors.surface2 }, style], children: jsx(Icon, { name: "disc", size: size > 300 ? 84 : 40, color: colors.subtle }) });
});

export { Art };
