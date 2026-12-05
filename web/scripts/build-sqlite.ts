// Build grapplemap.sqlite from the v2 export (modernization plan 4.1). Schema: doc/sqlite-format.md.
//
//   node scripts/build-sqlite.ts [--out grapplemap.sqlite] [--export <dir>]
//
// --export: an export directory (index.json + frames-all.json, `npm run export`). Default: export
// the repository's GrappleMap.txt in memory (same result). Uses node:sqlite (Node 24+, with FTS5).

import { existsSync, rmSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { parseArgs } from "node:util";
import {
  displayName,
  effectiveTransitionTags,
  type GrappleMapDb,
  type Position,
  requireFrames,
  type Transition,
} from "../packages/data/src/index.ts";
import { dbFromExportDir, repoDb } from "./lib/memory.ts";
import { gitRevision } from "./lib/repo.ts";

export const SQLITE_SCHEMA_VERSION = 2;

const SCHEMA = `
CREATE TABLE meta (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
) WITHOUT ROWID;

CREATE TABLE positions (
  id           TEXT PRIMARY KEY,          -- stable id, "p_" + 8 base32 characters
  legacy_index INTEGER UNIQUE,            -- old index-based id (grapplemap.json v1, legacy URLs); NULL if newer
  name         TEXT,                      -- display name; NULL = unnamed position
  display_name TEXT NOT NULL,             -- name, or the id for unnamed positions
  name_lines   TEXT NOT NULL,             -- JSON array of display lines
  notes        TEXT NOT NULL,             -- JSON array of free-text description lines
  line_nr      INTEGER,
  pose         TEXT NOT NULL              -- JSON [player][joint][xyz]
) WITHOUT ROWID;

CREATE TABLE transitions (
  id                 TEXT PRIMARY KEY,    -- stable id, "t_" + 8 base32 characters
  legacy_index       INTEGER UNIQUE,
  name               TEXT NOT NULL,
  display_name       TEXT NOT NULL,
  name_lines         TEXT NOT NULL,
  notes              TEXT NOT NULL,
  line_nr            INTEGER NOT NULL,
  detailed           INTEGER NOT NULL,    -- 0/1
  bidirectional      INTEGER NOT NULL,
  top                INTEGER NOT NULL,
  bottom             INTEGER NOT NULL,
  from_position      TEXT NOT NULL REFERENCES positions(id),
  to_position        TEXT NOT NULL REFERENCES positions(id),
  from_reorientation TEXT NOT NULL,       -- JSON {mirror, swap_players, angle, offset}
  to_reorientation   TEXT NOT NULL,
  frame_count        INTEGER NOT NULL
) WITHOUT ROWID;
CREATE INDEX transitions_from ON transitions(from_position);
CREATE INDEX transitions_to ON transitions(to_position);

CREATE TABLE frames (
  transition_id TEXT NOT NULL REFERENCES transitions(id),
  frame         INTEGER NOT NULL,         -- 0-based keyframe index
  pose          TEXT NOT NULL,            -- JSON [player][joint][xyz]
  PRIMARY KEY (transition_id, frame)
) WITHOUT ROWID;

CREATE TABLE tags (
  id   INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE
);

CREATE TABLE position_tags (
  position_id TEXT NOT NULL REFERENCES positions(id),
  tag_id      INTEGER NOT NULL REFERENCES tags(id),
  PRIMARY KEY (position_id, tag_id)
) WITHOUT ROWID;
CREATE INDEX position_tags_tag ON position_tags(tag_id);

CREATE TABLE transition_tags (
  transition_id TEXT NOT NULL REFERENCES transitions(id),
  tag_id        INTEGER NOT NULL REFERENCES tags(id),
  own           INTEGER NOT NULL,         -- 1: on the transition's own tags: line; 0: only implied
                                          --    (both endpoint positions have it: the search rule)
  PRIMARY KEY (transition_id, tag_id)
) WITHOUT ROWID;
CREATE INDEX transition_tags_tag ON transition_tags(tag_id);

CREATE TABLE position_properties (
  position_id TEXT NOT NULL REFERENCES positions(id),
  property    TEXT NOT NULL,
  PRIMARY KEY (position_id, property)
) WITHOUT ROWID;

CREATE TABLE transition_properties (
  transition_id TEXT NOT NULL REFERENCES transitions(id),
  property      TEXT NOT NULL,            -- e.g. top, bottom, detailed, bidirectional
  PRIMARY KEY (transition_id, property)
) WITHOUT ROWID;

-- References (ref: lines and links), in description order.
CREATE TABLE refs (
  kind      TEXT NOT NULL,                -- 'position' | 'transition'
  entity_id TEXT NOT NULL,                -- positions.id or transitions.id
  ord       INTEGER NOT NULL,
  text      TEXT NOT NULL,
  source    TEXT NOT NULL,
  locator   TEXT,
  url       TEXT,
  PRIMARY KEY (entity_id, ord)
) WITHOUT ROWID;

-- Ways through each position (index.json incoming/outgoing): every transition forwards,
-- and bidirectional ones also reversed.
CREATE VIEW steps AS
  SELECT id AS transition_id, 0 AS reverse, from_position, to_position FROM transitions
  UNION ALL
  SELECT id, 1, to_position, from_position FROM transitions WHERE bidirectional = 1;

-- Full-text search over names, notes, references and tags (tags with _ split into words, so
-- 'side' matches side_control). kind is 'position' or 'transition'; id is the stable id.
CREATE VIRTUAL TABLE search USING fts5(
  kind UNINDEXED,
  id UNINDEXED,
  name,
  description,
  tags,
  tokenize = 'unicode61'
);
`;

function describeText(x: Position | Transition): string {
  return [...x.notes, ...x.references.map((r) => r.text)].join("\n");
}

export function buildSqlite(db: GrappleMapDb, outPath: string): void {
  if (existsSync(outPath)) rmSync(outPath);
  const s = new DatabaseSync(outPath);
  s.exec("PRAGMA journal_mode = OFF; PRAGMA synchronous = OFF;");
  s.exec(SCHEMA);
  s.exec("BEGIN");

  const meta = s.prepare("INSERT INTO meta VALUES (?, ?)");
  meta.run("format", "grapplemap-sqlite");
  meta.run("schema_version", String(SQLITE_SCHEMA_VERSION));
  meta.run("export_format_version", String(db.format_version));
  meta.run("db_md5", db.db_md5);
  meta.run("legacy_db_md5", db.legacy_db_md5 ?? "");
  meta.run("revision", db.revision ?? "");

  const tagIds = new Map<string, number>();
  const insTag = s.prepare("INSERT INTO tags (id, name) VALUES (?, ?)");
  db.tags.forEach((t, i) => {
    tagIds.set(t, i + 1);
    insTag.run(i + 1, t);
  });
  const tagId = (t: string): number => {
    const id = tagIds.get(t);
    if (id === undefined) throw new Error(`tag ${t} missing from top-level tags`);
    return id;
  };

  const insRef = s.prepare("INSERT INTO refs VALUES (?, ?, ?, ?, ?, ?, ?)");
  const insSearch = s.prepare("INSERT INTO search VALUES (?, ?, ?, ?, ?)");
  const insPos = s.prepare("INSERT INTO positions VALUES (?, ?, ?, ?, ?, ?, ?, ?)");
  const insPosTag = s.prepare("INSERT INTO position_tags VALUES (?, ?)");
  const insPosProp = s.prepare("INSERT INTO position_properties VALUES (?, ?)");
  for (const p of db.positions) {
    insPos.run(
      p.id,
      p.legacy_index,
      p.name,
      displayName(p),
      JSON.stringify(p.name_lines),
      JSON.stringify(p.notes),
      p.line_nr,
      JSON.stringify(p.pose),
    );
    for (const t of p.tags) insPosTag.run(p.id, tagId(t));
    for (const x of p.properties) insPosProp.run(p.id, x);
    p.references.forEach((r, i) => {
      insRef.run("position", p.id, i, r.text, r.source, r.locator, r.url);
    });
    insSearch.run("position", p.id, displayName(p), describeText(p), p.tags.join(" ").replaceAll("_", " "));
  }

  const insTr = s.prepare("INSERT INTO transitions VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
  const insFrame = s.prepare("INSERT INTO frames VALUES (?, ?, ?)");
  const insTrTag = s.prepare("INSERT INTO transition_tags VALUES (?, ?, ?)");
  const insTrProp = s.prepare("INSERT INTO transition_properties VALUES (?, ?)");
  const b = (x: boolean) => (x ? 1 : 0);
  for (const t of db.transitions) {
    insTr.run(
      t.id,
      t.legacy_index,
      t.name,
      displayName(t),
      JSON.stringify(t.name_lines),
      JSON.stringify(t.notes),
      t.line_nr,
      b(t.detailed),
      b(t.bidirectional),
      b(t.top),
      b(t.bottom),
      t.from.position,
      t.to.position,
      JSON.stringify(t.from.reorientation),
      JSON.stringify(t.to.reorientation),
      t.frame_count,
    );
    requireFrames(db, t.id).forEach((f, i) => {
      insFrame.run(t.id, i, JSON.stringify(f));
    });
    const tags = effectiveTransitionTags(db, t);
    for (const tag of tags) insTrTag.run(t.id, tagId(tag), t.tags.includes(tag) ? 1 : 0);
    for (const x of t.properties) insTrProp.run(t.id, x);
    t.references.forEach((r, i) => {
      insRef.run("transition", t.id, i, r.text, r.source, r.locator, r.url);
    });
    insSearch.run("transition", t.id, displayName(t), describeText(t), tags.join(" ").replaceAll("_", " "));
  }

  s.exec("COMMIT");
  s.exec("INSERT INTO search(search) VALUES ('optimize'); VACUUM; ANALYZE;");
  s.close();
}

function main(): void {
  const { values } = parseArgs({
    options: {
      export: { type: "string" },
      out: { type: "string", default: "grapplemap.sqlite" },
      // v1 input (grapplemap.json), accepted and ignored so older CI invocations keep working.
      json: { type: "string" },
    },
  });
  if (values.json) console.warn("build-sqlite: --json is ignored (v2 builds from GrappleMap.txt or --export <dir>)");
  const db = values.export ? dbFromExportDir(values.export) : repoDb(gitRevision());
  buildSqlite(db, values.out);

  // Sanity check the result.
  const s = new DatabaseSync(values.out, { readOnly: true });
  const count = (sql: string) => (s.prepare(sql).get() as { n: number }).n;
  const positions = count("SELECT count(*) AS n FROM positions");
  const transitions = count("SELECT count(*) AS n FROM transitions");
  const frames = count("SELECT count(*) AS n FROM frames");
  const hits = count("SELECT count(*) AS n FROM search WHERE search MATCH 'side'");
  s.close();
  if (positions !== db.positions.length || transitions !== db.transitions.length || hits === 0)
    throw new Error("sqlite sanity check failed");
  console.log(
    `${values.out}: ${positions} positions, ${transitions} transitions, ${frames} frames, FTS 'side': ${hits} hits`,
  );
}

if (import.meta.url === `file://${process.argv[1]}`) main();
