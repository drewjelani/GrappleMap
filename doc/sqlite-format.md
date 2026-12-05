# GrappleMap SQLite export (`grapplemap.sqlite`)

`web/scripts/build-sqlite.ts` writes the v2 export (see [json-format.md](json-format.md)) as a
SQLite database. The layout is meant to be loadable as-is into Cloudflare D1 or any other SQLite.

```bash
cd web && npm ci                                                 # Node 24+ (node:sqlite, with FTS5)
npm run build:sqlite -- --out grapplemap.sqlite                  # from GrappleMap.txt + data/ (in memory)
node scripts/build-sqlite.ts --export ../out/v2 --out grapplemap.sqlite   # from an export directory
```

Both give the same database. Primary keys are the **stable ids** (`p_…`, `t_…`; see
json-format.md "Stable ids"); `legacy_index` holds the old index-based id (grapplemap.json v1, the
pre-v2 URLs), NULL for entities added since. Poses are stored as the JSON text of
`[player][joint][xyz]` (metres, y up), decoded from the export's encoded poses, so they parse to
exact multiples of 0.001.

`meta` records `format = grapplemap-sqlite`, `schema_version` (currently **2**, bumped on a
breaking change), `export_format_version` (2), `db_md5` (MD5 of the source GrappleMap.txt),
`legacy_db_md5` and `revision` (git commit; empty if unknown).

## Tables

| Table | Columns | Notes |
|---|---|---|
| `positions` | `id`, `legacy_index`, `name`, `display_name`, `name_lines`, `notes`, `line_nr`, `pose` | All 725 positions. `name`/`line_nr` are NULL for the 124 unnamed ones. `name` is the display name (no `\n` markers); `display_name` is the name, or the id for unnamed positions. `name_lines` and `notes` are JSON arrays. |
| `transitions` | `id`, `legacy_index`, `name`, `display_name`, `name_lines`, `notes`, `line_nr`, `detailed`, `bidirectional`, `top`, `bottom`, `from_position`, `to_position`, `from_reorientation`, `to_reorientation`, `frame_count` | `*_reorientation` are JSON `{mirror, swap_players, angle, offset}` (apply as in json-format.md). Booleans are 0/1. |
| `frames` | `transition_id`, `frame`, `pose` | Keyframes, `frame` 0-based, `frame_count` rows per transition. |
| `tags` | `id`, `name` | Every tag (ids 1..n in sorted order). |
| `position_tags` | `position_id`, `tag_id` | The position's `tags:` words. |
| `transition_tags` | `transition_id`, `tag_id`, `own` | Tags **under the search rule**: `own = 1` for the transition's own `tags:` words, `own = 0` for tags it only has because both endpoint positions have them (legacy search page, `is_tagged`). Use `WHERE own = 1` for the export's `tags`. |
| `position_properties`, `transition_properties` | `*_id`, `property` | `properties:` words (`top`, `bottom`, `detailed`, `bidirectional`, …). |
| `refs` | `kind`, `entity_id`, `ord`, `text`, `source`, `locator`, `url` | References (`ref:` lines and links), `ord` 0-based in description order; `kind` is `'position'` or `'transition'`. |
| view `steps` | `transition_id`, `reverse`, `from_position`, `to_position` | Every way through the graph: each transition forwards, plus bidirectional ones reversed (= the export's `incoming`/`outgoing`). |
| `search` (FTS5) | `kind`, `id`, `name`, `description`, `tags` | One row per position (`kind = 'position'`) and transition (`'transition'`). `name` is the display name, `description` the notes and references, and `tags` the (search-rule) tags with `_` turned into spaces, so `side` matches `side_control`. Tokenizer `unicode61`. |

## Examples

```sql
-- Transitions out of a position (including reversed bidirectional ones)
SELECT s.transition_id, s.reverse, t.display_name, s.to_position
FROM steps s JOIN transitions t ON t.id = s.transition_id
WHERE s.from_position = 'p_kmxsd9z9';

-- An old index-based link (composer ?12,-34): which transitions?
SELECT legacy_index, id FROM transitions WHERE legacy_index IN (12, 34);

-- Full-text search, best first
SELECT kind, id, name FROM search WHERE search MATCH 'kimura' ORDER BY rank LIMIT 20;

-- Positions tagged side_control but not top_kneeling (search page "?side_control,-top_kneeling")
SELECT p.id, p.display_name FROM positions p
WHERE EXISTS (SELECT 1 FROM position_tags pt JOIN tags g ON g.id = pt.tag_id
              WHERE pt.position_id = p.id AND g.name = 'side_control')
  AND NOT EXISTS (SELECT 1 FROM position_tags pt JOIN tags g ON g.id = pt.tag_id
                  WHERE pt.position_id = p.id AND g.name = 'top_kneeling');

-- A transition's keyframes in order, and where it is cited
SELECT pose FROM frames WHERE transition_id = 't_gkzz64yz' ORDER BY frame;
SELECT source, locator FROM refs WHERE entity_id = 't_gkzz64yz' ORDER BY ord;
```

## Changes from schema version 1

Ids are the stable string ids (were the v1 integer indices, now in `legacy_index`); `name` is the
display name (was the raw name with `\n` markers) and `name_lines` was added; `description`
(raw lines) was replaced by `notes` and the new `refs` table; `top`/`bottom` columns were added;
`meta.json_format_version` became `export_format_version`, and `legacy_db_md5` and `revision` were
added.
