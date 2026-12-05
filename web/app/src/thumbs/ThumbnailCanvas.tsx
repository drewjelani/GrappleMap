// One WebGL canvas for every thumbnail on the page (browsers cap live WebGL contexts at ~16).
// The canvas is fixed behind the page content; each <Thumbnail> is a transparent box tracked by
// a drei <View>, which draws that thumbnail's scene into the matching rectangle of this canvas.
//
// Rendering is on demand (frameloop="demand"): nothing is drawn while the page is idle. Frames
// are requested when the layout may have moved (scroll, resize, size changes) and, every frame,
// by thumbnails that are currently animating (see <KeepAnimating>).

import { View } from "@react-three/drei";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useEffect, useRef } from "react";
import styles from "./thumbs.module.css";

/** Draw order: clear the whole canvas first, then every View (THUMB_VIEW_INDEX) on top. */
export const THUMB_VIEW_INDEX = 2;

function ClearCanvas() {
  // Draw one frame on mount: until the first clear, the canvas can show opaque black.
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => invalidate(), [invalidate]);
  // With Views, nothing else clears areas a thumbnail has scrolled away from.
  // The clear colour is set every frame: each View's scene background changes the GL clear colour,
  // and three's initial one is opaque black.
  useFrame(({ gl }) => {
    gl.setScissorTest(false);
    gl.setClearColor(0x000000, 0);
    gl.clear(true, true, false);
  }, 1);
  return null;
}

/** performance.mark("gm:first-thumbnail") after the first frame that drew a thumbnail (for perf tests). */
function MarkFirstThumbnail() {
  const done = useRef(false);
  useFrame(({ gl }) => {
    if (done.current || gl.info.render.calls === 0) return;
    done.current = true;
    performance.mark("gm:first-thumbnail");
  }, THUMB_VIEW_INDEX + 1);
  return null;
}

function InvalidateOnLayoutChange() {
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    const onChange = () => invalidate();
    window.addEventListener("scroll", onChange, { passive: true, capture: true });
    window.addEventListener("resize", onChange);
    const ro = new ResizeObserver(onChange);
    ro.observe(document.body);
    return () => {
      window.removeEventListener("scroll", onChange, { capture: true });
      window.removeEventListener("resize", onChange);
      ro.disconnect();
    };
  }, [invalidate]);
  return null;
}

export function ThumbnailCanvas() {
  return (
    <div className={styles.canvasLayer} aria-hidden="true">
      <Canvas
        frameloop="demand"
        dpr={[1, 2]}
        gl={{ antialias: true, alpha: true, powerPreference: "low-power" }}
        style={{ pointerEvents: "none" }}
      >
        <ClearCanvas />
        <InvalidateOnLayoutChange />
        <View.Port />
        <MarkFirstThumbnail />
      </Canvas>
    </div>
  );
}
