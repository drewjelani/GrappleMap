import { expect, type Locator, type Page, test } from "@playwright/test";
import { countPixels, decodePng } from "../../packages/demo/e2e/png.ts";

// End-to-end tests of the app: every page loads, renders figures and keeps its URL format.
// Runs against `vite preview` (default) or the combined Cloudflare layout (BASE_URL, wrangler dev).

/** The parts of the v2 index (data/v2/index.json) the tests use. */
interface Entry {
  id: string;
  name: string | null;
  tags: string[];
  properties: string[];
  references: { text: string }[];
  notes: string[];
}
interface IndexJson {
  positions: (Entry & { outgoing: unknown[] })[];
  transitions: (Entry & { frames_hash: string })[];
}

let json: IndexJson;
/** Position / transition id by legacy (export-order) index. */
let pid: (i: number) => string;
let tid: (i: number) => string;
test.beforeAll(async ({ request }) => {
  json = await (await request.get("data/v2/index.json")).json();
  pid = (i) => json.positions[i]?.id ?? "";
  tid = (i) => json.transitions[i]?.id ?? "";
});

const ID = "[0-9a-hjkmnp-tv-z]{8}";

function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(`console.error: ${msg.text()}`);
  });
  page.on("response", (r) => {
    if (r.status() >= 400) errors.push(`HTTP ${r.status()}: ${r.url()}`);
  });
  return errors;
}

async function ready(page: Page) {
  await expect(page.locator("[data-ready]")).toBeVisible({ timeout: 30_000 });
}

async function pixels(target: Locator) {
  return countPixels(decodePng(await target.screenshot()));
}

/** Both players visible in a rendered figure (thumbnail or player canvas). */
async function expectFigures(target: Locator) {
  await expect
    .poll(
      async () => {
        const p = await pixels(target);
        return Math.min(p.red, p.blue);
      },
      { timeout: 15_000 },
    )
    .toBeGreaterThan(50);
}

test("search: legacy counts, thumbnails render, a tag filter narrows the results", async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto("./");
  await ready(page);
  await expect(page.getByTestId("position-count")).toHaveText(String(json.positions.length));
  await expect(page.getByTestId("transition-count")).toHaveText(String(json.transitions.length));
  expect(json.positions.length).toBe(725);
  expect(json.transitions.length).toBe(1485);

  // A page of 20 positions + 20 transitions, drawn live in the shared canvas.
  await expect(page.locator("[data-testid=position-results] [data-thumb]")).toHaveCount(20);
  await expect(page.locator("[data-testid=transition-results] [data-thumb]")).toHaveCount(20);
  await expectFigures(page.locator("[data-testid=position-results] [data-thumb]").first());
  const first = page.locator("[data-testid=position-results] [data-thumb]").nth(1);
  await first.scrollIntoViewIfNeeded();
  await expectFigures(first);

  // Add the first suggested tag: counts drop, the tag shows as a chip and lands in the URL (legacy format).
  const select = page.getByLabel("Add a required tag");
  const option = select.locator("option").nth(1);
  const tag = await option.getAttribute("value");
  if (!tag) throw new Error("no refinement offered");
  await select.selectOption(tag);
  await expect(page.getByLabel("Required tags")).toContainText(tag);
  await expect(page).toHaveURL(new RegExp(`\\?${tag}$`));
  const narrowed = Number(await page.getByTestId("position-count").textContent());
  expect(narrowed).toBeGreaterThan(0);
  expect(narrowed).toBeLessThan(json.positions.length);
  expect(narrowed).toBe(json.positions.filter((n) => n.tags.includes(tag)).length);

  // Paging moves to the next 20.
  await page.goto("./");
  await ready(page);
  await page.getByRole("button", { name: "Next page" }).first().click();
  await expect(page).toHaveURL(/pp=2/);
  expect(errors).toEqual([]);
});

/** Items whose name, tags, properties, references or notes contain `s` (search page substring rule). */
function textMatches(items: Entry[], s: string): number {
  return items.filter((x) =>
    [x.name ?? "", ...x.tags, ...x.properties, ...x.references.map((r) => r.text), ...x.notes].some((l) =>
      l.toLowerCase().includes(s),
    ),
  ).length;
}

