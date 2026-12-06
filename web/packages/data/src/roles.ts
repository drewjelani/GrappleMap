// Who is who: the database's top/bottom convention and who performs a move.
//
// Convention (checked against the data, see doc/json-format.md "Players"): in every stored
// position, player 0 (red) is the top player and player 1 (blue) the bottom player; the role
// tags (`top_kneeling`, `bottom_supine`, …) describe them that way, and upstream's graph export
// colours `top` moves red and `bottom` moves blue. A transition whose endpoints differ in
// `swap_players` (sweeps, reversals) swaps the roles: the player who starts on top ends at the
// bottom of the destination position. `playbackFrames` keeps the colours of the start position,
// so in such an animation red starts on top and ends underneath.

import { getTransition } from "./load.ts";
import type { GrappleMapDb, Step } from "./types.ts";

export type Role = "top" | "bottom";

/** The other role. */
export function otherRole(r: Role): Role {
  return r === "top" ? "bottom" : "top";
}

/** Whether the players' roles (top/bottom) are exchanged between the start and the end of a step. */
export function stepSwapsRoles(db: GrappleMapDb, s: Step): boolean {
  const t = getTransition(db, s.transition);
  return t.from.reorientation.swap_players !== t.to.reorientation.swap_players;
}

/**
 * Who performs a step, as a role in the step's start position: the transition's `top` / `bottom`
 * property (relative to its `from` position), flipped for a reverse step of a role-swapping
 * transition (whose start is the `to` position, where that player has the other role). Null for
 * moves without either property (mostly unnamed intermediate steps and mutual scrambles).
 */
export function stepPerformer(db: GrappleMapDb, s: Step): Role | null {
  const t = getTransition(db, s.transition);
  const r: Role | null = t.top ? "top" : t.bottom ? "bottom" : null;
  if (r === null) return null;
  return s.reverse && stepSwapsRoles(db, s) ? otherRole(r) : r;
}

export interface StepsByPerformer {
  top: Step[];
  bottom: Step[];
  /** Steps with no performer (`stepPerformer` null). */
  other: Step[];
}

/** Split steps (e.g. a position's `outgoing`) by who performs them, keeping their order. */
export function groupStepsByPerformer(db: GrappleMapDb, steps: readonly Step[]): StepsByPerformer {
  const g: StepsByPerformer = { top: [], bottom: [], other: [] };
  for (const s of steps) g[stepPerformer(db, s) ?? "other"].push(s);
  return g;
}

/**
 * The role of the red player (player 0 of the first step's start position) after each step of a
 * sequence: index 0 is the start ("top"), index i the role after step i. Used for legends.
 */
export function redRoles(db: GrappleMapDb, steps: readonly Step[]): Role[] {
  const roles: Role[] = ["top"];
  let r: Role = "top";
  for (const s of steps) {
    if (stepSwapsRoles(db, s)) r = otherRole(r);
    roles.push(r);
  }
  return roles;
}

/**
 * The role someone has after a sequence of steps, given their role at its start: it changes with
 * every step that swaps the roles (a bottom player who sweeps ends on top).
 */
export function roleAfter(db: GrappleMapDb, steps: readonly Step[], start: Role): Role {
  let r = start;
  for (const s of steps) if (stepSwapsRoles(db, s)) r = otherRole(r);
  return r;
}

export interface PerformerGroupSlot {
  /** Whose moves: a role, or null for moves with no performer. */
  role: Role | null;
  /** Shown collapsed: the opponent's moves when the user plays a side. */
  collapsed: boolean;
}

/**
 * The order of the performer groups in a move list: Top's, Bottom's, then the rest; for someone
 * playing a side ("I'm playing Top/Bottom"), their own moves first and the opponent's last and
 * collapsed (moves without a performer stay open: they may be anyone's).
 */
export function performerGroupOrder(me: Role | null): PerformerGroupSlot[] {
  if (me === null)
    return [
      { role: "top", collapsed: false },
      { role: "bottom", collapsed: false },
      { role: null, collapsed: false },
    ];
  return [
    { role: me, collapsed: false },
    { role: null, collapsed: false },
    { role: otherRole(me), collapsed: true },
  ];
}
