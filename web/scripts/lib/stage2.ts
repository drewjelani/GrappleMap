// Stage 2 of the detail layer (doc/details-format.md "Stage 2"): claims extracted from
// instructors' narration ("stage-2 candidates", written by a private retrieval + extraction step)
// become draft labels for review. For each claim this module
//
//   1. normalises it onto the vocabulary and validates it as a format 2 label (invalid → dropped);
//   2. resolves "unknown" sides from the pose: every left/right assignment is pose-checked, and a
//      side is fixed when all passing assignments agree on it (else it stays "unknown");
//   3. drops it if no assignment passes (a contradiction with the pose);
//   4. on transitions, aligns it to keyframes: the narration's phase (start / middle / end) picks
//      a window, and the label's frames become the run of keyframes around it where it holds;
//   5. dedupes it: against the item's labels in details.json (→ a corroboration with evidence, not
//      a new label) and against the other claims of the item (evidence merged).
//
// The output is the review file (an array of review items, see `ReviewItem`). Nothing here writes
// data/details.json: labels go there only through `applyReview` after a person approved them.

import {
  BODY_REGIONS,
  type BodyPart,
  checkDetail,
  type DetailEvidence,
  type DetailLabel,
  type DetailsFileJson,
  type DetailTarget,
  type GrappleMapDb,
  getTransition,
  isKey,
  MODIFIERS,
  type Modifier,
  type Pose,
  parseDetailLabel,
  type Side,
} from "../../packages/data/src/index.ts";
import { mintId } from "./ids.ts";

// ── the hand-off format ──────────────────────────────────────────────────────────────────────

export const CANDIDATES_FORMAT = "grapplemap-details-candidates";

/** A transcript clip, as retrieved (private: `text` is an excerpt of a paid instructional). */
export interface CandidateClip {
  instructor: string | null;
  instructional: string;
  episode: string | null;
  t_start: number;
  t_end: number;
  /** "HH:MM:SS" of the excerpt. */
  timestamp: string;
  /** ≤ 420 characters, for the reviewer only. */
  text: string;
  score: number;
}

/** Where a claim is said: an index into the item's clips and a time range in that episode. */
export interface CandidateCite {
  clip: number;
  t_start: number;
  t_end: number;
}

/** A claim: label fields (sides may be "unknown"), a phase for transitions, citations. */
export interface CandidateClaim {
  player: unknown;
  part: unknown;
  relation: unknown;
  grip?: unknown;
  hand_shape?: unknown;
  target: unknown;
  modifiers?: unknown;
  note?: unknown;
  confidence?: unknown;
  phase?: "start" | "middle" | "end" | "throughout";
  evidence: CandidateCite[];
}

export interface CandidateItem {
  gid: string;
  kind: "position" | "transition";
  name: string;
  context: string;
  clips: CandidateClip[];
  claims: CandidateClaim[];
  /** Existing labels the narration supports. */
  corroborations: { label_id: string; evidence: CandidateCite[] }[];
}

export interface CandidatesFile {
  format: typeof CANDIDATES_FORMAT;
  /** The extracting model ("… via model-gateway"), recorded in each label's source. */
  agent: string;
  items: CandidateItem[];
}

/** One entry of the review file (details-proposed-stage2.json). */
export interface ReviewItem {
  gid: string;
  kind: "position" | "transition";
  name: string;
  context: string;
  /** New draft labels (format 2, status "draft", source instructional, with evidence). */
  labels: DetailLabel[];
  /** Labels already in details.json that the narration supports. */
  corroborates: { label_id: string; evidence: DetailEvidence[] }[];
  clips: Pick<CandidateClip, "instructor" | "instructional" | "episode" | "timestamp" | "text" | "score">[];
}

export interface Stage2Report {
  items: number;
  claims: number;
  proposed: number;
  /** Claims that matched a label in details.json (reported as corroborations). */
  corroboratedByClaims: number;
  /** Distinct details.json labels corroborated. */
  corroboratedLabels: number;
  /** Claims merged into another claim of the same item. */
  merged: number;
  invalid: { gid: string; why: string }[];
  contradicted: { gid: string; claim: string; checks: string }[];
  sidesResolved: number;
  aligned: number;
}

