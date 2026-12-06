import type { Role, View } from "@grapplemap/data";
import { type ReactNode, useState } from "react";
import { Legend } from "./Legend.tsx";
import styles from "./player.module.css";
import { ViewControls } from "./ViewControls.tsx";

/** What a `PlayerFrame` passes to the player it wraps. */
export interface FrameProps {
  /** Changes when "Reset view" is pressed (`GrappleMapPlayer` `resetKey`). */
  resetKey: number;
  /** Always true: one finger scrolls the page on touch screens, two fingers orbit. */
  touchScroll: true;
}

/**
 * A big player with its overlays: the colour legend (top left) and the view buttons plus
 * "Reset view" (bottom right). The player itself comes from `children`, given `FrameProps`.
 */
export function PlayerFrame({
  view,
  onView,
  roles,
  label,
  className,
  testId,
  children,
}: {
  view: View;
  onView: (v: View) => void;
  /** The red player's role over what is shown (`redRoles`); ["top"] for a position. */
  roles: readonly Role[];
  /** Accessible description of what the player shows. */
  label: string;
  className?: string;
  testId?: string;
  children: (p: FrameProps) => ReactNode;
}) {
  const [resetKey, setResetKey] = useState(0);
  return (
    <figure className={`${styles.frame} ${className ?? ""}`} data-testid={testId} aria-label={label}>
      {children({ resetKey, touchScroll: true })}
      <Legend roles={roles} />
      {/* biome-ignore lint/a11y/useSemanticElements: a toolbar, not a form fieldset */}
      <div className={styles.viewBar} role="group" aria-label="View" data-view-bar>
        <ViewControls view={view} onChange={onView} compact />
        <button
          type="button"
          title="Reset view"
          aria-label="Reset view"
          className={styles.reset}
          onClick={() => setResetKey((k) => k + 1)}
        >
          Reset
        </button>
      </div>
    </figure>
  );
}
