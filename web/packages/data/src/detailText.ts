// Labels as shown: resolved to the players, sides and keyframes of what a player displays
// (`resolveDetails`, matching `playbackFrames`), and in plain language (`describeDetail`).

import type { BodyPart, DetailEvidence, DetailLabel, DetailsDb, DetailTarget } from "./details.ts";
import {
  BODY_REGIONS,
  GI_TARGETS,
  GRIP_TYPES,
  HAND_SHAPES,
  MODIFIERS,
  type Modifier,
  RELATIONS,
  type Side,
  SOURCE_KINDS,
} from "./detailVocab.ts";
import { stepFrom } from "./graph.ts";
import { getPosition, getTransition } from "./load.ts";
import type { PlaybackTarget } from "./playback.ts";
import { canonicalReorientation, reorient, swapPlayers } from "./pose.ts";
import { otherRole, type Role } from "./roles.ts";
import type { GrappleMapDb, Pose } from "./types.ts";

/** A label mapped onto what a player shows. */
export interface ResolvedDetail {
  label: DetailLabel;
  /** Player index in the shown frames (0 = red = top at the start of what is shown). */
  player: 0 | 1;
  /** The label's player's role at the start of what is shown. */
  role: Role;
  /** The body part with its side as shown (flipped when the display is mirrored). */
  part: BodyPart;
  /** The target with its side as shown. */
  target: DetailTarget;
  /** The target's player index in the shown frames (null for the mat). */
  targetPlayer: 0 | 1 | null;
  /** Shown keyframe indices (densified, reversed) the label covers; null = the whole time. */
  keyframes: [number, number] | null;
  /** Plain-language text ("Top: right hand, C-grip on bottom's left wrist"). */
  text: string;
}

export function flipSide(side: Side | undefined, mirrored: boolean): Side | undefined {
  if (!mirrored || (side !== "left" && side !== "right")) return side;
  return side === "left" ? "right" : "left";
}

function flipPart(p: BodyPart, mirrored: boolean): BodyPart {
  const side = flipSide(p.side, mirrored);
  return side === undefined ? { region: p.region } : { region: p.region, side };
}

function flipTarget(t: DetailTarget, mirrored: boolean): DetailTarget {
  if (t.kind === "mat") return t;
  const side = flipSide(t.side, mirrored);
  const { side: _old, ...rest } = t;
  return side === undefined ? rest : { ...rest, side };
}

/**
 * How `playbackFrames` turns the stored data into what is shown: whether the stored player 0
 * ends up as shown player 1 (`swapped`), and whether the shown frames are a mirror image of the
 * stored ones (canonical orientation plus the view's mirroring). Uses the loaded keyframes if
 * there are any, else the start position (as `playbackPreview` does).
 */
export function playbackOrientation(
  db: GrappleMapDb,
  target: PlaybackTarget,
  options: { mirror?: boolean } = {},
): { swapped: boolean; mirrored: boolean } {
  const view = options.mirror ?? false;
  if (target.kind === "position") {
    const r = canonicalReorientation(getPosition(db, target.position).pose);
    return { swapped: false, mirrored: r.mirror !== view };
  }
  const first =
    target.kind === "transition"
      ? { transition: target.transition, reverse: target.reverse ?? false }
      : target.steps[0];
  if (!first) return { swapped: false, mirrored: view };
  const from = stepFrom(db, first);
  const frames = db.loadedFrames(first.transition);
  let start: Pose;
  if (frames) start = (first.reverse ? frames[frames.length - 1] : frames[0]) as Pose;
  else start = reorient(getPosition(db, from.position).pose, from.reorientation);
  const swapped = from.reorientation.swap_players;
  if (swapped) start = swapPlayers(start);
  return { swapped, mirrored: canonicalReorientation(start).mirror !== view };
}

/**
 * The labels of a position or a single transition (step), mapped onto what `playbackFrames`
 * shows for it with the given mirroring. Sequences (`steps`) have none.
 */
