import { describe, expect, it } from "vitest";
import { normalizeDescription, parseReference } from "../src/index.ts";

describe("normalizeDescription", () => {
  it("splits names, tags, properties, references and notes", () => {
    const d = normalizeDescription([
      "side ctrl w/\\nnear open elbow ",
      "tags: b a",
      "tags: a c",
      "properties: top detailed",
      'ref: Eddie Bravo "Mastering the System" Episode 67 @ 58:51',
      "todo: fix the hand",
      "",
      "https://youtu.be/xyz?t=2m08s",
    ]);
    expect(d.name).toBe("side ctrl w/ near open elbow");
    expect(d.name_lines).toEqual(["side ctrl w/", "near open elbow"]);
    expect(d.tags).toEqual(["a", "b", "c"]);
    expect(d.properties).toEqual(["detailed", "top"]);
    expect(d.references).toEqual([
      {
        text: 'Eddie Bravo "Mastering the System" Episode 67 @ 58:51',
        source: 'Eddie Bravo "Mastering the System" Episode 67',
        locator: "58:51",
        url: null,
      },
      {
        text: "https://youtu.be/xyz?t=2m08s",
        source: "https://youtu.be/xyz?t=2m08s",
        locator: null,
        url: "https://youtu.be/xyz?t=2m08s",
      },
    ]);
    expect(d.notes).toEqual(["todo: fix the hand"]);
  });

  it("unnamed (no description)", () => {
    expect(normalizeDescription([])).toEqual({
      name: null,
      name_lines: [],
      tags: [],
      properties: [],
      references: [],
      notes: [],
    });
  });

  it("references without a locator", () => {
    expect(parseReference('ref: Eddie Bravo "Advanced Rubber Guard" p227')).toEqual({
      text: 'Eddie Bravo "Advanced Rubber Guard" p227',
      source: 'Eddie Bravo "Advanced Rubber Guard" p227',
      locator: null,
      url: null,
    });
  });
});
