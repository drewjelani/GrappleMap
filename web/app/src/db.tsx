import { type DetailsDb, EMPTY_DETAILS, type GrappleMapDb, loadDetails, loadGrappleMap } from "@grapplemap/data";
import { createContext, type ReactNode, useContext, useEffect, useState } from "react";

/** The database while it loads: `db` once loaded; `progress` in [0, 1] (null if the size is unknown). */
export interface DbState {
  db: GrappleMapDb | null;
  error: string | null;
  progress: number | null;
  /** The detail labels (details.json); empty until loaded, and if they can't be loaded. */
  details: DetailsDb;
}

const DbContext = createContext<DbState>({ db: null, error: null, progress: null, details: EMPTY_DETAILS });

/** The database's loading state; usable anywhere below `DbProvider` (the shell renders before the data). */
export function useDbState(): DbState {
  return useContext(DbContext);
}

/** The loaded database. Only usable below `RequireDb` (which renders its children once loaded). */
export function useDb(): GrappleMapDb {
  const { db } = useContext(DbContext);
  if (!db) throw new Error("useDb outside RequireDb");
  return db;
}

/** The detail labels (details.json); empty until loaded. */
export function useDetails(): DetailsDb {
  return useContext(DbContext).details;
}

/**
 * Where the export lives, relative to the app (`npm run data` writes it there; index.html preloads
 * the index). The app loads content-addressed copies (index.<hash>.json, details.<hash>.json; names
 * set at build time, see vite.config.ts and export-data.ts) so they can be cached forever; the
 * frames files are found relative to the index, next to it.
 */
export const INDEX_URL = `${import.meta.env.BASE_URL}data/v2/${import.meta.env.VITE_INDEX_FILE ?? "index.json"}`;
/** The export's detail labels (doc/details-format.md), loaded after the index. */
export const DETAILS_URL = `${import.meta.env.BASE_URL}data/v2/${import.meta.env.VITE_DETAILS_FILE ?? "details.json"}`;

/**
 * index.json's size (from the export's manifest, at build time; see vite.config.ts), for the
 * progress bar. The transfer is compressed, so the decoded bytes received are what count.
 */
const INDEX_BYTES = Number(import.meta.env.VITE_INDEX_BYTES ?? 0) || null;

/**
 * Loads the export's index once and provides it; frames load lazily. Children render right away
 * (the header and the search box don't wait for the data); pages that need it sit in `RequireDb`.
 */
export function DbProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<DbState>({
    db: null,
    error: null,
    progress: INDEX_BYTES ? 0 : null,
    details: EMPTY_DETAILS,
  });
  useEffect(() => {
    const ac = new AbortController();
    let shown = 0;
    const onProgress = (bytes: number) => {
      if (!INDEX_BYTES) return;
      const p = Math.min(bytes / INDEX_BYTES, 1);
      // One re-render per 5%, not one per network chunk.
      if (p - shown < 0.05 && p < 1) return;
      shown = p;
      setState((s) => (s.db ? s : { ...s, progress: p }));
    };
    loadGrappleMap(INDEX_URL, { signal: ac.signal, onProgress }).then(
      (db) => {
        setState((s) => ({ ...s, db, error: null, progress: 1 }));
        // The labels are an extra: the pages work without them.
        loadDetails(DETAILS_URL, db, { signal: ac.signal }).then(
          (details) => setState((s) => ({ ...s, details })),
          (e: unknown) => {
            if (!ac.signal.aborted) console.warn("GrappleMap: no detail labels", e);
          },
        );
      },
      (e: unknown) => {
        if (!ac.signal.aborted)
          setState((s) => ({ ...s, db: null, error: e instanceof Error ? e.message : String(e), progress: null }));
      },
    );
    return () => ac.abort();
  }, []);
  return <DbContext value={state}>{children}</DbContext>;
}

/** Renders `children` once the database is loaded, `fallback` (given the loading state) until then. */
export function RequireDb({ children, fallback }: { children: ReactNode; fallback: (s: DbState) => ReactNode }) {
  const s = useDbState();
  return s.db ? children : fallback(s);
}
