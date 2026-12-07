// Ranked text search over positions and moves (the app's search box and position pickers).
//
// The query is split into words; stopwords ("from", "the", "to", …) are dropped. Every remaining
// word must match the item somewhere (AND): in its name, its tags (for moves, the effective tags:
// own tags plus those both endpoints share), or, as a last resort, its other text (properties,
// references, notes). Results are ranked by how well each word matched, best first:
//
//   name word equal to the query word  >  name word starting with it  >  inside the name
//   >  a tag (word) or a detail label  >  a near miss of a name/tag word (typo tolerance)
//   >  only the other text
//
// plus a bonus when the whole query appears in the name, and shorter names first on ties.
// Typo tolerance: words of 5+ letters may be 1 edit away from a name or tag word (8+ letters: 2
// edits; an edit is an insertion, deletion, substitution or swap of two neighbouring letters),
// so "triangel" finds "triangle". `suggestCorrection` turns those near misses into a "Did you
// mean" query.
//
// Detail labels (details.json, `RankedQuery.details`) count like tags: their plain-language text,
// vocabulary terms and notes ("gable grip", "hooks in", "head on the mat side").

import type { DetailsDb } from "./details.ts";
import { detailSearchText } from "./detailText.ts";
import { getPosition } from "./load.ts";
import { effectiveTransitionTags, positionMatches, type TagCondition, transitionMatches } from "./query.ts";
import type { GrappleMapDb, Position, PositionId, Transition, TransitionId } from "./types.ts";

/** Words that carry no meaning in a search ("armbar from guard" = "armbar guard"). */
export const STOPWORDS: ReadonlySet<string> = new Set([
  "a",
  "an",
  "and",
  "at",
  "by",
  "for",
  "from",
  "in",
  "into",
  "of",
  "on",
  "or",
  "the",
  "to",
  "via",
  "vs",
  "with",
  "w",
]);

/** Split text into lowercase words: letters and digits ("50/50" → "50", "50"; "side_control" → "side", "control"). */
export function words(text: string): string[] {
  return text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
}

/** The words of a search query that count: lowercase, stopwords dropped (all kept if that leaves none). */
export function queryWords(text: string): string[] {
  const all = words(text);
  const kept = all.filter((w) => !STOPWORDS.has(w));
  return kept.length > 0 ? kept : all;
}

/**
 * Edit distance between `a` and `b` (insertions, deletions, substitutions and swaps of adjacent
 * letters, each costing 1: optimal string alignment), or `max + 1` if it is more than `max`.
 */
export function editDistance(a: string, b: string, max = Number.POSITIVE_INFINITY): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  if (a === b) return 0;
  const n = b.length;
  let prev2: number[] = [];
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let d = Math.min((prev[j] as number) + 1, (cur[j - 1] as number) + 1, (prev[j - 1] as number) + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1])
        d = Math.min(d, (prev2[j - 2] as number) + 1);
      cur.push(d);
      rowMin = Math.min(rowMin, d);
    }
    if (rowMin > max) return max + 1;
    prev2 = prev;
    prev = cur;
  }
  return prev[n] as number;
}

/** How many edits a query word may be from a name or tag word: 0 below 5 letters, 1 for 5–7, 2 from 8. */
export function typoAllowance(word: string): number {
  return word.length >= 8 ? 2 : word.length >= 5 ? 1 : 0;
}

/** Scores of a query word's best match in each field (see the ranking above). */
export const MATCH_SCORE = Object.freeze({
  nameWord: 10,
  namePrefix: 8,
  nameInside: 6,
  tag: 4,
  /** A detail label's text (as strong as a tag). */
  detail: 4,
  nameTypo: 3,
  tagTypo: 2,
  other: 1,
  /** Bonus when the whole query (its words, in order) appears in the name. */
  phrase: 5,
});

interface Entry {
  /** Lowercase name ("" if unnamed or a "..." move). */
  name: string;
  /** The name without spaces or punctuation. */
  nameCompact: string;
  /** The name's words, plus each pair of neighbouring words run together ("arm bar" → "armbar"). */
  nameWords: string[];
  /** Tags as words, plus each whole tag with spaces ("side control"). */
  tagWords: string[];
  tagText: string;
  /** Properties, references and notes, lowercase. */
  other: string;
}

function withCompounds(ws: string[]): string[] {
  const r = [...ws];
  for (let i = 1; i < ws.length; i++) r.push(`${ws[i - 1]}${ws[i]}`);
  return r;
}

