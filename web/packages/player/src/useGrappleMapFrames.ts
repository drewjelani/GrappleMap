import {
  applyViewToPose,
  ensureFrames,
  type GrappleMapDb,
  orientCanonically,
  type PlaybackTarget,
  type Pose,
  playbackFrames,
  playbackPreview,
  targetTransitions,
  type View,
} from "@grapplemap/data";
import { useEffect, useMemo, useState } from "react";

/** `PlaybackTarget` plus an arbitrary pose (shown canonically oriented). */
export type FramesTarget = PlaybackTarget | { kind: "pose"; pose: Pose };

function targetKey(t: FramesTarget): string {
  switch (t.kind) {
    case "position":
      return `p${t.position}`;
    case "transition":
      return `t${t.reverse ? "-" : ""}${t.transition}`;
    case "steps":
      return `s${t.steps.map((s) => (s.reverse ? `-${s.transition}` : s.transition)).join(",")}`;
    case "pose":
      return "pose";
  }
}

export interface FramesOptions {
  /**
   * Fetch the transitions' frames if they aren't loaded yet (default true). Until they are, the
   * result is a single still (`playbackPreview`). Thumbnails pass false until they need to animate.
   */
  load?: boolean;
}

/**
 * Memoized `playbackFrames` for a target and view (the view's mirroring is applied here). Frames
 * are loaded lazily (`db.frames`); until then this returns the target's first pose as a still.
 * Recomputes only when the db, the target's content, the view's mirroring or the frames change.
 */
export function useGrappleMapFrames(
  db: GrappleMapDb,
  target: FramesTarget,
  view: View,
  options: FramesOptions = {},
): Pose[] {
  const load = options.load ?? true;
  const key = targetKey(target);
  const pose = target.kind === "pose" ? target.pose : null;
  // biome-ignore lint/correctness/useExhaustiveDependencies: `key` captures the target's content
  const needed = useMemo(() => (target.kind === "pose" ? [] : targetTransitions(target)), [key]);
  const [, setLoaded] = useState(0);
  const ready = needed.every((id) => db.loadedFrames(id) !== undefined);

  useEffect(() => {
    if (!load || ready) return;
    let live = true;
    ensureFrames(db, needed).then(
      () => {
        if (live) setLoaded((n) => n + 1);
      },
      (e: unknown) => console.error("GrappleMap: could not load frames", e),
    );
    return () => {
      live = false;
    };
  }, [db, needed, load, ready]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `key` captures the target's content
  return useMemo(() => {
    if (target.kind === "pose") return [applyViewToPose(orientCanonically(target.pose), view)];
    if (ready) return playbackFrames(db, target, { mirror: view.mirror });
    const still = playbackPreview(db, target, { mirror: view.mirror });
    return still ? [still] : [];
  }, [db, key, pose, view.mirror, ready]);
}
