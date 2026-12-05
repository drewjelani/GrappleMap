import { mirrorViewX, mirrorViewY, rotateViewLeft, rotateViewRight, type View, viewCode } from "@grapplemap/data";
import styles from "./components.module.css";

/** The legacy view buttons: rotate ↻ ↺, mirror ⇄ ⇅ (gm.js / search.js). */
export function ViewControls({ view, onChange }: { view: View; onChange: (v: View) => void }) {
  return (
    <fieldset className={styles.viewControls} data-view={viewCode(view)}>
      <legend>View</legend>
      <button type="button" title="Rotate left" aria-label="Rotate left" onClick={() => onChange(rotateViewLeft(view))}>
        ↻
      </button>
      <button
        type="button"
        title="Rotate right"
        aria-label="Rotate right"
        onClick={() => onChange(rotateViewRight(view))}
      >
        ↺
      </button>
      <button
        type="button"
        title="Mirror left/right"
        aria-label="Mirror left/right"
        onClick={() => onChange(mirrorViewX(view))}
      >
        ⇄
      </button>
      <button
        type="button"
        title="Mirror front/back"
        aria-label="Mirror front/back"
        onClick={() => onChange(mirrorViewY(view))}
      >
        ⇅
      </button>
    </fieldset>
  );
}
