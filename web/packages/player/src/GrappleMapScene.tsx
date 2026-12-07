import {
  BACKGROUND_COLOR,
  DEFAULT_VIEW,
  detailOverlay,
  framesHeadHeight,
  Joint,
  lerpPose,
  MAT_GRID,
  ORBIT_LIMITS,
  type Pose,
  playbackDuration,
  playbackProgress,
  poseHeadHeight,
  type ResolvedDetail,
  samplePlayback,
  smoothingFactor,
  type View,
  viewCamera,
} from "@grapplemap/data";
import { OrbitControls, PerspectiveCamera } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import { type ComponentRef, type ReactNode, useEffect, useMemo, useRef } from "react";
import {
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  LineBasicMaterial,
  SRGBColorSpace,
  type PerspectiveCamera as ThreePerspectiveCamera,
  TOUCH,
  Vector3,
} from "three";
import { DetailMesh } from "./detailMesh.ts";
import { FigureMesh } from "./figureMesh.ts";

export interface GrappleMapSceneProps {
  /** Keyframes to show (from `playbackFrames`); one keyframe = a static pose. */
  frames: readonly Pose[];
  /** Camera heading. Mirroring is applied to `frames` by the caller (`playbackFrames({ mirror })`). */
  view?: View;
  playing?: boolean;
  /** Playback speed multiplier (1 = legacy pace). */
  speed?: number;
  loop?: boolean;
  /** Orbit/zoom/pan with mouse and touch (drei OrbitControls). Default true. */
  controls?: boolean;
  /** Draw the mat grid. Default true. */
  grid?: boolean;
  /** Set the scene background (default white). Pass null to leave it transparent. */
  background?: string | null;
  /** Make this scene's camera the default camera (default true; set false inside drei <View>s only if you manage cameras yourself). */
  makeDefaultCamera?: boolean;
  /**
   * Let the camera glide after the players (legacy graphdisplay.js): sideways with their Cores,
   * and up/down with the head height, framing each pose the way `viewCamera` frames a still.
   * For long sequences that wander across the mat or stand up and go down. Default false.
   */
  follow?: boolean;
  /**
   * Touch screens: one finger scrolls the page (`touch-action: pan-y`) instead of orbiting; two
   * fingers rotate and zoom. Mouse orbit is unchanged. Default false (one finger orbits).
   */
  touchScroll?: boolean;
  /** Change this value to put the camera back where the view puts it (a "reset view" button). */
  resetKey?: unknown;
  /**
   * Playback position, shared with the caller (for scrubbers): `time` in ms at speed 1, wrapped
   * into [0, duration] when looping and clamped to it otherwise; `duration` is set by the scene.
   * The caller may set `time` to seek. Reset to 0 when the frames change.
   */
  clock?: PlaybackClock;
  /**
   * The detail layer (opt-in): labels resolved for these frames (`resolveDetails` with the same
   * target and mirroring), drawn as hand shapes, head and foot cues and contact markers while
   * each label is active. Omit for the plain capsule figures.
   */
  details?: SceneDetails;
  children?: ReactNode;
}

/** See `GrappleMapSceneProps.details`. */
export interface SceneDetails {
  labels: readonly ResolvedDetail[];
  /** Id of the label to highlight (its markers, hand, foot or head drawn in the highlight colour). */
  highlight?: string | null;
  /** Draw contact markers (default true). */
  markers?: boolean;
  /** Draw a nose cue on each head, showing which way the face points (default true). */
  heads?: boolean;
}

/** See `GrappleMapSceneProps.clock`. */
export interface PlaybackClock {
  time: number;
  duration: number;
}

const NONE: ReadonlySet<number> = new Set();

// No `ONE`: OrbitControls ignores one-finger touches (the browser scrolls the page instead).
const SCROLL_TOUCHES = { TWO: TOUCH.DOLLY_ROTATE };

const legacyBackground = new Color().setRGB(...BACKGROUND_COLOR, SRGBColorSpace);

/** Fraction of the remaining horizontal offset the camera catches up per 60 Hz frame when following. */
const FOLLOW_PER_60HZ_FRAME = 0.03;