export function resolveDetails(
  db: GrappleMapDb,
  details: DetailsDb,
  target: PlaybackTarget,
  options: { mirror?: boolean; densify?: boolean } = {},
): ResolvedDetail[] {
  if (target.kind === "steps") return [];
  const { swapped, mirrored } = playbackOrientation(db, target, options);
  if (target.kind === "position") {
    return details.position(target.position).map((label) => {
      const player = label.player === "top" ? 0 : 1;
      return resolved(label, player, label.player, mirrored, null);
    });
  }
  const t = getTransition(db, target.transition);
  const reverse = target.reverse ?? false;
  const dense = (options.densify ?? true) && !t.detailed;
  const n = t.frame_count;
  return details.transition(t.id).map((label) => {
    // Stored player of the label's role (role in `from`), then as shown.
    const stored = (label.player === "top") !== t.from.reorientation.swap_players ? 0 : 1;
    const player = (swapped ? 1 - stored : stored) as 0 | 1;
    const [a, b] = label.frames ?? [0, n - 1];
    let range: [number, number] = reverse ? [n - 1 - b, n - 1 - a] : [a, b];
    if (dense) range = [range[0] * 2, range[1] * 2];
    const whole = label.frames === undefined || (a === 0 && b === n - 1);
    return resolved(label, player, player === 0 ? "top" : "bottom", mirrored, whole ? null : range);
  });
}

function resolved(
  label: DetailLabel,
  player: 0 | 1,
  role: Role,
  mirrored: boolean,
  keyframes: [number, number] | null,
): ResolvedDetail {
  const part = flipPart(label.part, mirrored);
  const target = flipTarget(label.target, mirrored);
  const targetPlayer = target.kind === "mat" ? null : target.whose === "self" ? player : ((1 - player) as 0 | 1);
  return {
    label,
    player,
    role,
    part,
    target,
    targetPlayer,
    keyframes,
    text: describeDetail({ ...label, part, target }, role),
  };
}

// ── plain language ──────────────────────────────────────────────────────────────────────────

const ROLE_WORD: Record<Role, string> = { top: "Top", bottom: "Bottom" };

function sideWord(side: Side | undefined): string {
  return side === "left" || side === "right" ? `${side} ` : "";
}

/** "right hand", "both hands", "head", "left side of the neck"; "hand" when the side is unknown. */
export function partWords(p: BodyPart): string {
  const name = BODY_REGIONS[p.region].label;
  if (p.side === "both") return `both ${BODY_REGIONS[p.region].paired ? plural(name) : name}`;
  if (!BODY_REGIONS[p.region].paired && (p.side === "left" || p.side === "right"))
    return `${p.side} side of the ${name}`;
  return `${sideWord(p.side)}${name}`;
}

function plural(w: string): string {
  return w.endsWith("foot") ? w.replace(/foot$/, "feet") : `${w}s`;
}

/** "bottom's left wrist", "own right wrist", "bottom's collar (left side)", "the mat". */
export function targetWords(t: DetailTarget, role: Role): string {
  if (t.kind === "mat") return "the mat";
  const owner = t.whose === "self" ? "own" : `${otherRole(role)}'s`;
  if (t.kind === "gi") {
    const g = GI_TARGETS[t.garment].label;
    return t.side === "left" || t.side === "right" ? `${owner} ${t.side} ${g}` : `${owner} ${g}`;
  }
  if (!BODY_REGIONS[t.region].paired && (t.side === "left" || t.side === "right"))
    return `the ${t.side} side of ${owner === "own" ? "own" : owner} ${BODY_REGIONS[t.region].label}`;
  return `${owner} ${partWords({ region: t.region, ...(t.side ? { side: t.side } : {}) })}`;
}

function modifierWords(ms: readonly Modifier[] | undefined, skip: readonly Modifier[] = []): string {
  const ws = (ms ?? []).filter((m) => !skip.includes(m)).map((m) => MODIFIERS[m].label);
  return ws.length > 0 ? ` ${ws.join(", ")}` : "";
}

/**
 * A label in plain language from `role`'s point of view (the label's own sides):
 * "Top: right hand, C-grip on bottom's left wrist", "Top: head low on the mat side, beside
 * bottom's right arm", "Bottom: left heel, hook inside top's left thigh".
 */