// ── helpers ──────────────────────────────────────────────────────────────────────────────────

const LABEL_ORDER = [
  "id",
  "frames",
  "player",
  "part",
  "relation",
  "grip",
  "hand_shape",
  "target",
  "modifiers",
  "note",
  "confidence",
  "source",
  "status",
  "evidence",
  "review",
  "pose_check_override",
] as const;

/** A label with its fields in the canonical order (as data/details.json writes them). */
export function orderLabel(l: DetailLabel): DetailLabel {
  const out: Record<string, unknown> = {};
  for (const k of LABEL_ORDER) if (l[k] !== undefined) out[k] = l[k];
  return out as unknown as DetailLabel;
}

// ── more helpers ──────────────────────────────────────────────────────────────────────────────────

const LR = ["left", "right"] as const;
const MIN_CONFIDENCE = 0.3;
const MAX_CONFIDENCE = 0.85;

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);

/** Paired regions without a side get "unknown"; midline regions drop an "unknown" side. */
function normaliseSide(o: unknown): unknown {
  if (!isObj(o) || typeof o.region !== "string" || !isKey(BODY_REGIONS, o.region)) return o;
  const paired = BODY_REGIONS[o.region].paired;
  const { side, ...rest } = o;
  if (paired) return { ...rest, side: side ?? "unknown" };
  return side === undefined || side === "unknown" ? rest : o;
}

/** A claim as a format 2 label (throws DetailsFormatError if it doesn't fit the vocabulary). */
export function claimToLabel(
  claim: CandidateClaim,
  evidence: DetailEvidence[],
  agent: string,
  onTransition: boolean,
): DetailLabel {
  const target = isObj(claim.target) && claim.target.kind === "body" ? normaliseSide(claim.target) : claim.target;
  if (isObj(target) && target.kind === "gi") throw new Error("gi target (GrappleMap is no-gi)");
  const mods = Array.isArray(claim.modifiers)
    ? [...new Set(claim.modifiers.filter((m): m is Modifier => isKey(MODIFIERS, m)))]
    : [];
  const conf = typeof claim.confidence === "number" ? claim.confidence : 0.5;
  const raw: Obj = {
    id: "l_00000000",
    player: claim.player,
    part: normaliseSide(claim.part),
    relation: claim.relation,
    ...(claim.relation === "grip" ? { grip: claim.grip } : {}),
    ...(claim.hand_shape !== undefined && claim.hand_shape !== null ? { hand_shape: claim.hand_shape } : {}),
    target,
    ...(mods.length > 0 ? { modifiers: mods } : {}),
    ...(typeof claim.note === "string" && claim.note.trim() ? { note: claim.note.trim() } : {}),
    confidence: Math.round(Math.min(MAX_CONFIDENCE, Math.max(MIN_CONFIDENCE, conf)) * 100) / 100,
    source: { kind: "instructional", agent },
    status: "draft",
    evidence,
  };
  return parseDetailLabel(raw, "claim", onTransition, 2);
}

function citeEvidence(item: CandidateItem, cites: readonly CandidateCite[]): DetailEvidence[] {
  const out: DetailEvidence[] = [];
  for (const c of cites) {
    const clip = item.clips[c.clip];
    if (!clip) continue;
    out.push({
      instructional: clip.instructional,
      ...(clip.episode ? { episode: clip.episode } : {}),
      ...(clip.instructor ? { instructor: clip.instructor } : {}),
      t_start: Math.round(c.t_start),
      t_end: Math.max(Math.round(c.t_end), Math.round(c.t_start)),
    });
  }
  return mergeEvidence([], out);
}

/** Union of citations (same instructional, episode and start = the same citation). */
export function mergeEvidence(a: readonly DetailEvidence[], b: readonly DetailEvidence[]): DetailEvidence[] {
  const key = (e: DetailEvidence) => `${e.instructional}\n${e.episode ?? ""}\n${e.t_start}`;
  const seen = new Set(a.map(key));
  const out = [...a];
  for (const e of b)
    if (!seen.has(key(e))) {
      seen.add(key(e));
      out.push(e);
    }
  return out;
}

