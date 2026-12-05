import type { View as GmView, GrappleMapDb } from "@grapplemap/data";
import { type FramesTarget, GrappleMapScene, useGrappleMapFrames } from "@grapplemap/player";
import { View } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useRef, useState } from "react";
import { THUMB_VIEW_INDEX } from "./ThumbnailCanvas.tsx";
import styles from "./thumbs.module.css";

/** Requests a new frame every frame while mounted (i.e. while its thumbnail animates). */
function KeepAnimating() {
  useFrame(({ invalidate }) => invalidate());
  return null;
}

/** Requests one frame whenever the scene's inputs change (frameloop="demand"). */
function InvalidateOnChange({ deps }: { deps: readonly unknown[] }) {
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    invalidate();
  }, [invalidate, ...deps]);
  return null;
}

const canHover = typeof window !== "undefined" && window.matchMedia("(hover: hover)").matches;
const reducedMotion = typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** True while at least `threshold` of the element is inside the viewport. */
function useInViewport(ref: React.RefObject<HTMLElement | null>, threshold: number): boolean {
  const [inView, setInView] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) setInView(e.isIntersecting && e.intersectionRatio >= threshold);
      },
      { threshold: [0, threshold] },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [ref, threshold]);
  return inView;
}

export interface ThumbnailProps {
  db: GrappleMapDb;
  target: FramesTarget;
  view: GmView;
  /**
   * When an animated target plays: "auto" = while hovered on devices with a mouse, while mostly
   * visible on touch devices (and never with prefers-reduced-motion); or always / never.
   */
  animate?: "auto" | boolean;
  /** Forced hover state (e.g. the whole card is hovered, not just the picture). */
  hovered?: boolean;
  className?: string;
}

/**
 * A live-rendered picture of a position or an animated transition, drawn into the shared
 * <ThumbnailCanvas>. The box itself is transparent; give it a size with `className`.
 * A transition shows its first pose (no frames needed) until it should animate; only then are
 * its frames fetched.
 */
export function Thumbnail({ db, target, view, animate = "auto", hovered = false, className }: ThumbnailProps) {
  const box = useRef<HTMLElement>(null);
  const visible = useInViewport(box, 0.6);
  const movable = target.kind === "transition" || target.kind === "steps";
  const wantsToPlay =
    movable && (animate === true || (animate === "auto" && !reducedMotion && (canHover ? hovered : visible)));
  const frames = useGrappleMapFrames(db, target, view, { load: wantsToPlay });
  const playing = wantsToPlay && frames.length > 1;
  return (
    <View ref={box} index={THUMB_VIEW_INDEX} className={`${styles.thumb} ${className ?? ""}`} data-thumb>
      <GrappleMapScene frames={frames} view={view} playing={playing} controls={false} />
      <InvalidateOnChange deps={[frames, view, playing]} />
      {playing && <KeepAnimating />}
    </View>
  );
}
