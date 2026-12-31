// A part's name on a game's page, below the first screenful.

import { jsx } from 'react/jsx-runtime';
import { Text } from '@ps5-react/core';
import { colors } from '../ui/colors.js';
import { HEAVY, line } from '../ui/joui.jsx';

  function Heading({ children }) {
    return jsx(Text, { style: line(HEAVY, 38, colors.fg), children });
  }

export { Heading };
