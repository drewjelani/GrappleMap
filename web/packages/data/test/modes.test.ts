import { describe, expect, it } from "vitest";
import {
  ensureFrames,
  type Heading,
  Joint,
  keyframeTime,
  nearestHeading,
  PLAYBACK_TIMING,
  performerGroupOrder,
  playbackFrames,
  playbackPreview,
  playbackProgress,
  poseHeadHeight,
  randomPath,
  roleAfter,
  type Step,
  stepKeyframeStarts,
  stepSwapsRoles,
  viewCamera,
} from "../src/index.ts";
import { db } from "./db.ts";

const fwd = (id: string): Step => ({ transition: id, reverse: false });

describe("I'm playing Top/Bottom: group order", () => {
  it("shows both sides, Top first, when no side is chosen", () => {
    expect(performerGroupOrder(null)).toEqual([
      { role: "top", collapsed: false },
      { role: "bottom", collapsed: false },
      { role: null, collapsed: false },
    ]);
  });
  it("puts your moves first and collapses the opponent's", () => {
    expect(performerGroupOrder("bottom")).toEqual([
      { role: "bottom", collapsed: false },
      { role: null, collapsed: false },
      { role: "top", collapsed: true },
    ]);
    expect(performerGroupOrder("top")[0]).toEqual({ role: "top", collapsed: false });
    expect(performerGroupOrder("top")[2]).toEqual({ role: "bottom", collapsed: true });
  });
});

describe("roles through a sequence", () => {
  it("flips at every role-swapping step", () => {
    const swap = db().transitions.find((t) => stepSwapsRoles(db(), fwd(t.id)));
    const keep = db().transitions.find((t) => !stepSwapsRoles(db(), fwd(t.id)));
    if (!swap || !keep) throw new Error("test data");
    expect(roleAfter(db(), [], "bottom")).toBe("bottom");
    expect(roleAfter(db(), [fwd(keep.id)], "bottom")).toBe("bottom");
    expect(roleAfter(db(), [fwd(swap.id)], "bottom")).toBe("top");
    expect(roleAfter(db(), [fwd(swap.id), fwd(swap.id)], "top")).toBe("top");
  });
});

describe("drill step boundaries", () => {
  it("match playbackFrames, so the current step can be found from the playback time", async () => {
    let seed = 7;
    const random = () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    const steps = randomPath(db(), 64, random);
    await ensureFrames(
      db(),
      steps.map((s) => s.transition),
    );
    const { starts, count } = stepKeyframeStarts(db(), steps);
    expect(count).toBe(playbackFrames(db(), { kind: "steps", steps }).length);
    expect(starts[0]).toBe(0);
    for (let i = 1; i < starts.length; i++) expect(starts[i]).toBeGreaterThan(starts[i - 1] as number);
    // Seeking to a step start lands on that keyframe.
    expect(playbackProgress(count, keyframeTime(starts[2] as number))).toBe(starts[2]);
    expect(keyframeTime(0)).toBe(PLAYBACK_TIMING.holdStartMs);
    expect(stepKeyframeStarts(db(), [])).toEqual({ starts: [], count: 0 });
  });
});

describe("camera: the chosen player nearest the viewer", () => {
  it("faces each player from opposite sides when they are apart, and is the best of the four headings", () => {
    let apart = 0;
    for (const p of db().positions) {
      const pose = playbackPreview(db(), { kind: "position", position: p.id });
      if (!pose) continue;
      const head = poseHeadHeight(pose);
      const core = (q: 0 | 1) => pose[q][Joint.Core] as [number, number, number];
      const gain = (h: Heading, q: 0 | 1) => {
        const cam = viewCamera({ heading: h, mirror: false }, head).position;
        const d = (c: [number, number, number]) => Math.hypot(cam[0] - c[0], cam[1] - c[1], cam[2] - c[2]);
        return d(core(q === 0 ? 1 : 0)) - d(core(q));
      };
      for (const q of [0, 1] as const) {
        const h = nearestHeading(pose, q);
        for (const other of [0, 1, 2, 3] as const) expect(gain(h, q)).toBeGreaterThanOrEqual(gain(other, q) - 1e-9);
      }
      const [a, b] = [core(0), core(1)];
      if (Math.hypot(a[0] - b[0], a[2] - b[2]) > 0.4) {
        expect((nearestHeading(pose, 0) + 2) % 4).toBe(nearestHeading(pose, 1));
        apart++;
      }
    }
    expect(apart).toBeGreaterThan(50);
  });
});