test("search: typing fast keeps every character, focus and the /grapplemap/ URL form", async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto("./");
  await ready(page);
  const box = page.getByLabel("Text");
  await box.click();
  await page.keyboard.type("kimura", { delay: 0 });
  await expect(box).toHaveValue("kimura");
  await expect(box).toBeFocused();
  await expect(page).toHaveURL(/\/grapplemap\/\?q=kimura$/);
  // Results the transitions' own text matches; the page's rule (incl. inherited tags) can only add more.
  const positions = textMatches(json.positions, "kimura");
  await expect(page.getByTestId("position-count")).toHaveText(String(positions));
  expect(Number(await page.getByTestId("transition-count").textContent())).toBeGreaterThanOrEqual(
    textMatches(json.transitions, "kimura"),
  );
  // Keep typing after the URL update landed: nothing is lost, focus stays.
  await page.keyboard.type(" arm", { delay: 0 });
  await expect(box).toHaveValue("kimura arm");
  await expect(box).toBeFocused();
  await expect(page).toHaveURL(/\/grapplemap\/\?q=kimura\+arm$/);
  for (let i = 0; i < 4; i++) await page.keyboard.press("Backspace", { delay: 0 });
  await expect(box).toHaveValue("kimura");
  await expect(page).toHaveURL(/\/grapplemap\/\?q=kimura$/);

  // Every other control that writes URL state keeps the trailing slash, and quick repeated clicks all count.
  await page.getByRole("button", { name: "Rotate right" }).click();
  await page.getByRole("button", { name: "Rotate right" }).click();
  await expect(page).toHaveURL(/\/grapplemap\/\?q=kimura&v=w$/);
  await page.getByLabel("Add a required tag").selectOption({ index: 1 });
  await expect(page).toHaveURL(/\/grapplemap\/\?[a-z_]+&q=kimura&v=w$/);
  await expect(box).toHaveValue("kimura");
  expect(errors).toEqual([]);
});

test("URL updates keep the /grapplemap/ form on every page", async ({ page }) => {
  await page.goto("./");
  await ready(page);
  await page.getByRole("button", { name: "Next page" }).first().click();
  await expect(page).toHaveURL(/\/grapplemap\/\?pp=2$/);
  await page.getByRole("button", { name: "Mirror left/right" }).click();
  await expect(page).toHaveURL(/\/grapplemap\/\?v=W&pp=2$/);

  await page.goto(`position/${pid(0)}`);
  await ready(page);
  await page.getByRole("button", { name: "Rotate left" }).click();
  await expect(page).toHaveURL(new RegExp(`/grapplemap/position/${pid(0)}\\?v=n$`));

  await page.goto(`composer/?${pid(0)}`);
  await ready(page);
  await page.getByRole("button", { name: "Rotate left" }).click();
  await expect(page).toHaveURL(new RegExp(`/grapplemap/composer/\\?${pid(0)}&v=n$`));
  await page.getByTestId("post-choices").getByRole("button").first().click();
  await expect(page).toHaveURL(new RegExp(`/grapplemap/composer/\\?-?t_${ID}&v=n$`));

  await page.goto(`explorer/?${pid(0)}`);
  await ready(page);
  await page.getByRole("button", { name: "Rotate left" }).click();
  await expect(page).toHaveURL(new RegExp(`/grapplemap/explorer/\\?${pid(0)}&v=n$`));

  // Header links and the brand link go to /grapplemap/ (with the slash).
  await page.getByRole("link", { name: "Search", exact: true }).click();
  await expect(page).toHaveURL(/\/grapplemap\/$/);
});

test("search: legacy query ?tag,-tag and index.html", async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto("index.html?side_control,-top_kneeling");
  await ready(page);
  const expected = json.positions.filter((n) => n.tags.includes("side_control") && !n.tags.includes("top_kneeling"));
  await expect(page.getByTestId("position-count")).toHaveText(String(expected.length));
  await expect(page.getByLabel("Required tags")).toContainText("side_control");
  await expect(page.getByLabel("Excluded tags")).toContainText("top_kneeling");
  // Substring filter.
  await page.getByLabel("Text").fill("kimura");
  await expect(page).toHaveURL(/q=kimura/);
  expect(Number(await page.getByTestId("position-count").textContent())).toBeLessThan(expected.length);
  expect(errors).toEqual([]);
});

