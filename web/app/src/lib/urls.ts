// URL formats of the app's pages. Pure functions (tested in test/urls.test.ts).
//
// Positions and transitions are addressed by their stable ids (p_xxxxxxxx, t_xxxxxxxx):
//   position  position/p_kmxsd9z9?v=W&m=-t_02fy2v7q&tab=map
//             (m: a move playing inline; tab: "in" = ways in, "map" = the graph; both optional)
//   move      move/t_02djpsvg?rev=1&d=t_…,t_…  (rev: reversed; d: the drill so far, optional)
//   composer  composer/?t_02djpsvg,-t_02fy2v7q   (a transition, then one reversed) or ?p_kmxsd9z9
//   explorer  explorer/?p_kmxsd9z9,p_a33tp7j4    (old explorer links: open the first position's Map tab)
//   path      path/?from=p_kmxsd9z9&to=p_a33tp7j4 (the path finder; either may be missing)
//   search    ?tag1,-tag2                        (include tag1, exclude tag2; d=1: only items with detail labels)
// The state is a bare query string first (the legacy pages' format), then the app's own key=value
// parameters: ?side_control,-top_kneeling&q=kimura&v=W&pp=2
//
// Old index-based URLs keep working: the pages resolve them through the frozen alias table
// (`legacy_index` in the export) and redirect (replace) to the id form:
//   position/123, res/p123e.html, composer/index.html?12,-34, composer/?p123, explorer/?600,601

import {
  DEFAULT_VIEW,
  formatSteps,
  formatTagQuery,
  type GrappleMapDb,
  isPositionId,
  type LegacyStep,
  type PositionId,
  parseLegacySteps,
  parseSteps,
  parseTagQuery,
  parseViewCode,
  resolveLegacySteps,
  type Step,
  type TagCondition,
  type View,
  viewCode,
} from "@grapplemap/data";

/** Split "?bare&k=v&k2=v2" into the bare legacy part (the first segment without "=") and params. */
export function splitQuery(search: string): { bare: string; params: URLSearchParams } {
  const s = search.startsWith("?") ? search.slice(1) : search;
  const parts = s === "" ? [] : s.split("&");
  let bare = "";
  const first = parts[0];
  if (first !== undefined && !first.includes("=")) {
    bare = safeDecode(first);
    parts.shift();
  }
  return { bare, params: new URLSearchParams(parts.join("&")) };
}

function safeDecode(s: string): string {
  try {
    return decodeURIComponent(s.replace(/\+/g, " "));
  } catch {
    return s;
  }
}

/** Encode a bare legacy part: keep the characters the legacy formats use readable. */
function encodeBare(s: string): string {
  return encodeURIComponent(s).replace(/%2C/gi, ",");
}

function joinQuery(bare: string, params: URLSearchParams): string {
  const p = params.toString();
  const parts = [bare === "" ? "" : encodeBare(bare), p].filter((x) => x !== "");
  return parts.length === 0 ? "" : `?${parts.join("&")}`;
}

function readView(params: URLSearchParams): View {
  return parseViewCode(params.get("v") ?? "") ?? { ...DEFAULT_VIEW };
}

function writeView(params: URLSearchParams, view: View): void {
  if (viewCode(view) !== viewCode(DEFAULT_VIEW)) params.set("v", viewCode(view));
}

function readPage(params: URLSearchParams, key: string): number {
  const n = Number.parseInt(params.get(key) ?? "", 10);
  return Number.isInteger(n) && n > 1 ? n - 1 : 0;
}

// ── search ────────────────────────────────────────────────────────────────────────────────

export interface SearchState {
  tags: TagCondition[];
  /** Raw text of the substring box (split with `parseSubstrings`). */
  text: string;
  view: View;
  /** 0-based result pages. */
  positionPage: number;
  transitionPage: number;
  /** Only positions and moves with detail labels (`d=1`). */
  details?: boolean;
}

export function parseSearchQuery(search: string): SearchState {
  const { bare, params } = splitQuery(search);
  return {
    tags: parseTagQuery(bare || (params.get("tags") ?? "")),
    text: params.get("q") ?? "",
    view: readView(params),
    positionPage: readPage(params, "pp"),
    transitionPage: readPage(params, "tp"),
    ...(params.get("d") === "1" ? { details: true } : {}),
  };
}

