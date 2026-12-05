// URL formats of the app's pages. Pure functions (tested in test/urls.test.ts).
//
// The legacy pages put their state in a bare query string, which must keep working:
//   search    index.html?tag1,-tag2          (include tag1, exclude tag2)
//   composer  composer/index.html?12,-34     (transition 12, then 34 reversed) or ?p123 (start at p123)
//   explorer  explorer/index.html?600,601    (explored positions)
//   position  res/p123e.html                 (mkpospages page for p123 in view "e")
// The app keeps that bare part first and adds its own key=value parameters after it:
//   ?side_control,-top_kneeling&q=kimura&v=W&pp=2

import {
  DEFAULT_VIEW,
  formatSteps,
  formatTagQuery,
  parseSteps,
  parseTagQuery,
  parseViewCode,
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
}

export function parseSearchQuery(search: string): SearchState {
  const { bare, params } = splitQuery(search);
  return {
    tags: parseTagQuery(bare || (params.get("tags") ?? "")),
    text: params.get("q") ?? "",
    view: readView(params),
    positionPage: readPage(params, "pp"),
    transitionPage: readPage(params, "tp"),
  };
}

export function formatSearchQuery(s: SearchState): string {
  const params = new URLSearchParams();
  if (s.text.trim() !== "") params.set("q", s.text);
  writeView(params, s.view);
  if (s.positionPage > 0) params.set("pp", String(s.positionPage + 1));
  if (s.transitionPage > 0) params.set("tp", String(s.transitionPage + 1));
  return joinQuery(formatTagQuery(s.tags), params);
}

// ── composer ──────────────────────────────────────────────────────────────────────────────

export type Drill = { kind: "steps"; steps: Step[] } | { kind: "position"; node: number };

/** Composer query: "?12,-34" (steps) or "?p123" (a start position); null if absent or malformed. */
export function parseComposerQuery(search: string): { drill: Drill | null; view: View } {
  const { bare, params } = splitQuery(search);
  const view = readView(params);
  const m = /^p(\d+)$/.exec(bare);
  if (m) return { drill: { kind: "position", node: Number(m[1]) }, view };
  if (bare === "") return { drill: null, view };
  try {
    const steps = parseSteps(bare);
    return { drill: steps.length > 0 ? { kind: "steps", steps } : null, view };
  } catch {
    return { drill: null, view };
  }
}

export function formatComposerQuery(drill: Drill, view: View = DEFAULT_VIEW): string {
  const params = new URLSearchParams();
  writeView(params, view);
  return joinQuery(drill.kind === "position" ? `p${drill.node}` : formatSteps(drill.steps), params);
}

// ── explorer ──────────────────────────────────────────────────────────────────────────────

export interface ExplorerState {
  /** Explored positions; the first is the focus (shown in the player). */
  nodes: number[];
  view: View;
}

export function parseExplorerQuery(search: string): ExplorerState {
  const { bare, params } = splitQuery(search);
  const nodes = bare
    .split(",")
    .filter((x) => /^\d+$/.test(x))
    .map(Number);
  return { nodes: [...new Set(nodes)], view: readView(params) };
}

export function formatExplorerQuery(s: ExplorerState): string {
  const params = new URLSearchParams();
  writeView(params, s.view);
  return joinQuery(s.nodes.join(","), params);
}

// ── position pages ────────────────────────────────────────────────────────────────────────

export function positionQuery(view: View): string {
  const params = new URLSearchParams();
  writeView(params, view);
  return joinQuery("", params);
}

/** A legacy mkpospages file name ("p123e.html", "p7W.html") → node id and view; null if not one. */
export function parseLegacyPositionFile(file: string): { node: number; view: View } | null {
  const m = /^p(\d+)([nesw])\.html$/i.exec(file);
  if (!m) return null;
  const view = parseViewCode(m[2] as string);
  return view ? { node: Number(m[1]), view } : null;
}

/** Clamp a 0-based page index to the number of pages for `count` items. */
export function clampPage(page: number, count: number, pageSize: number): number {
  const pages = Math.max(1, Math.ceil(count / pageSize));
  return Math.min(Math.max(page, 0), pages - 1);
}
