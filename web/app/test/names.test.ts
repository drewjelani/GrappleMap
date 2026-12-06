import { describe, expect, it } from "vitest";
import type { Step, Transition } from "../../packages/data/src/index.ts";
import { db, P, T } from "../../packages/data/test/db.ts";
import {
  humanizeTag,
  isUnnamedMove,
  legendText,
  moveCaption,
  moveCaptionText,
  moveName,
  positionName,
  startingPoints,
} from "../src/lib/names.ts";
import { positionTitle, transitionTitle } from "../src/lib/titles.ts";

const fwd = (t: Transition): Step => ({ transition: t.id, reverse: false });
const ID = /\b[pt]_[0-9a-hjkmnp-tv-z]{8}\b/;

describe("humanizeTag", () => {
  it("turns identifiers into words", () => {
    expect(humanizeTag("bottom_turned_in")).toBe("bottom turned in");
    expect(humanizeTag("side_control")).toBe("side control");
    expect(humanizeTag("kimura")).toBe("kimura");
    expect(humanizeTag("50_50")).toBe("50/50");
  });
  it("leaves no underscores in any tag of the database", () => {
    for (const t of db().tags) expect(humanizeTag(t)).not.toContain("_");
  });
});

describe("positionName", () => {
  it("is the name of a named position", () => {
    expect(positionName(db(), P(0).id)).toBe("side ctrl w/ near open elbow and crossface");
  });
  it("names every unnamed position after a move, never by id", () => {
    const unnamed = db().positions.filter((p) => p.name === null);
    expect(unnamed.length).toBeGreaterThan(50);
    for (const p of unnamed) {
      const n = positionName(db(), p.id);
      expect(n).not.toMatch(ID);
      expect(n).not.toContain("...");
      expect(n.length).toBeGreaterThan(3);
    }
    const named = unnamed.filter((p) => positionName(db(), p.id).startsWith("after “"));
    expect(named.length / unnamed.length).toBeGreaterThan(0.5);
  });
});

describe("move names and captions", () => {
  it("calls the unnamed '...' steps 'continue'", () => {
    const dots = db().transitions.find((t) => t.name === "...") as Transition;
    expect(isUnnamedMove(dots)).toBe(true);
    expect(moveName(db(), fwd(dots))).toBe("continue");
    expect(isUnnamedMove(T(0))).toBe(false);
  });
  it("captions a move 'name · from → to', following reverse steps", () => {
    const t = T(0);
    const c = moveCaption(db(), fwd(t));
    expect(c.name).toBe(moveName(db(), fwd(t)));
    expect(c.from).toBe(positionName(db(), t.from.position));
    expect(c.to).toBe(positionName(db(), t.to.position));
    expect(moveCaptionText(db(), fwd(t))).toBe(`${c.name} · ${c.from} → ${c.to}`);
    const r = moveCaption(db(), { transition: t.id, reverse: true });
    expect([r.from, r.to]).toEqual([c.to, c.from]);
  });
  it("hover titles carry no ids", () => {
    for (const t of db().transitions.slice(0, 100)) expect(transitionTitle(db(), fwd(t))).not.toMatch(ID);
    for (const p of db().positions.slice(-100)) expect(positionTitle(db(), p)).not.toMatch(ID);
  });
});

describe("legendText", () => {
  it("red = top, blue = bottom for a position or a move that keeps the roles", () => {
    expect(legendText(["top"])).toEqual({ red: "top", blue: "bottom", note: null });
    expect(legendText(["top", "top", "top"])).toEqual({ red: "top", blue: "bottom", note: null });
  });
  it("says when the roles swap", () => {
    expect(legendText(["top", "bottom"])).toEqual({ red: "top → bottom", blue: "bottom → top", note: "roles swap" });
    expect(legendText(["top", "bottom", "top"]).note).toBe("roles swap and swap back");
  });
});

describe("startingPoints", () => {
  it("offers a named, well-connected position per common starting tag", () => {
    const s = startingPoints(db());
    expect(s.map((x) => x.label)).toEqual(
      expect.arrayContaining(["Standing", "Closed guard", "Mount", "Side control"]),
    );
    for (const x of s) {
      const p = db().position(x.position);
      expect(p?.name).not.toBeNull();
      expect(p?.outgoing.length).toBeGreaterThan(0);
    }
  });
});
