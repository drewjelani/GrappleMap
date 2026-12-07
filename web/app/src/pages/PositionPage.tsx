import {
  type GrappleMapDb,
  isPositionId,
  neighbours,
  type PlaybackTarget,
  type PositionId,
  type Reference,
  redRoles,
  type Step,
  stepFrom,
  stepKeyframeStarts,
  stepTo,
  type View,
} from "@grapplemap/data";
import { GrappleMapPlayer } from "@grapplemap/player";
import { type KeyboardEvent, useEffect, useRef } from "react";
import { Link, Navigate, useLocation, useNavigate, useParams } from "react-router";
import styles from "../components/components.module.css";
import { DetailsList } from "../components/DetailsList.tsx";
import { EDGE_COLORS, NeighbourhoodGraph } from "../components/NeighbourhoodGraph.tsx";
import { PerformerGroups } from "../components/PerformerGroups.tsx";
import { PlayerFrame } from "../components/PlayerFrame.tsx";
import { PlayingAs } from "../components/PlayingAs.tsx";
import { ThumbCard } from "../components/ThumbCard.tsx";
import { useDb } from "../db.tsx";
import { rememberPosition } from "../lib/lastPosition.ts";
import { humanizeTag, moveName, positionName } from "../lib/names.ts";
import { usePlayingAs, viewFor } from "../lib/playingAs.ts";
import { rememberRecent } from "../lib/recent.ts";
import { transitionTitle } from "../lib/titles.ts";
import {
  composerPath,
  formatPositionQuery,
  formatSearchQuery,
  movePath,
  type PositionState,
  type PositionTab,
  parsePositionQuery,
  pathPath,
  positionPath,
} from "../lib/urls.ts";
import { useDetailView } from "../lib/useDetailView.ts";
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

/** The step to animate when moving from `from` to an adjacent `to` (null if there is no forward move). */
function stepBetween(db: GrappleMapDb, from: PositionId, to: PositionId): Step | null {
  return neighbours(db, from).find((x) => x.position === to && x.direction === "out")?.step ?? null;
}

const TABS: readonly { tab: PositionTab; label: string }[] = [
  { tab: "moves", label: "Moves from here" },
  { tab: "in", label: "Ways in" },
  { tab: "map", label: "Map" },
];

/** "Moves from here | Ways in | Map" (WAI-ARIA tabs; arrow keys move between them). */
function Tabs({
  tab,
  counts,
  onTab,
}: {
  tab: PositionTab;
  counts: Record<PositionTab, number | null>;
  onTab: (t: PositionTab) => void;
}) {
  const key = (e: KeyboardEvent, i: number) => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    const next = TABS[(i + (e.key === "ArrowRight" ? 1 : TABS.length - 1)) % TABS.length];
    if (!next) return;
    onTab(next.tab);
    document.getElementById(`tab-${next.tab}`)?.focus();
  };
  return (
    <div role="tablist" aria-label="Around this position" className={page.tabs}>
      {TABS.map((t, i) => (
        <button
          key={t.tab}
          id={`tab-${t.tab}`}
          type="button"
          role="tab"
          aria-selected={tab === t.tab}
          aria-controls="position-tabpanel"
          tabIndex={tab === t.tab ? 0 : -1}
          className={tab === t.tab ? page.tabOn : undefined}
          onClick={() => onTab(t.tab)}
          onKeyDown={(e) => key(e, i)}
        >
          {t.label}
          {counts[t.tab] !== null && <span className={styles.count}> ({counts[t.tab]})</span>}
        </button>
      ))}
    </div>
  );
}

