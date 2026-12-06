import { mirrorViewX, mirrorViewY, rotateViewLeft, rotateViewRight, type View, viewCode } from "@grapplemap/data";
import styles from "./components.module.css";

const BUTTONS = [
  { label: "Rotate left", glyph: "↺", apply: rotateViewLeft },
  { label: "Rotate right", glyph: "↻", apply: rotateViewRight },
  { label: "Mirror left/right", glyph: "⇄", apply: mirrorViewX },
  { label: "Mirror front/back", glyph: "⇅", apply: mirrorViewY },
] as const;

/**
 * The view buttons: rotate ↺ ↻ and mirror ⇄ ⇅ (gm.js / search.js). `compact` is the on-player
 * overlay (buttons only); otherwise a fieldset with a legend (`label`).
 */
export function ViewControls({
  view,
  onChange,
  compact = false,
  label = "View",
}: {
  view: View;
  onChange: (v: View) => void;
  compact?: boolean;
  label?: string;
}) {
  const buttons = BUTTONS.map((b) => (
    <button key={b.label} type="button" title={b.label} aria-label={b.label} onClick={() => onChange(b.apply(view))}>
      {b.glyph}
    </button>
  ));
  if (compact) return <>{buttons}</>;
  return (
    <fieldset className={styles.viewControls} data-view={viewCode(view)}>
      <legend>{label}</legend>
      {buttons}
    </fieldset>
  );
}
