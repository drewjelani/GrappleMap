import { defineConfig, devices } from "@playwright/test";

// BASE_URL is the site root including the /grapplemap/ base path, with a trailing slash.
// Default: `npm run cf:dev` (wrangler dev serving cloudflare/dist, the same layout as prod).
export default defineConfig({
  testDir: ".",
  timeout: 90_000,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["github"]] : "list",
  use: {
    baseURL: process.env.BASE_URL ?? "http://localhost:8787/grapplemap/",
    trace: "retain-on-failure",
  },
  projects: [
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        // WebGL without a GPU (CI runners): SwiftShader.
        launchOptions: { args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] },
      },
    },
  ],
});
