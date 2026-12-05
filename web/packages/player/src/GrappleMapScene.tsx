import {
  BACKGROUND_COLOR,
  DEFAULT_VIEW,
  framesHeadHeight,
  lerpPose,
  MAT_GRID,
  ORBIT_LIMITS,
  type Pose,
  samplePlayback,
  smoothingFactor,
  type View,
  viewCamera,
} from "@grapplemap/data";
import { OrbitControls, PerspectiveCamera } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { type ComponentRef, type ReactNode, useEffect, useMemo, useRef } from "react";
import {
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  LineBasicMaterial,
  SRGBColorSpace,
  type PerspectiveCamera as ThreePerspectiveCamera,
} from "three";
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
  children?: ReactNode;
}

const legacyBackground = new Color().setRGB(...BACKGROUND_COLOR, SRGBColorSpace);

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
  children,
}: GrappleMapSceneProps) {
  const first = frames[0];
  const figure = useMemo(() => (first ? new FigureMesh(first) : null), [first]);
  useEffect(() => () => figure?.dispose(), [figure]);

  const camera = useMemo(() => viewCamera(view, framesHeadHeight(frames)), [view, frames]);
  const cameraRef = useRef<ThreePerspectiveCamera>(null);
  const controlsRef = useRef<ComponentRef<typeof OrbitControls>>(null);

  // Reset the camera when the view or the animation changes.
  useEffect(() => {
    const cam = cameraRef.current;
    if (!cam) return;
    cam.position.set(...camera.position);
    cam.lookAt(...camera.target);
    const c = controlsRef.current;
    if (c) {
      c.target.set(...camera.target);
      c.update();
    }
  }, [camera]);

  const state = useRef({ time: 0, drawn: first ?? null });
  // Restart playback when the frames change.
  useEffect(() => {
    state.current = { time: 0, drawn: frames[0] ?? null };
  }, [frames]);

  useFrame((_, delta) => {
    if (!figure || frames.length === 0) return;
    const s = state.current;
    const dtMs = Math.min(delta * 1000, 200);
    if (playing && frames.length > 1) s.time += dtMs * speed;
    const ideal = samplePlayback(frames, s.time, { loop });
    s.drawn = s.drawn ? lerpPose(s.drawn, ideal, smoothingFactor(dtMs)) : ideal;
    figure.update(s.drawn);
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
        />
      )}
      <hemisphereLight args={[0xffffff, 0x444444, 1.2]} />
      <pointLight position={[2, 2, 2]} intensity={6} decay={2} />
      <pointLight position={[-2, 2, -2]} intensity={6} decay={2} />
      {grid && <lineSegments geometry={gridGeometry} material={gridMaterial} />}
      {figure && <primitive object={figure.group} />}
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
