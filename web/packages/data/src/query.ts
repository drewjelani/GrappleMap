// Tag queries and search, with the legacy search page's semantics (src/search.js,
// src/metadata.hpp) — plus display-name helpers.

import { getPosition, getTransition } from "./load.ts";
import type { GrappleMapDb, Position, PositionId, Transition, TransitionId } from "./types.ts";

/** One tag condition: the item must (include = true) or must not (false) have the tag. */
export interface TagCondition {
  tag: string;
  include: boolean;
}

export interface SearchQuery {
  tags?: readonly TagCondition[];
  /**
   * Substrings (matched case-insensitively); each must occur in the name, a tag, a property, a
   * reference or a note (`searchText`).
   * Use `parseSubstrings` to split user input on spaces like the legacy search box.
   */
  substrings?: readonly string[];
}

export function positionHasTag(position: Readonly<Position>, tag: string): boolean {
  return position.tags.includes(tag);
}

/**
 * The search rule for transitions (`is_tagged` / `trans_kinda_has_tag`): a transition has tag T
 * if its own tags include T, or if both its endpoint nodes have T.
 */
export function transitionHasTag(db: GrappleMapDb, t: Readonly<Transition>, tag: string): boolean {
  return (
    t.tags.includes(tag) ||
    (positionHasTag(getPosition(db, t.from.position), tag) && positionHasTag(getPosition(db, t.to.position), tag))
  );
}

/** Tags a transition has under the search rule (own tags ∪ tags shared by both endpoints), sorted. */
export function effectiveTransitionTags(db: GrappleMapDb, t: Readonly<Transition>): string[] {
  const from = getPosition(db, t.from.position);
  const to = getPosition(db, t.to.position);
  const r = new Set(t.tags);
  for (const tag of from.tags) if (to.tags.includes(tag)) r.add(tag);
  return [...r].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

/** Split search-box input into lowercase substrings (empty tokens dropped). */
export function parseSubstrings(input: string): string[] {
  return input
    .split(" ")
    .map((s) => s.toLowerCase())
    .filter((s) => s !== "");
}

function anyHasSubstring(lines: readonly string[], s: string): boolean {
  const needle = s.toLowerCase();
  return lines.some((l) => l.toLowerCase().includes(needle));
}

/**
 * The text substring search looks at: the name (display text), tags, properties, references and notes
 * (what the legacy page searched in the raw description lines, minus the line prefixes).
 */
export function searchText(item: Readonly<Position> | Readonly<Transition>): string[] {
  return [
    ...(item.name === null ? [] : [item.name]),
    ...item.tags,
    ...item.properties,
    ...item.references.map((r) => r.text),
    ...item.notes,
  ];
}

function matchesSubstrings(item: Readonly<Position> | Readonly<Transition>, q: SearchQuery): boolean {
  const subs = q.substrings ?? [];
  if (subs.length === 0) return true;
  const text = searchText(item);
  return subs.every((s) => anyHasSubstring(text, s));
}

export function positionMatches(position: Readonly<Position>, q: SearchQuery): boolean {
  for (const c of q.tags ?? []) if (positionHasTag(position, c.tag) !== c.include) return false;
  return matchesSubstrings(position, q);
}

export function transitionMatches(db: GrappleMapDb, t: Readonly<Transition>, q: SearchQuery): boolean {
  for (const c of q.tags ?? []) if (transitionHasTag(db, t, c.tag) !== c.include) return false;
  return matchesSubstrings(t, q);
}

/** Ids of positions matching the query (all 725, named and unnamed, like the legacy page), in export order. */
export function searchPositions(db: GrappleMapDb, q: SearchQuery): PositionId[] {
  return db.positions.filter((n) => positionMatches(n, q)).map((n) => n.id);
}

export function searchTransitions(db: GrappleMapDb, q: SearchQuery): TransitionId[] {
  return db.transitions.filter((t) => transitionMatches(db, t, q)).map((t) => t.id);
}

export interface TagRefinement {
  tag: string;
  positionsIn: number;
  positionsOut: number;
  transitionsIn: number;
  transitionsOut: number;
}

/**
 * For each tag that would narrow the current results (some but not all matching positions, or some
 * but not all matching transitions, have it), how many results have it and how many don't
 * (search.js `tag_refines` / `refinements`). Tags already in the query are excluded. Order: `db.tags`.
 */
export function tagRefinements(
  db: GrappleMapDb,
  q: SearchQuery,
  results: { positions: readonly PositionId[]; transitions: readonly TransitionId[] } = {
    positions: searchPositions(db, q),
    transitions: searchTransitions(db, q),
  },
): TagRefinement[] {
  const used = new Set((q.tags ?? []).map((c) => c.tag));
  const positions = results.positions.map((id) => getPosition(db, id));
  const transitions = results.transitions.map((id) => getTransition(db, id));
  const out: TagRefinement[] = [];
  for (const tag of db.tags) {
    if (used.has(tag)) continue;
    let positionsIn = 0;
    let transitionsIn = 0;
    for (const p of positions) if (positionHasTag(p, tag)) positionsIn++;
    for (const t of transitions) if (transitionHasTag(db, t, tag)) transitionsIn++;
    const positionsOut = positions.length - positionsIn;
    const transitionsOut = transitions.length - transitionsIn;
    if ((positionsIn !== 0 && positionsOut !== 0) || (transitionsIn !== 0 && transitionsOut !== 0))
      out.push({ tag, positionsIn, positionsOut, transitionsIn, transitionsOut });
  }
  return out;
}

/** Parse the legacy search URL query: "a,-b" = include a, exclude b. */
export function parseTagQuery(s: string): TagCondition[] {
  return s
    .split(",")
    .filter((x) => x !== "" && x !== "-")
    .map((x) => (x.startsWith("-") ? { tag: x.slice(1), include: false } : { tag: x, include: true }));
}

export function formatTagQuery(tags: readonly TagCondition[]): string {
  return tags.map((c) => (c.include ? c.tag : `-${c.tag}`)).join(",");
}

/**
 * Display name for a position or transition: its name lines joined with `separator` (default a
 * space). Unnamed positions are shown by their id.
 */
export function displayName(item: Readonly<Position> | Readonly<Transition>, separator = " "): string {
  if (item.name === null) return item.id;
  return item.name_lines.join(separator);
}
