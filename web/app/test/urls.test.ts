import { describe, expect, it } from "vitest";
import { db, P, T } from "../../packages/data/test/db.ts";
import {
  clampPage,
  formatComposerQuery,
  formatExplorerQuery,
  formatMoveQuery,
  formatPathQuery,
  formatPositionQuery,
  formatSearchQuery,
  movePath,
  parseComposerQuery,
  parseExplorerQuery,
  parseLegacyPositionFile,
  parseMoveQuery,
  parsePathQuery,
  parsePositionQuery,
  parseSearchQuery,
  pathPath,
  positionPath,
  positionQuery,
  resolveLegacyDrill,
  resolveLegacyPositions,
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

  it("round-trips the detail-labels filter (d=1)", () => {
    const state = {
      tags: [],
      text: "gable grip",
      view: { heading: 1 as const, mirror: false },
      positionPage: 0,
      transitionPage: 0,
      details: true,
    };
    const q = formatSearchQuery(state);
    expect(q).toBe("?q=gable+grip&d=1");
    expect(parseSearchQuery(q)).toEqual(state);
    expect(parseSearchQuery("?q=x").details).toBeUndefined();
    expect(formatSearchQuery({ ...state, details: false })).toBe("?q=gable+grip");
  });

  it("ignores bad pages and views", () => {
    const s = parseSearchQuery("?v=x&pp=-3&tp=abc");
    expect(s.view).toEqual({ heading: 1, mirror: false });
    expect(s.positionPage).toBe(0);
    expect(s.transitionPage).toBe(0);
  });
});

const A = "t_02djpsvg";
const B = "t_02fy2v7q";

describe("composer URLs", () => {
  it("reads steps and start positions by id", () => {
    expect(parseComposerQuery(`?${A},-${B}`).drill).toEqual({
      kind: "steps",
      steps: [
        { transition: A, reverse: false },
        { transition: B, reverse: true },
      ],
    });
    expect(parseComposerQuery("?p_kmxsd9z9").drill).toEqual({ kind: "position", position: "p_kmxsd9z9" });
    expect(parseComposerQuery("").drill).toBeNull();
    expect(parseComposerQuery("?x,y")).toEqual({ drill: null, legacy: null, view: { heading: 1, mirror: false } });
  });

  it("reads the legacy index forms separately", () => {
    expect(parseComposerQuery("?12,-34")).toEqual({
      drill: null,
      legacy: {
        kind: "steps",
        steps: [
          { index: 12, reverse: false },
          { index: 34, reverse: true },
        ],
      },
      view: { heading: 1, mirror: false },
    });
    expect(parseComposerQuery("?p123&v=n").legacy).toEqual({ kind: "position", index: 123 });
  });

  it("resolves legacy drills through the alias table", () => {
    expect(resolveLegacyDrill(db(), { kind: "steps", steps: [{ index: 12, reverse: true }] })).toEqual({
      kind: "steps",
      steps: [{ transition: T(12).id, reverse: true }],
    });
    expect(resolveLegacyDrill(db(), { kind: "position", index: 0 })).toEqual({ kind: "position", position: P(0).id });
    expect(resolveLegacyDrill(db(), { kind: "position", index: 99_999 })).toBeNull();
  });

  it("round-trips", () => {
    const drill = { kind: "steps" as const, steps: [{ transition: A, reverse: true }] };
    expect(formatComposerQuery(drill)).toBe(`?-${A}`);
    expect(parseComposerQuery(formatComposerQuery(drill)).drill).toEqual(drill);
    expect(formatComposerQuery({ kind: "position", position: "p_kmxsd9z9" }, { heading: 0, mirror: false })).toBe(
      "?p_kmxsd9z9&v=n",
    );
    expect(parseComposerQuery("?p_kmxsd9z9&v=n")).toEqual({
      drill: { kind: "position", position: "p_kmxsd9z9" },
      legacy: null,
      view: { heading: 0, mirror: false },
    });
  });
});