/** Where a following camera looks for a pose: above the Cores' midpoint, at `viewCamera`'s height. */
function followTarget(pose: Pose): [number, number, number] {
  const a = pose[0][Joint.Core] as [number, number, number];
  const b = pose[1][Joint.Core] as [number, number, number];
  return [(a[0] + b[0]) / 2, viewCamera(DEFAULT_VIEW, poseHeadHeight(pose)).target[1], (a[2] + b[2]) / 2];
}

/**
 * Everything that goes inside a react-three-fiber <Canvas> (or a drei <View>): lights, mat,
 * camera, controls and the animated figures. Use this directly to share one canvas between
 * many instances; `GrappleMapPlayer` / `GrappleMapPose` wrap it in their own canvas.
 */
export function GrappleMapScene({
  frames,
  view = DEFAULT_VIEW,
  playing = true,
  speed = 1,
  loop = true,
  controls = true,
  grid = true,
  background,
  makeDefaultCamera = true,
  follow = false,
  touchScroll = false,
  resetKey,
  clock,
  details,
  children,
}: GrappleMapSceneProps) {
  const first = frames[0];
  const figure = useMemo(() => (first ? new FigureMesh(first) : null), [first]);
  useEffect(() => () => figure?.dispose(), [figure]);
  const withDetails = details !== undefined;
  const detailMesh = useMemo(() => (withDetails ? new DetailMesh() : null), [withDetails]);
  useEffect(() => () => detailMesh?.dispose(), [detailMesh]);
  const invalidate = useThree((s) => s.invalidate);
  // A static pose renders on demand: redraw when the labels or the highlight change.
  // biome-ignore lint/correctness/useExhaustiveDependencies: these props only trigger a redraw
  useEffect(() => invalidate(), [details?.labels, details?.highlight, details?.markers, invalidate]);

  const camera = useMemo(() => viewCamera(view, framesHeadHeight(frames)), [view, frames]);
  const cameraRef = useRef<ThreePerspectiveCamera>(null);
  const controlsRef = useRef<ComponentRef<typeof OrbitControls>>(null);

  // Where the camera looks (moves with the players when following).
  const lookAt = useRef(new Vector3());

  // Reset the camera when the view or the animation changes (or on request: `resetKey`).
  // biome-ignore lint/correctness/useExhaustiveDependencies: `resetKey` only triggers the reset
  useEffect(() => {
    const cam = cameraRef.current;
    if (!cam) return;
    cam.position.set(...camera.position);
    lookAt.current.set(...camera.target);
    if (follow && first) {
      const [x, y, z] = followTarget(first);
      const d = [x - lookAt.current.x, y - lookAt.current.y, z - lookAt.current.z] as const;
      cam.position.set(cam.position.x + d[0], cam.position.y + d[1], cam.position.z + d[2]);
      lookAt.current.set(x, y, z);
    }
    cam.lookAt(lookAt.current);
    const c = controlsRef.current;
    if (c) {
      c.target.copy(lookAt.current);
      c.update();
    }
  }, [camera, follow, first, resetKey]);

  // OrbitControls sets `touch-action: none` on the element it listens on when it connects.
  useEffect(() => {
    const el = controlsRef.current?.domElement;
    if (touchScroll && el) el.style.touchAction = "pan-y";
  });

  const ownClock = useRef<PlaybackClock>({ time: 0, duration: 0 });
  const time = clock ?? ownClock.current;
  const state = useRef({ drawn: first ?? null });
  // Restart playback when the frames change.
  useEffect(() => {
    state.current = { drawn: frames[0] ?? null };
    time.time = 0;
    time.duration = playbackDuration(frames.length);
  }, [frames, time]);

  useFrame((_, delta) => {
    if (!figure || frames.length === 0) return;
    const s = state.current;
    const dtMs = Math.min(delta * 1000, 200);
    const total = playbackDuration(frames.length);
    time.duration = total;
    if (playing && frames.length > 1) time.time += dtMs * speed;
    if (total > 0) time.time = loop ? ((time.time % total) + total) % total : Math.min(Math.max(time.time, 0), total);
    const ideal = samplePlayback(frames, time.time, { loop });
    s.drawn = s.drawn ? lerpPose(s.drawn, ideal, smoothingFactor(dtMs)) : ideal;
    if (details && detailMesh) {
      const progress = frames.length > 1 ? playbackProgress(frames.length, time.time) : null;
      const overlay = detailOverlay(s.drawn, details.labels, progress, details.highlight ?? null);
      for (const p of [0, 1] as const) {
        const hide = new Set<number>();
        for (const h of overlay.hands)
          if (h.player === p) hide.add(h.side === "left" ? Joint.LeftFingers : Joint.RightFingers);
        figure.hideJoints(p, hide);
      }
      detailMesh.update(s.drawn, overlay, { markers: details.markers ?? true, heads: details.heads ?? true });
    } else {
      figure.hideJoints(0, NONE);
      figure.hideJoints(1, NONE);
    }
    figure.update(s.drawn);
    const cam = cameraRef.current;
    if (follow && cam) {
      const [x, y, z] = followTarget(s.drawn);
      const t = controlsRef.current?.target ?? lookAt.current;
      const k = 1 - (1 - FOLLOW_PER_60HZ_FRAME) ** (dtMs / (1000 / 60));
      const dx = (x - t.x) * k;
      const dy = (y - t.y) * k;
      const dz = (z - t.z) * k;
      t.set(t.x + dx, t.y + dy, t.z + dz);
      cam.position.set(cam.position.x + dx, cam.position.y + dy, cam.position.z + dz);
      if (!controlsRef.current) cam.lookAt(t);
    }
  });

  const bg = background === null ? null : background !== undefined ? new Color(background) : legacyBackground;

  return (
    <>
      {bg && <color attach="background" args={[bg.r, bg.g, bg.b]} />}
      <PerspectiveCamera
        ref={cameraRef}
        makeDefault={makeDefaultCamera}
        fov={camera.fov}
        near={camera.near}
        far={camera.far}
        position={camera.position}
      />
      {controls && (
        <OrbitControls
          ref={controlsRef}
          target={camera.target}
          minDistance={ORBIT_LIMITS.minDistance}
          maxDistance={ORBIT_LIMITS.maxDistance}
          maxPolarAngle={ORBIT_LIMITS.maxPolarAngle}
          enableDamping
          {...(touchScroll ? { touches: SCROLL_TOUCHES } : {})}
        />
      )}
      <hemisphereLight args={[0xffffff, 0x444444, 1.2]} />
      <pointLight position={[2, 2, 2]} intensity={6} decay={2} />
      <pointLight position={[-2, 2, -2]} intensity={6} decay={2} />
      {grid && <lineSegments geometry={gridGeometry} material={gridMaterial} />}
      {figure && <primitive object={figure.group} />}
      {detailMesh && <primitive object={detailMesh.group} />}
      {children}
    </>
  );
}

// The mat: lines every MAT_GRID.spacing m in both directions, slightly above y = 0. Each line is
// cut into short pieces: a single long segment that passes behind the camera gets dropped by
// some GL implementations (seen with SwiftShader) instead of being clipped.
const gridGeometry = (() => {
  const { extent: e, spacing } = MAT_GRID;
  const piece = spacing / 5;
  const steps = Math.round((2 * e) / piece);
  const lines = Math.round((2 * e) / spacing);
  const v: number[] = [];
  const y = 0.001;
  for (let l = 0; l <= lines; l++) {
    const c = -e + l * spacing;
    for (let i = 0; i < steps; i++) {
      const a = -e + i * piece;
      const b = a + piece;
      v.push(c, y, a, c, y, b, a, y, c, b, y, c);
    }
  }
  return new BufferGeometry().setAttribute("position", new Float32BufferAttribute(v, 3));
})();
const gridMaterial = new LineBasicMaterial({ color: new Color().setRGB(...MAT_GRID.color, SRGBColorSpace) });