const sideOf = (x: BodyPart | DetailTarget): Side | undefined => ("side" in x ? x.side : undefined);

function sidesCompatible(a: Side | undefined, b: Side | undefined): boolean {
  return a === b || a === "unknown" || b === "unknown" || a === undefined || b === undefined;
}

/** Same player, part region, relation, grip and target (sides compatible): the same detail. */
export function sameDetail(a: DetailLabel, b: DetailLabel): boolean {
  if (a.player !== b.player || a.relation !== b.relation || a.part.region !== b.part.region) return false;
  if ((a.grip ?? null) !== (b.grip ?? null)) return false;
  if (!sidesCompatible(a.part.side, b.part.side)) return false;
  const ta = a.target;
  const tb = b.target;
  if (ta.kind !== tb.kind) return false;
  if (ta.kind === "mat" || tb.kind === "mat") return true;
  if (ta.whose !== tb.whose) return false;
  const ra = ta.kind === "body" ? ta.region : ta.garment;
  const rb = tb.kind === "body" ? tb.region : tb.garment;
  return ra === rb && sidesCompatible(sideOf(ta), sideOf(tb));
}

// ── geometry: sides and keyframes ──────────────────────────────────────────────────────────

interface Placement {
  poses: Pose[];
  actor: 0 | 1;
}

function placementOf(db: GrappleMapDb, item: CandidateItem, player: "top" | "bottom"): Placement {
  if (item.kind === "position") {
    const p = db.position(item.gid);
    if (!p) throw new Error(`no position ${item.gid}`);
    return { poses: [p.pose], actor: player === "top" ? 0 : 1 };
  }
  const t = getTransition(db, item.gid);
  const frames = db.loadedFrames(t.id);
  if (!frames) throw new Error(`frames of ${t.id} are not loaded`);
  return { poses: frames, actor: (player === "top") !== t.from.reorientation.swap_players ? 0 : 1 };
}

/** The keyframe window a narration phase points at (inclusive), for n keyframes. */
export function phaseWindow(phase: CandidateClaim["phase"], n: number): [number, number] | null {
  const third = Math.max(1, Math.ceil(n / 3));
  switch (phase) {
    case "start":
      return [0, third - 1];
    case "end":
      return [n - third, n - 1];
    case "middle":
      return n <= 2 ? [0, n - 1] : [Math.min(third, n - 1), Math.max(Math.min(third, n - 1), n - 1 - third)];
    default:
      return null;
  }
}

/**
 * Where a label holds: for a position or a whole-move claim, the standard check (`checkDetail`);
 * for a phased transition claim, the run of keyframes where it holds that best overlaps the
 * phase window (null = contradiction). Returns the frames to store (undefined = all).
 */
function fitLabel(
  label: DetailLabel,
  at: Placement,
  window: [number, number] | null,
): { ok: boolean; frames?: [number, number]; failed: string } {
  if (window === null) {
    const r = checkDetail(label, at.poses, at.actor);
    const failed = r.checks
      .filter((c) => !c.pass)
      .map((c) => `${c.name}: ${c.detail}`)
      .join("; ");
    return { ok: r.status !== "contradiction", failed };
  }
  const pass = at.poses.map((p) => checkDetail(label, [p], at.actor).status !== "contradiction");
  let best: [number, number] | null = null;
  let bestOverlap = 0;
  for (let i = 0; i < pass.length; ) {
    if (!pass[i]) {
      i++;
      continue;
    }
    let j = i;
    while (j + 1 < pass.length && pass[j + 1]) j++;
    const overlap = Math.min(j, window[1]) - Math.max(i, window[0]) + 1;
    if (overlap > bestOverlap) {
      best = [i, j];
      bestOverlap = overlap;
    }
    i = j + 1;
  }
  if (!best) return { ok: false, failed: `does not hold in keyframes ${window[0]}–${window[1]}` };
  const whole = best[0] === 0 && best[1] === at.poses.length - 1;
  return whole ? { ok: true, failed: "" } : { ok: true, frames: best, failed: "" };
}

