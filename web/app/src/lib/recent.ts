// "Recent" on the search page: the last positions and moves the user opened, newest first, in
// localStorage (small and capped; failures such as private mode are ignored).

import { isPositionId, isTransitionId, type PositionId, type TransitionId } from "@grapplemap/data";

export type RecentItem = { kind: "position"; id: PositionId } | { kind: "move"; id: TransitionId; reverse: boolean };

const KEY = "grapplemap:recent";
export const RECENT_MAX = 8;

const same = (a: RecentItem, b: RecentItem) =>
  a.kind === b.kind && a.id === b.id && (a.kind === "position" || a.reverse === (b as typeof a).reverse);

/** `item` first, without an earlier copy of it, at most `max` items. */
export function addRecent(list: readonly RecentItem[], item: RecentItem, max = RECENT_MAX): RecentItem[] {
  return [item, ...list.filter((x) => !same(x, item))].slice(0, max);
}

/** Parse stored JSON, dropping anything that isn't a valid item. */
export function parseRecent(json: string | null): RecentItem[] {
  let raw: unknown;
  try {
    raw = JSON.parse(json ?? "[]");
  } catch {
    return [];
  }
  if (!Array.isArray(raw)) return [];
  return raw
    .flatMap((x: unknown): RecentItem[] => {
      if (typeof x !== "object" || x === null) return [];
      const o = x as { kind?: unknown; id?: unknown; reverse?: unknown };
      if (o.kind === "position" && typeof o.id === "string" && isPositionId(o.id))
        return [{ kind: "position", id: o.id }];
      if (o.kind === "move" && typeof o.id === "string" && isTransitionId(o.id))
        return [{ kind: "move", id: o.id, reverse: o.reverse === true }];
      return [];
    })
    .slice(0, RECENT_MAX);
}

export function recentItems(): RecentItem[] {
  try {
    return parseRecent(localStorage.getItem(KEY));
  } catch {
    return [];
  }
}

export function rememberRecent(item: RecentItem): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(addRecent(recentItems(), item)));
  } catch {
    // storage unavailable: nothing to remember
  }
}

export function clearRecent(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // nothing stored
  }
}
