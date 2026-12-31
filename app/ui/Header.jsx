// ../pub-game-store/native/ui/Header.jsx
// reconstructed from the esbuild bundle in eboot.bin
// MODIFIED (1.0.2): what every page stands in: the bar (Bar.jsx) over it, L1 and R1 between the tabs, Circle back, the
// phone companion's shortcuts, the download toast and the quick preview. The floating island drawn here went.

import { jsx, jsxs } from 'react/jsx-runtime';
import { useEffect, useRef } from 'react';
import { FocusScope } from '@ps5-react/core';
import { useRemoteShortcuts } from '../companion/remote.js';
import { HOMEBREW_ONLY } from '../edition.js';
import { useIsImmersive, useNavActions, useNavState } from '../state/nav.jsx';
import { Bar } from './Bar.jsx';
import { DownloadToast } from './DownloadToast.jsx';
import { QuickPreview } from './QuickPreview.jsx';
import { endSearch } from '../search/index.jsx';
import { useStoreActions } from '../state/store.jsx';
import { useSections } from './useSections.js';

  function Header({ children }) {
    const { tab, on, open, step, keyOf } = useSections();
    const nav = useNavActions();
    const { stack, top } = useNavState();
    const { setFilters } = useStoreActions();
    const searching = stack.some((screen) => screen.name === "search");
    useEffect(() => {
      if (!searching) endSearch(setFilters);
    }, [searching]);
    const immersive = useIsImmersive();
    const down = top.name === "browse" ? "page" : "screen";
    const toastAction = useRef(null);
    const onAction = (action) => {
      if (action === "r2" && toastAction.current) {
        toastAction.current();
        return true;
      }
      if (action !== "l1" && action !== "r1") return false;
      step(action === "r1");
      return true;
    };
    const onBack = () => {
      if (!nav.pop()) nav.focusLater("nav:current");
      return true;
    };
    useRemoteShortcuts((action) => {
      if (action === "settings") on.settings();
      else if (action === "home") on[HOMEBREW_ONLY ? "homebrew" : "discover"]();
      else if (action === "downloads") on.downloads();
      else if (action === "search") on.search();
      else if (action === "homebrew") on.homebrew();
    });
    const leave = () => {
      nav.focusLater(down);
      return true;
    };
    return jsxs(FocusScope, { onAction, onBack, children: [
      children,
      jsx(DownloadToast, { actionRef: toastAction }),
      jsx(QuickPreview, {}),
      jsx(Bar, { tab, open, keyOf, down, hidden: immersive, onBack: leave })
    ] });
  }

export { Header };
