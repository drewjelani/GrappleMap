import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    // Test against the sources, so `npm test` doesn't need `tsc -b` first.
    alias: { "@grapplemap/data": fileURLToPath(new URL("packages/data/src/index.ts", import.meta.url)) },
  },
  test: {
    include: ["packages/*/test/**/*.test.ts", "app/test/**/*.test.ts", "scripts/**/*.test.ts"],
    testTimeout: 60_000,
  },
});