export function formatSearchQuery(s: SearchState): string {
  const params = new URLSearchParams();
  if (s.text.trim() !== "") params.set("q", s.text);
  writeView(params, s.view);
  if (s.positionPage > 0) params.set("pp", String(s.positionPage + 1));
  if (s.transitionPage > 0) params.set("tp", String(s.transitionPage + 1));
  if (s.details) params.set("d", "1");
  return joinQuery(formatTagQuery(s.tags), params);
}

// ── composer ──────────────────────────────────────────────────────────────────────────────

export type Drill = { kind: "steps"; steps: Step[] } | { kind: "position"; position: PositionId };

/** An index-based drill from an old URL ("?12,-34", "?p123"). */
export type LegacyDrill = { kind: "steps"; steps: LegacyStep[] } | { kind: "position"; index: number };

export interface ComposerQuery {
  drill: Drill | null;
  legacy: LegacyDrill | null;
  view: View;
}

/** Composer query: "?t_…,-t_…" (steps) or "?p_…" (a start position); legacy forms in `legacy`. */
export function parseComposerQuery(search: string): ComposerQuery {
  const { bare, params } = splitQuery(search);
  const view = readView(params);
  const none = { drill: null, legacy: null, view };
  if (bare === "") return none;
  if (isPositionId(bare)) return { ...none, drill: { kind: "position", position: bare } };
  const m = /^p(\d+)$/.exec(bare);
  if (m) return { ...none, legacy: { kind: "position", index: Number(m[1]) } };
  const legacySteps = parseLegacySteps(bare);
  if (legacySteps) return { ...none, legacy: { kind: "steps", steps: legacySteps } };
  try {
    const steps = parseSteps(bare);
    return steps.length > 0 ? { ...none, drill: { kind: "steps", steps } } : none;
  } catch {
    return none;
  }
}

/** A legacy drill in ids; null if it refers to an index the alias table doesn't know. */
export function resolveLegacyDrill(db: GrappleMapDb, legacy: LegacyDrill): Drill | null {
  if (legacy.kind === "position") {
    const p = db.legacyPosition(legacy.index);
    return p ? { kind: "position", position: p.id } : null;
  }
  const steps = resolveLegacySteps(db, legacy.steps);
  return steps ? { kind: "steps", steps } : null;
}

export function formatComposerQuery(drill: Drill, view: View = DEFAULT_VIEW): string {
  const params = new URLSearchParams();
  writeView(params, view);
  return joinQuery(drill.kind === "position" ? drill.position : formatSteps(drill.steps), params);
}

// ── explorer ──────────────────────────────────────────────────────────────────────────────

export interface ExplorerState {
  /** Explored positions; the first is the focus (shown in the player). */
  positions: PositionId[];
  view: View;
}

/** Explorer query: "?p_…,p_…"; old index lists ("?600,601") are returned in `legacy`. */
export function parseExplorerQuery(search: string): ExplorerState & { legacy: number[] } {
  const { bare, params } = splitQuery(search);
  const parts = bare.split(",");
  const positions = parts.filter(isPositionId);
  const legacy = parts.filter((x) => /^\d+$/.test(x)).map(Number);
  return { positions: [...new Set(positions)], legacy: [...new Set(legacy)], view: readView(params) };
}

/** Legacy explorer indices in ids (unknown ones dropped). */
export function resolveLegacyPositions(db: GrappleMapDb, indices: readonly number[]): PositionId[] {
  return indices.flatMap((i) => {
    const p = db.legacyPosition(i);
    return p ? [p.id] : [];
  });
}

export function formatExplorerQuery(s: ExplorerState): string {
  const params = new URLSearchParams();
  writeView(params, s.view);
  return joinQuery(s.positions.join(","), params);
}

// ── position pages ────────────────────────────────────────────────────────────────────────

/** The position page's tabs: moves from here (default), ways in, and the map (neighbourhood graph). */
export type PositionTab = "moves" | "in" | "map";

export interface PositionState {
  view: View;
  /** A move playing inline in the position's player (`m=`), or null. */
  move: Step | null;
  tab: PositionTab;
}

