import { existsSync, readFileSync } from "node:fs";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// The app is served at https://bjj.drewjelani.com/grapplemap/ (BrowserRouter basename = base).
export const BASE = "/grapplemap/";

// index.json's size, for the loading progress bar (db.tsx). `npm run data` writes the export
// (and its manifest) before `vite` / `vite build` run.
const manifest = new URL("public/data/v2/manifest.json", import.meta.url);
const indexBytes = existsSync(manifest)
  ? (JSON.parse(readFileSync(manifest, "utf8")) as { index?: { bytes?: number } }).index?.bytes
  : undefined;

export default defineConfig({
  base: BASE,
  define: indexBytes ? { "import.meta.env.VITE_INDEX_BYTES": JSON.stringify(String(indexBytes)) } : {},
  plugins: [react()],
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
