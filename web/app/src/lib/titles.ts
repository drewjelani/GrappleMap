// Hover texts (title attributes) of position and transition cards.

import { displayName, type Position, type Transition } from "@grapplemap/data";

function lines(item: Position | Transition): string[] {
  return [displayName(item), ...item.notes, ...item.references.map((r) => `ref: ${r.text}`)];
}

export function positionTitle(p: Position): string {
  return [...lines(p), `(${p.id})`].join("\n");
}

export function transitionTitle(t: Transition, reverse = false): string {
  return [...lines(t), `(${t.id}${reverse ? ", reversed" : ""})`].join("\n");
}
