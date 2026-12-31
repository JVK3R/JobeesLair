// ../pub-game-store/native/ui/useSections.js
// reconstructed from the esbuild bundle in eboot.bin
// MODIFIED (1.0.2): the PS4 app's tabs (sections.js). What were sections of the catalog open their shelf of Browse.

import { useRef, useState } from 'react';
import { NO_FILTERS } from '../state/catalog.js';
import { useNavActions, useNavState } from '../state/nav.jsx';
import { useStoreActions } from '../state/store.jsx';
import { openShelf } from '../browse/shelf-state.js';
import { stepFrom, tabOf } from './sections.js';

  var SHELF = "shelf:row";
  // Browse, on every game that passes `filters` in the order of `sort` (the search page, the phone).
  function useShowLibrary() {
    const store = useStoreActions();
    const nav = useNavActions();
    const [show] = useState(() => (filters, sort) => {
      store.setFilters(filters);
      store.setQuery("");
      store.setSort(sort);
      openShelf("all", 0);
      nav.home(SHELF);
    });
    return show;
  }
  function useSections() {
    const nav = useNavActions();
    const store = useStoreActions();
    const { top } = useNavState();
    const show = useShowLibrary();
    const topName = useRef(top.name);
    topName.current = top.name;
    const [on] = useState(() => {
      const shelf = (id) => () => {
        openShelf(id, 0);
        nav.home(SHELF);
      };
      const page = (name) => () => topName.current !== name && nav.push({ name }, `nav:${name}`);
      return {
        show,
        browse: () => nav.home(SHELF),
        search: () => topName.current !== "search" && nav.push(tabOf(topName.current) === "homebrew" ? { name: "search", side: "homebrew" } : { name: "search" }, "nav:search"),
        discover: shelf("featured"),
        catalog: () => show(NO_FILTERS, "title"),
        top: shelf("top"),
        new: shelf("newest"),
        favorites: shelf("favorites"),
        downloads: page("downloads"),
        storage: page("storage"),
        files: page("files"),
        homebrew: () => topName.current === "homebrew-app" ? nav.pop() : topName.current !== "homebrew" && nav.push({ name: "homebrew" }, "nav:homebrew"),
        settings: page("settings")
      };
    });
    const tab = tabOf(top.name);
    const open = (name) => {
      if (topName.current === name) return;
      store.setQuery("");
      if (name !== "browse" && name !== "search") nav.home();
      on[name]();
    };
    const step = (forward) => {
      const next = stepFrom(tab, forward);
      if (next) open(next);
    };
    return { tab, on, open, step, keyOf: (name) => name === tab ? "nav:current" : `nav:${name}` };
  }

export { useSections, useShowLibrary };
