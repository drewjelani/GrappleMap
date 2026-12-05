import { type GrappleMapDb, loadGrappleMap } from "@grapplemap/data";
import { createContext, type ReactNode, useContext, useEffect, useState } from "react";

const DbContext = createContext<GrappleMapDb | null>(null);

/** The loaded database. Only usable below `DbProvider` (which renders children once loaded). */
export function useDb(): GrappleMapDb {
  const db = useContext(DbContext);
  if (!db) throw new Error("useDb outside DbProvider");
  return db;
}

/** Loads grapplemap.json (served next to the app) once and provides it. */
export function DbProvider({
  children,
  fallback,
}: {
  children: ReactNode;
  fallback: (error: string | null) => ReactNode;
}) {
  const [db, setDb] = useState<GrappleMapDb | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const ac = new AbortController();
    loadGrappleMap(`${import.meta.env.BASE_URL}grapplemap.json`, { signal: ac.signal }).then(setDb, (e: unknown) => {
      if (!ac.signal.aborted) setError(e instanceof Error ? e.message : String(e));
    });
    return () => ac.abort();
  }, []);
  if (!db) return <>{fallback(error)}</>;
  return <DbContext value={db}>{children}</DbContext>;
}
