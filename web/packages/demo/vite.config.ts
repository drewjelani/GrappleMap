import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// `base: "./"` makes every asset URL relative, so the built demo works under any sub-path
// (e.g. https://bjj.drewjelani.com/grapplemap/demo/). Set DEMO_BASE for an absolute base.
export default defineConfig({
  base: process.env.DEMO_BASE ?? "./",
  plugins: [react()],
  build: { chunkSizeWarningLimit: 1500 },
});
