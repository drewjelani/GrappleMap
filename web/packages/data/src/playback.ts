// Playback: what to animate for a position / transition / sequence, and the legacy timing.
//
// Timing (src/composer.js): non-`detailed` transitions get a midpoint inserted between every two
// keyframes (`double_frames`), then the player advances one keyframe per 100 ms, holds the first
// pose for 5 ticks and the last for 6 before looping. On top of that the drawn pose eases toward
// the ideal pose by 20% per rendered frame (`drag`), which rounds off the linear interpolation.
// The net effect is ~200 ms per stored keyframe of a normal transition, 100 ms on detailed ones.

import { followSteps, stepFrom, stepTransitions } from "./graph.ts";
import { ensureFrames, getPosition, getTransition } from "./load.ts";
import { canonicalReorientation, lerpPose, mirrorPose, orientCanonically, reorient, swapPlayers } from "./pose.ts";
import type { GrappleMapDb, Pose, PositionId, Step, TransitionId } from "./types.ts";

export const PLAYBACK_TIMING = Object.freeze({
  /** Time per (densified) keyframe at speed 1. */
  msPerKeyframe: 100,
  /** Hold on the first pose before playing. */
  holdStartMs: 500,
  /** Hold on the last pose before looping. */
  holdEndMs: 600,
  /** Fraction of the remaining distance the drawn pose moves per 60 Hz frame. */
  smoothingPer60HzFrame: 0.2,
});

export type PlaybackTiming = typeof PLAYBACK_TIMING;

/** Insert the midpoint between each pair of frames (composer.js `double_frames`). */
export function doubleFrames(frames: readonly Pose[]): Pose[] {
  const first = frames[0];
  if (!first) return [];
  const r: Pose[] = [first];
  for (let i = 1; i < frames.length; i++) {
    r.push(lerpPose(frames[i - 1] as Pose, frames[i] as Pose, 0.5));
    r.push(frames[i] as Pose);
  }
  return r;
}

/** What to play: one position, one transition (optionally reversed), or a sequence of steps. */
export type PlaybackTarget =
  | { kind: "position"; position: PositionId }
  | { kind: "transition"; transition: TransitionId; reverse?: boolean }
  | { kind: "steps"; steps: Step[] };

function targetSteps(target: PlaybackTarget): Step[] {
  if (target.kind === "position") return [];
  if (target.kind === "transition") return [{ transition: target.transition, reverse: target.reverse ?? false }];
  return target.steps;
}

/** The transitions whose frames `playbackFrames` needs for a target. */
export function targetTransitions(target: PlaybackTarget): TransitionId[] {
  return stepTransitions(targetSteps(target));
}

export interface PlaybackFramesOptions {
  /** Mirror left/right (the legacy "mirror" button and the uppercase view codes). */
  mirror?: boolean;
  /** Insert midpoints in non-detailed transitions to match the legacy pacing (default true). */
  densify?: boolean;
}

/**
 * Keyframes to play for a target, oriented the way the position pages and transition videos are
 * (upstream's src/mkpospages.cpp, removed from this fork): players swapped back if the start endpoint swaps them, then the start
 * pose put in canonical orientation (see `canonicalReorientation`), centred at x = z = 0.
 * Sequences are joined seamlessly (`followSteps`). A position yields a single keyframe.
 *
 * The transitions' frames must be loaded (`loadPlaybackFrames` does that first).
 */
export function playbackFrames(db: GrappleMapDb, target: PlaybackTarget, options: PlaybackFramesOptions = {}): Pose[] {
  let frames: Pose[];
  if (target.kind === "position") {
    frames = [orientCanonically(getPosition(db, target.position).pose)];
  } else {
    const steps = targetSteps(target);
    const first = steps[0];
    if (!first) return [];
    const densify = options.densify ?? true;
    const parts: Pose[] = [];
    // Densify per step so detailed and normal transitions keep their own pace.
    const joined = followSteps(db, steps, { center: false });
    let offset = 0;
    steps.forEach((s, i) => {
      const t = getTransition(db, s.transition);
      const n = t.frame_count;
      const seg = joined.slice(offset, offset + n);
      offset += n - 1;
      const dense = densify && !t.detailed ? doubleFrames(seg) : seg;
      if (i > 0) parts.pop();
      parts.push(...dense);
    });
    if (stepFrom(db, first).reorientation.swap_players) frames = parts.map(swapPlayers);
    else frames = parts;
    const start = frames[0] as Pose;
    const r = canonicalReorientation(start);
    frames = frames.map((f) => reorient(f, r));
  }
  return options.mirror ? frames.map(mirrorPose) : frames;
}

