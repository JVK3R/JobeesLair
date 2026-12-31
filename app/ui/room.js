// Jobee'sLair 1.0.2: what the room (ui/Room.jsx) is lit by: the art of the game or app in focus. Cards and pages say so
// where they light the controller (ui/lightBar.js lightGame), and it stays lit by the last one when focus leaves it.

var SETTLE_MS = 90; // a held direction passes a tile every 60 ms or so: only the one it stops on lights the room
var lit = null, waiting = null;
var listeners = new Set();
function lightRoom(uri) {
  clearTimeout(waiting);
  if (!uri || uri === lit) return;
  waiting = setTimeout(() => {
    lit = uri;
    for (const listener of listeners) listener(uri);
  }, SETTLE_MS);
}
var roomArt = () => lit;
function onRoom(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export { lightRoom, onRoom, roomArt };
