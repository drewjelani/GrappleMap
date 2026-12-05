import {
  displayName,
  type GrappleMapDb,
  getPosition,
  getTransition,
  isPositionId,
  type PositionId,
  type Reference,
  type Step,
  stepFrom,
  stepTo,
  type View,
} from "@grapplemap/data";
import { GrappleMapPlayer } from "@grapplemap/player";
import { Link, Navigate, useLocation, useNavigate, useParams } from "react-router";
import styles from "../components/components.module.css";
import { ThumbCard } from "../components/ThumbCard.tsx";
import { ViewControls } from "../components/ViewControls.tsx";
import { useDb } from "../db.tsx";
import { transitionTitle } from "../lib/titles.ts";
import {
  formatComposerQuery,
  formatExplorerQuery,
  formatSearchQuery,
  parseSearchQuery,
  positionPath,
  positionQuery,
} from "../lib/urls.ts";
import { useQueryState } from "../lib/useQueryState.ts";
import NotFound from "./NotFound.tsx";
import page from "./pages.module.css";

const parseView = (search: string) => parseSearchQuery(search).view;

function ReferenceItem({ r }: { r: Reference }) {
  return <li>{r.url ? <a href={r.url}>{r.text}</a> : r.text}</li>;
}

function TransitionList({
  db,
  node,
  steps,
  direction,
  view,
}: {
  db: GrappleMapDb;
  node: PositionId;
  steps: Step[];
  direction: "in" | "out";
  view: View;
}) {
  const label = direction === "in" ? "Incoming transitions" : "Outgoing transitions";
  return (
    <section aria-label={label} className={page.transitionList}>
      <h2>
        {label} ({steps.length})
      </h2>
      {steps.length === 0 ? (
        <p className={page.muted}>None.</p>
      ) : (
        <ul className={styles.grid} data-testid={`${direction}-transitions`}>
          {steps.map((s) => {
            const t = getTransition(db, s.transition);
            const other = direction === "in" ? stepFrom(db, s).position : stepTo(db, s).position;
            const otherName = other === node ? "itself" : displayName(getPosition(db, other));
            return (
              <ThumbCard
                key={`${s.transition}${s.reverse ? "r" : ""}`}
                db={db}
                target={{ kind: "transition", transition: s.transition, reverse: s.reverse }}
                view={view}
                to={`/composer/${formatComposerQuery({ kind: "steps", steps: [s] }, view)}`}
                title={transitionTitle(t, s.reverse)}
                caption={displayName(t)}
                footer={
                  <>
                    {direction === "in" ? "from " : "to "}
                    <Link to={positionPath(other, view)}>{otherName}</Link>
                  </>
                }
              />
            );
          })}
        </ul>
      )}
    </section>
  );
}

export default function PositionPage() {
  const db = useDb();
  const navigate = useNavigate();
  const [view, setView] = useQueryState(parseView, positionQuery);
  const { search } = useLocation();
  const raw = useParams().id ?? "";
  // Old index-based URL (position/123): redirect to the id.
  if (/^\d+$/.test(raw)) {
    const legacy = db.legacyPosition(Number(raw));
    return legacy ? <Navigate replace to={`/position/${legacy.id}${search}`} /> : <NotFound />;
  }
  const node = isPositionId(raw) ? db.position(raw) : undefined;
  if (!node) return <NotFound />;
  const id = node.id;

  const n = db.positions.length;
  const neighbour = (delta: number) => db.positions[(node.index + delta + n) % n] ?? node;
  const go = (delta: number) => navigate(positionPath(neighbour(delta).id, view));

  return (
    <article className={page.position} data-ready="true" data-node={id}>
      <header className={page.positionHeader}>
        <h1 className={page.positionTitle}>{node.name === null ? "Unnamed position" : displayName(node)}</h1>
        <span className={page.muted}>{id}</span>
      </header>

      <div className={page.positionMain}>
        <div className={page.bigPlayer} data-testid="position-player">
          <GrappleMapPlayer db={db} position={id} view={view} />
        </div>
        <aside className={page.positionInfo}>
          <ViewControls view={view} onChange={setView} />
          <p className={page.links}>
            <Link to={`/composer/${formatComposerQuery({ kind: "position", position: id }, view)}`}>Composer</Link>
            <Link to={`/explorer/${formatExplorerQuery({ positions: [id], view })}`}>Explorer</Link>
            <Link
              to={`/${formatSearchQuery({ tags: node.tags.map((tag) => ({ tag, include: true })), text: "", view, positionPage: 0, transitionPage: 0 })}`}
            >
              Similar positions
            </Link>
          </p>
          {node.tags.length > 0 && (
            <div>
              <h2 className={page.small}>Tags</h2>
              <ul className={styles.chips} aria-label="Tags">
                {node.tags.map((t) => (
                  <li key={t}>
                    <Link
                      className={styles.tagLink}
                      to={`/${formatSearchQuery({ tags: [{ tag: t, include: true }], text: "", view, positionPage: 0, transitionPage: 0 })}`}
                    >
                      {t}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {node.properties.length > 0 && <p className={page.muted}>Properties: {node.properties.join(", ")}</p>}
          {node.notes.length > 0 && (
            <div className={page.notes}>
              {node.notes.map((l, i) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: lines of a fixed text
                <p key={i}>{l}</p>
              ))}
            </div>
          )}
          {node.references.length > 0 && (
            <div>
              <h2 className={page.small}>References</h2>
              <ul className={page.refs}>
                {node.references.map((r, i) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: lines of a fixed text
                  <ReferenceItem key={i} r={r} />
                ))}
              </ul>
            </div>
          )}
          <p className={page.links}>
            <button type="button" onClick={() => go(-1)} title={displayName(neighbour(-1))}>
              ‹ Previous
            </button>
            <button type="button" onClick={() => go(1)} title={displayName(neighbour(1))}>
              Next ›
            </button>
          </p>
        </aside>
      </div>

      <TransitionList db={db} node={id} steps={node.incoming} direction="in" view={view} />
      <TransitionList db={db} node={id} steps={node.outgoing} direction="out" view={view} />
    </article>
  );
}
