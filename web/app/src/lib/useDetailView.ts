import { type GrappleMapDb, type PlaybackTarget, type ResolvedDetail, resolveDetails } from "@grapplemap/data";
import { useEffect, useMemo, useState } from "react";
import { useDetails } from "../db.tsx";

/**
 * The detail labels of what a page's player shows (resolved for its mirroring) and the page's
 * label state: the hovered label, the pinned (tapped) one, and whether contact markers show.
 * The highlight is the hovered label, else the pinned one; both reset when the target changes.
 */
export function useDetailView(db: GrappleMapDb, target: PlaybackTarget, mirror: boolean) {
  const details = useDetails();
  const key = JSON.stringify(target);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `key` captures the target's content
  const labels: ResolvedDetail[] = useMemo(
    () => resolveDetails(db, details, target, { mirror }),
    [db, details, key, mirror],
  );
  const [hover, setHover] = useState<string | null>(null);
  const [pinned, setPinned] = useState<string | null>(null);
  const [markers, setMarkers] = useState(true);
  // biome-ignore lint/correctness/useExhaustiveDependencies: reset when the target changes
  useEffect(() => {
    setHover(null);
    setPinned(null);
  }, [key]);
  return { details, labels, hover, setHover, pinned, setPinned, markers, setMarkers, highlight: hover ?? pinned };
}