interface SearchIndex {
  positions: Entry[];
  transitions: Entry[];
  /** Every name and tag word, for typo tolerance and suggestions. */
  vocabulary: string[];
}

const indexCache = new WeakMap<GrappleMapDb, SearchIndex>();

function entry(item: Readonly<Position> | Readonly<Transition>, tags: readonly string[]): Entry {
  const name = item.name !== null && !/^[.…\s]*$/.test(item.name) ? item.name.toLowerCase() : "";
  const tagText = tags.map((t) => t.replace(/_/g, " ")).join(" | ");
  return {
    name,
    nameCompact: words(name).join(""),
    nameWords: withCompounds(words(name)),
    tagWords: [...new Set(tags.flatMap((t) => words(t.replace(/_/g, " "))))],
    tagText,
    other: [...item.properties, ...item.references.map((r) => r.text), ...item.notes].join("\n").toLowerCase(),
  };
}

/** The search's per-item word lists, built once per database. */
function searchIndex(db: GrappleMapDb): SearchIndex {
  let idx = indexCache.get(db);
  if (!idx) {
    const positions = db.positions.map((p) => entry(p, p.tags));
    const transitions = db.transitions.map((t) => entry(t, effectiveTransitionTags(db, t)));
    const vocab = new Set<string>();
    for (const e of [...positions, ...transitions]) for (const w of [...e.nameWords, ...e.tagWords]) vocab.add(w);
    idx = { positions, transitions, vocabulary: [...vocab].sort() };
    indexCache.set(db, idx);
  }
  return idx;
}

const near = (w: string, candidates: readonly string[]) => {
  const max = typoAllowance(w);
  return max > 0 && candidates.some((c) => c.length >= 4 && editDistance(w, c, max) <= max);
};

/**
 * A query word's best match in an entry (`MATCH_SCORE`), or 0 if it doesn't match. Near misses
 * count only for `fuzzy` words (those that aren't the start of any name or tag word).
 */
function wordScore(e: Entry, w: string, fuzzy: boolean, detail: string): number {
  if (e.nameWords.includes(w)) return MATCH_SCORE.nameWord;
  if (e.nameWords.some((x) => x.startsWith(w))) return MATCH_SCORE.namePrefix;
  if (e.name.includes(w) || e.nameCompact.includes(w)) return MATCH_SCORE.nameInside;
  if (e.tagWords.some((x) => x.startsWith(w)) || e.tagText.includes(w)) return MATCH_SCORE.tag;
  if (detail !== "" && detail.includes(w)) return MATCH_SCORE.detail;
  if (fuzzy && near(w, e.nameWords)) return MATCH_SCORE.nameTypo;
  if (fuzzy && near(w, e.tagWords)) return MATCH_SCORE.tagTypo;
  if (e.other.includes(w)) return MATCH_SCORE.other;
  return 0;
}

/**
 * Score of an entry for some query words: 0 if a word doesn't match (AND), else higher = better.
 * Each word matched in the name or tags outweighs any amount of matching in the other text.
 */
function entryScore(e: Entry, ws: readonly string[], fuzzy: ReadonlySet<string>, detail: string): number {
  let score = 0;
  for (const w of ws) {
    const s = wordScore(e, w, fuzzy.has(w), detail);
    if (s === 0) return 0;
    score += s > MATCH_SCORE.other ? s + 1000 : s;
  }
  if (ws.length > 0 && e.name.includes(ws.join(" "))) score += MATCH_SCORE.phrase;
  else if (ws.length > 1 && detail.includes(ws.join(" "))) score += MATCH_SCORE.phrase;
  return score;
}

const detailTextCache = new WeakMap<DetailsDb, Map<string, string>>();
const detailWordsCache = new WeakMap<DetailsDb, ReadonlySet<string>>();

/** Every word in any detail label's search text (so "Did you mean" leaves them alone). */
function detailWords(details: DetailsDb): ReadonlySet<string> {
  let ws = detailWordsCache.get(details);
  if (!ws) {
    const set = new Set<string>();
    for (const id of details.positionIds) for (const w of words(detailText(details, "position", id))) set.add(w);
    for (const id of details.transitionIds) for (const w of words(detailText(details, "transition", id))) set.add(w);
    ws = set;
    detailWordsCache.set(details, ws);
  }
  return ws;
}

