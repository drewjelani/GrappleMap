import { describe, expect, it } from "vitest";
import {
  clampPage,
  formatComposerQuery,
  formatExplorerQuery,
  formatSearchQuery,
  parseComposerQuery,
  parseExplorerQuery,
  parseLegacyPositionFile,
  parseSearchQuery,
  positionQuery,
  splitQuery,
} from "../src/lib/urls.ts";

describe("splitQuery", () => {
  it("separates the bare legacy part from key=value params", () => {
    const { bare, params } = splitQuery("?a,-b&q=x%20y&v=W");
    expect(bare).toBe("a,-b");
    expect(params.get("q")).toBe("x y");
    expect(params.get("v")).toBe("W");
    expect(splitQuery("").bare).toBe("");
    expect(splitQuery("?v=n").bare).toBe("");
  });
});

describe("search URLs", () => {
  it("reads the legacy format", () => {
    const s = parseSearchQuery("?side_control,-top_kneeling");
    expect(s.tags).toEqual([
      { tag: "side_control", include: true },
      { tag: "top_kneeling", include: false },
    ]);
    expect(s.text).toBe("");
    expect(s.view).toEqual({ heading: 1, mirror: false });
    expect(s.positionPage).toBe(0);
  });

  it("round-trips the app's state", () => {
    const state = {
      tags: [
        { tag: "a", include: true },
        { tag: "b_c", include: false },
      ],
      text: "kimura arm",
      view: { heading: 3 as const, mirror: true },
      positionPage: 2,
      transitionPage: 0,
    };
    const q = formatSearchQuery(state);
    expect(q).toBe("?a,-b_c&q=kimura+arm&v=W&pp=3");
    expect(parseSearchQuery(q)).toEqual(state);
  });

  it("omits defaults", () => {
    expect(
      formatSearchQuery({
        tags: [],
        text: " ",
        view: { heading: 1, mirror: false },
        positionPage: 0,
        transitionPage: 0,
      }),
    ).toBe("");
  });

  it("ignores bad pages and views", () => {
    const s = parseSearchQuery("?v=x&pp=-3&tp=abc");
    expect(s.view).toEqual({ heading: 1, mirror: false });
    expect(s.positionPage).toBe(0);
    expect(s.transitionPage).toBe(0);
  });
});

describe("composer URLs", () => {
  it("reads steps and start positions", () => {
    expect(parseComposerQuery("?12,-34").drill).toEqual({
      kind: "steps",
      steps: [
        { transition: 12, reverse: false },
        { transition: 34, reverse: true },
      ],
    });
    expect(parseComposerQuery("?p123").drill).toEqual({ kind: "position", node: 123 });
    expect(parseComposerQuery("").drill).toBeNull();
    expect(parseComposerQuery("?x,y").drill).toBeNull();
  });

  it("round-trips", () => {
    const drill = { kind: "steps" as const, steps: [{ transition: 5, reverse: true }] };
    expect(formatComposerQuery(drill)).toBe("?-5");
    expect(formatComposerQuery({ kind: "position", node: 9 }, { heading: 0, mirror: false })).toBe("?p9&v=n");
    expect(parseComposerQuery("?p9&v=n")).toEqual({
      drill: { kind: "position", node: 9 },
      view: { heading: 0, mirror: false },
    });
  });
});

describe("explorer URLs", () => {
  it("reads node lists, dropping junk and duplicates", () => {
    expect(parseExplorerQuery("?600,601,x,600").nodes).toEqual([600, 601]);
    expect(formatExplorerQuery({ nodes: [3, 4], view: { heading: 1, mirror: false } })).toBe("?3,4");
  });
});

describe("position URLs", () => {
  it("parses legacy mkpospages file names", () => {
    expect(parseLegacyPositionFile("p123e.html")).toEqual({ node: 123, view: { heading: 1, mirror: false } });
    expect(parseLegacyPositionFile("p7W.html")).toEqual({ node: 7, view: { heading: 3, mirror: true } });
    expect(parseLegacyPositionFile("p7e320x240.png")).toBeNull();
    expect(positionQuery({ heading: 0, mirror: true })).toBe("?v=N");
    expect(positionQuery({ heading: 1, mirror: false })).toBe("");
  });

  it("clamps pages", () => {
    expect(clampPage(5, 30, 20)).toBe(1);
    expect(clampPage(-1, 30, 20)).toBe(0);
    expect(clampPage(3, 0, 20)).toBe(0);
  });
});
