import { Navigate, useParams } from "react-router";
import { useDb } from "../db.tsx";
import { parseLegacyPositionFile, positionPath } from "../lib/urls.ts";
import NotFound from "./NotFound.tsx";

/** Old mkpospages links (res/p123e.html, by legacy index) → the live position page (by id). */
export default function LegacyPositionRedirect() {
  const db = useDb();
  const parsed = parseLegacyPositionFile(useParams().file ?? "");
  const position = parsed ? db.legacyPosition(parsed.index) : undefined;
  if (!parsed || !position) return <NotFound />;
  return <Navigate replace to={positionPath(position.id, parsed.view)} />;
}
