import { expect, type Page, test } from "@playwright/test";

// The combined Cloudflare layout only (BASE_URL=…/grapplemap/, wrangler dev serving
// cloudflare/dist, see scripts/cf-prepare.sh): the wasm editor, the retired legacy URLs, 404s,
// app route rewrites (cloudflare/_redirects) and caching headers (cloudflare/_headers).

test.skip(!process.env.BASE_URL, "needs the combined Cloudflare layout (BASE_URL)");

interface IndexJson {
  positions: { id: string }[];
  transitions: { id: string; frames_hash: string }[];
}
let json: IndexJson;
test.beforeAll(async ({ request }) => {
  json = await (await request.get("data/v2/index.json")).json();
});
const pid = (i: number) => json.positions[i]?.id ?? "";

function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(`console.error: ${m.text()}`);
  });
  page.on("requestfailed", (r) => errors.push(`requestfailed: ${r.url()} ${r.failure()?.errorText}`));
  page.on("response", (r) => {
    if (r.status() >= 400) errors.push(`HTTP ${r.status()}: ${r.url()}`);
  });
  return errors;
}

test("editor/ loads its wasm and the database without errors", async ({ page }, info) => {
  test.skip(info.project.name === "mobile", "desktop-only page");
  const errors = collectErrors(page);
  const wasm = page.waitForResponse((r) => r.url().endsWith("/grapplemap/editor/libgrapplemap.wasm"));
  const response = await page.goto("editor/");
  expect(response?.status()).toBe(200);
  const w = await wasm;
  expect(w.status()).toBe(200);
  expect(w.headers()["content-type"]).toContain("application/wasm");
  // editor_main() has run: the path display is filled in, and the preloaded database is loaded.
  await expect(page.locator("#selection_body button").first()).toBeAttached({ timeout: 60_000 });
  const db = await page.evaluate(() => (globalThis as unknown as { Module: { getDB(): string } }).Module.getDB());
  expect(db.length).toBeGreaterThan(1_000_000);
  await page.waitForTimeout(2000);
  expect(errors).toEqual([]);
});

test("editor without the slash redirects to editor/", async ({ request }) => {
  const r = await request.get("editor", { maxRedirects: 0 });
  expect([301, 302, 307, 308]).toContain(r.status());
  expect(new URL(r.headers().location ?? "", "http://x/grapplemap/editor").pathname).toBe("/grapplemap/editor/");
});

test("legacy/ URLs redirect into the app", async ({ request, page }) => {
  const cases: [string, string][] = [
    ["legacy/", "/grapplemap/"],
    ["legacy", "/grapplemap/"],
    ["legacy/composer/?12", "/grapplemap/composer/?12"],
    ["legacy/explorer/index.html?600", "/grapplemap/explorer/index.html?600"],
    ["legacy/editor/", "/grapplemap/editor/"],
    ["legacy/index.html?side_control", "/grapplemap/index.html?side_control"],
  ];
  for (const [from, to] of cases) {
    const r = await request.get(from, { maxRedirects: 0 });
    expect(r.status(), from).toBe(301);
    const loc = new URL(r.headers().location ?? "", "http://x/");
    expect(loc.pathname + loc.search, from).toBe(to);
  }
  // …and the app then resolves the legacy index form to ids (the explorer is a position's Map tab now).
  await page.goto("legacy/explorer/index.html?0");
  await expect(page).toHaveURL(new RegExp(`/grapplemap/position/${pid(0)}\\?tab=map$`), { timeout: 30_000 });
  await expect(page.getByTestId("map-graph")).toBeVisible();
  // Pages that have no app equivalent end up as real 404s.
  expect((await request.get("legacy/example-drills.html")).status()).toBe(404);
  expect((await request.get("legacy/gm.js")).status()).toBe(404);
});

test("missing assets are real 404s, app routes are not; no v1 export", async ({ request }) => {
  for (const p of ["assets/nope.js", "nope.js", "grapplemap.json", "GrappleMap.txt", "data/v2/frames/nope.json"]) {
    expect((await request.get(p)).status(), p).toBe(404);
  }
  for (const p of [
    `position/${pid(3)}`,
    "position/3",
    `move/${json.transitions[0]?.id}?rev=1`,
    "composer/?12",
    "explorer/?600",
    "path",
    "path/",
    `path/?from=${pid(0)}&to=${pid(3)}`,
    "index.html?side_control",
    "res/p3W.html",
  ]) {
    const r = await request.get(p);
    expect(r.status(), p).toBe(200);
    expect(await r.text(), p).toContain('<div id="root">');
  }
});

test("the path finder is an app route: a deep link opens with both ends filled in", async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto(`path/?from=${pid(0)}&to=${pid(259)}`);
  await expect(page.locator("[data-result]")).toHaveAttribute("data-result", "found", { timeout: 30_000 });
  await expect(page.getByTestId("path-steps").locator("li").first()).toContainText("Start:");
  expect(errors).toEqual([]);
});

test("old position-page links (res/p<n><view>.html) open the app's position page", async ({ page }) => {
  await page.goto("res/p3W.html");
  await expect(page).toHaveURL(new RegExp(`/grapplemap/position/${pid(3)}\\?v=W$`), { timeout: 30_000 });
});

test("caching: content-addressed files are immutable, the rest revalidates", async ({ request }) => {
  const immutable = "public, max-age=31536000, immutable";
  const t = json.transitions[0];
  if (!t) throw new Error("no transitions");
  const frames = await request.get(`data/v2/frames/${t.id}.${t.frames_hash}.json`);
  expect(frames.status()).toBe(200);
  expect(frames.headers()["content-type"]).toContain("json");
  expect(frames.headers()["cache-control"]).toBe(immutable);

  const html = await (await request.get("./")).text();
  const asset = html.match(/\/grapplemap\/assets\/[^"]+\.js/)?.[0];
  if (!asset) throw new Error("no hashed asset in index.html");
  expect((await request.get(asset)).headers()["cache-control"]).toBe(immutable);

  // The app loads (and index.html preloads) content-addressed copies of index.json and
  // details.json (web/app/export-data.ts): same bytes, immutable. The stable names stay, for
  // external users of the published data, and revalidate.
  const manifest = (await (await request.get("data/v2/manifest.json")).json()) as {
    index: { sha256: string };
    details: { sha256: string };
  };
  const hashedIndex = `data/v2/index.${manifest.index.sha256.slice(0, 8)}.json`;
  const hashedDetails = `data/v2/details.${manifest.details.sha256.slice(0, 8)}.json`;
  expect(html).toContain(`<link rel="preload" href="/grapplemap/${hashedIndex}"`);
  for (const [hashed, stable] of [
    [hashedIndex, "data/v2/index.json"],
    [hashedDetails, "data/v2/details.json"],
  ] as const) {
    const r = await request.get(hashed);
    expect(r.status(), hashed).toBe(200);
    expect(r.headers()["content-type"], hashed).toContain("json");
    expect(r.headers()["cache-control"], hashed).toBe(immutable);
    expect(await r.body(), hashed).toEqual(await (await request.get(stable)).body());
  }
  // A hash that isn't there is a 404 (no HTML fallback).
  expect((await request.get("data/v2/index.00000000.json")).status()).toBe(404);

  for (const p of [
    "./",
    "data/v2/index.json",
    "data/v2/details.json",
    "data/v2/manifest.json",
    "editor/libgrapplemap.wasm",
    "REVISION",
  ]) {
    const r = await request.get(p);
    expect(r.status(), p).toBe(200);
    expect(r.headers()["cache-control"] ?? "", p).not.toContain("immutable");
  }
});
