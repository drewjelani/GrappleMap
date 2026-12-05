import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { db, P, T } from "../packages/data/test/db.ts";
import { buildSqlite } from "./build-sqlite.ts";

describe("build-sqlite", () => {
  it("writes every table keyed by stable ids, the tag rule, references and the FTS index", () => {
    const out = join(mkdtempSync(join(tmpdir(), "gm-sqlite-")), "grapplemap.sqlite");
    const d = db();
    buildSqlite(d, out);
    const s = new DatabaseSync(out, { readOnly: true });
    const one = (sql: string, ...args: (string | number)[]) => s.prepare(sql).get(...args) as Record<string, unknown>;
    expect(one("SELECT count(*) AS n FROM positions").n).toBe(725);
    expect(one("SELECT count(*) AS n FROM positions WHERE name IS NULL").n).toBe(124);
    expect(one("SELECT count(*) AS n FROM transitions").n).toBe(1485);
    expect(one("SELECT count(*) AS n FROM frames").n).toBe(d.transitions.reduce((a, t) => a + t.frame_count, 0));
    expect(one("SELECT count(*) AS n FROM tags").n).toBe(d.tags.length);
    expect(one("SELECT value FROM meta WHERE key = 'db_md5'").value).toBe(d.db_md5);
    expect(one("SELECT value FROM meta WHERE key = 'schema_version'").value).toBe("2");
    // Stable ids as keys, legacy indices alongside.
    expect(one("SELECT id FROM positions WHERE legacy_index = 0").id).toBe(P(0).id);
    expect(one("SELECT legacy_index FROM transitions WHERE id = ?", T(5).id).legacy_index).toBe(5);
    expect(one("SELECT from_position FROM transitions WHERE id = ?", T(0).id).from_position).toBe(T(0).from.position);
    // Poses round-trip exactly through JSON text.
    expect(
      JSON.parse(String(one("SELECT pose FROM frames WHERE transition_id = ? AND frame = 1", T(5).id).pose)),
    ).toEqual(d.loadedFrames(T(5).id)?.[1]);
    // Own vs implied transition tags.
    const own = one("SELECT count(*) AS n FROM transition_tags WHERE own = 1").n;
    expect(own).toBe(d.transitions.reduce((a, t) => a + t.tags.length, 0));
    expect(Number(one("SELECT count(*) AS n FROM transition_tags WHERE own = 0").n)).toBeGreaterThan(1000);
    // Steps view matches incoming/outgoing.
    const outgoing = d.positions.reduce((a, n) => a + n.outgoing.length, 0);
    expect(one("SELECT count(*) AS n FROM steps").n).toBe(outgoing);
    // References.
    const refs =
      d.transitions.reduce((a, t) => a + t.references.length, 0) +
      d.positions.reduce((a, p) => a + p.references.length, 0);
    expect(one("SELECT count(*) AS n FROM refs").n).toBe(refs);
    expect(Number(one("SELECT count(*) AS n FROM refs WHERE locator IS NOT NULL").n)).toBeGreaterThan(500);
    // FTS: names and tag words.
    const hit = s.prepare("SELECT kind, id FROM search WHERE search MATCH ? ORDER BY rank").all("crossface") as {
      kind: string;
      id: string;
    }[];
    expect(hit.some((h) => h.kind === "position" && h.id === P(0).id)).toBe(true);
    s.close();
  });
});
