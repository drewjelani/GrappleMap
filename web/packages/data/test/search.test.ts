import { describe, expect, it } from "vitest";
import {
  displayName,
  editDistance,
  getPosition,
  getTransition,
  queryWords,
  rankedSearch,
  searchNamedPositions,
  suggestCorrection,
  typoAllowance,
} from "../src/index.ts";
import { db } from "./db.ts";

const positionNames = (ids: string[], n = 5) => ids.slice(0, n).map((id) => displayName(getPosition(db(), id)));
const moveNames = (ids: string[], n = 5) => ids.slice(0, n).map((id) => displayName(getTransition(db(), id)));

describe("query words", () => {
  it("lowercases, splits on non-letters and drops stopwords", () => {
    expect(queryWords("Armbar from the Guard")).toEqual(["armbar", "guard"]);
    expect(queryWords("side_control w/ kimura")).toEqual(["side", "control", "kimura"]);
    expect(queryWords("50/50")).toEqual(["50", "50"]);
  });
  it("keeps the words if they are all stopwords", () => {
    expect(queryWords("from to")).toEqual(["from", "to"]);
    expect(queryWords("  ")).toEqual([]);
  });
});

describe("edit distance", () => {
  it("counts insertions, deletions, substitutions and adjacent swaps", () => {
    expect(editDistance("triangel", "triangle")).toBe(1);
    expect(editDistance("kimura", "kimora")).toBe(1);
    expect(editDistance("guilotine", "guillotine")).toBe(1);
    expect(editDistance("omoplata", "omoplatta")).toBe(1);
    expect(editDistance("abc", "abc")).toBe(0);
    expect(editDistance("mount", "guard")).toBe(5);
  });
  it("stops early above the maximum", () => {
    expect(editDistance("mount", "guard", 2)).toBe(3);
    expect(editDistance("a", "abcdef", 1)).toBe(2);
  });
  it("allows more typos in longer words", () => {
    expect(typoAllowance("arm")).toBe(0);
    expect(typoAllowance("mount")).toBe(1);
    expect(typoAllowance("triangle")).toBe(2);
  });
});

describe("ranked search", () => {
  it("without text: everything, in export order", () => {
    const r = rankedSearch(db(), {});
    expect(r.positions).toEqual(db().positions.map((p) => p.id));
    expect(r.transitions).toEqual(db().transitions.map((t) => t.id));
  });

  it("ranks name matches before tag-only matches", () => {
    const r = rankedSearch(db(), { text: "mount" });
    // Every name match comes before the first item that only has it in its tags or notes.
    const nameHit = r.positions.map((id) => (getPosition(db(), id).name ?? "").toLowerCase().includes("mount"));
    expect(nameHit[0]).toBe(true);
    const lastName = nameHit.lastIndexOf(true);
    const firstOther = nameHit.indexOf(false);
    expect(firstOther === -1 || lastName < firstOther).toBe(true);
    expect(nameHit.filter((x) => !x).length).toBeGreaterThan(0);
  });

  it("is an AND over name and tags, ignoring stopwords: “armbar from guard”", () => {
    const r = rankedSearch(db(), { text: "armbar from guard" });
    // "armbar" also finds "arm bar"; the database has armbar moves from guard, no such positions.
    expect(moveNames(r.transitions, 1)[0]?.toLowerCase().replace(/\s/g, "")).toBe("armbar");
    const t = getTransition(db(), r.transitions[0] as string);
    const from = getPosition(db(), t.from.position);
    expect(`${from.name} ${from.tags.join(" ")}`).toContain("guard");
    expect(rankedSearch(db(), { text: "armbar guard" })).toEqual(r);
  });

  it("tolerates typos: “triangel” finds triangles", () => {
    const r = rankedSearch(db(), { text: "triangel" });
    expect(r.positions.length).toBeGreaterThan(0);
    expect(positionNames(r.positions, 3).every((n) => n.toLowerCase().includes("triangle"))).toBe(true);
    expect(moveNames(r.transitions, 1)[0]?.toLowerCase()).toContain("triangle");
    expect(suggestCorrection(db(), "triangel")).toBe("triangle");
  });

  it("doesn't fuzz words that exist", () => {
    // "mount" is a real word: no near misses ("count", …) among the results.
    for (const id of rankedSearch(db(), { text: "mount" }).positions) {
      const p = getPosition(db(), id);
      expect(
        `${p.name} ${p.tags.join(" ")} ${p.notes.join(" ")} ${p.properties.join(" ")} ${p.references.map((x) => x.text).join(" ")}`.toLowerCase(),
      ).toContain("mount");
    }
    expect(suggestCorrection(db(), "mount")).toBeNull();
  });

  it("puts the whole phrase in the name first: “closed guard”", () => {
    const top = positionNames(rankedSearch(db(), { text: "closed guard" }).positions, 3);
    for (const n of top) expect(n.toLowerCase()).toContain("closed guard");
  });

  it("applies tag filters", () => {
    const r = rankedSearch(db(), { text: "kimura", tags: [{ tag: "side_control", include: true }] });
    expect(r.positions.length).toBeGreaterThan(0);
    for (const id of r.positions) expect(getPosition(db(), id).tags).toContain("side_control");
  });

  it("finds nothing for gibberish, and suggests nothing", () => {
    const r = rankedSearch(db(), { text: "zzqqxx" });
    expect(r.positions).toEqual([]);
    expect(r.transitions).toEqual([]);
    expect(suggestCorrection(db(), "zzqqxx")).toBeNull();
  });

  it("named positions for pickers", () => {
    const ids = searchNamedPositions(db(), "mount", 4);
    expect(ids.length).toBe(4);
    for (const id of ids) expect(getPosition(db(), id).name).not.toBeNull();
  });
});
