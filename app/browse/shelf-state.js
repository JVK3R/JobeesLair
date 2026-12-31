// Jobee'sLair 1.0.2: which shelf Browse shows and where the player is on each, kept while other pages are up. Outside
// React, so the bar and the phone can turn Browse to a shelf without re-rendering anything else.

var state = { shelf: null, at: {} };
var listeners = new Set();
var set = (next) => {
  state = next;
  for (const listener of listeners) listener(state);
};
var shelfState = () => state;
// To the shelf called `id`, at `index` when given, else where the player left it.
function openShelf(id, index) {
  set({ shelf: id, at: index == null ? state.at : { ...state.at, [id]: { index } } });
}
function moveOnShelf(id, index, game) {
  set({ shelf: id, at: { ...state.at, [id]: { index, game } } });
}
// The place in `list` of the game the player left the shelf `id` on: Recently viewed puts a game first as it is opened,
// and favorites and filters move them too. The same place when that game is gone from it.
function placeOn(id, list) {
  const last = state.at[id];
  if (!last) return 0;
  const index = Math.min(last.index, Math.max(0, list.length - 1));
  if (!last.game || list[index]?.id === last.game) return index;
  const found = list.findIndex((game) => game.id === last.game);
  return found < 0 ? index : found;
}
function onShelf(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export { moveOnShelf, onShelf, openShelf, placeOn, shelfState };
