// What the UI calls things: humanised tags, names for unnamed positions and "..." moves, move
// captions ("name · from → to"), the legend text and the explorer's starting points. Pure
// functions (tested in test/names.test.ts). Ids never show up in the UI.

import {
  displayName,
  type GrappleMapDb,
  getPosition,
  getTransition,
  type PositionId,
  type Role,
  type Step,
  stepFrom,
  stepTo,
  type Transition,
} from "@grapplemap/data";

/** "bottom_turned_in" → "bottom turned in", "50_50" → "50/50". */
export function humanizeTag(tag: string): string {
  if (tag === "50_50") return "50/50";
  return tag.replace(/_/g, " ");
}

/** The database marks unnamed intermediate steps of a longer move with "...". */
export function isUnnamedMove(t: Readonly<Transition>): boolean {
  return /^[.…\s]*$/.test(t.name);
}

/** A transition's name for the UI ("continue" for the unnamed "..." steps). */
export function moveName(db: GrappleMapDb, s: Step): string {
  const t = getTransition(db, s.transition);
  return isUnnamedMove(t) ? "continue" : displayName(t);
}

/**
 * A position's name for the UI. Unnamed positions (endpoints of a transition, no tags) are named
 * after the move that leads there: `after “countered” (from side control)`, or `… (continued)`
 * when they are reached through an unnamed "..." step.
 */
export function positionName(db: GrappleMapDb, id: PositionId, depth = 0): string {
  const p = getPosition(db, id);
  if (p.name !== null) return displayName(p);
  if (depth < 3) {
    for (const s of p.incoming) {
      const t = getTransition(db, s.transition);
      if (isUnnamedMove(t)) continue;
      const from = getPosition(db, stepFrom(db, s).position);
      return from.name !== null ? `after “${displayName(t)}” (from ${displayName(from)})` : `after “${displayName(t)}”`;
    }
    const via = p.incoming.find((s) => stepFrom(db, s).position !== id);
    if (via) return `${positionName(db, stepFrom(db, via).position, depth + 1)} (continued)`;
    const next = p.outgoing.find((s) => !isUnnamedMove(getTransition(db, s.transition)));
    if (next) return `before “${moveName(db, next)}”`;
  }
  return "unnamed position";
}

export interface MoveCaption {
  name: string;
  from: string;
  to: string;
}

/** The parts of a move card's caption: "name · from → to". */
export function moveCaption(db: GrappleMapDb, s: Step): MoveCaption {
  return {
    name: moveName(db, s),
    from: positionName(db, stepFrom(db, s).position),
    to: positionName(db, stepTo(db, s).position),
  };
}

/** One line: "finish · full guard kimura threat → full guard kimura". */
export function moveCaptionText(db: GrappleMapDb, s: Step): string {
  const c = moveCaption(db, s);
  return `${c.name} · ${c.from} → ${c.to}`;
}

/** "Top" / "Bottom". */
export function roleLabel(r: Role): string {
  return r === "top" ? "Top" : "Bottom";
}

/**
 * The legend for a player showing a position or a sequence, from the red player's role at each
 * point (`redRoles`): red = top and blue = bottom unless the roles swap on the way.
 */
export function legendText(roles: readonly Role[]): { red: string; blue: string; note: string | null } {
  const start = roles[0] ?? "top";
  const end = roles[roles.length - 1] ?? start;
  const other = (r: Role) => (r === "top" ? "bottom" : "top");
  if (roles.every((r) => r === start)) return { red: start, blue: other(start), note: null };
  if (end !== start) return { red: `${start} → ${end}`, blue: `${other(start)} → ${other(end)}`, note: "roles swap" };
  return { red: `${start} at the start`, blue: `${other(start)} at the start`, note: "roles swap and swap back" };
}

/** Starting points for the explorer when there's no last position: a common tag and its label. */
export const STARTING_TAGS: readonly (readonly [tag: string, label: string])[] = [
  ["standing", "Standing"],
  ["closed_guard", "Closed guard"],
  ["half_guard", "Half guard"],
  ["butterfly", "Butterfly"],
  ["side_control", "Side control"],
  ["mount", "Mount"],
  ["back", "Back"],
  ["turtle", "Turtle"],
];

/** For each starting tag, the named position with that tag that has the most moves out of it. */
export function startingPoints(db: GrappleMapDb): { label: string; position: PositionId }[] {
  return STARTING_TAGS.flatMap(([tag, label]) => {
    let best: { id: PositionId; n: number } | null = null;
    for (const p of db.positions)
      if (p.name !== null && p.tags.includes(tag) && (!best || p.outgoing.length > best.n))
        best = { id: p.id, n: p.outgoing.length };
    return best ? [{ label, position: best.id }] : [];
  });
}
