# GrappleMap SQLite export (`grapplemap.sqlite`)

`web/scripts/build-sqlite.ts` converts `grapplemap.json` (see [json-format.md](json-format.md))
into a SQLite database. CI attaches both files to the rolling `data-latest` GitHub release on
every push to master. The layout is meant to be loadable as-is into Cloudflare D1 or any other
SQLite.

```bash
cd web && npm ci
node scripts/build-sqlite.ts --json ../out/grapplemap.json --out grapplemap.sqlite   # Node 24+
```

Ids are the same as in the JSON (`positions.id` = `nodes[i].id`, `transitions.id` =
`transitions[i].id`). Poses are stored as the JSON text of `[player][joint][xyz]` (metres, y up,
see json-format.md), so they parse to exactly the JSON's numbers.

`meta` records `format = grapplemap-sqlite`, `schema_version` (currently **1**, bumped on a
breaking change), `json_format_version` and `db_md5` (MD5 of the source GrappleMap.txt).

## Tables

| Table | Columns | Notes |
|---|---|---|
| `positions` | `id`, `name`, `display_name`, `description`, `line_nr`, `pose` | All 725 nodes. `name`/`line_nr` are NULL for the 124 unnamed nodes. `name` keeps the literal `\n` markers; `display_name` has them replaced by spaces (`p<id>` for unnamed). `description` is the raw lines joined with newlines. |
| `transitions` | `id`, `name`, `display_name`, `description`, `line_nr`, `detailed`, `bidirectional`, `from_position`, `to_position`, `from_reorientation`, `to_reorientation`, `frame_count` | `*_reorientation` are JSON `{mirror, swap_players, angle, offset}` (apply as in json-format.md). Booleans are 0/1. |
| `frames` | `transition_id`, `frame`, `pose` | Keyframes, `frame` 0-based, `frame_count` rows per transition. |
| `tags` | `id`, `name` | Every tag (ids 1..n in sorted order). |
| `position_tags` | `position_id`, `tag_id` | The position's `tags:` words. |
| `transition_tags` | `transition_id`, `tag_id`, `own` | Tags **under the search rule**: `own = 1` for the transition's own `tags:` words, `own = 0` for tags it only has because both endpoint positions have them (legacy search page / `is_tagged`). Use `WHERE own = 1` for the literal JSON `tags`. |
| `position_properties`, `transition_properties` | `*_id`, `property` | `properties:` words (`top`, `bottom`, `detailed`, `bidirectional`, …). |
| view `steps` | `transition_id`, `reverse`, `from_position`, `to_position` | Every way through the graph: each transition forwards, plus bidirectional ones reversed (= JSON `incoming`/`outgoing`). |
| `search` (FTS5) | `kind`, `id`, `name`, `description`, `tags` | One row per position (`kind = 'position'`) and transition (`'transition'`). `name` is the display name; `tags` are the (search-rule) tags with `_` turned into spaces, so `side` matches `side_control`. Tokenizer `unicode61`. |

## Examples

```sql
-- Transitions out of position 0 (including reversed bidirectional ones)
SELECT s.transition_id, s.reverse, t.display_name, s.to_position
FROM steps s JOIN transitions t ON t.id = s.transition_id
WHERE s.from_position = 0;

-- Full-text search, best first
SELECT kind, id, name FROM search WHERE search MATCH 'kimura' ORDER BY rank LIMIT 20;

-- Positions tagged side_control but not top_kneeling (search page "?side_control,-top_kneeling")
SELECT p.id, p.display_name FROM positions p
WHERE EXISTS (SELECT 1 FROM position_tags pt JOIN tags g ON g.id = pt.tag_id
              WHERE pt.position_id = p.id AND g.name = 'side_control')
  AND NOT EXISTS (SELECT 1 FROM position_tags pt JOIN tags g ON g.id = pt.tag_id
                  WHERE pt.position_id = p.id AND g.name = 'top_kneeling');

-- A transition's keyframes in order
SELECT pose FROM frames WHERE transition_id = 217 ORDER BY frame;
```