/** `playbackFrames` after loading the frames it needs. */
export async function loadPlaybackFrames(
  db: GrappleMapDb,
  target: PlaybackTarget,
  options: PlaybackFramesOptions = {},
): Promise<Pose[]> {
  await ensureFrames(db, targetTransitions(target));
  return playbackFrames(db, target, options);
}

/**
 * A single pose to show for a target before its frames are loaded: the position, or the first
 * step's start position as the transition begins (its endpoint reorientation applied), oriented
 * like the first frame of `playbackFrames`. Endpoints match frames within 4 cm, so this is a
 * faithful still. Null for an empty sequence.
 */
export function playbackPreview(
  db: GrappleMapDb,
  target: PlaybackTarget,
  options: PlaybackFramesOptions = {},
): Pose | null {
  const first = targetSteps(target)[0];
  let pose: Pose;
  if (target.kind === "position") {
    pose = orientCanonically(getPosition(db, target.position).pose);
  } else if (!first) {
    return null;
  } else {
    const from = stepFrom(db, first);
    pose = reorient(getPosition(db, from.position).pose, from.reorientation);
    if (from.reorientation.swap_players) pose = swapPlayers(pose);
    pose = reorient(pose, canonicalReorientation(pose));
  }
  return options.mirror ? mirrorPose(pose) : pose;
}

/**
 * Where each step starts in `playbackFrames` of a sequence (keyframe indices, densified the same
 * way), and the total keyframe count: step i spans keyframes starts[i] … starts[i + 1] (the
 * shared join frame belongs to both). For highlighting and seeking to the current step.
 */
export function stepKeyframeStarts(
  db: GrappleMapDb,
  steps: readonly Step[],
  options: Pick<PlaybackFramesOptions, "densify"> = {},
): { starts: number[]; count: number } {
  const densify = options.densify ?? true;
  const starts: number[] = [];
  let at = 0;
  for (const s of steps) {
    const t = getTransition(db, s.transition);
    starts.push(at);
    at += (densify && !t.detailed ? t.frame_count * 2 - 1 : t.frame_count) - 1;
  }
  return { starts, count: steps.length === 0 ? 0 : at + 1 };
}

/** Time (ms at speed 1) at which keyframe `index` is reached in playback (the inverse of `playbackProgress`). */
export function keyframeTime(index: number, timing: PlaybackTiming = PLAYBACK_TIMING): number {
  return timing.holdStartMs + index * timing.msPerKeyframe;
}

/** Total loop length in ms for `count` keyframes at speed 1. */
export function playbackDuration(count: number, timing: PlaybackTiming = PLAYBACK_TIMING): number {
  if (count <= 1) return 0;
  return timing.holdStartMs + (count - 1) * timing.msPerKeyframe + timing.holdEndMs;
}

/**
 * The ideal (unsmoothed) pose at time `ms` (at speed 1; multiply time by the speed). With
 * `loop`, time wraps around `playbackDuration`; otherwise it clamps to the last pose.
 */
export function samplePlayback(
  keyframes: readonly Pose[],
  ms: number,
  options: { loop?: boolean; timing?: PlaybackTiming } = {},
): Pose {
  const timing = options.timing ?? PLAYBACK_TIMING;
  const first = keyframes[0];
  if (!first) throw new RangeError("samplePlayback: no keyframes");
  if (keyframes.length === 1) return first;
  const total = playbackDuration(keyframes.length, timing);
  let t = (options.loop ?? true) ? ((ms % total) + total) % total : Math.min(Math.max(ms, 0), total);
  t -= timing.holdStartMs;
  if (t <= 0) return first;
  const f = t / timing.msPerKeyframe;
  const i = Math.floor(f);
  if (i >= keyframes.length - 1) return keyframes[keyframes.length - 1] as Pose;
  return lerpPose(keyframes[i] as Pose, keyframes[i + 1] as Pose, f - i);
}

/** Keyframe index (fractional) shown at time `ms`, for scrubbers. */
export function playbackProgress(count: number, ms: number, timing: PlaybackTiming = PLAYBACK_TIMING): number {
  if (count <= 1) return 0;
  const t = ms - timing.holdStartMs;
  return Math.min(Math.max(t / timing.msPerKeyframe, 0), count - 1);
}

/**
 * Easing factor for a frame that took `dtMs`: move the drawn pose this fraction of the way to the
 * ideal pose. Frame-rate independent version of the legacy 20%-per-frame drag.
 */
export function smoothingFactor(dtMs: number, timing: PlaybackTiming = PLAYBACK_TIMING): number {
  return 1 - (1 - timing.smoothingPer60HzFrame) ** (Math.max(dtMs, 0) / (1000 / 60));
}
