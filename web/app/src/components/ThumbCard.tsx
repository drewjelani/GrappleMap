import type { GrappleMapDb, View } from "@grapplemap/data";
import type { FramesTarget } from "@grapplemap/player";
import { type ReactNode, useState } from "react";
import { Link } from "react-router";
import { Thumbnail } from "../thumbs/Thumbnail.tsx";
import styles from "./components.module.css";

/**
 * A thumbnail with a caption, as one tap target: a link (`to`) or a button (`onClick`, e.g. play
 * the move in the page's player). The cards in result grids and move lists.
 */
export function ThumbCard({
  db,
  target,
  view,
  to,
  onClick,
  active = false,
  title,
  caption,
  sub,
  badge,
  testId,
}: {
  db: GrappleMapDb;
  target: FramesTarget;
  view: View;
  to?: string;
  onClick?: () => void;
  /** Highlighted (the move playing in the page's player). */
  active?: boolean;
  title: string;
  caption: ReactNode;
  /** A second caption line ("from → to"). */
  sub?: ReactNode;
  /** A small tag on the card ("3 details": it has detail labels). */
  badge?: string;
  testId?: string;
}) {
  const [hovered, setHovered] = useState(false);
  const focus = { onFocus: () => setHovered(true), onBlur: () => setHovered(false) };
  const body = (
    <>
      <Thumbnail db={db} target={target} view={view} hovered={hovered} />
      <span className={styles.caption} data-caption>
        {caption}
      </span>
      {sub && <span className={styles.sub}>{sub}</span>}
      {badge && (
        <span className={styles.detailBadge} data-badge="details">
          ✦ {badge}
        </span>
      )}
    </>
  );
  return (
    <li
      className={`${styles.card} ${active ? styles.activeCard : ""}`}
      data-testid={testId}
      onPointerEnter={(e) => e.pointerType === "mouse" && setHovered(true)}
      onPointerLeave={() => setHovered(false)}
    >
      {to !== undefined ? (
        <Link to={to} title={title} className={styles.cardLink} {...focus}>
          {body}
        </Link>
      ) : (
        <button
          type="button"
          title={title}
          className={styles.cardButton}
          onClick={onClick}
          aria-pressed={active}
          {...focus}
        >
          {body}
        </button>
      )}
    </li>
  );
}