/** A single step ("t_…" or "-t_…"), or null if it isn't one. */
function parseStep(s: string): Step | null {
  try {
    const steps = parseSteps(s);
    return steps.length === 1 ? (steps[0] as Step) : null;
  } catch {
    return null;
  }
}

export function parsePositionQuery(search: string): PositionState {
  const { params } = splitQuery(search);
  const tab = params.get("tab");
  return {
    view: readView(params),
    move: parseStep(params.get("m") ?? ""),
    tab: tab === "in" || tab === "map" ? tab : "moves",
  };
}

export function formatPositionQuery(s: PositionState): string {
  const params = new URLSearchParams();
  writeView(params, s.view);
  if (s.move) params.set("m", formatSteps([s.move]));
  if (s.tab !== "moves") params.set("tab", s.tab);
  return joinQuery("", params);
}

export function positionQuery(view: View, tab: PositionTab = "moves"): string {
  return formatPositionQuery({ view, move: null, tab });
}

/** The position page of a position (optionally on a tab). */
export function positionPath(id: PositionId, view: View = DEFAULT_VIEW, tab: PositionTab = "moves"): string {
  return `/position/${id}${positionQuery(view, tab)}`;
}

// ── path finder ───────────────────────────────────────────────────────────────────────────

export interface PathQuery {
  from: PositionId | null;
  to: PositionId | null;
  view: View;
}

export function parsePathQuery(search: string): PathQuery {
  const { params } = splitQuery(search);
  const id = (k: string) => {
    const v = params.get(k) ?? "";
    return isPositionId(v) ? v : null;
  };
  return { from: id("from"), to: id("to"), view: readView(params) };
}

export function formatPathQuery(q: PathQuery): string {
  const params = new URLSearchParams();
  if (q.from) params.set("from", q.from);
  if (q.to) params.set("to", q.to);
  writeView(params, q.view);
  return joinQuery("", params);
}

/** The path finder, with either end preset. */
export function pathPath(q: Partial<PathQuery> = {}): string {
  return `/path/${formatPathQuery({ from: q.from ?? null, to: q.to ?? null, view: q.view ?? DEFAULT_VIEW })}`;
}

// ── move pages ────────────────────────────────────────────────────────────────────────────

export interface MoveQuery {
  reverse: boolean;
  view: View;
  /** The drill this move would be added to ("Add to drill"); [] if none. */
  drill: Step[];
}

export function parseMoveQuery(search: string): MoveQuery {
  const { params } = splitQuery(search);
  let drill: Step[] = [];
  try {
    drill = parseSteps(params.get("d") ?? "");
  } catch {
    drill = [];
  }
  return { reverse: params.get("rev") === "1", view: readView(params), drill };
}

export function formatMoveQuery(q: MoveQuery): string {
  const params = new URLSearchParams();
  if (q.reverse) params.set("rev", "1");
  writeView(params, q.view);
  if (q.drill.length > 0) params.set("d", formatSteps(q.drill));
  return joinQuery("", params).replace(/%2C/gi, ",");
}

/** The move page of a step, optionally carrying the drill it would be added to. */
export function movePath(step: Step, view: View = DEFAULT_VIEW, drill: readonly Step[] = []): string {
  return `/move/${step.transition}${formatMoveQuery({ reverse: step.reverse, view, drill: [...drill] })}`;
}

/** The drills page (composer) for a drill. */
export function composerPath(drill: Drill, view: View = DEFAULT_VIEW): string {
  return `/composer/${formatComposerQuery(drill, view)}`;
}

/** A legacy mkpospages file name ("p123e.html", "p7W.html") → legacy index and view; null if not one. */
export function parseLegacyPositionFile(file: string): { index: number; view: View } | null {
  const m = /^p(\d+)([nesw])\.html$/i.exec(file);
  if (!m) return null;
  const view = parseViewCode(m[2] as string);
  return view ? { index: Number(m[1]), view } : null;
}

/** Clamp a 0-based page index to the number of pages for `count` items. */
export function clampPage(page: number, count: number, pageSize: number): number {
  const pages = Math.max(1, Math.ceil(count / pageSize));
  return Math.min(Math.max(page, 0), pages - 1);
}
