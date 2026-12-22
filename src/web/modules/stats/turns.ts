/**
 * FR-STATS-006: the group page's animations start one after another, not all at once: side by side
 * they would share the phone's drawing time and stutter. What comes into view together is sorted,
 * the shortest first; each then has the stage for itself for `ms`.
 */
interface Turn {
  readonly ms: number;
  readonly play: () => void;
}

/** Widgets of one screenful arrive within this time (ms). */
export const GATHER = 60;

const waiting: Turn[] = [];
let busy = false;

function next(): void {
  waiting.sort((a, b) => a.ms - b.ms);
  const turn = waiting.shift();
  busy = turn !== undefined;
  if (!turn) return;
  turn.play();
  setTimeout(next, turn.ms);
}

/** Plays when its turn comes; the answer gives the turn back, e.g. when scrolled away meanwhile. */
export function takeTurn(ms: number, play: () => void): () => void {
  const turn = { ms, play };
  waiting.push(turn);
  if (!busy) {
    busy = true;
    setTimeout(next, GATHER);
  }
  return () => {
    const at = waiting.indexOf(turn);
    if (at >= 0) waiting.splice(at, 1);
  };
}