test("position page: player, details, transitions lead onward", async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto(`position/${pid(0)}`);
  await ready(page);
  await expect(page.locator("h1")).toContainText("side ctrl w/ near open elbow and crossface");
  await expectFigures(page.getByTestId("position-player").locator("canvas"));
  const out = page.getByTestId("out-transitions").locator("li");
  await expect(out).toHaveCount(json.positions[0]?.outgoing.length ?? -1);
  await page.getByRole("button", { name: "Mirror left/right" }).click();
  await expect(page).toHaveURL(new RegExp(`position/${pid(0)}\\?v=W$`));
  const thumb = out.first().locator("[data-thumb]");
  await thumb.scrollIntoViewIfNeeded();
  await expectFigures(thumb);
  await out.first().getByRole("link").last().click();
  await expect(page).toHaveURL(new RegExp(`position/p_${ID}\\?v=W$`));
  await expect(page).not.toHaveURL(new RegExp(`position/${pid(0)}\\?`));
  expect(errors).toEqual([]);
});

test("old index-based URLs redirect (replace) to id URLs", async ({ page }) => {
  const errors = collectErrors(page);
  const cases: [string, RegExp][] = [
    ["position/0", new RegExp(`/position/${pid(0)}$`)],
    ["position/12?v=W", new RegExp(`/position/${pid(12)}\\?v=W$`)],
    ["res/p12N.html", new RegExp(`/position/${pid(12)}\\?v=N$`)],
    ["composer/?12,-34", new RegExp(`/composer/\\?${tid(12)},-${tid(34)}$`)],
    ["composer/index.html?p3&v=n", new RegExp(`/composer/index\\.html\\?${pid(3)}&v=n$`)],
    ["explorer/?600,601", new RegExp(`/explorer/\\?${pid(600)},${pid(601)}$`)],
    ["explorer/index.html?0", new RegExp(`/explorer/index\\.html\\?${pid(0)}$`)],
  ];
  for (const [from, to] of cases) {
    await page.goto("./"); // a page to go back to
    await ready(page);
    await page.goto(from);
    await ready(page);
    await expect(page, from).toHaveURL(to);
    // Replaced, not pushed: going back leaves the old URL behind entirely.
    await page.goBack();
    await expect(page, from).not.toHaveURL(new RegExp(from.replace(/[?.]/g, "\\$&")));
  }
  expect(errors).toEqual([]);
});

test("composer: build a drill, it plays, the URL round-trips", async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto(`composer/?${pid(0)}`);
  await ready(page);
  await expect(page.getByTestId("drill-chain")).toContainText("Start:");
  await page.getByTestId("post-choices").getByRole("button").first().click();
  await expect(page).toHaveURL(new RegExp(`composer/\\?-?t_${ID}$`));
  await page.getByTestId("post-choices").getByRole("button").first().click();
  await expect(page).toHaveURL(new RegExp(`composer/\\?-?t_${ID},-?t_${ID}$`));
  const url = page.url();
  const steps = new URL(url).search.slice(1);
  await expect(page.getByTestId("drill-chain").locator("li")).toHaveCount(3);

  const canvas = page.getByTestId("composer-player").locator("canvas");
  await expectFigures(canvas);
  const a = await canvas.screenshot();
  await page.waitForTimeout(500);
  const b = await canvas.screenshot();
  expect(a.equals(b)).toBe(false);

  // Shareable: loading the URL (also in the legacy composer/index.html form) restores the drill.
  for (const u of [url, `composer/index.html?${steps}`]) {
    await page.goto(u);
    await ready(page);
    await expect(page.locator("[data-steps]")).toHaveAttribute("data-steps", steps);
    await expect(page.getByTestId("drill-chain").locator("li")).toHaveCount(3);
  }

  // Removing the last step and a random drill both update the URL.
  await page.getByRole("button", { name: "Remove step 2" }).click();
  await expect(page.locator("[data-steps]")).not.toHaveAttribute("data-steps", steps);
  await page.getByRole("button", { name: "Random drill" }).click();
  await expect(page).toHaveURL(new RegExp(`composer/index\\.html\\?-?t_${ID}(,-?t_${ID})*$`));
  expect(errors).toEqual([]);
});

