import {
  type GrappleMapDb,
  isPositionId,
  type PositionId,
  type Reference,
  redRoles,
  type Step,
  stepFrom,
  stepTo,
  type View,
} from "@grapplemap/data";
import { GrappleMapPlayer } from "@grapplemap/player";
import { useEffect, useRef } from "react";
import { Link, Navigate, useLocation, useParams } from "react-router";
import styles from "../components/components.module.css";
import { PerformerGroups } from "../components/PerformerGroups.tsx";
import { PlayerFrame } from "../components/PlayerFrame.tsx";
import { ThumbCard } from "../components/ThumbCard.tsx";
import { useDb } from "../db.tsx";
import { rememberPosition } from "../lib/lastPosition.ts";
import { humanizeTag, moveName, positionName } from "../lib/names.ts";
import { transitionTitle } from "../lib/titles.ts";
import {
  composerPath,
  formatExplorerQuery,
  formatPositionQuery,
  formatSearchQuery,
  movePath,
  type PositionState,
  parsePositionQuery,
  positionPath,
} from "../lib/urls.ts";
import { useQueryState } from "../lib/useQueryState.ts";
import NotFound from "./NotFound.tsx";
import page from "./pages.module.css";

const sameStep = (a: Step | null, b: Step) => a?.transition === b.transition && a.reverse === b.reverse;

function ReferenceItem({ r }: { r: Reference }) {
  return <li>{r.url ? <a href={r.url}>{r.text}</a> : r.text}</li>;
}

/** A grid of move cards; tapping one plays it in the position's player. */
function MoveCards({
  db,
  node,
  steps,
  direction,
  view,
  playing,
  onPlay,
}: {
  db: GrappleMapDb;
  node: PositionId;
  steps: Step[];
  direction: "in" | "out";
  view: View;
  playing: Step | null;
  onPlay: (s: Step) => void;
}) {
  return (
    <ul className={styles.grid}>
      {steps.map((s) => {
        const other = direction === "in" ? stepFrom(db, s).position : stepTo(db, s).position;
        const otherName = other === node ? "back here" : positionName(db, other);
        return (
          <ThumbCard
            key={`${s.transition}${s.reverse ? "r" : ""}`}
            db={db}
            target={{ kind: "transition", transition: s.transition, reverse: s.reverse }}
            view={view}
            onClick={() => onPlay(s)}
            active={sameStep(playing, s)}
            title={transitionTitle(db, s)}
            caption={moveName(db, s)}
            sub={direction === "in" ? `from ${otherName}` : `→ ${otherName}`}
          />
        );
      })}
    </ul>
  );
}

/** Under the player while a move plays inline: what it is and where to go from here. */
function NowPlaying({
  db,
  node,
  step,
  view,
  onClose,
}: {
  db: GrappleMapDb;
  node: PositionId;
  step: Step;
  view: View;
  onClose: () => void;
}) {
  const from = stepFrom(db, step).position;
  const to = stepTo(db, step).position;
  // An incoming move leads here: offer its origin instead.
  const next = to === node ? from : to;
  return (
    <div className={page.nowPlaying} data-testid="now-playing" aria-live="polite">
      <p className={page.nowPlayingTitle}>
        ▶ <b>{moveName(db, step)}</b>
        <span className={page.muted}>
          {" "}
          {positionName(db, from)} → {positionName(db, to)}
        </span>
      </p>
      <p className={page.links}>
        {next !== node && (
          <Link to={positionPath(next, view)} className={page.primaryLink}>
            Go to {positionName(db, next)}
          </Link>
        )}
        <Link to={movePath(step, view)}>Move page</Link>
        <button type="button" onClick={onClose}>
          Show the position
        </button>
      </p>
    </div>
  );
}

