import { existsSync, readFileSync } from "node:fs";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { hashedName, type ManifestFiles } from "./hashed.ts";

// The app is served at https://bjj.drewjelani.com/grapplemap/ (BrowserRouter basename = base).
export const BASE = "/grapplemap/";

// From the export's manifest (`npm run data` writes the export, its manifest and the app's
// content-addressed copies, see export-data.ts, before `vite` / `vite build` run): index.json's
// size, for the loading progress bar (db.tsx), and the hashed names the app loads (and index.html
// preloads) index.json and details.json under, so those URLs can be cached forever. Without a
// manifest (no export yet) the app falls back to the stable names.
const manifestUrl = new URL("public/data/v2/manifest.json", import.meta.url);
const manifest = existsSync(manifestUrl)
  ? (JSON.parse(readFileSync(manifestUrl, "utf8")) as Partial<ManifestFiles>)
  : undefined;
const indexFile = manifest?.index ? hashedName(manifest.index) : "index.json";
const detailsFile = manifest?.details ? hashedName(manifest.details) : "details.json";
const env: Record<string, string> = {
  VITE_INDEX_FILE: indexFile,
  VITE_DETAILS_FILE: detailsFile,
  ...(manifest?.index?.bytes ? { VITE_INDEX_BYTES: String(manifest.index.bytes) } : {}),
};

export default defineConfig({
  base: BASE,
  define: Object.fromEntries(Object.entries(env).map(([k, v]) => [`import.meta.env.${k}`, JSON.stringify(v)])),
  plugins: [
    react(),
    {
      // index.html preloads data/v2/index.json: point it at the hashed copy too.
      name: "grapplemap-hashed-index",
      transformIndexHtml: (html) => html.replace("data/v2/index.json", `data/v2/${indexFile}`),
    },
  ],
  build: {
    // three.js + react-three-fiber + drei are one big chunk shared by every route.
    chunkSizeWarningLimit: 1200,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            // React first (higher priority): otherwise react itself lands in the three chunk,
            // and the landing page would have to load three.js before it can render.
            {
              name: "three",
              priority: 1,
              test: /node_modules[\\/](three|@react-three|three-stdlib|camera-controls|maath|meshline|troika|tunnel-rat|zustand|suspend-react|its-fine)/,
            },
            {
              name: "react",
              priority: 2,
              test: /node_modules[\\/](react|react-dom|react-router|scheduler|cookie|set-cookie-parser)[\\/]/,
            },
          ],
        },
      },
    },
  },
  preview: { port: 4174, strictPort: true },
  server: { port: 5174 },
});
