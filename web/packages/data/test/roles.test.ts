import { describe, expect, it } from "vitest";
import {
  groupStepsByPerformer,
  Joint,
  type Position,
  redRoles,
  type Step,
  stepPerformer,
  stepSwapsRoles,
  type Transition,
} from "../src/index.ts";
import { db } from "./db.ts";

const fwd = (t: Transition): Step => ({ transition: t.id, reverse: false });
const rev = (t: Transition): Step => ({ transition: t.id, reverse: true });
const swapping = () => db().transitions.filter((t) => stepSwapsRoles(db(), fwd(t)));
/** Head + core height: higher for the player on top (a bridge lifts the bottom player's hips only). */
const height = (p: Position, player: 0 | 1) =>
  ((p.pose[player][Joint.Core] as number[])[1] as number) + ((p.pose[player][Joint.Head] as number[])[1] as number);

describe("the red = top convention", () => {
  it("player 0 is above player 1 in pinning positions and where the role tags say so", () => {
    // Statistically: a few transitional poses (entering a position, bridging) are exceptions.
    for (const tag of ["mount", "side_control", "knee_on_belly", "north_south", "top_kneeling", "bottom_supine"]) {
      const ps = db().positions.filter((p) => p.tags.includes(tag));
      expect(ps.length, tag).toBeGreaterThan(3);
      const above = ps.filter((p) => height(p, 0) > height(p, 1)).length;
      expect(above / ps.length, tag).toBeGreaterThan(0.9);
    }
  });

  it("some transitions swap the roles (sweeps, reversals), most don't", () => {
    const n = swapping().length;
    expect(n).toBeGreaterThan(50);
    expect(n).toBeLessThan(db().transitions.length / 2);
    const sweep = db().transitions.find((t) => t.name === "sweep finish" && stepSwapsRoles(db(), fwd(t)));
    expect(sweep?.bottom).toBe(true);
  });
});

describe("stepPerformer", () => {
  it("follows the top/bottom properties forwards", () => {
    for (const t of db().transitions.slice(0, 200))
      expect(stepPerformer(db(), fwd(t))).toBe(t.top ? "top" : t.bottom ? "bottom" : null);
  });

  it("keeps the performer for reverse steps unless the transition swaps roles", () => {
    const plain = db().transitions.find((t) => t.bidirectional && t.top && !stepSwapsRoles(db(), fwd(t)));
    if (plain) expect(stepPerformer(db(), rev(plain))).toBe("top");
    const swap = swapping().find((t) => t.top || t.bottom);
    if (!swap) throw new Error("no role-swapping move");
    expect(stepPerformer(db(), rev(swap))).toBe(swap.top ? "bottom" : "top");
  });
});

describe("groupStepsByPerformer", () => {
  it("partitions a position's moves, keeping their order", () => {
    const p = db().positions.find((x) => x.outgoing.length >= 6) as Position;
    const g = groupStepsByPerformer(db(), p.outgoing);
    expect(g.top.length + g.bottom.length + g.other.length).toBe(p.outgoing.length);
    for (const s of g.top) expect(stepPerformer(db(), s)).toBe("top");
    for (const s of g.bottom) expect(stepPerformer(db(), s)).toBe("bottom");
    for (const s of g.other) expect(stepPerformer(db(), s)).toBeNull();
    const order = (xs: Step[]) => xs.map((s) => p.outgoing.indexOf(s));
    for (const xs of [g.top, g.bottom, g.other]) expect(order(xs)).toEqual([...order(xs)].sort((a, b) => a - b));
  });
});

describe("redRoles", () => {
  it("starts on top and flips after each role-swapping step", () => {
    const swap = swapping()[0] as Transition;
    const plain = db().transitions.find((t) => !stepSwapsRoles(db(), fwd(t))) as Transition;
    expect(redRoles(db(), [])).toEqual(["top"]);
    expect(redRoles(db(), [fwd(plain)])).toEqual(["top", "top"]);
    expect(redRoles(db(), [fwd(swap), fwd(plain), fwd(swap)])).toEqual(["top", "bottom", "bottom", "top"]);
  });
});