describe("explorer URLs", () => {
  it("reads position id lists (dropping junk and duplicates) and legacy indices", () => {
    const q = parseExplorerQuery("?p_kmxsd9z9,p_a33tp7j4,x,p_kmxsd9z9");
    expect(q.positions).toEqual(["p_kmxsd9z9", "p_a33tp7j4"]);
    expect(q.legacy).toEqual([]);
    expect(parseExplorerQuery("?600,601,600").legacy).toEqual([600, 601]);
    expect(resolveLegacyPositions(db(), [1, 0, 99_999])).toEqual([P(1).id, P(0).id]);
    expect(formatExplorerQuery({ positions: ["p_kmxsd9z9", "p_a33tp7j4"], view: { heading: 1, mirror: false } })).toBe(
      "?p_kmxsd9z9,p_a33tp7j4",
    );
  });
});

describe("position URLs", () => {
  it("parses legacy mkpospages file names", () => {
    expect(parseLegacyPositionFile("p123e.html")).toEqual({ index: 123, view: { heading: 1, mirror: false } });
    expect(parseLegacyPositionFile("p7W.html")).toEqual({ index: 7, view: { heading: 3, mirror: true } });
    expect(parseLegacyPositionFile("p7e320x240.png")).toBeNull();
    expect(positionQuery({ heading: 0, mirror: true })).toBe("?v=N");
    expect(positionQuery({ heading: 1, mirror: false })).toBe("");
    expect(positionPath("p_kmxsd9z9", { heading: 0, mirror: true })).toBe("/position/p_kmxsd9z9?v=N");
  });

  it("clamps pages", () => {
    expect(clampPage(5, 30, 20)).toBe(1);
    expect(clampPage(-1, 30, 20)).toBe(0);
    expect(clampPage(3, 0, 20)).toBe(0);
  });
});

describe("position page URLs with an inline move and a tab", () => {
  it("round-trips the view and the move", () => {
    const state = {
      view: { heading: 0 as const, mirror: true },
      move: { transition: B, reverse: true },
      tab: "moves" as const,
    };
    expect(formatPositionQuery(state)).toBe(`?v=N&m=-${B}`);
    expect(parsePositionQuery(formatPositionQuery(state))).toEqual(state);
    expect(parsePositionQuery("?m=junk").move).toBeNull();
    expect(parsePositionQuery("").move).toBeNull();
  });
  it("keeps the tab in the query (default: moves from here)", () => {
    const map = { view: { heading: 1 as const, mirror: false }, move: null, tab: "map" as const };
    expect(formatPositionQuery(map)).toBe("?tab=map");
    expect(parsePositionQuery("?tab=map")).toEqual(map);
    expect(parsePositionQuery("?tab=in").tab).toBe("in");
    expect(parsePositionQuery("?tab=junk").tab).toBe("moves");
    expect(positionPath("p_kmxsd9z9", undefined, "map")).toBe("/position/p_kmxsd9z9?tab=map");
  });
});

const PA = "p_kmxsd9z9";
const PB = "p_a33tp7j4";

describe("path finder URLs", () => {
  it("round-trips from, to and the view; drops junk", () => {
    const q = { from: PA, to: PB, view: { heading: 3 as const, mirror: false } };
    expect(formatPathQuery(q)).toBe(`?from=${PA}&to=${PB}&v=w`);
    expect(parsePathQuery(formatPathQuery(q))).toEqual(q);
    expect(parsePathQuery("?from=nope&to=p_1").from).toBeNull();
    expect(parsePathQuery("?from=nope&to=p_1").to).toBeNull();
    expect(pathPath()).toBe("/path/");
    expect(pathPath({ to: PB })).toBe(`/path/?to=${PB}`);
  });
});

describe("move page URLs", () => {
  it("puts the transition in the path, direction, view and drill in the query", () => {
    expect(movePath({ transition: A, reverse: false })).toBe(`/move/${A}`);
    expect(movePath({ transition: A, reverse: true }, { heading: 0, mirror: true })).toBe(`/move/${A}?rev=1&v=N`);
    expect(movePath({ transition: A, reverse: false }, undefined, [{ transition: B, reverse: true }])).toBe(
      `/move/${A}?d=-${B}`,
    );
  });
  it("round-trips, ignoring a bad drill", () => {
    const q = {
      reverse: true,
      view: { heading: 2 as const, mirror: false },
      drill: [{ transition: B, reverse: false }],
    };
    expect(parseMoveQuery(formatMoveQuery(q))).toEqual(q);
    expect(parseMoveQuery("?d=nope").drill).toEqual([]);
    expect(parseMoveQuery("").reverse).toBe(false);
  });
});
