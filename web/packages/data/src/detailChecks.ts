// Labels against the pose: contradiction checks (`checkDetail`, `checkDetails`), candidate labels
// from posecodes (`proposeDetails`, never auto-accepted) and what a renderer draws for the labels
// active in a shown pose (`detailOverlay`). See doc/details-format.md "Pose checks".

import type { BodyPart, DetailLabel, DetailsDb, DetailTarget } from "./details.ts";
import type { ResolvedDetail } from "./detailText.ts";
import { BODY_REGIONS, type BodyRegion, GRIP_TYPES, type HandShape, type Side } from "./detailVocab.ts";
import { getPosition, getTransition } from "./load.ts";
import {
  type Capsule,
  type Contact,
  contactBetween,
  contactWithMat,
  giGeometry,
  headHeight,
  type LR,
  lateralSide,
  mediolateral,
  regionGeometry,
  POSECODE_THRESHOLDS as TH,
} from "./posecodes.ts";
import type { Role } from "./roles.ts";
import { type GrappleMapDb, Joint as J, type Pose, type PositionId, type TransitionId, type Vec3 } from "./types.ts";

export interface PoseCheck {
  /** What was checked ("contact", "inside", "head side", "low", …). */
  name: string;
  pass: boolean;
  /** The measurement, for reports ("gap 0.04 m", "t = 0.42"). */
  detail: string;
}

export interface DetailCheckResult {
  /** "contradiction": a check failed on most of the checked frames. "unchecked": nothing to check. */
  status: "ok" | "contradiction" | "unchecked";
  checks: PoseCheck[];
}

function targetGeometry(pose: Readonly<Pose>, targetPlayer: 0 | 1, t: DetailTarget): Capsule[] {
  if (t.kind === "body") return regionGeometry(pose[targetPlayer], t.region, t.side);
  if (t.kind === "gi") return giGeometry(pose[targetPlayer], t.garment, t.side);
  return [];
}

/** The contact between a label's part and its target in a pose (actor = the part's player index). */
export function detailContact(pose: Readonly<Pose>, actor: 0 | 1, part: BodyPart, target: DetailTarget): Contact {
  // A two-handed self-grip (gable, S-grip: "both hands" on "own hands"): one hand to the other.
  if (
    target.kind === "body" &&
    target.whose === "self" &&
    target.region === part.region &&
    BODY_REGIONS[part.region].paired
  )
    return contactBetween(
      regionGeometry(pose[actor], part.region, "left"),
      regionGeometry(pose[actor], part.region, "right"),
    );
  const a = regionGeometry(pose[actor], part.region, part.side);
  if (target.kind === "mat") return contactWithMat(a);
  const tp = target.whose === "self" ? actor : ((1 - actor) as 0 | 1);
  return contactBetween(a, targetGeometry(pose, tp, target));
}

const CLOSE_RELATIONS = new Set(["grip", "hook", "post", "frame", "pressure"]);

function centre(cs: readonly Capsule[]): Vec3 {
  const s: Vec3 = [0, 0, 0];
  for (const c of cs) for (let i = 0; i < 3; i++) s[i as 0 | 1 | 2] += ((c.a[i] as number) + (c.b[i] as number)) / 2;
  return [s[0] / cs.length, s[1] / cs.length, s[2] / cs.length];
}

/**
 * Where a part is, for inside/outside and side checks: one centre for a side, for "both" and for
 * midline regions; one per side for a paired part with side "unknown" (either may satisfy a check).
 */
function partCentres(player: Readonly<Pose[0]>, part: BodyPart): Vec3[] {
  if (part.side === "unknown" && BODY_REGIONS[part.region].paired)
    return (["left", "right"] as const).map((lr) => centre(regionGeometry(player, part.region, lr)));
  const side = part.side === "left" || part.side === "right" ? part.side : undefined;
  return [centre(regionGeometry(player, part.region, side))];
}

