// Tag queries and search, with the legacy search page's semantics (src/search.js,
// src/metadata.hpp) — plus display-name helpers.

import { getNode } from "./load.ts";
import type { GrappleMapDb, GrappleMapNode, GrappleMapTransition } from "./types.ts";

/** One tag condition: the item must (include = true) or must not (false) have the tag. */
export interface TagCondition {
  tag: string;
  include: boolean;
}

export interface SearchQuery {
  tags?: readonly TagCondition[];
  /**
   * Substrings (matched case-insensitively); each must occur in some description line or tag.
   * Use `parseSubstrings` to split user input on spaces like the legacy search box.
   */
  substrings?: readonly string[];
}

export function nodeHasTag(node: Readonly<GrappleMapNode>, tag: string): boolean {
  return node.tags.includes(tag);
}

/**
 * The search rule for transitions (`is_tagged` / `trans_kinda_has_tag`): a transition has tag T
 * if its own tags include T, or if both its endpoint nodes have T.
 */
export function transitionHasTag(db: GrappleMapDb, t: Readonly<GrappleMapTransition>, tag: string): boolean {
  return t.tags.includes(tag) || (nodeHasTag(getNode(db, t.from.node), tag) && nodeHasTag(getNode(db, t.to.node), tag));
}

/** Tags a transition has under the search rule (own tags ∪ tags shared by both endpoints), sorted. */
export function effectiveTransitionTags(db: GrappleMapDb, t: Readonly<GrappleMapTransition>): string[] {
  const from = getNode(db, t.from.node);
  const to = getNode(db, t.to.node);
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

function matchesSubstrings(item: { description: readonly string[]; tags: readonly string[] }, q: SearchQuery): boolean {
  return (q.substrings ?? []).every((s) => anyHasSubstring(item.description, s) || anyHasSubstring(item.tags, s));
}

export function nodeMatches(node: Readonly<GrappleMapNode>, q: SearchQuery): boolean {
  for (const c of q.tags ?? []) if (nodeHasTag(node, c.tag) !== c.include) return false;
  return matchesSubstrings(node, q);
}

export function transitionMatches(db: GrappleMapDb, t: Readonly<GrappleMapTransition>, q: SearchQuery): boolean {
  for (const c of q.tags ?? []) if (transitionHasTag(db, t, c.tag) !== c.include) return false;
  return matchesSubstrings(t, q);
}

/** Ids of nodes matching the query (all 725 nodes, named and unnamed, like the legacy page). */
export function searchNodes(db: GrappleMapDb, q: SearchQuery): number[] {
  return db.nodes.filter((n) => nodeMatches(n, q)).map((n) => n.id);
}

export function searchTransitions(db: GrappleMapDb, q: SearchQuery): number[] {
  return db.transitions.filter((t) => transitionMatches(db, t, q)).map((t) => t.id);
}

export interface TagRefinement {
  tag: string;
  nodesIn: number;
  nodesOut: number;
  transitionsIn: number;
  transitionsOut: number;
}

/**
 * For each tag that would narrow the current results (some but not all matching nodes, or some
 * but not all matching transitions, have it), how many results have it and how many don't
 * (search.js `tag_refines` / `refinements`). Tags already in the query are excluded. Order: `db.tags`.
 */
export function tagRefinements(
  db: GrappleMapDb,
  q: SearchQuery,
  results: { nodes: readonly number[]; transitions: readonly number[] } = {
    nodes: searchNodes(db, q),
    transitions: searchTransitions(db, q),
  },
): TagRefinement[] {
  const used = new Set((q.tags ?? []).map((c) => c.tag));
  const out: TagRefinement[] = [];
  for (const tag of db.tags) {
    if (used.has(tag)) continue;
    let nodesIn = 0;
    let transitionsIn = 0;
    for (const n of results.nodes) if (nodeHasTag(getNode(db, n), tag)) nodesIn++;
    for (const t of results.transitions) {
      const tr = db.transitions[t];
      if (tr && transitionHasTag(db, tr, tag)) transitionsIn++;
    }
    const nodesOut = results.nodes.length - nodesIn;
    const transitionsOut = results.transitions.length - transitionsIn;
    if ((nodesIn !== 0 && nodesOut !== 0) || (transitionsIn !== 0 && transitionsOut !== 0))
      out.push({ tag, nodesIn, nodesOut, transitionsIn, transitionsOut });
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

/** Split a name on its literal `\n` markers into display lines. */
export function nameLines(name: string): string[] {
  return name.split("\\n");
}

/**
 * Display name for a node or transition: `\n` markers replaced by `separator` (default a space,
 * as the legacy pages do). Unnamed nodes get `p<id>` (the composer's fallback).
 */
export function displayName(item: Readonly<GrappleMapNode> | Readonly<GrappleMapTransition>, separator = " "): string {
  if (item.name === null) return `p${item.id}`;
  return nameLines(item.name).join(separator);
}

/** Description lines other than the name and the parsed `tags:` / `properties:` lines. */
export function descriptionNotes(item: Readonly<GrappleMapNode> | Readonly<GrappleMapTransition>): string[] {
  return item.description.slice(1).filter((l) => !l.startsWith("tags:") && !l.startsWith("properties:"));
}

/** `ref:` lines (cited instructional material), without the prefix. */
export function references(item: Readonly<GrappleMapNode> | Readonly<GrappleMapTransition>): string[] {
  return item.description.filter((l) => l.startsWith("ref:")).map((l) => l.slice(4).trim());
}
