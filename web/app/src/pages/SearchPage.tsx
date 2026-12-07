import type { GrappleMapDb } from "@grapplemap/data";
import { lazy, Suspense, useDeferredValue, useState } from "react";
import { Link } from "react-router";
import styles from "../components/components.module.css";
import { type DbState, useDbState } from "../db.tsx";
import { moveName, positionName, STARTING_TAGS } from "../lib/names.ts";
import { clearRecent, type RecentItem, recentItems } from "../lib/recent.ts";
import { formatSearchQuery, movePath, parseSearchQuery, positionPath, type SearchState } from "../lib/urls.ts";
import { useDebouncedText } from "../lib/useDebouncedText.ts";
import { useQueryState } from "../lib/useQueryState.ts";
import page from "./pages.module.css";

// The results need the database and three.js (thumbnails): a separate chunk, so the search box,
// the starting points and the progress bar paint first.
const SearchResults = lazy(() => import("./SearchResults.tsx"));

/** Loading the database: a progress bar (or the error). */
export function LoadingBar({ state }: { state: DbState }) {
  if (state.error)
    return (
      <p role="alert" className={page.loading}>
        Could not load the GrappleMap database: {state.error}
      </p>
    );
  const pct = state.progress === null ? null : Math.round(state.progress * 100);
  return (
    <div className={page.loading} data-testid="loading">
      <span>Loading positions and moves…{pct !== null && ` ${pct}%`}</span>
      <div
        role="progressbar"
        aria-label="Loading the database"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct ?? undefined}
        className={page.progress}
      >
        <div className={pct === null ? page.progressUnknown : page.progressBar} style={{ width: `${pct ?? 30}%` }} />
      </div>
    </div>
  );
}

/** The positions and moves opened last (localStorage), newest first. */
function Recent({ db }: { db: GrappleMapDb }) {
  const [items, setItems] = useState<RecentItem[]>(recentItems);
  const known = items.filter((x) => (x.kind === "position" ? db.position(x.id) : db.transition(x.id)));
  if (known.length === 0) return null;
  return (
    <section className={page.homeBlock} aria-labelledby="recent-heading" data-testid="recent">
      <h2 id="recent-heading" className={page.small}>
        Recent{" "}
        <button
          type="button"
          className={styles.linkButton}
          onClick={() => {
            clearRecent();
            setItems([]);
          }}
        >
          clear
        </button>
      </h2>
      <ul className={page.recentList}>
        {known.map((x) => (
          <li key={`${x.kind}${x.id}${x.kind === "move" && x.reverse ? "r" : ""}`}>
            {x.kind === "position" ? (
              <Link to={positionPath(x.id)}>{positionName(db, x.id)}</Link>
            ) : (
              <Link to={movePath({ transition: x.id, reverse: x.reverse })}>
                ▶ {moveName(db, { transition: x.id, reverse: x.reverse })}
              </Link>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * The home page: one search box, starting-position chips (tag filters), recent positions and
 * moves, the path finder, and the results. Everything above the results renders before the
 * database has arrived (with a progress bar in place of the results).
 */
export default function SearchPage() {
  const dbState = useDbState();
  const { db } = dbState;
  const [state, setState] = useQueryState(parseSearchQuery, formatSearchQuery);
  // The text box is local state, debounced into the URL; results follow it right away (deferred,
  // so typing stays responsive).
  const [text, setText, flushText] = useDebouncedText(state.text, (t) =>
    setState({ ...state, text: t, positionPage: 0, transitionPage: 0 }),
  );
  const searchText = useDeferredValue(text);
  // Tag filters are an advanced feature: collapsed unless the page opens with tags in the URL
  // (the starting-point chips add tags without opening them).
  const [filtersOpen, setFiltersOpen] = useState(() => state.tags.length > 0);

  const update = (patch: Partial<SearchState>) => {
    // Any other change carries the text box's current (possibly not yet committed) text along.
    const current = flushText();
    const filtersChanged = "tags" in patch || "text" in patch || current !== state.text;
    setState({
      ...state,
      text: current,
      ...(filtersChanged ? { positionPage: 0, transitionPage: 0 } : {}),
      ...patch,
    });
  };
  const clearAll = () => {
    setText("");
    flushText();
    setState({ ...state, tags: [], text: "", positionPage: 0, transitionPage: 0, details: false });
  };
  const chipOn = (tag: string) => state.tags.some((t) => t.tag === tag && t.include);
  const toggleChip = (tag: string) =>
    update({
      tags: chipOn(tag) ? state.tags.filter((t) => t.tag !== tag) : [...state.tags, { tag, include: true }],
    });
  const home = state.tags.length === 0 && text.trim() === "" && !state.details;

  return (
    <div className={page.search} data-shell="true">
      <div className={page.searchBox}>
        <label className={page.searchLabel} htmlFor="search-text">
          Search positions and moves
        </label>
        <input
          id="search-text"
          type="search"
          placeholder="kimura, side control, darce…"
          value={text}
          onChange={(e) => setText(e.target.value)}
          className={page.textInput}
          enterKeyHint="search"
        />
      </div>

      <div className={page.startRow}>
        <span className={page.startLabel} id="start-heading">
          Start from
        </span>
        <ul className={page.startChips} aria-labelledby="start-heading" data-testid="start-chips">
          {STARTING_TAGS.map(([tag, label]) => (
            <li key={tag}>
              <button type="button" aria-pressed={chipOn(tag)} data-tag={tag} onClick={() => toggleChip(tag)}>
                {label}
              </button>
            </li>
          ))}
        </ul>
        {/* Not a tag: only positions and moves with detail labels (d=1). */}
        <button
          type="button"
          className={page.detailsFilter}
          aria-pressed={state.details ?? false}
          data-testid="details-filter"
          title="Only positions and moves with detail labels (grips, hooks, head placement)"
          onClick={() => update({ details: !state.details, positionPage: 0, transitionPage: 0 })}
        >
          ✦ With details
        </button>
      </div>

      {home && (
        <div className={page.homeRow}>
          {db && <Recent db={db} />}
          <Link to="/path/" className={page.pathEntry} data-testid="path-entry">
            <b>Find a path →</b>
            <span className={page.muted}>From one position to another: guard to mount, turtle to back…</span>
          </Link>
        </div>
      )}

      {db ? (
        <Suspense fallback={<LoadingBar state={{ ...dbState, progress: 1 }} />}>
          <SearchResults
            db={db}
            state={state}
            text={searchText}
            filtersOpen={filtersOpen}
            onFiltersOpen={setFiltersOpen}
            update={update}
            onText={(t) => {
              setText(t);
              update({ text: t });
            }}
            clearAll={clearAll}
          />
        </Suspense>
      ) : (
        <LoadingBar state={dbState} />
      )}
    </div>
  );
}
