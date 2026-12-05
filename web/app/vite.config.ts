import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// The app is served at https://bjj.drewjelani.com/grapplemap/ (BrowserRouter basename = base).
export const BASE = "/grapplemap/";

export default defineConfig({
  base: BASE,
  plugins: [react()],
  build: {
    // three.js + react-three-fiber + drei are one big chunk shared by every route.
    chunkSizeWarningLimit: 1200,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: "three",
              test: /node_modules[\\/](three|@react-three|three-stdlib|camera-controls|maath|meshline|troika|tunnel-rat|zustand|suspend-react|its-fine)/,
            },
            {
              name: "react",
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
