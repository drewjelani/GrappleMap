// Drill playback state: which step of a sequence is playing, and each step's time range, from
// the shared playback clock (see `stepKeyframeStarts`). Pure functions (test/drill.test.ts).

import { keyframeTime, playbackProgress } from "@grapplemap/data";

/** Index of the step playing at `timeMs` (ms at speed 1; at a join, the next step); 0 for an empty sequence. */
export function currentStep(starts: readonly number[], count: number, timeMs: number): number {
  const at = playbackProgress(count, timeMs);
  let i = 0;
  for (let k = 0; k < starts.length; k++) if ((starts[k] as number) <= at + 1e-6) i = k;
  return i;
}

/** The playback time range [start, end] of step `i` (ms at speed 1). */
export function stepTimeRange(starts: readonly number[], count: number, i: number): [start: number, end: number] {
  const a = starts[i] ?? 0;
  const b = starts[i + 1] ?? Math.max(count - 1, 0);
  return [keyframeTime(a), keyframeTime(b)];
}
