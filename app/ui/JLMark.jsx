// TEa.G3's compact mark: a geometric T and 3 in the project's technical green/cyan palette.
// Kept in the existing component module so all screens and transitions use the same identity.

import { jsx, jsxs } from 'react/jsx-runtime';
import { Path, Svg } from '@ps5-react/core';

  var T_GREEN = "#76FF03", THREE_CYAN = "#00D2FF";
  var T_PATH = "M4 4H47V18H33V60H18V18H4Z";
  var THREE_PATH = "M53 4H92V18H68V25H85V39H68V46H92V60H53V46H76V39H60V25H76V18H53Z";
  var RATIO = 96 / 64;
  function JLMark({ height }) {
    return jsx(Svg, { width: Math.round(height * RATIO), height, viewBox: "0 0 96 64", children: jsxs(Svg, { children: [
      jsx(Path, { d: T_PATH, fill: T_GREEN }, "t"),
      jsx(Path, { d: THREE_PATH, fill: THREE_CYAN }, "3")
    ] }) });
  }
  function JLHalf({ height, which }) {
    return jsx(Svg, { width: Math.round(height * RATIO), height, viewBox: "0 0 96 64", children: jsx(Path, { d: which === "j" ? T_PATH : THREE_PATH, fill: which === "j" ? T_GREEN : THREE_CYAN }) });
  }

  // Legacy export names remain for existing animation callers; the shapes now represent TEa.G3.
  var J_PATH = T_PATH, L_PATH = THREE_PATH, J_RED = T_GREEN, L_RED = THREE_CYAN;

export { JLHalf, JLMark, J_PATH, J_RED, L_PATH, L_RED, RATIO };
