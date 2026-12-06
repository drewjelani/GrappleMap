import type { Role } from "@grapplemap/data";
import { usePlayingAs } from "../lib/playingAs.ts";
import styles from "./components.module.css";

const OPTIONS: readonly { role: Role | null; label: string }[] = [
  { role: null, label: "Both" },
  { role: "top", label: "Top" },
  { role: "bottom", label: "Bottom" },
];

/**
 * "I'm playing: Both | Top | Bottom", remembered across pages and visits (localStorage). Your
 * moves come first and the opponent's are collapsed; the camera puts you nearest the viewer.
 */
export function PlayingAs() {
  const [me, setMe] = usePlayingAs();
  return (
    <div className={styles.playingAs} data-testid="playing-as" data-playing={me ?? "both"}>
      {/* biome-ignore lint/a11y/useSemanticElements: a segmented control, not a form fieldset */}
      <div role="group" aria-label="I'm playing" className={styles.segmented}>
        <span className={styles.segmentedLabel}>I'm playing</span>
        {OPTIONS.map((o) => (
          <button
            key={o.label}
            type="button"
            aria-pressed={me === o.role}
            className={me === o.role ? styles.segmentOn : undefined}
            onClick={() => setMe(o.role)}
          >
            {o.role && <span className={o.role === "top" ? styles.redDot : styles.blueDot} aria-hidden="true" />}
            {o.label}
          </button>
        ))}
      </div>
      {me && (
        <span className={styles.playingNote}>
          Your moves first, the camera on your side.{" "}
          <button type="button" className={styles.linkButton} onClick={() => setMe(null)}>
            Show both
          </button>
        </span>
      )}
    </div>
  );
}

/** A small "Top" / "Bottom" chip for who performs a move. */
export function PerformerChip({ role }: { role: Role | null }) {
  if (!role) return null;
  return (
    <span
      className={`${styles.performerChip} ${role === "top" ? styles.topChip : styles.bottomChip}`}
      data-performer={role}
    >
      <span className={role === "top" ? styles.redDot : styles.blueDot} aria-hidden="true" />
      {role === "top" ? "Top" : "Bottom"}
    </span>
  );
}
