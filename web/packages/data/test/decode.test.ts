import { describe, expect, it } from "vitest";
import { decodePose, encodeCompactPose, encodeDatabaseText, encodePose, readSequences } from "../src/index.ts";
import { dbText } from "./db.ts";

describe("decodePose", () => {
  it("decodes the documented example (first pose, player 0 left toe)", () => {
    const text = dbText();
    const first = readSequences(text)[0];
    expect(first?.poses[0]?.[0][0]).toEqual([0.658, 0.026, -0.594]);
  });

  it("round-trips through encodePose", () => {
    const text = dbText();
    const start = text.indexOf("\n    ") + 1;
    const pose = decodePose(text, start);
    expect(decodePose(encodePose(pose))).toEqual(pose);
    expect(encodePose(pose)).toBe(text.slice(start, start + encodePose(pose).length));
  });

  it("compact form: 276 digits, decodes to the same pose", () => {
    const pose = decodePose(dbText(), dbText().indexOf("\n    ") + 1);
    const c = encodeCompactPose(pose);
    expect(c).toMatch(/^[a-zA-Z0-9]{276}$/);
    expect(decodePose(c)).toStrictEqual(pose);
  });

  it("rejects non-base62 characters", () => {
    expect(() => decodePose("    !".padEnd(300, "a"))).toThrow(/base 62/);
  });
});

describe("readSequences", () => {
  it("re-encodes GrappleMap.txt byte for byte", () => {
    const text = dbText();
    expect(encodeDatabaseText(readSequences(text))).toBe(text);
  });
});