export default function PositionPage() {
  const db = useDb();
  const [state, setState] = useQueryState(parsePositionQuery, formatPositionQuery);
  const { search } = useLocation();
  const navigate = useNavigate();
  const [me] = usePlayingAs();
  const raw = useParams().id ?? "";
  const playerRef = useRef<HTMLDivElement>(null);
  const node = isPositionId(raw) ? db.position(raw) : undefined;
  useEffect(() => {
    if (!node) return;
    rememberPosition(node.id);
    rememberRecent({ kind: "position", id: node.id });
  }, [node]);
  // The inline move, if it really starts or ends here.
  const move =
    node &&
    state.move &&
    db.transition(state.move.transition) &&
    (stepFrom(db, state.move).position === node.id || stepTo(db, state.move).position === node.id)
      ? state.move
      : null;
  const target: PlaybackTarget = move
    ? { kind: "transition", transition: move.transition, reverse: move.reverse }
    : { kind: "position", position: node?.id ?? raw };
  const detail = useDetailView(db, node ? target : { kind: "steps", steps: [] }, state.view.mirror);
  // Old index-based URL (position/123): redirect to the id.
  if (/^\d+$/.test(raw)) {
    const legacy = db.legacyPosition(Number(raw));
    return legacy ? <Navigate replace to={`/position/${legacy.id}${search}`} /> : <NotFound />;
  }
  if (!node) return <NotFound />;
  const id = node.id;
  const { view, tab } = state;
  const set = (patch: Partial<PositionState>) => setState({ view, move, tab, ...patch });
  const play = (s: Step) => {
    set({ move: s });
    const el = playerRef.current;
    if (el && el.getBoundingClientRect().top < 0) el.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  // Map: go to a neighbour, animating the move that leads there (if there is one).
  const goTo = (n: PositionId) => {
    if (n === id) return;
    const s = stepBetween(db, id, n);
    navigate(`/position/${n}${formatPositionQuery({ view, move: s, tab: "map" })}`);
  };
  const name = positionName(db, id);
  const similar = (tags: string[]) =>
    `/${formatSearchQuery({ tags: tags.map((tag) => ({ tag, include: true })), text: "", view, positionPage: 0, transitionPage: 0 })}`;
  const shown = viewFor(db, target, view, me);
  const detailProps = { details: detail.details, highlightDetail: detail.highlight, detailMarkers: detail.markers };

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
                <GrappleMapPlayer
                  db={db}
                  transition={move.transition}
                  reverse={move.reverse}
                  view={shown}
                  {...detailProps}
                  {...f}
                />
              ) : (
                <GrappleMapPlayer db={db} position={id} view={shown} {...detailProps} {...f} />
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
            <Link to={pathPath({ from: id, view })} data-testid="path-to">
              Path to…
            </Link>
            <Link to={pathPath({ to: id, view })} data-testid="path-from">
              Get here from…
            </Link>
            <Link to={composerPath({ kind: "position", position: id }, view)}>Start a drill here</Link>
            {node.tags.length > 0 && <Link to={similar(node.tags)}>Similar positions</Link>}
          </p>
          <DetailsList
            labels={detail.labels}
            highlight={detail.highlight}
            pinned={detail.pinned}
            onHover={detail.setHover}
            onPin={(d) => detail.setPinned(d?.label.id ?? null)}
            markers={detail.markers}
            onMarkers={detail.setMarkers}
            keyframeCount={move ? stepKeyframeStarts(db, [move]).count : null}
            heading={move ? `Details of ${moveName(db, move)}` : "Details"}
          />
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

      <PlayingAs />
      <Tabs
        tab={tab}
        counts={{ moves: node.outgoing.length, in: node.incoming.length, map: null }}
        onTab={(t) => set({ tab: t })}
      />
      <section
        id="position-tabpanel"
        role="tabpanel"
        aria-labelledby={`tab-${tab}`}
        className={page.transitionList}
        data-tab={tab}
      >
        {tab === "moves" && (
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
        )}
        {tab === "in" &&
          (node.incoming.length === 0 ? (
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
          ))}
        {tab === "map" && (
          <div data-testid="position-map">
            <p className={page.hint}>Tap a dot to go there · tap a line to watch the move.</p>
            <NeighbourhoodGraph
              db={db}
              positions={[id]}
              expand
              onNode={goTo}
              onEdge={(s) =>
                stepFrom(db, s).position === id || stepTo(db, s).position === id
                  ? play(s)
                  : navigate(
                      `/position/${stepFrom(db, s).position}${formatPositionQuery({ view, move: s, tab: "map" })}`,
                    )
              }
              activeTransition={move?.transition ?? null}
            />
            <p className={page.muted}>
              Lines: <span style={{ color: EDGE_COLORS.top }}>■</span> top's move{" "}
              <span style={{ color: EDGE_COLORS.bottom }}>■</span> bottom's move{" "}
              <span style={{ color: EDGE_COLORS.none }}>■</span> either
            </p>
            {node.outgoing.length === 0 && (
              <p className={page.muted} data-testid="map-dead-end">
                No recorded moves from here; the lines into this position show the ways in.
              </p>
            )}
          </div>
        )}
      </section>
    </article>
  );
}