test("composer keeps old disconnected drills (legacy example drills) and flags the gaps", async ({ page }) => {
  await page.goto("composer/index.html?27,133");
  await ready(page);
  await expect(page.locator("[data-steps]")).toHaveAttribute("data-steps", `${tid(27)},${tid(133)}`);
  await expect(page.getByRole("note")).toContainText("Gap");
});

test("composer without a query starts a random drill", async ({ page }) => {
  await page.goto("composer/");
  await ready(page);
  await expect(page).toHaveURL(new RegExp(`composer/\\?-?t_${ID}`));
});

test("explorer: graph, tap to navigate", async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto(`explorer/index.html?${pid(0)}`);
  await ready(page);
  const graph = page.getByTestId("explorer-graph");
  await expect(graph.locator("[data-node]").first()).toBeVisible();
  expect(await graph.locator("[data-node]").count()).toBeGreaterThan(3);
  await expect(page.locator("[data-focus]")).toHaveAttribute("data-focus", pid(0));
  await expectFigures(page.getByTestId("explorer-player").locator("canvas"));

  const target = graph.locator("[data-node]:not([aria-current])").first();
  const id = await target.getAttribute("data-node");
  await target.locator("circle").click();
  await expect(page.locator("[data-focus]")).toHaveAttribute("data-focus", id ?? "");
  await expect(page).toHaveURL(new RegExp(`explorer/index\\.html\\?${id},${pid(0)}$`));
  await page.goBack();
  await expect(page.locator("[data-focus]")).toHaveAttribute("data-focus", pid(0));

  // The moves list works too (touch-friendly alternative to the graph).
  await page.getByTestId("explorer-moves").getByRole("button").first().click();
  await expect(page.locator("[data-focus]")).not.toHaveAttribute("data-focus", pid(0));
  expect(errors).toEqual([]);
});

