import type { GrappleMapDb, View } from "@grapplemap/data";
import type { FramesTarget } from "@grapplemap/player";
import { type ReactNode, useState } from "react";
import { Link } from "react-router";
import { Thumbnail } from "../thumbs/Thumbnail.tsx";
import styles from "./components.module.css";

/** A linked thumbnail with a caption: the cards in result grids and transition lists. */
export function ThumbCard({
  db,
  target,
  view,
  to,
  title,
  caption,
  footer,
  testId,
}: {
  db: GrappleMapDb;
  target: FramesTarget;
  view: View;
  to: string;
  title: string;
  caption: ReactNode;
  footer?: ReactNode;
  testId?: string;
}) {
  const [hovered, setHovered] = useState(false);
  return (
    <li
      className={styles.card}
      data-testid={testId}
      onPointerEnter={(e) => e.pointerType === "mouse" && setHovered(true)}
      onPointerLeave={() => setHovered(false)}
    >
      <Link
        to={to}
        title={title}
        className={styles.cardLink}
        onFocus={() => setHovered(true)}
        onBlur={() => setHovered(false)}
      >
        <Thumbnail db={db} target={target} view={view} hovered={hovered} />
        <span className={styles.caption}>{caption}</span>
      </Link>
      {footer && <div className={styles.cardFooter}>{footer}</div>}
    </li>
  );
}
