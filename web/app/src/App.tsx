import { lazy, Suspense, useEffect, useRef } from "react";
import { NavLink, Route, Routes, useLocation } from "react-router";
import styles from "./App.module.css";
import { ScrollManager } from "./components/ScrollManager.tsx";
import { DbProvider } from "./db.tsx";
import { ThumbnailCanvas } from "./thumbs/ThumbnailCanvas.tsx";

const pages = {
  search: () => import("./pages/SearchPage.tsx"),
  position: () => import("./pages/PositionPage.tsx"),
  move: () => import("./pages/MovePage.tsx"),
  composer: () => import("./pages/ComposerPage.tsx"),
  explorer: () => import("./pages/ExplorerPage.tsx"),
};
const SearchPage = lazy(pages.search);
const PositionPage = lazy(pages.position);
const MovePage = lazy(pages.move);
const ComposerPage = lazy(pages.composer);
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
        <NavLink to="/explorer/" className={nav}>
          Explore
        </NavLink>
        <NavLink to="/composer/" className={nav}>
          Drills
        </NavLink>
        <MoreMenu />
      </nav>
    </header>
  );
}

function Loading({ error }: { error: string | null }) {
  if (error)
    return (
      <p role="alert" className={styles.status}>
        Could not load the GrappleMap database: {error}
      </p>
    );
  return (
    <p className={styles.status} aria-busy="true">
      Loading positions and transitions…
    </p>
  );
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
      <ThumbnailCanvas />
      <main className={styles.main}>
        <DbProvider fallback={(error) => <Loading error={error} />}>
          <Suspense fallback={<Loading error={null} />}>
            <Routes>
              <Route index element={<SearchPage />} />
              <Route path="index.html" element={<SearchPage />} />
              <Route path="position/:id" element={<PositionPage />} />
              <Route path="move/:id" element={<MovePage />} />
              {/* composer/, composer/index.html (legacy links), likewise for the explorer */}
              <Route path="composer/*" element={<ComposerPage />} />
              <Route path="explorer/*" element={<ExplorerPage />} />
              <Route path="res/:file" element={<LegacyPositionRedirect />} />
              <Route path="*" element={<NotFound />} />
            </Routes>
          </Suspense>
        </DbProvider>
      </main>
    </>
  );
}
