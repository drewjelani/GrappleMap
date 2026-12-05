import {
  descriptionNotes,
  displayName,
  type GrappleMapDb,
  getNode,
  getTransition,
  references,
  type Step,
  stepFrom,
  stepTo,
  type View,
} from "@grapplemap/data";
import { GrappleMapPlayer } from "@grapplemap/player";
import { Link, useNavigate, useParams } from "react-router";
import styles from "../components/components.module.css";
import { ThumbCard } from "../components/ThumbCard.tsx";
import { ViewControls } from "../components/ViewControls.tsx";
import { useDb } from "../db.tsx";
import {
  formatComposerQuery,
  formatExplorerQuery,
  formatSearchQuery,
  parseSearchQuery,
  positionQuery,
} from "../lib/urls.ts";
import { useQueryState } from "../lib/useQueryState.ts";
import NotFound from "./NotFound.tsx";
import page from "./pages.module.css";

const parseView = (search: string) => parseSearchQuery(search).view;

function TransitionList({
  db,
  node,
  steps,
  direction,
  view,
}: {
  db: GrappleMapDb;
  node: number;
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
            const other = direction === "in" ? stepFrom(db, s).node : stepTo(db, s).node;
            const otherName = other === node ? "itself" : displayName(getNode(db, other));
            return (
              <ThumbCard
                key={`${s.transition}${s.reverse ? "r" : ""}`}
                db={db}
                target={{ kind: "transition", transition: s.transition, reverse: s.reverse }}
                view={view}
                to={`/composer/${formatComposerQuery({ kind: "steps", steps: [s] }, view)}`}
                title={`${t.description.join("\n").replace(/\\n/g, " ")}\n(t${t.id}${s.reverse ? ", reversed" : ""})`}
                caption={displayName(t)}
                footer={
                  <>
                    {direction === "in" ? "from " : "to "}
                    <Link to={`/position/${other}${positionQuery(view)}`}>{otherName}</Link>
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
  const raw = useParams().id ?? "";
  const id = /^\d+$/.test(raw) ? Number(raw) : -1;
  const node = db.nodes[id];
  if (!node) return <NotFound />;

  const notes = descriptionNotes(node).filter((l) => !l.startsWith("ref:"));
  const refs = references(node);
  const go = (delta: number) =>
    navigate(`/position/${(id + delta + db.nodes.length) % db.nodes.length}${positionQuery(view)}`);

  return (
    <article className={page.position} data-ready="true" data-node={id}>
      <header className={page.positionHeader}>
        <h1 className={page.positionTitle}>{node.name === null ? `Position ${id}` : displayName(node)}</h1>
        <span className={page.muted}>p{id}</span>
      </header>

      <div className={page.positionMain}>
        <div className={page.bigPlayer} data-testid="position-player">
          <GrappleMapPlayer db={db} position={id} view={view} />
        </div>
        <aside className={page.positionInfo}>
          <ViewControls view={view} onChange={setView} />
          <p className={page.links}>
            <Link to={`/composer/${formatComposerQuery({ kind: "position", node: id }, view)}`}>Composer</Link>
            <Link to={`/explorer/${formatExplorerQuery({ nodes: [id], view })}`}>Explorer</Link>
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
          {notes.length > 0 && (
            <div className={page.notes}>
              {notes.map((l, i) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: lines of a fixed text
                <p key={i}>{l}</p>
              ))}
            </div>
          )}
          {refs.length > 0 && (
            <div>
              <h2 className={page.small}>References</h2>
              <ul className={page.refs}>
                {refs.map((r) => (
                  <li key={r}>{r}</li>
                ))}
              </ul>
            </div>
          )}
          <p className={page.links}>
            <button type="button" onClick={() => go(-1)}>
              ‹ p{(id - 1 + db.nodes.length) % db.nodes.length}
            </button>
            <button type="button" onClick={() => go(1)}>
              p{(id + 1) % db.nodes.length} ›
            </button>
          </p>
        </aside>
      </div>

      <TransitionList db={db} node={id} steps={node.incoming} direction="in" view={view} />
      <TransitionList db={db} node={id} steps={node.outgoing} direction="out" view={view} />
    </article>
  );
}