test("data: the index loads first and alone, frames only when a transition plays", async ({ page }, info) => {
  const data: string[] = [];
  page.on("request", (r) => {
    const path = new URL(r.url()).pathname;
    if (path.includes("/data/") || path.endsWith(".json")) data.push(path.replace(/^.*\/data\/v2\//, ""));
  });
  await page.goto("./");
  await ready(page);
  await expectFigures(page.locator("[data-testid=transition-results] [data-thumb]").first());
  expect(data[0]).toBe("index.json");
  expect(data.filter((p) => !p.startsWith("frames/") && p !== "index.json")).toEqual([]);
  const frames = () => data.filter((p) => p.startsWith("frames/"));
  if (info.project.name === "mobile") {
    // Touch: visible transition thumbnails animate, so (only) those load their frames.
    await expect.poll(() => frames().length).toBeGreaterThan(0);
    expect(frames().length).toBeLessThanOrEqual(20);
  } else {
    // Mouse: nothing animates until hovered, so no frames at all yet; hovering loads one file.
    await page.waitForTimeout(500);
    expect(frames()).toEqual([]);
    const card = page.locator("[data-testid=transition-results] li").first();
    await card.hover();
    await expect.poll(() => frames().length).toBe(1);
    expect(frames()[0]).toMatch(new RegExp(`^frames/t_${ID}\\.[0-9a-f]{8}\\.json$`));
  }
});

test("perf: 40-thumbnail search page", async ({ page }, info) => {
  await page.goto("./");
  await ready(page);
  await expect(page.locator("[data-thumb]")).toHaveCount(40);
  const firstThumbMs = await page.evaluate(async () => {
    for (let i = 0; i < 300; i++) {
      const m = performance.getEntriesByName("gm:first-thumbnail")[0];
      if (m) return m.startTime;
      await new Promise((r) => setTimeout(r, 50));
    }
    return -1;
  });
  expect(firstThumbMs).toBeGreaterThan(0);

  // Frame rate while scrolling through the page (thumbnails re-drawn every frame, the visible
  // transition thumbnails animate on touch devices).
  const fps = await page.evaluate(async () => {
    const frames: number[] = [];
    let running = true;
    const tick = (t: number) => {
      frames.push(t);
      if (running) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    const end = performance.now() + 3000;
    const max = document.documentElement.scrollHeight - window.innerHeight;
    while (performance.now() < end) {
      window.scrollBy(0, 40);
      if (window.scrollY >= max) window.scrollTo(0, 0);
      await new Promise((r) => setTimeout(r, 16));
    }
    running = false;
    const first = frames[0] ?? 0;
    const last = frames[frames.length - 1] ?? 0;
    const gaps = frames.slice(1).map((t, i) => t - (frames[i] ?? t));
    return { fps: ((frames.length - 1) * 1000) / (last - first), worstFrameMs: Math.max(...gaps) };
  });
  const summary = `${info.project.name}: first thumbnail ${Math.round(firstThumbMs)} ms after navigation start; ${fps.fps.toFixed(1)} fps while scrolling (worst frame ${Math.round(fps.worstFrameMs)} ms)`;
  console.log(summary);
  info.annotations.push({ type: "perf", description: summary });
});

// ── combined Cloudflare layout only (BASE_URL=…/grapplemap/ via wrangler dev) ───────────────

test.describe("combined site", () => {
  test.skip(!process.env.BASE_URL, "needs the combined Cloudflare layout (BASE_URL)");

  // mkpospages media: served from R2 in production (worker.js), absent under wrangler dev.
  const IGNORED = /\/res\//;

  for (const path of ["legacy/", "legacy/composer/", "legacy/explorer/", "legacy/example-drills.html", "editor/"]) {
    test(`${path} loads without errors`, async ({ page }) => {
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
      page.on("console", (m) => {
        if (m.type() === "error" && !IGNORED.test(m.location()?.url ?? "")) errors.push(`console.error: ${m.text()}`);
      });
      page.on("response", (r) => {
        if (r.status() >= 400 && !IGNORED.test(r.url())) errors.push(`HTTP ${r.status()}: ${r.url()}`);
      });
      const response = await page.goto(path);
      expect(response?.status()).toBe(200);
      if (!path.endsWith(".html")) await expect(page.locator("canvas").first()).toBeAttached({ timeout: 60_000 });
      await page.waitForLoadState("networkidle");
      await page.waitForTimeout(2000);
      expect(errors).toEqual([]);
    });
  }

  test("legacy search page counts", async ({ page }) => {
    await page.goto("legacy/");
    await expect(page.locator("#pos_count_label")).toHaveText(String(json.positions.length), { timeout: 60_000 });
    await expect(page.locator("#trans_count_label")).toHaveText(String(json.transitions.length));
  });

  test("legacy/editor/ redirects to the editor", async ({ page }) => {
    await page.goto("legacy/editor/");
    await expect(page).toHaveURL(/\/grapplemap\/editor\/$/);
  });

  test("missing assets are real 404s, app routes are not", async ({ request }) => {
    expect((await request.get("legacy/nope.js")).status()).toBe(404);
    expect((await request.get("assets/nope.js")).status()).toBe(404);
    for (const p of [`position/${pid(3)}`, "position/3", "composer/?12", "explorer/?600", "index.html?side_control"]) {
      const r = await request.get(p);
      expect(r.status(), p).toBe(200);
      expect(await r.text(), p).toContain('<div id="root">');
    }
    expect((await request.get("data/v2/index.json")).headers()["content-type"]).toContain("json");
  });

  test("old position-page links redirect to the app (worker.js)", async ({ request, page }) => {
    const r = await request.get("res/p3W.html", { maxRedirects: 0 });
    expect(r.status()).toBe(301);
    expect(new URL(r.headers().location ?? "").pathname + new URL(r.headers().location ?? "").search).toBe(
      "/grapplemap/position/3?v=W",
    );
    await page.goto("res/p3e.html");
    await ready(page);
    await expect(page).toHaveURL(new RegExp(`/grapplemap/position/${pid(3)}$`));
  });
});
