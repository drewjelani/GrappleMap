import type { GrappleMapDb, View } from "@grapplemap/data";
import { Link, Navigate, useLocation } from "react-router";
import { useDb } from "../db.tsx";
import { lastPosition } from "../lib/lastPosition.ts";
import { positionName, startingPoints } from "../lib/names.ts";
import { parseExplorerQuery, positionPath, resolveLegacyPositions } from "../lib/urls.ts";
import page from "./pages.module.css";

/** No position in the URL and none viewed before: let the user pick where to start. */
function StartPicker({ db, view }: { db: GrappleMapDb; view: View }) {
  return (
    <section className={page.picker} data-ready="true" data-testid="explorer-picker">
      <h1 className={page.positionTitle}>Map</h1>
      <p>Pick a starting position, then move around the map of positions and the moves between them.</p>
      <ul className={page.startList}>
        {startingPoints(db).map((s) => (
          <li key={s.position}>
            <Link to={positionPath(s.position, view, "map")}>
              <b>{s.label}</b>
              <span className={page.muted}>{positionName(db, s.position)}</span>
            </Link>
          </li>
        ))}
      </ul>
      <p className={page.muted}>
        Or <Link to="/">search</Link> for a position and open its “Map” tab.
      </p>
    </section>
  );
}

/**
 * The old Explorer (explorer/?p_…,p_…, explorer/index.html?600): the map is now a tab of the
 * position page. Redirects (replace) to the first position's Map tab, or to the last position
 * viewed; with neither, shows a starting-position picker.
 */
export default function ExplorerPage() {
  const db = useDb();
  const { search } = useLocation();
  const q = parseExplorerQuery(search);
  const ids = [...q.positions.filter((n) => db.position(n) !== undefined), ...resolveLegacyPositions(db, q.legacy)];
  const last = lastPosition();
  const focus = ids[0] ?? (last !== null && db.position(last) ? last : null);
  if (focus) return <Navigate replace to={positionPath(focus, q.view, "map")} />;
  return <StartPicker db={db} view={q.view} />;
}