export function describeDetail(label: DetailLabel, role: Role = label.player): string {
  const who = ROLE_WORD[role];
  const part = partWords(label.part);
  const target = targetWords(label.target, role);
  const mods = label.modifiers;
  switch (label.relation) {
    case "grip": {
      const grip = label.grip ? GRIP_TYPES[label.grip].label : "grip";
      const t = label.target;
      if (t.kind === "body" && t.whose === "self" && t.region === label.part.region && label.part.side === "both")
        return `${who}: ${part} clasped, ${grip}${modifierWords(mods)}`;
      return `${who}: ${part}, ${grip}${modifierWords(mods)} on ${target}`;
    }
    case "head_position":
      return `${who}: ${part}${modifierWords(mods)}, beside ${target}`;
    case "hook": {
      const where = mods?.includes("inside") ? "inside" : mods?.includes("outside") ? "outside" : "on";
      return `${who}: ${part}, hook${modifierWords(mods, ["inside", "outside"])} ${where} ${target}`;
    }
    case "post":
      return `${who}: ${part}, posted${modifierWords(mods)} on ${target}`;
    case "frame":
      return `${who}: ${part}, frame${modifierWords(mods)} against ${target}`;
    case "pressure":
      return `${who}: ${part}, pressure${modifierWords(mods)} on ${target}`;
    case "underhook":
    case "overhook":
      return `${who}: ${part}, ${RELATIONS[label.relation].label}${modifierWords(mods)} on ${target}`;
    case "inside":
    case "outside":
      return `${who}: ${part}${modifierWords(mods)} ${label.relation} ${target}`;
    case "wrap":
      return `${who}: ${part}, wrapped${modifierWords(mods)} around ${target}`;
  }
}

const clock = (x: number) => {
  const h = Math.floor(x / 3600);
  const m = Math.floor((x % 3600) / 60);
  const sec = String(Math.floor(x % 60)).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
};

/** A citation in words: "Instructor, Title, S01E04 @ 3:11–3:40". */
export function citationWords(e: DetailEvidence): string {
  const who = e.instructor ? `${e.instructor}, ` : "";
  return `${who}${e.instructional}${e.episode ? `, ${e.episode}` : ""} @ ${clock(e.t_start)}–${clock(e.t_end)}`;
}

/** The label's citations: `evidence`, or a format 1 inline instructional citation. */
export function detailCitations(label: DetailLabel): DetailEvidence[] {
  const s = label.source;
  const inline: DetailEvidence[] =
    s.kind === "instructional" && s.instructional !== undefined
      ? [
          {
            instructional: s.instructional,
            ...(s.episode !== undefined ? { episode: s.episode } : {}),
            t_start: s.t_start ?? 0,
            t_end: s.t_end ?? s.t_start ?? 0,
          },
        ]
      : [];
  return [...inline, ...(label.evidence ?? [])];
}

/** "agent draft", "Title, S01 @ 12:34–13:05 (+2 more)", "agent draft, 2 citations", … for badges. */
export function sourceWords(label: DetailLabel): string {
  const cites = detailCitations(label);
  const more = (n: number) => (n > 0 ? ` (+${n} more)` : "");
  const first = cites[0];
  if (label.source.kind === "instructional" && first) return `${citationWords(first)}${more(cites.length - 1)}`;
  const base = SOURCE_KINDS[label.source.kind].label;
  return cites.length > 0 ? `${base}, ${cites.length} citation${cites.length > 1 ? "s" : ""}` : base;
}

/** Everything search should match for a label: its text, vocabulary terms, note. Lowercase. */
export function detailSearchText(label: DetailLabel): string {
  const parts = [describeDetail(label), RELATIONS[label.relation].label, ...(RELATIONS[label.relation].terms ?? [])];
  if (label.grip) parts.push(GRIP_TYPES[label.grip].label, ...(GRIP_TYPES[label.grip].terms ?? []));
  if (label.hand_shape) parts.push(HAND_SHAPES[label.hand_shape].label, ...(HAND_SHAPES[label.hand_shape].terms ?? []));
  for (const m of label.modifiers ?? []) parts.push(MODIFIERS[m].label, ...(MODIFIERS[m].terms ?? []));
  if (label.note) parts.push(label.note);
  return parts.join(" | ").toLowerCase();
}
