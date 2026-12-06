// The path finder (/path/): the shortest sequence of recorded moves between two positions.

import { type GrappleMapDb, type PositionId, type Step, shortestPath } from "@grapplemap/data";

export type PathResult =
  | { kind: "incomplete" }
  | { kind: "same" }
  | { kind: "found"; steps: Step[] }
  /** No moves lead from `from` to `to`; `reverse` is a path the other way, if there is one. */
  | { kind: "none"; reverse: Step[] | null };

/** What the path finder shows for a From / To pair (either may be missing or unknown). */
export function findPath(db: GrappleMapDb, from: PositionId | null, to: PositionId | null): PathResult {
  if (!from || !to || !db.position(from) || !db.position(to)) return { kind: "incomplete" };
  if (from === to) return { kind: "same" };
  const steps = shortestPath(db, from, to);
  if (steps) return { kind: "found", steps };
  return { kind: "none", reverse: shortestPath(db, to, from) };
}
