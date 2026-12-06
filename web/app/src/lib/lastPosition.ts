// The last position the user looked at (position page, explorer focus), so the explorer can
// start there instead of at a random position. localStorage; failures (private mode, quota)
// are ignored.

import { isPositionId, type PositionId } from "@grapplemap/data";

const KEY = "grapplemap:last-position";

export function rememberPosition(id: PositionId): void {
  try {
    localStorage.setItem(KEY, id);
  } catch {
    // storage unavailable: nothing to remember
  }
}

export function lastPosition(): PositionId | null {
  try {
    const id = localStorage.getItem(KEY);
    return id !== null && isPositionId(id) ? id : null;
  } catch {
    return null;
  }
}
