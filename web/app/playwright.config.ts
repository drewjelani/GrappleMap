import { defineConfig, devices } from "@playwright/test";

// Default: `vite preview` of the built app (npm run build -w @grapplemap/app first), at /grapplemap/.
// BASE_URL=http://localhost:8787/grapplemap/ runs the same tests against the combined Cloudflare
// layout (wrangler dev, see scripts/cf-prepare.sh), which also enables e2e/site.spec.ts (editor,
// redirects, caching headers).
const external = process.env.BASE_URL;
const swiftshader = { args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] };

export default defineConfig({
  testDir: "e2e",
  timeout: 90_000,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["github"]] : "list",
  use: {
    baseURL: external ?? "http://localhost:4174/grapplemap/",
    trace: "retain-on-failure",
  },
  webServer: external
    ? undefined
    : {
        command: "npx vite preview --port 4174 --strictPort",
        url: "http://localhost:4174/grapplemap/",
        reuseExistingServer: !process.env.CI,
      },
  projects: [
    // WebGL without a GPU (CI runners): SwiftShader.
    { name: "chromium", use: { ...devices["Desktop Chrome"], launchOptions: swiftshader } },
    { name: "mobile", use: { ...devices["Pixel 7"], launchOptions: swiftshader } },
  ],
});
