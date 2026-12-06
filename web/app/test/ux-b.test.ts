import { describe, expect, it } from "vitest";
import {
  DEFAULT_VIEW,
  ensureFrames,
  keyframeTime,
  nearestHeading,
  playbackPreview,
  type Step,
  shortestPath,
  stepFrom,
  stepKeyframeStarts,
  stepTo,
} from "../../packages/data/src/index.ts";
import { db, P } from "../../packages/data/test/db.ts";
import { currentStep, stepTimeRange } from "../src/lib/drill.ts";
import { findPath } from "../src/lib/path.ts";
import { parseRole, viewFor } from "../src/lib/playingAs.ts";
import { addRecent, parseRecent, RECENT_MAX, type RecentItem } from "../src/lib/recent.ts";

const pos = (i: number): RecentItem => ({ kind: "position", id: P(i).id });

describe("recent items", () => {
  it("puts the newest first, without duplicates, capped", () => {
    let list: RecentItem[] = [];
    for (let i = 0; i < 12; i++) list = addRecent(list, pos(i % 10));
    expect(list.length).toBe(RECENT_MAX);
    expect(list[0]).toEqual(pos(1));
    expect(new Set(list.map((x) => x.id)).size).toBe(list.length);
    const move: RecentItem = { kind: "move", id: "t_02djpsvg", reverse: false };
    const back: RecentItem = { kind: "move", id: "t_02djpsvg", reverse: true };
    expect(addRecent([move], back)).toEqual([back, move]);
    expect(addRecent([move, back], move)).toEqual([move, back]);
  });
  it("parses stored JSON defensively", () => {
    expect(parseRecent(null)).toEqual([]);
    expect(parseRecent("not json")).toEqual([]);
    expect(parseRecent('{"a":1}')).toEqual([]);
    expect(
      parseRecent(JSON.stringify([pos(0), { kind: "move", id: "t_02djpsvg" }, { kind: "position", id: "x" }, 5])),
    ).toEqual([pos(0), { kind: "move", id: "t_02djpsvg", reverse: false }]);
  });
});

describe("path finder", () => {
  it("finds the shortest path, says when ends are missing or the same", () => {
    expect(findPath(db(), null, P(1).id)).toEqual({ kind: "incomplete" });
    expect(findPath(db(), "p_zzzzzzzz", P(1).id)).toEqual({ kind: "incomplete" });
    expect(findPath(db(), P(3).id, P(3).id)).toEqual({ kind: "same" });
    const r = findPath(db(), P(0).id, P(259).id);
    expect(r.kind).toBe("found");
    if (r.kind !== "found") return;
    expect(stepFrom(db(), r.steps[0] as Step).position).toBe(P(0).id);
    expect(stepTo(db(), r.steps[r.steps.length - 1] as Step).position).toBe(P(259).id);
  });
  it("reports no path, with the reverse path when there is one", () => {
    // A position with no moves out can't reach anything else.
    const dead = db().positions.find((p) => p.outgoing.length === 0 && p.incoming.length > 0);
    if (!dead) throw new Error("test data: no dead end");
    const other = db().positions.find((p) => p.id !== dead.id && shortestPath(db(), p.id, dead.id) !== null);
    if (!other) throw new Error("test data");
    const r = findPath(db(), dead.id, other.id);
    expect(r.kind).toBe("none");
    if (r.kind === "none") expect(r.reverse?.length).toBeGreaterThan(0);
  });
});

describe("drill playback state", () => {
  it("knows which step plays when, and each step's time range", async () => {
    const path = shortestPath(db(), P(0).id, P(259).id) ?? [];
    const steps = [...path, ...(shortestPath(db(), P(259).id, P(0).id) ?? [])];
    expect(steps.length).toBeGreaterThan(1);
    await ensureFrames(
      db(),
      steps.map((s) => s.transition),
    );
    const { starts, count } = stepKeyframeStarts(db(), steps);
    expect(currentStep(starts, count, 0)).toBe(0);
    expect(currentStep(starts, count, 1e9)).toBe(steps.length - 1);
    for (let i = 0; i < steps.length; i++) {
      const [a, b] = stepTimeRange(starts, count, i);
      expect(b).toBeGreaterThan(a);
      expect(currentStep(starts, count, a)).toBe(i);
      expect(currentStep(starts, count, (a + b) / 2)).toBe(i);
    }
    expect(stepTimeRange(starts, count, steps.length - 1)[1]).toBe(keyframeTime(count - 1));
    expect(currentStep([], 0, 500)).toBe(0);
  });
});

describe("I'm playing: camera", () => {
  it("leaves the view alone for both sides; otherwise faces your player, keeping your rotations", () => {
    const target = { kind: "position", position: P(0).id } as const;
    expect(viewFor(db(), target, DEFAULT_VIEW, null)).toEqual(DEFAULT_VIEW);
    const pose = playbackPreview(db(), target);
    if (!pose) throw new Error("no pose");
    for (const me of ["top", "bottom"] as const) {
      const v = viewFor(db(), target, DEFAULT_VIEW, me);
      expect(v.heading).toBe(nearestHeading(pose, me === "top" ? 0 : 1));
      const turned = viewFor(db(), target, { heading: 2, mirror: false }, me);
      expect(turned.heading).toBe((v.heading + 1) % 4);
    }
    expect(parseRole("top")).toBe("top");
    expect(parseRole("x")).toBeNull();
  });
});
