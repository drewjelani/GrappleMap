import { lazy, Suspense, useEffect } from "react";
import { NavLink, Route, Routes } from "react-router";
import styles from "./App.module.css";
import { DbProvider } from "./db.tsx";
import { ThumbnailCanvas } from "./thumbs/ThumbnailCanvas.tsx";

const pages = {
  search: () => import("./pages/SearchPage.tsx"),
  position: () => import("./pages/PositionPage.tsx"),
  composer: () => import("./pages/ComposerPage.tsx"),
  explorer: () => import("./pages/ExplorerPage.tsx"),
};
const SearchPage = lazy(pages.search);
const PositionPage = lazy(pages.position);
const ComposerPage = lazy(pages.composer);
const ExplorerPage = lazy(pages.explorer);
const LegacyPositionRedirect = lazy(() => import("./pages/LegacyPositionRedirect.tsx"));
const NotFound = lazy(() => import("./pages/NotFound.tsx"));

const BASE = import.meta.env.BASE_URL;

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
        <NavLink to="/composer/" className={nav}>
          Composer
        </NavLink>
        <NavLink to="/explorer/" className={nav}>
          Explorer
        </NavLink>
        {/* Static pages outside the SPA: plain links (full page loads). */}
        <a href={`${BASE}editor/`} className={styles.navLink}>
          Editor
        </a>
        <a href={`${BASE}legacy/`} className={styles.navLink}>
          Legacy
        </a>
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
      <Header />
      <ThumbnailCanvas />
      <main className={styles.main}>
        <DbProvider fallback={(error) => <Loading error={error} />}>
          <Suspense fallback={<Loading error={null} />}>
            <Routes>
              <Route index element={<SearchPage />} />
              <Route path="index.html" element={<SearchPage />} />
              <Route path="position/:id" element={<PositionPage />} />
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
