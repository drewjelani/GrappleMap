import { type GrappleMapDb, groupStepsByPerformer, type Role, type Step } from "@grapplemap/data";
import type { ReactNode } from "react";
import styles from "./components.module.css";

const HEADINGS = {
  options: { top: "Top's options", bottom: "Bottom's options", other: "Other moves" },
  moves: { top: "Top's moves", bottom: "Bottom's moves", other: "Other moves" },
} as const;

/**
 * Moves split by who performs them (`groupStepsByPerformer`): "Top's options" (red), "Bottom's
 * options" (blue), then moves with neither property. Empty groups are left out; `empty` shows
 * when there are no moves at all. `children` renders one group's list.
 */
export function PerformerGroups({
  db,
  steps,
  kind = "options",
  empty,
  testId,
  children,
}: {
  db: GrappleMapDb;
  steps: readonly Step[];
  kind?: keyof typeof HEADINGS;
  empty: ReactNode;
  testId?: string;
  children: (steps: Step[], role: Role | null) => ReactNode;
}) {
  if (steps.length === 0) return <>{empty}</>;
  const g = groupStepsByPerformer(db, steps);
  const groups = [
    { key: "top", role: "top", steps: g.top },
    { key: "bottom", role: "bottom", steps: g.bottom },
    { key: "other", role: null, steps: g.other },
  ] as const;
  return (
    <div className={styles.groups} data-testid={testId}>
      {groups.map(
        (x) =>
          x.steps.length > 0 && (
            <section key={x.key} aria-label={HEADINGS[kind][x.key]} data-performer={x.key}>
              <h3 className={styles.groupHeading}>
                {x.role && <span className={x.role === "top" ? styles.redDot : styles.blueDot} aria-hidden="true" />}
                {HEADINGS[kind][x.key]} <span className={styles.count}>({x.steps.length})</span>
              </h3>
              {children(x.steps, x.role)}
            </section>
          ),
      )}
    </div>
  );
}
