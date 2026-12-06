// Hover texts (title attributes) of position and move cards. No ids: those are for URLs only.

import type { GrappleMapDb, Position, Step, Transition } from "@grapplemap/data";
import { moveCaptionText, positionName } from "./names.ts";

function details(item: Position | Transition): string[] {
  return [...item.notes, ...item.references.map((r) => `ref: ${r.text}`)];
}

export function positionTitle(db: GrappleMapDb, p: Position): string {
  return [positionName(db, p.id), ...details(p)].join("\n");
}

export function transitionTitle(db: GrappleMapDb, s: Step): string {
  const t = db.transition(s.transition);
  return [moveCaptionText(db, s), ...(t ? details(t) : [])].join("\n");
}
