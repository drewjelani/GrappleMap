import { Navigate, useParams } from "react-router";
import { parseLegacyPositionFile, positionQuery } from "../lib/urls.ts";
import NotFound from "./NotFound.tsx";

/** Old mkpospages links (res/p123e.html) → the live position page. */
export default function LegacyPositionRedirect() {
  const parsed = parseLegacyPositionFile(useParams().file ?? "");
  if (!parsed) return <NotFound />;
  return <Navigate replace to={`/position/${parsed.node}${positionQuery(parsed.view)}`} />;
}
