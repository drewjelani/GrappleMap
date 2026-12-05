import {
  applyViewToPose,
  type GrappleMapDb,
  orientCanonically,
  type PlaybackTarget,
  type Pose,
  playbackFrames,
  type View,
} from "@grapplemap/data";
import { useMemo } from "react";

/** `PlaybackTarget` plus an arbitrary pose (shown canonically oriented). */
export type FramesTarget = PlaybackTarget | { kind: "pose"; pose: Pose };

function targetKey(t: FramesTarget): string {
  switch (t.kind) {
    case "position":
      return `p${t.node}`;
    case "transition":
      return `t${t.reverse ? "-" : ""}${t.transition}`;
    case "steps":
      return `s${t.steps.map((s) => (s.reverse ? -s.transition - 1 : s.transition)).join(",")}`;
    case "pose":
      return "pose";
  }
}

/**
 * Memoized `playbackFrames` for a target and view (the view's mirroring is applied here).
 * Recomputes only when the db, the target's content or the view changes.
 */
export function useGrappleMapFrames(db: GrappleMapDb, target: FramesTarget, view: View): Pose[] {
  const key = targetKey(target);
  const pose = target.kind === "pose" ? target.pose : null;
  // biome-ignore lint/correctness/useExhaustiveDependencies: `key` captures the target's content
  return useMemo(() => {
    if (target.kind === "pose") return [applyViewToPose(orientCanonically(target.pose), view)];
    return playbackFrames(db, target, { mirror: view.mirror });
  }, [db, key, pose, view.mirror]);
}
