import { citationWords, detailCitations, type ResolvedDetail, sourceWords } from "@grapplemap/data";
import styles from "./details.module.css";

/** Keyframes of a transition label, as shown ("keyframes 3–6 of 12"), or null for the whole move. */
function framesText(d: ResolvedDetail, count: number | null): string | null {
  if (!d.keyframes || count === null) return null;
  const [a, b] = d.keyframes;
  const pct = (x: number) => Math.round((x / Math.max(count - 1, 1)) * 100);
  return a === b ? `at ${pct(a)}% of the move` : `${pct(a)}–${pct(b)}% of the move`;
}

/**
 * The detail labels of what a player shows, in plain language, with source and review badges.
 * Hovering or focusing a label highlights it in the player; tapping pins (or unpins) the
 * highlight and calls `onPick` (e.g. to seek a move to the label's keyframes).
 */
export function DetailsList({
  labels,
  highlight,
  pinned,
  onHover,
  onPin,
  markers,
  onMarkers,
  keyframeCount = null,
  heading = "Details",
}: {
  labels: readonly ResolvedDetail[];
  /** The highlighted label (hovered or pinned). */
  highlight: string | null;
  pinned: string | null;
  onHover: (id: string | null) => void;
  onPin: (d: ResolvedDetail | null) => void;
  /** Contact markers shown in the player. */
  markers: boolean;
  onMarkers: (on: boolean) => void;
  /** Shown keyframes of a move (for "30–60% of the move"); null for a position. */
  keyframeCount?: number | null;
  heading?: string;
}) {
  if (labels.length === 0) return null;
  const drafts = labels.some((d) => d.label.status === "draft");
  return (
    <section className={styles.details} aria-labelledby="details-heading" data-testid="details">
      <div className={styles.head}>
        <h2 id="details-heading" className={styles.title}>
          {heading} <span className={styles.count}>({labels.length})</span>
        </h2>
        <label className={styles.toggle}>
          <input type="checkbox" checked={markers} onChange={(e) => onMarkers(e.target.checked)} />
          Contact markers
        </label>
      </div>
      <ul className={styles.list}>
        {labels.map((d) => {
          const l = d.label;
          const frames = framesText(d, keyframeCount);
          const on = pinned === l.id;
          return (
            <li key={l.id}>
              <button
                type="button"
                className={`${styles.item} ${highlight === l.id ? styles.lit : ""}`}
                aria-pressed={on}
                data-detail={l.id}
                data-status={l.status}
                onPointerEnter={(e) => e.pointerType === "mouse" && onHover(l.id)}
                onPointerLeave={() => onHover(null)}
                onFocus={() => onHover(l.id)}
                onBlur={() => onHover(null)}
                onClick={() => onPin(on ? null : d)}
              >
                <span className={styles.text}>
                  <span className={d.role === "top" ? styles.redDot : styles.blueDot} aria-hidden="true" />
                  {d.text}
                </span>
                {l.note && <span className={styles.note}>{l.note}</span>}
                <span className={styles.badges}>
                  {l.status === "draft" ? (
                    <span className={styles.unreviewed} title="Drafted, not yet checked by a person">
                      unreviewed
                    </span>
                  ) : (
                    <span className={styles.reviewed}>reviewed</span>
                  )}
                  <span
                    className={styles.badge}
                    title={["Where this label comes from", ...detailCitations(l).map(citationWords)].join("\n")}
                    data-badge="source"
                  >
                    {sourceWords(l)}
                  </span>
                  <span className={styles.badge} title="How sure the label's author is">
                    {Math.round(l.confidence * 100)}% sure
                  </span>
                  {frames && <span className={styles.badge}>{frames}</span>}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {drafts && (
        <p className={styles.hint}>
          Unreviewed labels are drafts (from general BJJ knowledge, or from instructors' explanations with the citation
          shown), checked against the pose but not yet by a person. Tap a label to highlight it in the player.
        </p>
      )}
    </section>
  );
}
