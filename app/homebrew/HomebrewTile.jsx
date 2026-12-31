// Jobee'sLair 1.0.2: how a shelf (browse/Shelf.jsx) draws an app: its picture, and in the corner where it stands on this
// console: an update out, installed, installing, or failed.

import { jsx } from 'react/jsx-runtime';
import { ROUND, TILE, badge } from '../browse/Shelf.jsx';
import { useHomebrewStatus } from '../state/homebrew-store.js';
import { HomebrewArt } from './HomebrewArt.jsx';

function Mark({ id }) {
  const status = useHomebrewStatus(id);
  if (status.task) return badge("accent", "download");
  if (status.failed) return badge("bad", "alert");
  if (status.update) return badge("accent", "restart");
  return status.installed ? badge("good", "check") : null;
}
var APP = {
  art: (app, style) => jsx(HomebrewArt, { app, size: TILE, round: ROUND, style }),
  mark: (app) => jsx(Mark, { id: app.id })
};

export { APP };