function withSides(label: DetailLabel, part: Side | undefined, target: Side | undefined): DetailLabel {
  const p: BodyPart = part === undefined ? { region: label.part.region } : { region: label.part.region, side: part };
  let t = label.target;
  if (t.kind !== "mat") {
    const { side: _s, ...rest } = t;
    t = (target === undefined ? rest : { ...rest, side: target }) as DetailTarget;
  }
  return { ...label, part: p, target: t };
}

/**
 * Resolve "unknown" sides by pose-checking every left/right assignment; place the label on
 * keyframes for a phased transition claim. Null when no assignment fits the pose.
 */
export function placeLabel(
  label: DetailLabel,
  at: Placement,
  window: [number, number] | null,
): { label: DetailLabel; resolved: boolean } | { label: null; failed: string } {
  const pOpts: (Side | undefined)[] = label.part.side === "unknown" ? [...LR] : [label.part.side];
  const tSide = sideOf(label.target);
  const tOpts: (Side | undefined)[] =
    tSide === "unknown" && label.target.kind === "body" && BODY_REGIONS[label.target.region].paired ? [...LR] : [tSide];
  const fits: { p: Side | undefined; t: Side | undefined; frames?: [number, number] }[] = [];
  let failed = "";
  for (const p of pOpts)
    for (const t of tOpts) {
      const f = fitLabel(withSides(label, p, t), at, window);
      if (f.ok) fits.push({ p, t, ...(f.frames ? { frames: f.frames } : {}) });
      else failed ||= f.failed;
    }
  if (fits.length === 0) return { label: null, failed };
  const agree = <T>(xs: T[]): T | "unknown" => (xs.every((x) => x === xs[0]) ? (xs[0] as T) : "unknown");
  const p = agree(fits.map((f) => f.p));
  const t = agree(fits.map((f) => f.t));
  let out = withSides(label, p, t);
  const resolved = (label.part.side === "unknown" && p !== "unknown") || (tSide === "unknown" && t !== "unknown");
  if (window !== null) {
    // Frames: the resolved assignment's run, else the union over the fitting ones.
    const runs = fits.filter((f) => f.p === (p === "unknown" ? f.p : p) && f.t === (t === "unknown" ? f.t : t));
    const fr = runs.map((f) => f.frames ?? ([0, at.poses.length - 1] as [number, number]));
    const a = Math.min(...fr.map((x) => x[0]));
    const b = Math.max(...fr.map((x) => x[1]));
    if (!(a === 0 && b === at.poses.length - 1)) out = { ...out, frames: [a, b] };
  }
  return { label: out, resolved };
}

// ── the pipeline ─────────────────────────────────────────────────────────────────────────────

function describeClaim(c: CandidateClaim): string {
  const part = isObj(c.part) ? `${c.part.region}${c.part.side ? `/${c.part.side}` : ""}` : "?";
  const t = isObj(c.target)
    ? c.target.kind === "mat"
      ? "mat"
      : `${c.target.whose} ${c.target.region}${c.target.side ? `/${c.target.side}` : ""}`
    : "?";
  return `${c.player} ${part} ${c.relation}${c.grip ? ` ${c.grip}` : ""} → ${t}`;
}

export function parseCandidates(v: unknown): CandidatesFile {
  if (!isObj(v) || v.format !== CANDIDATES_FORMAT || !Array.isArray(v.items))
    throw new Error(`not a ${CANDIDATES_FORMAT} file`);
  if (typeof v.agent !== "string" || !v.agent) throw new Error("candidates: agent missing");
  return v as unknown as CandidatesFile;
}

