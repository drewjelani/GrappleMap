import { lazy, type ReactNode, Suspense, useEffect, useRef } from "react";
import { NavLink, Route, Routes, useLocation } from "react-router";
import styles from "./App.module.css";
import { ScrollManager } from "./components/ScrollManager.tsx";
import { DbProvider, type DbState, RequireDb } from "./db.tsx";
import SearchPage, { LoadingBar } from "./pages/SearchPage.tsx";

// The search page (the landing page) is in the main chunk and paints before the database and
// three.js arrive; everything else, including the shared thumbnail canvas, loads lazily.
const pages = {
  results: () => import("./pages/SearchResults.tsx"),
  thumbs: () => import("./thumbs/ThumbnailCanvas.tsx"),
  position: () => import("./pages/PositionPage.tsx"),
  move: () => import("./pages/MovePage.tsx"),
  composer: () => import("./pages/ComposerPage.tsx"),
  path: () => import("./pages/PathPage.tsx"),
  explorer: () => import("./pages/ExplorerPage.tsx"),
};
const ThumbnailCanvas = lazy(async () => ({ default: (await pages.thumbs()).ThumbnailCanvas }));
const PositionPage = lazy(pages.position);
const MovePage = lazy(pages.move);
const ComposerPage = lazy(pages.composer);
const PathPage = lazy(pages.path);
const ExplorerPage = lazy(pages.explorer);
const LegacyPositionRedirect = lazy(() => import("./pages/LegacyPositionRedirect.tsx"));
const NotFound = lazy(() => import("./pages/NotFound.tsx"));

const BASE = import.meta.env.BASE_URL;

/** "⋯": the tools that aren't for browsing (the editor is a desktop authoring tool). */
function MoreMenu() {
  const menu = useRef<HTMLDetailsElement>(null);
  const { pathname } = useLocation();
  // Close on navigation and on a click outside.
  // biome-ignore lint/correctness/useExhaustiveDependencies: close whenever the page changes
  useEffect(() => {
    if (menu.current) menu.current.open = false;
  }, [pathname]);
  useEffect(() => {
    const close = (e: PointerEvent) => {
      if (menu.current && !menu.current.contains(e.target as Node)) menu.current.open = false;
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, []);
  return (
    <details className={styles.more} ref={menu}>
      <summary className={styles.navLink} aria-label="More">
        ⋯
      </summary>
      <ul className={styles.menu}>
        <li>
          {/* The wasm editor is a static page outside the SPA: a plain link (full page load). */}
          <a href={`${BASE}editor/`}>
            Editor <small>(desktop)</small>
          </a>
        </li>
        <li>
          <a href="https://github.com/drewjelani/GrappleMap">Source and data</a>
        </li>
      </ul>
    </details>
  );
}

function Header() {
  const nav = ({ isActive }: { isActive: boolean }) =>
    isActive ? `${styles.navLink} ${styles.active}` : styles.navLink;
  return (
    <header className={styles.header}>
      <NavLink to="/" end className={styles.brand}>
        GrappleMap
      </NavLink>
      <nav className={styles.nav} aria-label="Main">
        <NavLink to="/" end className={nav}>
          Search
        </NavLink>
        <NavLink to="/path/" className={nav}>
          Paths
        </NavLink>
        <NavLink to="/composer/" className={nav}>
          Drills
        </NavLink>
        <MoreMenu />
      </nav>
    </header>
  );
}

function Loading() {
  return (
    <p className={styles.status} aria-busy="true">
      Loading…
    </p>
  );
}

/** A page that needs the database: the progress bar until it has arrived. */
function Data({ children }: { children: ReactNode }) {
  return <RequireDb fallback={(s: DbState) => <LoadingBar state={s} />}>{children}</RequireDb>;
}

export function App() {
  // Navigation isn't wrapped in a transition (see main.tsx), so fetch the other pages' (small)
  // chunks up front instead of flashing the Suspense fallback on the first visit to each.
  useEffect(() => {
    for (const load of Object.values(pages)) void load();
  }, []);
  return (
    <>
      <ScrollManager />
      <Header />
      <Suspense fallback={null}>
        <ThumbnailCanvas />
      </Suspense>
      <main className={styles.main}>
        <DbProvider>
          <Suspense fallback={<Loading />}>
            <Routes>
              <Route index element={<SearchPage />} />
              <Route path="index.html" element={<SearchPage />} />
              <Route
                path="position/:id"
                element={
                  <Data>
                    <PositionPage />
                  </Data>
                }
              />
              <Route
                path="move/:id"
                element={
                  <Data>
                    <MovePage />
                  </Data>
                }
              />
              {/* composer/, composer/index.html (legacy links), likewise for the explorer */}
              <Route
                path="composer/*"
                element={
                  <Data>
                    <ComposerPage />
                  </Data>
                }
              />
              <Route
                path="path/*"
                element={
                  <Data>
                    <PathPage />
                  </Data>
                }
              />
              {/* The old Explorer: redirects to a position's Map tab */}
              <Route
                path="explorer/*"
                element={
                  <Data>
                    <ExplorerPage />
                  </Data>
                }
              />
              <Route
                path="res/:file"
                element={
                  <Data>
                    <LegacyPositionRedirect />
                  </Data>
                }
              />
              <Route path="*" element={<NotFound />} />
            </Routes>
          </Suspense>
        </DbProvider>
      </main>
    </>
  );
}