/** The checks for one label in one pose (sides and players in the pose's own terms). */
function checksInPose(
  pose: Readonly<Pose>,
  actor: 0 | 1,
  label: Pick<DetailLabel, "part" | "relation" | "target" | "modifiers">,
): PoseCheck[] {
  const out: PoseCheck[] = [];
  const { part, relation, target } = label;
  const mods = label.modifiers ?? [];
  const other = (1 - actor) as 0 | 1;
  const tp = target.kind === "mat" ? null : target.whose === "self" ? actor : other;
  const m = (x: number) => `${x.toFixed(2)} m`;

  // Contact / proximity.
  if (relation !== "inside" && relation !== "outside") {
    const c = detailContact(pose, actor, part, target);
    if (target.kind === "mat") out.push({ name: "on the mat", pass: c.gap <= TH.mat, detail: `height ${m(c.gap)}` });
    else {
      const limit = CLOSE_RELATIONS.has(relation) ? TH.contact : TH.near;
      out.push({ name: "contact", pass: c.gap <= limit, detail: `gap ${m(c.gap)} (≤ ${m(limit)})` });
    }
  }

  // Inside / outside a left/right pair (a foot inside the hips, hooks inside the thighs).
  const inside = relation === "inside" || mods.includes("inside");
  const outside = relation === "outside" || mods.includes("outside");
  if ((inside || outside) && target.kind === "body" && tp !== null && BODY_REGIONS[target.region].paired) {
    const verdicts = partCentres(pose[actor], part).map((p) => {
      const ml = mediolateral(pose[tp], target.region, p, TH.medialMargin);
      const pass = inside
        ? ml.position === "inside"
        : target.side === "left" || target.side === "right"
          ? ml.position === `outside-${target.side}`
          : ml.position !== "inside";
      return { pass, detail: `t = ${ml.t.toFixed(2)} (${ml.position})` };
    });
    const v = verdicts.find((x) => x.pass) ?? verdicts[0];
    if (v) out.push({ name: inside ? "inside" : "outside", ...v });
  }

  // Which side of a midline region (the head is on the left side of the neck, …).
  if (
    target.kind === "body" &&
    tp !== null &&
    !BODY_REGIONS[target.region].paired &&
    (target.side === "left" || target.side === "right")
  ) {
    const verdicts = partCentres(pose[actor], part).map((p) => {
      const ls = lateralSide(pose[tp], p);
      return { pass: ls.side === target.side, detail: `${ls.side} (${m(ls.offset)})` };
    });
    const v = verdicts.find((x) => x.pass) ?? verdicts[0];
    if (v) out.push({ name: "side", ...v });
  }

  // Head height.
  if (part.region === "head" || part.region === "face" || part.region === "ear") {
    const hh = headHeight(pose[actor], pose[other]);
    if (mods.includes("mat_side"))
      out.push({ name: "head on the mat side", pass: hh.aboveMat <= TH.headLow, detail: `head at ${m(hh.aboveMat)}` });
    if (mods.includes("low"))
      out.push({
        name: "head low",
        pass: hh.aboveMat <= TH.headLow || (hh.belowShoulders ?? 0) > 0,
        detail: `head at ${m(hh.aboveMat)}, ${m(hh.belowShoulders ?? 0)} below the other's shoulders`,
      });
    if (mods.includes("high"))
      out.push({
        name: "head high",
        pass: (hh.belowShoulders ?? 0) < 0,
        detail: `${m(-(hh.belowShoulders ?? 0))} above`,
      });
    if (mods.includes("ear_to_ear")) {
      const c = contactBetween(regionGeometry(pose[actor], "head"), regionGeometry(pose[other], "head"));
      out.push({ name: "ear to ear", pass: c.gap <= TH.earToEar, detail: `gap ${m(c.gap)}` });
    }
  }
  return out;
}

/**
 * Check a label against poses (a position's pose, or the keyframes of a transition label's
 * interval) with the label's player at index `actor`. A check counts as passed if it passes
 * in at least half the poses; any failed check makes the label a contradiction.
 */