/** All of an item's detail labels as search text ("" if it has none). */
function detailText(details: DetailsDb | undefined, kind: "position" | "transition", id: string): string {
  if (!details) return "";
  let m = detailTextCache.get(details);
  if (!m) {
    m = new Map();
    detailTextCache.set(details, m);
  }
  const key = `${kind}:${id}`;
  let t = m.get(key);
  if (t === undefined) {
    const labels = kind === "position" ? details.position(id) : details.transition(id);
    t = labels.map(detailSearchText).join("\n");
    m.set(key, t);
  }
  return t;
}

function rank<T extends string>(
  items: readonly { id: T }[],
  entries: readonly Entry[],
  ws: readonly string[],
  fuzzy: ReadonlySet<string>,
  keep: (i: number) => boolean,
  detail: (id: T) => string,
): T[] {
  if (ws.length === 0) return items.filter((_, i) => keep(i)).map((x) => x.id);
  const scored: { id: T; score: number; len: number; i: number }[] = [];
  items.forEach((item, i) => {
    if (!keep(i)) return;
    const e = entries[i] as Entry;
    const score = entryScore(e, ws, fuzzy, detail(item.id));
    if (score > 0) scored.push({ id: item.id, score, len: e.name.length || 999, i });
  });
  scored.sort((a, b) => b.score - a.score || a.len - b.len || a.i - b.i);
  return scored.map((x) => x.id);
}

export interface RankedQuery {
  /** The search box text (words; stopwords are ignored). */
  text?: string;
  /** Tag filters, applied as in `searchPositions` / `searchTransitions`. */
  tags?: readonly TagCondition[];
  /** Detail labels to search too (their text counts like a tag). */
  details?: DetailsDb;
  /** Only items with detail labels (in `details`). */
  withDetails?: boolean;
}

export interface RankedResults {
  positions: PositionId[];
  transitions: TransitionId[];
}

/**
 * Positions and moves matching a query, best match first (see the top of this file). Without
 * text, everything that passes the tag filters, in export order.
 */
export function rankedSearch(db: GrappleMapDb, q: RankedQuery): RankedResults {
  const ws = queryWords(q.text ?? "");
  const tags = { tags: q.tags ?? [] };
  const idx = searchIndex(db);
  const noTags = tags.tags.length === 0;
  const fuzzy = new Set(ws.filter((w) => !idx.vocabulary.some((v) => v.startsWith(w))));
  const { details, withDetails = false } = q;
  const hasP = (i: number) => !withDetails || !!details?.positionIds.has((db.positions[i] as Position).id);
  const hasT = (i: number) => !withDetails || !!details?.transitionIds.has((db.transitions[i] as Transition).id);
  return {
    positions: rank(
      db.positions,
      idx.positions,
      ws,
      fuzzy,
      (i) => hasP(i) && (noTags || positionMatches(db.positions[i] as Position, tags)),
      (id) => detailText(details, "position", id),
    ),
    transitions: rank(
      db.transitions,
      idx.transitions,
      ws,
      fuzzy,
      (i) => hasT(i) && (noTags || transitionMatches(db, db.transitions[i] as Transition, tags)),
      (id) => detailText(details, "transition", id),
    ),
  };
}

/**
 * Named positions for a picker (typeahead), best match first: `rankedSearch` limited to positions
 * with a name, at most `limit`.
 */
export function searchNamedPositions(db: GrappleMapDb, text: string, limit = 8): PositionId[] {
  return rankedSearch(db, { text })
    .positions.filter((id) => getPosition(db, id).name !== null)
    .slice(0, limit);
}

/**
 * "Did you mean": the query with each word that matches no name or tag word (exactly or as a
 * prefix; with `details`, nor any word of a detail label) replaced by the closest name/tag word
 * within the typo allowance (shorter words: 1 edit from 4 letters). Null if nothing would change. Stopwords and the original spacing are dropped.
 */
export function suggestCorrection(db: GrappleMapDb, text: string, details?: DetailsDb): string | null {
  const { vocabulary } = searchIndex(db);
  const known = details ? detailWords(details) : null;
  const ws = queryWords(text);
  let changed = false;
  const out = ws.map((w) => {
    if (vocabulary.some((v) => v.startsWith(w))) return w;
    if (known && [...known].some((v) => v.startsWith(w))) return w;
    const max = Math.max(typoAllowance(w), w.length >= 4 ? 1 : 0);
    let best: { word: string; d: number } | null = null;
    for (const v of vocabulary) {
      if (v.length < 3) continue;
      const d = editDistance(w, v, max);
      if (d <= max && (!best || d < best.d || (d === best.d && v.length < best.word.length))) best = { word: v, d };
    }
    if (!best) return w;
    changed = true;
    return best.word;
  });
  return changed ? out.join(" ") : null;
}
