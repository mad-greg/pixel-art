/**
 * Keeps panning and zooming smooth on devices that cannot fill the finest picture in time.
 *
 * While the view moves it watches how long the pictures take. If they stay slow, the next rest is used to paint a little
 * less finely. That is a trial: if it does not make moving quicker (some phones show 30 pictures a second to save power,
 * whatever is painted), the finest picture comes back for good. Nothing ever changes while a finger is on the map.
 */

const LEVELS = [1, 0.8, 0.65];       // of the pixels of the screen, per side
const ENOUGH = 70;                   // so many moving pictures make a judgement
const SLOW = 24;                     // milliseconds from one picture to the next, in the middle of those
const GAIN = 0.88;                   // a coarser picture has to bring it down to this share
const REST = 450;                    // milliseconds without movement before anything changes

/** `apply(share)` sets how finely is painted, 1 being as finely as the screen allows. */
export function createPace(apply) {
  const times = [];
  let level = 0;
  let before = 0;                    // how long pictures took on the finer level, while the coarser one is on trial
  let settled = false;               // no more changes
  let want = -1;
  let still = 0;

  function judge() {
    const middle = times.slice().sort((a, b) => a - b)[times.length >> 1];
    times.length = 0;
    if (before) {
      const helped = middle < before * GAIN;
      before = 0;
      if (!helped) { want = level - 1; settled = true; return; }
    }
    if (middle > SLOW && level + 1 < LEVELS.length) { want = level + 1; before = middle; } else if (level + 1 >= LEVELS.length) settled = true;
  }

  /** Called with every picture: how long since the last one, and whether the view is moving or held. */
  function note(ms, moving) {
    if (moving) {
      still = 0;
      if (!settled && want < 0 && ms > 0 && ms < 250) { times.push(ms); if (times.length >= ENOUGH) judge(); }
      return;
    }
    still += ms;
    if (want < 0 || still < REST) return;
    level = want;
    want = -1;
    apply(LEVELS[level]);
  }

  return { note, share: () => LEVELS[level], getState: () => ({ share: LEVELS[level], settled, trial: before > 0 }) };
}