export function checkDetail(
  label: Pick<DetailLabel, "part" | "relation" | "target" | "modifiers">,
  poses: readonly Readonly<Pose>[],
  actor: 0 | 1,
): DetailCheckResult {
  const per = poses.map((p) => checksInPose(p, actor, label));
  const first = per[0];
  if (!first || first.length === 0) return { status: "unchecked", checks: [] };
  const checks = first.map((c, i) => {
    const passes = per.filter((cs) => cs[i]?.pass).length;
    const pass = passes * 2 >= per.length;
    const detail = per.length > 1 ? `${passes}/${per.length} frames; first: ${c.detail}` : c.detail;
    return { name: c.name, pass, detail };
  });
  return { status: checks.every((c) => c.pass) ? "ok" : "contradiction", checks };
}

export interface DetailCheckReport {
  entity: PositionId | TransitionId;
  label: DetailLabel;
  result: DetailCheckResult;
  /** The label keeps a contradiction on purpose (`pose_check_override`). */
  overridden: boolean;
}

/** Poses a label applies to, as stored, and its player's index in them. Transition frames must be loaded. */
export function labelPoses(
  db: GrappleMapDb,
  entity: { kind: "position"; id: PositionId } | { kind: "transition"; id: TransitionId },
  label: DetailLabel,
): { poses: Pose[]; actor: 0 | 1 } {
  if (entity.kind === "position")
    return { poses: [getPosition(db, entity.id).pose], actor: label.player === "top" ? 0 : 1 };
  const t = getTransition(db, entity.id);
  const frames = db.loadedFrames(t.id);
  if (!frames) throw new Error(`frames of ${t.id} are not loaded`);
  const [a, b] = label.frames ?? [0, t.frame_count - 1];
  const actor = (label.player === "top") !== t.from.reorientation.swap_players ? 0 : 1;
  return { poses: frames.slice(a, b + 1), actor };
}

/** Check every label (transition frames must be loaded). Reports contradictions and unchecked labels. */
export function checkDetails(db: GrappleMapDb, details: DetailsDb): DetailCheckReport[] {
  const out: DetailCheckReport[] = [];
  const run = (entity: Parameters<typeof labelPoses>[1], labels: readonly DetailLabel[]) => {
    for (const label of labels) {
      const { poses, actor } = labelPoses(db, entity, label);
      out.push({
        entity: entity.id,
        label,
        result: checkDetail(label, poses, actor),
        overridden: !!label.pose_check_override,
      });
    }
  };
  for (const id of details.positionIds) run({ kind: "position", id }, details.position(id));
  for (const id of details.transitionIds) run({ kind: "transition", id }, details.transition(id));
  return out;
}

// ── proposals ──────────────────────────────────────────────────────────────────────────────

/** A candidate label from posecodes: no id, status draft, source posecode. Never auto-accepted. */
export type ProposedDetail = Omit<DetailLabel, "id" | "frames">;

const GRIP_TARGETS: readonly BodyRegion[] = [
  "wrist",
  "forearm",
  "upper_arm",
  "neck",
  "head",
  "ankle",
  "shin",
  "knee",
  "thigh",
];
const HOOK_TARGETS: readonly BodyRegion[] = ["thigh", "hip", "knee", "waist"];

function nearest(pose: Readonly<Pose>, actor: 0 | 1, part: BodyPart, regions: readonly BodyRegion[]) {
  const other = (1 - actor) as 0 | 1;
  let best: { region: BodyRegion; side?: LR; gap: number } | null = null;
  for (const region of regions)
    for (const side of BODY_REGIONS[region].paired ? (["left", "right"] as const) : [undefined]) {
      const c = contactBetween(
        regionGeometry(pose[actor], part.region, part.side),
        regionGeometry(pose[other], region, side),
      );
      if (!best || c.gap < best.gap) best = side ? { region, side, gap: c.gap } : { region, gap: c.gap };
    }
  return best;
}

