import {
  displayName,
  type GrappleMapDb,
  getNode,
  getTransition,
  parseSubstrings,
  type SearchQuery,
  searchNodes,
  searchTransitions,
  type TagCondition,
  type TagRefinement,
  tagRefinements,
} from "@grapplemap/data";
import { useDeferredValue, useMemo } from "react";
import styles from "../components/components.module.css";
import { Pager } from "../components/Pager.tsx";
import { ThumbCard } from "../components/ThumbCard.tsx";
import { ViewControls } from "../components/ViewControls.tsx";
import { useDb } from "../db.tsx";
import {
  clampPage,
  formatComposerQuery,
  formatSearchQuery,
  parseSearchQuery,
  positionQuery,
  type SearchState,
} from "../lib/urls.ts";
import { useDebouncedText } from "../lib/useDebouncedText.ts";
import { useQueryState } from "../lib/useQueryState.ts";
import page from "./pages.module.css";

/** 20 positions + 20 transitions: a 40-thumbnail page. */
export const PAGE_SIZE = 20;

function TagChips({
  tags,
  onRemove,
  label,
}: {
  tags: TagCondition[];
  onRemove: (t: TagCondition) => void;
  label: string;
}) {
  if (tags.length === 0) return null;
  return (
    <ul className={styles.chips} aria-label={label}>
      {tags.map((t) => (
        <li key={t.tag} className={styles.chip}>
          {t.tag}
          <button type="button" aria-label={`Remove ${t.tag}`} onClick={() => onRemove(t)}>
            ×
          </button>
        </li>
      ))}
    </ul>
  );
}

function AddTag({
  refinements,
  include,
  onAdd,
}: {
  refinements: TagRefinement[];
  include: boolean;
  onAdd: (tag: string) => void;
}) {
  if (refinements.length === 0) return null;
  return (
    <select
      aria-label={include ? "Add a required tag" : "Add an excluded tag"}
      value=""
      onChange={(e) => e.target.value && onAdd(e.target.value)}
    >
      <option value="">{include ? "+ require tag…" : "− exclude tag…"}</option>
      {refinements.map((r) => (
        <option key={r.tag} value={r.tag}>
          {r.tag} ({include ? r.nodesIn : r.nodesOut}p, {include ? r.transitionsIn : r.transitionsOut}t)
        </option>
      ))}
    </select>
  );
}

function title(db: GrappleMapDb, kind: "p" | "t", id: number): string {
  const item = kind === "p" ? db.nodes[id] : db.transitions[id];
  if (!item) return "";
  const desc = item.description.join("\n").replace(/\\n/g, " ");
  return kind === "p" ? `${desc}\n(p${id})` : `${desc}\n(t${id} @ line ${item.line_nr})`;
}

export default function SearchPage() {
  const db = useDb();
  const [state, setState] = useQueryState(parseSearchQuery, formatSearchQuery);
  // The text box is local state, debounced into the URL; results follow it right away (deferred,
  // so typing stays responsive).
  const [text, setText, flushText] = useDebouncedText(state.text, (t) =>
    setState({ ...state, text: t, positionPage: 0, transitionPage: 0 }),
  );
  const searchText = useDeferredValue(text);
  const query: SearchQuery = useMemo(
    () => ({ tags: state.tags, substrings: parseSubstrings(searchText) }),
    [state.tags, searchText],
  );
  const results = useMemo(
    () => ({ nodes: searchNodes(db, query), transitions: searchTransitions(db, query) }),
    [db, query],
  );
  const refinements = useMemo(() => tagRefinements(db, query, results), [db, query, results]);

  const update = (patch: Partial<SearchState>) => {
    // Any other change carries the text box's current (possibly not yet committed) text along.
    const current = flushText();
    const filtersChanged = "tags" in patch || current !== state.text;
    setState({
      ...state,
      text: current,
      ...(filtersChanged ? { positionPage: 0, transitionPage: 0 } : {}),
      ...patch,
    });
  };
  const included = state.tags.filter((t) => t.include);
  const excluded = state.tags.filter((t) => !t.include);
  const removeTag = (t: TagCondition) => update({ tags: state.tags.filter((x) => x !== t) });
  const addTag = (tag: string, include: boolean) => update({ tags: [...state.tags, { tag, include }] });

  const pp = clampPage(state.positionPage, results.nodes.length, PAGE_SIZE);
  const tp = clampPage(state.transitionPage, results.transitions.length, PAGE_SIZE);
  const pageNodes = results.nodes.slice(pp * PAGE_SIZE, (pp + 1) * PAGE_SIZE);
  const pageTransitions = results.transitions.slice(tp * PAGE_SIZE, (tp + 1) * PAGE_SIZE);
  const vq = positionQuery(state.view);

  return (
    <div className={page.search} data-ready="true">
      <section className={page.filters} aria-label="Filters">
        <div className={page.filterRow}>
          <span className={page.filterLabel}>All of</span>
          <TagChips tags={included} onRemove={removeTag} label="Required tags" />
          <AddTag refinements={refinements} include onAdd={(t) => addTag(t, true)} />
        </div>
        <div className={page.filterRow}>
          <span className={page.filterLabel}>None of</span>
          <TagChips tags={excluded} onRemove={removeTag} label="Excluded tags" />
          <AddTag refinements={refinements} include={false} onAdd={(t) => addTag(t, false)} />
        </div>
        <div className={page.filterRow}>
          <label className={page.filterLabel} htmlFor="search-text">
            Text
          </label>
          <input
            id="search-text"
            type="search"
            placeholder="e.g. kimura"
            value={text}
            onChange={(e) => setText(e.target.value)}
            className={page.textInput}
          />
        </div>
        <ViewControls view={state.view} onChange={(view) => update({ view })} />
      </section>

      <section aria-labelledby="positions-heading">
        <h2 id="positions-heading">
          Positions (<span data-testid="position-count">{results.nodes.length}</span>)
        </h2>
        <Pager
          label="Positions"
          page={pp}
          count={results.nodes.length}
          pageSize={PAGE_SIZE}
          onChange={(positionPage) => update({ positionPage })}
        />
        <ul className={styles.grid} data-testid="position-results">
          {pageNodes.map((n) => (
            <ThumbCard
              key={n}
              db={db}
              target={{ kind: "position", node: n }}
              view={state.view}
              to={`/position/${n}${vq}`}
              title={title(db, "p", n)}
              caption={displayName(getNode(db, n))}
            />
          ))}
        </ul>
      </section>

      <section aria-labelledby="transitions-heading">
        <h2 id="transitions-heading">
          Transitions (<span data-testid="transition-count">{results.transitions.length}</span>)
        </h2>
        <Pager
          label="Transitions"
          page={tp}
          count={results.transitions.length}
          pageSize={PAGE_SIZE}
          onChange={(transitionPage) => update({ transitionPage })}
        />
        <ul className={styles.grid} data-testid="transition-results">
          {pageTransitions.map((t) => (
            <ThumbCard
              key={t}
              db={db}
              target={{ kind: "transition", transition: t }}
              view={state.view}
              to={`/composer/${formatComposerQuery({ kind: "steps", steps: [{ transition: t, reverse: false }] }, state.view)}`}
              title={title(db, "t", t)}
              caption={displayName(getTransition(db, t))}
            />
          ))}
        </ul>
      </section>
    </div>
  );
}