export default function PositionPage() {
  const db = useDb();
  const [state, setState] = useQueryState(parsePositionQuery, formatPositionQuery);
  const { search } = useLocation();
  const raw = useParams().id ?? "";
  const playerRef = useRef<HTMLDivElement>(null);
  const node = isPositionId(raw) ? db.position(raw) : undefined;
  useEffect(() => {
    if (node) rememberPosition(node.id);
  }, [node]);
  // Old index-based URL (position/123): redirect to the id.
  if (/^\d+$/.test(raw)) {
    const legacy = db.legacyPosition(Number(raw));
    return legacy ? <Navigate replace to={`/position/${legacy.id}${search}`} /> : <NotFound />;
  }
  if (!node) return <NotFound />;
  const id = node.id;
  const { view } = state;
  // The inline move, if it really starts or ends here.
  const move =
    state.move &&
    db.transition(state.move.transition) &&
    (stepFrom(db, state.move).position === id || stepTo(db, state.move).position === id)
      ? state.move
      : null;
  const set = (patch: Partial<PositionState>) => setState({ view, move, ...patch });
  const play = (s: Step) => {
    set({ move: s });
    const el = playerRef.current;
    if (el && el.getBoundingClientRect().top < 0) el.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  const name = positionName(db, id);
  const similar = (tags: string[]) =>
    `/${formatSearchQuery({ tags: tags.map((tag) => ({ tag, include: true })), text: "", view, positionPage: 0, transitionPage: 0 })}`;

  return (
    <article className={page.position} data-ready="true" data-node={id}>
      <h1 className={page.positionTitle}>{name}</h1>

      <div className={page.positionMain}>
        <div ref={playerRef} className={page.positionStage}>
          <PlayerFrame
            view={view}
            onView={(v) => set({ view: v })}
            roles={move ? redRoles(db, [move]) : ["top"]}
            label={move ? `${moveName(db, move)}, animated` : name}
            testId="position-player"
          >
            {(f) =>
              move ? (
                <GrappleMapPlayer db={db} transition={move.transition} reverse={move.reverse} view={view} {...f} />
              ) : (
                <GrappleMapPlayer db={db} position={id} view={view} {...f} />
              )
            }
          </PlayerFrame>
          {move ? (
            <NowPlaying db={db} node={id} step={move} view={view} onClose={() => set({ move: null })} />
          ) : (
            <p className={page.hint}>Tap a move below to watch it here.</p>
          )}
        </div>
        <aside className={page.positionInfo}>
          <p className={page.links}>
            <Link to={`/explorer/${formatExplorerQuery({ positions: [id], view })}`}>Explore around here</Link>
            <Link to={composerPath({ kind: "position", position: id }, view)}>Start a drill here</Link>
            {node.tags.length > 0 && <Link to={similar(node.tags)}>Similar positions</Link>}
          </p>
          {node.tags.length > 0 && (
            <div>
              <h2 className={page.small}>Tags</h2>
              <ul className={styles.chips} aria-label="Tags">
                {node.tags.map((t) => (
                  <li key={t}>
                    <Link className={styles.tagLink} to={similar([t])}>
                      {humanizeTag(t)}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          )}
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
        </aside>
      </div>

      <section aria-label="Moves from here" className={page.transitionList}>
        <h2>Moves from here ({node.outgoing.length})</h2>
        <PerformerGroups
          db={db}
          steps={node.outgoing}
          testId="out-transitions"
          empty={<p className={page.muted}>No recorded moves from here.</p>}
        >
          {(steps) => (
            <MoveCards db={db} node={id} steps={steps} direction="out" view={view} playing={move} onPlay={play} />
          )}
        </PerformerGroups>
      </section>
      <section aria-label="Ways in" className={page.transitionList}>
        <h2>Ways in ({node.incoming.length})</h2>
        {node.incoming.length === 0 ? (
          <p className={page.muted}>No recorded ways into this position.</p>
        ) : (
          <div data-testid="in-transitions">
            <MoveCards
              db={db}
              node={id}
              steps={node.incoming}
              direction="in"
              view={view}
              playing={move}
              onPlay={play}
            />
          </div>
        )}
      </section>
    </article>
  );
}