/** Turn candidates into review items (see the module comment). `details` is not modified. */
export function checkCandidates(
  db: GrappleMapDb,
  details: DetailsFileJson,
  candidates: CandidatesFile,
): { review: ReviewItem[]; report: Stage2Report } {
  const report: Stage2Report = {
    items: candidates.items.length,
    claims: 0,
    proposed: 0,
    corroboratedByClaims: 0,
    corroboratedLabels: 0,
    merged: 0,
    invalid: [],
    contradicted: [],
    sidesResolved: 0,
    aligned: 0,
  };
  const taken = new Set<string>();
  for (const sec of [details.positions, details.transitions])
    for (const ls of Object.values(sec)) for (const l of ls) taken.add(l.id);
  const review: ReviewItem[] = [];
  const corroborated = new Set<string>();

  for (const item of candidates.items) {
    const onTransition = item.kind === "transition";
    const exists = onTransition ? db.transition(item.gid) : db.position(item.gid);
    if (!exists) {
      report.invalid.push({ gid: item.gid, why: "no such item in the database" });
      continue;
    }
    const existing = (onTransition ? details.transitions[item.gid] : details.positions[item.gid]) ?? [];
    const n = onTransition ? getTransition(db, item.gid).frame_count : 1;
    const labels: DetailLabel[] = [];
    const corr = new Map<string, DetailEvidence[]>();
    const addCorr = (id: string, ev: DetailEvidence[]) => {
      corr.set(id, mergeEvidence(corr.get(id) ?? [], ev));
      corroborated.add(id);
    };

    for (const co of item.corroborations ?? []) {
      const ev = citeEvidence(item, co.evidence ?? []);
      if (ev.length > 0 && existing.some((l) => l.id === co.label_id)) addCorr(co.label_id, ev);
    }

    for (const claim of item.claims ?? []) {
      report.claims++;
      const ev = citeEvidence(item, claim.evidence ?? []);
      if (ev.length === 0) {
        report.invalid.push({ gid: item.gid, why: `${describeClaim(claim)}: no usable citation` });
        continue;
      }
      let label: DetailLabel;
      try {
        label = claimToLabel(claim, ev, candidates.agent, onTransition);
      } catch (e) {
        report.invalid.push({ gid: item.gid, why: `${describeClaim(claim)}: ${(e as Error).message}` });
        continue;
      }
      const at = placementOf(db, item, label.player);
      const window = onTransition ? phaseWindow(claim.phase, n) : null;
      const placed = placeLabel(label, at, window);
      if (placed.label === null) {
        report.contradicted.push({ gid: item.gid, claim: describeClaim(claim), checks: placed.failed });
        continue;
      }
      label = placed.label;
      if (placed.resolved) report.sidesResolved++;
      if (label.frames) report.aligned++;
      const old = existing.find((l) => sameDetail(l, label));
      if (old) {
        report.corroboratedByClaims++;
        addCorr(old.id, ev);
        continue;
      }
      const dup = labels.findIndex((l) => sameDetail(l, label));
      if (dup >= 0) {
        const d = labels[dup] as DetailLabel;
        report.merged++;
        labels[dup] = {
          ...d,
          confidence: Math.max(d.confidence, label.confidence),
          evidence: mergeEvidence(d.evidence ?? [], ev),
        };
        continue;
      }
      labels.push(label);
    }

    // Ids: from the item and the label's content, so a rerun gives an unchanged claim the same id.
    const withIds = labels.map((l) => {
      const { id: _id, evidence: _e, confidence: _c, note: _n, ...content } = l;
      const id = mintId("l", `${item.gid}\n${JSON.stringify(content)}`, taken);
      taken.add(id);
      // Several citations raise confidence a little (capped).
      const extra = Math.min(0.1, 0.05 * ((l.evidence?.length ?? 1) - 1));
      const confidence = Math.round(Math.min(MAX_CONFIDENCE, l.confidence + extra) * 100) / 100;
      return orderLabel({ ...l, id, confidence });
    });
    report.proposed += withIds.length;
    if (withIds.length === 0 && corr.size === 0) continue;
    review.push({
      gid: item.gid,
      kind: item.kind,
      name: item.name,
      context: item.context,
      labels: withIds,
      corroborates: [...corr].map(([label_id, evidence]) => ({ label_id, evidence })),
      clips: item.clips.map(({ instructor, instructional, episode, timestamp, text, score }) => ({
        instructor,
        instructional,
        episode,
        timestamp,
        text,
        score,
      })),
    });
  }
  report.corroboratedLabels = corroborated.size;
  return { review, report };
}
