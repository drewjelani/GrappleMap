import { type GrappleMapDb, groupStepsByPerformer, performerGroupOrder, type Role, type Step } from "@grapplemap/data";
import type { ReactNode } from "react";
import { usePlayingAs } from "../lib/playingAs.ts";
import styles from "./components.module.css";

const HEADINGS = {
  options: { top: "Top's options", bottom: "Bottom's options", other: "Other moves" },
  moves: { top: "Top's moves", bottom: "Bottom's moves", other: "Other moves" },
} as const;

/**
 * Moves split by who performs them (`groupStepsByPerformer`): "Top's options" (red), "Bottom's
 * options" (blue), then moves with neither property. Empty groups are left out; `empty` shows
 * when there are no moves at all. `children` renders one group's list.
 *
 * With "I'm playing Top/Bottom" set, your group comes first and the opponent's is collapsed
 * (`performerGroupOrder`). `me` overrides the chosen side for lists where it has changed (after
 * a sweep in a drill, see `roleAfter`).
 */
export function PerformerGroups({
  db,
  steps,
  kind = "options",
  empty,
  testId,
  me,
  children,
}: {
  db: GrappleMapDb;
  steps: readonly Step[];
  kind?: keyof typeof HEADINGS;
  empty: ReactNode;
  testId?: string;
  me?: Role | null;
  children: (steps: Step[], role: Role | null) => ReactNode;
}) {
  const [chosen] = usePlayingAs();
  const mine = me === undefined ? chosen : me;
  if (steps.length === 0) return <>{empty}</>;
  const g = groupStepsByPerformer(db, steps);
  return (
    <div className={styles.groups} data-testid={testId}>
      {performerGroupOrder(mine).map(({ role, collapsed }) => {
        const key = role ?? "other";
        const list = g[key];
        if (list.length === 0) return null;
        const yours = mine !== null && role === mine;
        const heading = (
          <>
            {role && <span className={role === "top" ? styles.redDot : styles.blueDot} aria-hidden="true" />}
            {yours ? `Your options (${role === "top" ? "Top" : "Bottom"})` : HEADINGS[kind][key]}{" "}
            <span className={styles.count}>({list.length})</span>
          </>
        );
        if (collapsed)
          return (
            <details key={key} className={styles.collapsedGroup} data-performer={key} aria-label={HEADINGS[kind][key]}>
              <summary className={styles.groupHeading}>{heading} · your opponent</summary>
              {children(list, role)}
            </details>
          );
        return (
          <section key={key} aria-label={HEADINGS[kind][key]} data-performer={key}>
            <h3 className={styles.groupHeading}>{heading}</h3>
            {children(list, role)}
          </section>
        );
      })}
    </div>
  );
}
