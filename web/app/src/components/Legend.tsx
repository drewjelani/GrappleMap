import type { Role } from "@grapplemap/data";
import { legendText } from "../lib/names.ts";
import styles from "./player.module.css";

/** "● Red = top · ● Blue = bottom" (or how the roles change over a sequence, see `legendText`). */
export function Legend({ roles }: { roles: readonly Role[] }) {
  const l = legendText(roles);
  return (
    <p className={styles.legend} data-testid="legend">
      <span>
        <span className={styles.redDot} aria-hidden="true" /> Red = {l.red}
      </span>
      <span>
        <span className={styles.blueDot} aria-hidden="true" /> Blue = {l.blue}
      </span>
      {l.note && <span className={styles.legendNote}>({l.note})</span>}
    </p>
  );
}