/**
 * Candidate labels for a pose (players as stored: index 0 has role `roles[0]`), from geometry
 * alone: hands touching the other player (grips), hands on the mat (posts), feet inside the other
 * player's hips or thighs (hooks), heads beside or below the other player's (head placement).
 * Low confidence; the relation and grip type are guesses. For drafting and review only.
 */
export function proposeDetails(
  pose: Readonly<Pose>,
  roles: readonly [Role, Role] = ["top", "bottom"],
): ProposedDetail[] {
  const out: ProposedDetail[] = [];
  const base = { confidence: 0.3, source: { kind: "posecode" } as const, status: "draft" as const };
  for (const actor of [0, 1] as const) {
    const player = roles[actor];
    for (const side of ["left", "right"] as const) {
      const hand: BodyPart = { region: "hand", side };
      const n = nearest(pose, actor, hand, GRIP_TARGETS);
      if (n && n.gap <= TH.contact * 0.6) {
        const grip =
          n.region === "wrist" ? "wrist_control" : n.region === "neck" || n.region === "head" ? "collar_tie" : "c_grip";
        out.push({
          ...base,
          player,
          part: hand,
          relation: "grip",
          grip,
          target: { kind: "body", whose: "opponent", ...pickSide(n) },
        });
      } else if (contactWithMat(regionGeometry(pose[actor], "hand", side)).gap <= TH.mat * 0.5) {
        out.push({ ...base, player, part: hand, relation: "post", target: { kind: "mat" } });
      }
      const foot: BodyPart = { region: "foot", side };
      const f = nearest(pose, actor, foot, HOOK_TARGETS);
      if (f && f.gap <= TH.contact * 0.6 && BODY_REGIONS[f.region].paired) {
        const ml = mediolateral(
          pose[1 - actor] as Pose[0],
          f.region,
          centre(regionGeometry(pose[actor], "foot", side)),
          0,
        );
        if (ml.position === "inside")
          out.push({
            ...base,
            player,
            part: foot,
            relation: "hook",
            modifiers: ["inside"],
            target: { kind: "body", whose: "opponent", ...pickSide(f) },
          });
      }
    }
    const other = (1 - actor) as 0 | 1;
    const head = contactBetween(regionGeometry(pose[actor], "head"), regionGeometry(pose[other], "head"));
    if (head.gap <= TH.contact) {
      const ls = lateralSide(pose[other], pose[actor][J.Head] as Vec3);
      const hh = headHeight(pose[actor], pose[other]);
      const modifiers = [
        ...(hh.aboveMat <= TH.headLow ? (["low"] as const) : []),
        ...(head.gap <= TH.earToEar ? (["ear_to_ear"] as const) : []),
      ];
      out.push({
        ...base,
        player,
        part: { region: "head" },
        relation: "head_position",
        ...(modifiers.length > 0 ? { modifiers: [...modifiers] } : {}),
        target:
          ls.side === "center"
            ? { kind: "body", whose: "opponent", region: "head" }
            : { kind: "body", whose: "opponent", region: "head", side: ls.side },
      });
    }
  }
  return out;
}

function pickSide(n: { region: BodyRegion; side?: LR }): { region: BodyRegion; side?: Side } {
  return n.side ? { region: n.region, side: n.side } : { region: n.region };
}

// ── rendering ──────────────────────────────────────────────────────────────────────────────

/** What a renderer draws for the labels active in a shown pose (`detailOverlay`). */
export interface DetailOverlay {
  /** Hands drawn with fingers and thumb (one entry per hand; a highlighted label wins). */
  hands: { player: 0 | 1; side: LR; shape: HandShape; highlighted: boolean; palmToward?: Vec3 }[];
  /** Feet in a hook or inside/outside label. */
  feet: { player: 0 | 1; side: LR; highlighted: boolean }[];
  /** Heads in a head-placement label. */
  heads: { player: 0 | 1; highlighted: boolean }[];
  /** Contact points of the active labels. */
  markers: { id: string; point: Vec3; highlighted: boolean }[];
}

