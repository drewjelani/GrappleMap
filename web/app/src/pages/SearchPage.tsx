import {
  getPosition,
  parseSubstrings,
  type SearchQuery,
  type Step,
  searchPositions,
  searchTransitions,
  type TagCondition,
  type TagRefinement,
  tagRefinements,
} from "@grapplemap/data";
import { useDeferredValue, useMemo, useState } from "react";
import styles from "../components/components.module.css";
import { Pager } from "../components/Pager.tsx";
import { ThumbCard } from "../components/ThumbCard.tsx";
import { ViewControls } from "../components/ViewControls.tsx";
import { useDb } from "../db.tsx";
import { humanizeTag, moveCaption, positionName } from "../lib/names.ts";
import { positionTitle, transitionTitle } from "../lib/titles.ts";
import {
  clampPage,
  formatSearchQuery,
  movePath,
  parseSearchQuery,
  positionPath,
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
        <li key={t.tag} className={styles.chip} data-tag={t.tag}>
          {humanizeTag(t.tag)}
          <button type="button" aria-label={`Remove ${humanizeTag(t.tag)}`} onClick={() => onRemove(t)}>
            ×
          </button>
        </li>
      ))}
    </ul>
  );
}

/** A tag picker; stays visible (disabled) when no tag would narrow the results further. */
function AddTag({
  refinements,
  include,
  onAdd,
}: {
  refinements: TagRefinement[];
  include: boolean;
  onAdd: (tag: string) => void;
}) {
  return (
    <select
      aria-label={include ? "Add a required tag" : "Add an excluded tag"}
      value=""
      disabled={refinements.length === 0}
      onChange={(e) => e.target.value && onAdd(e.target.value)}
    >
      <option value="">
        {refinements.length === 0 ? "no other tags" : include ? "+ must have tag…" : "− must not have tag…"}
      </option>
      {refinements.map((r) => {
        const p = include ? r.positionsIn : r.positionsOut;
        const t = include ? r.transitionsIn : r.transitionsOut;
        return (
          <option key={r.tag} value={r.tag}>
            {humanizeTag(r.tag)} ({p} positions, {t} moves)
          </option>
        );
      })}
    </select>
  );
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
    () => ({ positions: searchPositions(db, query), transitions: searchTransitions(db, query) }),
    [db, query],
  );
  const refinements = useMemo(() => tagRefinements(db, query, results), [db, query, results]);
  // Tag filters are an advanced feature: collapsed unless the URL already has some.
  const [filtersOpen, setFiltersOpen] = useState(() => state.tags.length > 0);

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
  const clearAll = () => {
    setText("");
    flushText();
    setState({ ...state, tags: [], text: "", positionPage: 0, transitionPage: 0 });
  };

  const pp = clampPage(state.positionPage, results.positions.length, PAGE_SIZE);
  const tp = clampPage(state.transitionPage, results.transitions.length, PAGE_SIZE);
  const pagePositions = results.positions.slice(pp * PAGE_SIZE, (pp + 1) * PAGE_SIZE);
  const pageTransitions = results.transitions.slice(tp * PAGE_SIZE, (tp + 1) * PAGE_SIZE);
  const nothing = results.positions.length === 0 && results.transitions.length === 0;
  const filtering = state.tags.length > 0 || text.trim() !== "";

  return (
    <div className={page.search} data-ready="true">
      <div className={page.searchBox}>
        <label className={page.searchLabel} htmlFor="search-text">
          Search positions and moves
        </label>
        <input
          id="search-text"
          type="search"
          placeholder="e.g. kimura, side control, darce"
          value={text}
          onChange={(e) => setText(e.target.value)}
          className={page.textInput}
        />
      </div>

      <details className={page.filters} open={filtersOpen} onToggle={(e) => setFiltersOpen(e.currentTarget.open)}>
        <summary>
          Filters{state.tags.length > 0 && <span className={page.filterCount}> ({state.tags.length} tags)</span>}
        </summary>
        <div className={page.filterBody}>
          <div className={page.filterRow}>
            <span className={page.filterLabel}>Must have</span>
            <TagChips tags={included} onRemove={removeTag} label="Required tags" />
            <AddTag refinements={refinements} include onAdd={(t) => addTag(t, true)} />
          </div>
          <div className={page.filterRow}>
            <span className={page.filterLabel}>Must not have</span>
            <TagChips tags={excluded} onRemove={removeTag} label="Excluded tags" />
            <AddTag refinements={refinements} include={false} onAdd={(t) => addTag(t, false)} />
          </div>
          <ViewControls view={state.view} onChange={(view) => update({ view })} label="Thumbnail view" />
        </div>
      </details>

      {nothing && (
        <div className={page.empty} role="status" data-testid="no-results">
          <p>
            No positions or moves match
            {text.trim() !== "" && (
              <>
                {" "}
                “<b>{text.trim()}</b>”
              </>
            )}
            {state.tags.length > 0 && <> with these tags</>}.
          </p>
          <p className={page.muted}>Try fewer words, or check the spelling (the search looks for exact word parts).</p>
          {filtering && (
            <button type="button" onClick={clearAll}>
              Clear search and filters
            </button>
          )}
        </div>
      )}

      <section aria-labelledby="positions-heading">
        <h2 id="positions-heading">
          Positions (<span data-testid="position-count">{results.positions.length}</span>)
        </h2>
        <Pager
          label="Positions"
          page={pp}
          count={results.positions.length}
          pageSize={PAGE_SIZE}
          onChange={(positionPage) => update({ positionPage })}
        />
        {results.positions.length === 0 && !nothing && <p className={page.muted}>No positions match.</p>}
        <ul className={styles.grid} data-testid="position-results">
          {pagePositions.map((n) => (
            <ThumbCard
              key={n}
              db={db}
              target={{ kind: "position", position: n }}
              view={state.view}
              to={positionPath(n, state.view)}
              title={positionTitle(db, getPosition(db, n))}
              caption={positionName(db, n)}
            />
          ))}
        </ul>
      </section>

      <section aria-labelledby="transitions-heading">
        <h2 id="transitions-heading">
          Moves (<span data-testid="transition-count">{results.transitions.length}</span>)
        </h2>
        <Pager
          label="Moves"
          page={tp}
          count={results.transitions.length}
          pageSize={PAGE_SIZE}
          onChange={(transitionPage) => update({ transitionPage })}
        />
        {results.transitions.length === 0 && !nothing && <p className={page.muted}>No moves match.</p>}
        <ul className={styles.grid} data-testid="transition-results">
          {pageTransitions.map((t) => {
            const s: Step = { transition: t, reverse: false };
            const c = moveCaption(db, s);
            return (
              <ThumbCard
                key={t}
                db={db}
                target={{ kind: "transition", transition: t }}
                view={state.view}
                to={movePath(s, state.view)}
                title={transitionTitle(db, s)}
                caption={c.name}
                sub={`${c.from} → ${c.to}`}
              />
            );
          })}
        </ul>
      </section>
    </div>
  );
}
