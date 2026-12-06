// "I'm playing Top/Bottom": the side the user takes, kept in localStorage (unset = both, as
// before). It orders move lists (yours first, the opponent's collapsed; `performerGroupOrder`)
// and turns the camera so that you are nearest the viewer (`viewFor`).

import {
  DEFAULT_VIEW,
  type GrappleMapDb,
  type Heading,
  nearestHeading,
  type PlaybackTarget,
  playbackPreview,
  type Role,
  type View,
} from "@grapplemap/data";
import { useCallback, useSyncExternalStore } from "react";

const KEY = "grapplemap:playing-as";
const EVENT = "grapplemap:playing-as";

export function parseRole(s: string | null): Role | null {
  return s === "top" || s === "bottom" ? s : null;
}

function read(): Role | null {
  try {
    return parseRole(localStorage.getItem(KEY));
  } catch {
    return null;
  }
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener("storage", onChange);
  window.addEventListener(EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(EVENT, onChange);
  };
}

/** The side the user plays (null = both) and a setter; every user of the hook updates together. */
export function usePlayingAs(): [Role | null, (r: Role | null) => void] {
  const role = useSyncExternalStore(subscribe, read, () => null);
  const set = useCallback((r: Role | null) => {
    try {
      if (r) localStorage.setItem(KEY, r);
      else localStorage.removeItem(KEY);
    } catch {
      // storage unavailable: the choice lasts until the next event only
    }
    window.dispatchEvent(new Event(EVENT));
  }, []);
  return [role, set];
}

/**
 * The view to show `target` in: `view` itself, or for someone playing a side, turned so that
 * their player (red = top, blue = bottom at the start of what is shown) is nearest the camera.
 * The user's own rotations still apply on top: the default view maps to the "you in front"
 * heading, and turning the view turns it from there.
 */
export function viewFor(db: GrappleMapDb, target: PlaybackTarget, view: View, me: Role | null): View {
  if (!me) return view;
  const pose = playbackPreview(db, target, { mirror: view.mirror });
  if (!pose) return view;
  const h = nearestHeading(pose, me === "top" ? 0 : 1);
  return { heading: ((h + view.heading - DEFAULT_VIEW.heading + 4) % 4) as Heading, mirror: view.mirror };
}