/** Whether a resolved label is active at a (fractional) shown keyframe index. */
export function detailActive(d: Pick<ResolvedDetail, "keyframes">, progress: number): boolean {
  return d.keyframes === null || (progress >= d.keyframes[0] - 0.5 && progress <= d.keyframes[1] + 0.5);
}

const HAND_REGIONS: ReadonlySet<BodyRegion> = new Set(["hand", "wrist"]);
const FOOT_REGIONS: ReadonlySet<BodyRegion> = new Set(["foot", "heel", "ankle"]);

function handShapeFor(l: DetailLabel, region: BodyRegion): HandShape | null {
  if (l.hand_shape) return l.hand_shape;
  if (!HAND_REGIONS.has(region)) return null;
  if (l.grip) return GRIP_TYPES[l.grip].hand;
  if (l.relation === "post" || l.relation === "frame") return "post";
  if (l.relation === "pressure" || l.relation === "wrap" || l.relation === "underhook" || l.relation === "overhook")
    return "cup";
  return "open";
}

/** The hands/feet a label's side names: none for "unknown" (no side-specific cue is drawn). */
function lrs(side: Side | undefined): LR[] {
  if (side === "unknown") return [];
  return side === "left" || side === "right" ? [side] : ["left", "right"];
}

/**
 * The overlay for the labels active at keyframe `progress` (null = all) in a shown pose: hand
 * shapes, highlighted feet and heads, and contact markers (highlighted for the label with id
 * `highlight`). `labels` are resolved for the same display (`resolveDetails`).
 */
export function detailOverlay(
  pose: Readonly<Pose>,
  labels: readonly ResolvedDetail[],
  progress: number | null,
  highlight: string | null = null,
): DetailOverlay {
  const o: DetailOverlay = { hands: [], feet: [], heads: [], markers: [] };
  const hands = new Map<string, DetailOverlay["hands"][number]>();
  const feet = new Map<string, DetailOverlay["feet"][number]>();
  const heads = new Map<number, DetailOverlay["heads"][number]>();
  for (const d of labels) {
    if (progress !== null && !detailActive(d, progress)) continue;
    const l = d.label;
    const hl = l.id === highlight;
    const contact = detailContact(pose, d.player, d.part, d.target);
    if (Number.isFinite(contact.gap)) o.markers.push({ id: l.id, point: contact.point, highlighted: hl });
    const shape = handShapeFor(l, d.part.region);
    if (shape)
      for (const side of lrs(d.part.side)) {
        const key = `${d.player}${side}`;
        const prev = hands.get(key);
        if (prev && (prev.highlighted || !hl)) continue;
        const knuckles = pose[d.player][side === "left" ? J.LeftHand : J.RightHand] as Vec3;
        const palmToward: Vec3 | undefined =
          d.target.kind === "mat"
            ? [0, -1, 0]
            : [contact.point[0] - knuckles[0], contact.point[1] - knuckles[1], contact.point[2] - knuckles[2]];
        hands.set(key, { player: d.player, side, shape, highlighted: hl, palmToward });
      }
    const footCue =
      FOOT_REGIONS.has(d.part.region) &&
      (l.relation === "hook" ||
        l.relation === "inside" ||
        l.relation === "outside" ||
        !!l.modifiers?.some((m) => m === "inside" || m === "outside"));
    if (footCue)
      for (const side of lrs(d.part.side)) {
        const key = `${d.player}${side}`;
        if (!feet.get(key)?.highlighted) feet.set(key, { player: d.player, side, highlighted: hl });
      }
    if (l.relation === "head_position" || d.part.region === "head")
      if (!heads.get(d.player)?.highlighted) heads.set(d.player, { player: d.player, highlighted: hl });
  }
  o.hands = [...hands.values()];
  o.feet = [...feet.values()];
  o.heads = [...heads.values()];
  return o;
}
