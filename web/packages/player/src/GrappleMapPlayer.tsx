import {
  DEFAULT_VIEW,
  type DetailsDb,
  type GrappleMapDb,
  type PlaybackTarget,
  type Pose,
  type PositionId,
  resolveDetails,
  type Step,
  type TransitionId,
  type View,
} from "@grapplemap/data";
import { Canvas } from "@react-three/fiber";
import { type CSSProperties, useMemo } from "react";
import { GrappleMapScene, type PlaybackClock, type SceneDetails } from "./GrappleMapScene.tsx";
import { useGrappleMapFrames } from "./useGrappleMapFrames.ts";

interface CommonProps {
  db: GrappleMapDb;
  /** Camera heading and mirroring (default: the search page's "e"). */
  view?: View;
  /** Orbit/zoom with mouse and touch. Default true. */
  controls?: boolean;
  /** One finger scrolls the page on touch screens, two fingers orbit (see `GrappleMapScene`). */
  touchScroll?: boolean;
  /** Change to reset the camera to the view's preset. */
  resetKey?: unknown;
  className?: string;
  style?: CSSProperties;
  /**
   * Detail labels (details.json) to draw on what is shown: hand shapes, head and foot cues and
   * contact markers (opt-in; omit for the plain figures). Positions and single transitions only.
   */
  details?: DetailsDb;
  /** Id of a label to highlight. */
  highlightDetail?: string | null;
  /** Draw contact markers (default true). */
  detailMarkers?: boolean;
}

/** `SceneDetails` for a target as shown (null without `details`). */
function useSceneDetails(
  db: GrappleMapDb,
  target: PlaybackTarget | null,
  view: View,
  frames: readonly Pose[],
  props: Pick<CommonProps, "details" | "highlightDetail" | "detailMarkers">,
): SceneDetails | undefined {
  const { details, highlightDetail = null, detailMarkers = true } = props;
  const key = target ? JSON.stringify(target) : "";
  // `frames` changes when the keyframes arrive, which can change the orientation used.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `key` captures the target's content
  const labels = useMemo(
    () => (details && target ? resolveDetails(db, details, target, { mirror: view.mirror }) : null),
    [db, details, key, view.mirror, frames],
  );
  return useMemo(
    () => (labels ? { labels, highlight: highlightDetail, markers: detailMarkers } : undefined),
    [labels, highlightDetail, detailMarkers],
  );
}

/** Exactly one of `transition`, `position` or `steps` selects what to play. */
export type GrappleMapPlayerProps = CommonProps & {
  playing?: boolean;
  /** Speed multiplier, 1 = legacy pace. */
  speed?: number;
  loop?: boolean;
  /** Camera glides after the players (for long sequences); see `GrappleMapScene`. */
  follow?: boolean;
  /** Shared playback position, for scrubbers (see `GrappleMapScene`). */
  clock?: PlaybackClock;
} & (
    | { transition: TransitionId; reverse?: boolean; position?: never; steps?: never }
    | { position: PositionId; transition?: never; reverse?: never; steps?: never }
    | { steps: Step[]; transition?: never; reverse?: never; position?: never }
  );

/**
 * A self-contained canvas playing a transition, a sequence of steps, or showing a position. The
 * transitions' frames are fetched on mount (`db.frames`); the first pose shows meanwhile.
 */
export function GrappleMapPlayer(props: GrappleMapPlayerProps) {
  const { db, view = DEFAULT_VIEW, playing = true, speed = 1, loop = true, controls = true, follow = false } = props;
  const target =
    props.steps !== undefined
      ? ({ kind: "steps", steps: props.steps } as const)
      : props.transition !== undefined
        ? ({ kind: "transition", transition: props.transition, reverse: props.reverse ?? false } as const)
        : ({ kind: "position", position: props.position } as const);
  const frames = useGrappleMapFrames(db, target, view);
  const details = useSceneDetails(db, target, view, frames, props);
  return (
    <Canvas className={props.className} style={props.style} dpr={[1, 2]}>
      <GrappleMapScene
        frames={frames}
        details={details}
        view={view}
        playing={playing}
        speed={speed}
        loop={loop}
        controls={controls}
        follow={follow}
        touchScroll={props.touchScroll}
        resetKey={props.resetKey}
        clock={props.clock}
      />
    </Canvas>
  );
}

export type GrappleMapPoseProps = CommonProps &
  ({ position: PositionId; pose?: never } | { pose: Pose; position?: never });

/**
 * A static pose (a position by id, or any pose). Renders on demand only (no animation loop), so
 * idle instances cost nothing per frame.
 */
export function GrappleMapPose(props: GrappleMapPoseProps) {
  const { db, view = DEFAULT_VIEW, controls = true } = props;
  const frames = useGrappleMapFrames(
    db,
    props.pose !== undefined ? { kind: "pose", pose: props.pose } : { kind: "position", position: props.position },
    view,
  );
  const target = props.position !== undefined ? ({ kind: "position", position: props.position } as const) : null;
  const details = useSceneDetails(db, target, view, frames, props);
  return (
    <Canvas className={props.className} style={props.style} dpr={[1, 2]} frameloop="demand">
      <GrappleMapScene
        frames={frames}
        details={details}
        view={view}
        playing={false}
        controls={controls}
        touchScroll={props.touchScroll}
        resetKey={props.resetKey}
      />
    </Canvas>
  );
}
