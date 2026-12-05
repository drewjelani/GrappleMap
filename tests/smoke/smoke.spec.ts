import { expect, test, type Page } from "@playwright/test";

// Smoke test for the legacy pages (modernization plan 1.6): each page loads with no console
// errors, and the search page reports as many positions/transitions as grapplemap.json
// (the grapplemap-tojson export) contains.
//
// Requests under res/ are ignored: those are the mkpospages thumbnails/videos, which are
// deliberately not hosted on Cloudflare, so they 404 there.

const IGNORED_URL = /\/res\//;

function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (msg) => {
    if (msg.type() !== "error") return;
    const url = msg.location()?.url ?? "";
    if (IGNORED_URL.test(url)) return;
    errors.push(`console.error: ${msg.text()} (${url})`);
  });
  page.on("requestfailed", (r) => {
    if (!IGNORED_URL.test(r.url())) errors.push(`requestfailed: ${r.url()} ${r.failure()?.errorText}`);
  });
  page.on("response", (r) => {
    if (r.status() >= 400 && !IGNORED_URL.test(r.url())) errors.push(`HTTP ${r.status()}: ${r.url()}`);
  });
  return errors;
}

async function settle(page: Page) {
  await page.waitForLoadState("networkidle");
  // Let the wasm module initialize and render a few frames.
  await page.waitForTimeout(3000);
}

test("search page counts match grapplemap.json", async ({ page, request }) => {
  const json = await (await request.get("grapplemap.json")).json();
  const expected = { positions: json.nodes.length, transitions: json.transitions.length };
  expect(expected.positions).toBeGreaterThan(0);

  const errors = collectErrors(page);
  await page.goto("./");
  const pos = page.locator("#pos_count_label");
  const trans = page.locator("#trans_count_label");
  await expect(pos).toHaveText(/^\d+$/, { timeout: 60_000 });
  await expect(trans).toHaveText(/^\d+$/);
  await settle(page);

  const got = {
    positions: Number(await pos.textContent()),
    transitions: Number(await trans.textContent()),
  };
  console.log(`search: ${got.positions} positions / ${got.transitions} transitions; ` +
    `grapplemap.json: ${expected.positions} nodes / ${expected.transitions} transitions`);
  expect(got).toEqual(expected);
  expect(errors).toEqual([]);
});

for (const path of ["explorer/", "composer/", "editor/"]) {
  test(`${path} loads without errors`, async ({ page }) => {
    const errors = collectErrors(page);
    const response = await page.goto(path);
    expect(response?.status()).toBe(200);
    await expect(page.locator("canvas").first()).toBeAttached({ timeout: 60_000 });
    await settle(page);
    expect(errors).toEqual([]);
  });
}

test("base path without trailing slash redirects", async ({ request, baseURL }) => {
  test.skip(new URL(baseURL!).pathname === "/", "site is served at the root");
  const bare = baseURL!.replace(/\/$/, "");
  const r = await request.get(bare, { maxRedirects: 0 });
  expect([301, 302, 307, 308]).toContain(r.status());
  expect(new URL(r.headers()["location"], bare).pathname).toBe(new URL(baseURL!).pathname);
});
