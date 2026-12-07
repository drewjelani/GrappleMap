import { expect, test } from "@playwright/test";
import { collectErrors, type Entry, expectFigures, ID, json, loadIndex, pid, ready, tid } from "./helpers.ts";

// End-to-end tests of the app: every page loads, renders figures and keeps its URL format.
// Runs against `vite preview` (default) or the combined Cloudflare layout (BASE_URL, wrangler dev);
// site.spec.ts has the tests that only make sense on the latter; ux.spec.ts the UX round's flows.

loadIndex();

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

  // Add the first suggested tag (Filters is collapsed at first): counts drop, the tag shows as a
  // chip and lands in the URL (legacy format).
  await page.getByText("Filters", { exact: true }).click();
  const select = page.getByLabel("Add a required tag");
  const option = select.locator("option").nth(1);
  const tag = await option.getAttribute("value");
  if (!tag) throw new Error("no refinement offered");
  await select.selectOption(tag);
  await expect(page.getByLabel("Required tags").locator(`[data-tag="${tag}"]`)).toBeVisible();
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
  const box = page.getByLabel("Search positions and moves");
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
  await page.getByText("Filters", { exact: true }).click();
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
  await page.getByText("Filters", { exact: true }).click();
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

  // The old explorer lands on the position's Map tab.
  await page.goto(`explorer/?${pid(0)}`);
  await ready(page);
  await expect(page).toHaveURL(new RegExp(`/grapplemap/position/${pid(0)}\\?tab=map$`));
  await page.getByRole("button", { name: "Rotate left" }).click();
  await expect(page).toHaveURL(new RegExp(`/grapplemap/position/${pid(0)}\\?v=n&tab=map$`));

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
  // Tags in the URL: the filters start open, tags shown in words.
  await expect(page.getByLabel("Required tags")).toContainText("side control");
  await expect(page.getByLabel("Excluded tags")).toContainText("top kneeling");
  // Substring filter.
  await page.getByLabel("Search positions and moves").fill("kimura");
  await expect(page).toHaveURL(/q=kimura/);
  expect(Number(await page.getByTestId("position-count").textContent())).toBeLessThan(expected.length);
  expect(errors).toEqual([]);
});

test("position page: player, details, moves play inline and lead onward", async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto(`position/${pid(0)}`);
  await ready(page);
  await expect(page.locator("h1")).toContainText("side ctrl w/ near open elbow and crossface");
  await expectFigures(page.getByTestId("position-player").locator("canvas"));
  // No ids, no index-based previous/next.
  await expect(page.locator("main")).not.toContainText(pid(0));
  await expect(page.getByRole("button", { name: /Previous|Next/ })).toHaveCount(0);
  const out = page.getByTestId("out-transitions").locator("li");
  await expect(out).toHaveCount(json.positions[0]?.outgoing.length ?? -1);
  await page.getByRole("button", { name: "Mirror left/right" }).click();
  await expect(page).toHaveURL(new RegExp(`position/${pid(0)}\\?v=W$`));
  const thumb = out.first().locator("[data-thumb]");
  await thumb.scrollIntoViewIfNeeded();
  await expectFigures(thumb);
  // Tapping a move plays it in the big player; then "Go to <destination>".
  await out.first().getByRole("button").click();
  await expect(page).toHaveURL(new RegExp(`position/${pid(0)}\\?v=W&m=-?t_${ID}$`));
  await expect(page.getByTestId("now-playing")).toBeVisible();
  const canvas = page.getByTestId("position-player").locator("canvas");
  await expectFigures(canvas);
  const a = await canvas.screenshot();
  await page.waitForTimeout(500);
  expect(a.equals(await canvas.screenshot())).toBe(false);
  await page
    .getByTestId("now-playing")
    .getByRole("link", { name: /^Go to / })
    .click();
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
    ["explorer/?600,601", new RegExp(`/position/${pid(600)}\\?tab=map$`)],
    ["explorer/index.html?0", new RegExp(`/position/${pid(0)}\\?tab=map$`)],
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

  // Removing the last step updates the URL; "New drill" goes back to the start options.
  await page.getByRole("button", { name: "Remove step 2" }).click();
  await expect(page.locator("[data-steps]")).not.toHaveAttribute("data-steps", steps);
  await page.getByRole("link", { name: "New drill" }).click();
  await expect(page).toHaveURL(/composer\/$/);
  await expect(page.getByTestId("drill-start")).toBeVisible();
  expect(errors).toEqual([]);
});

test("composer keeps old disconnected drills (legacy example drills) and flags the gaps", async ({ page }) => {
  await page.goto("composer/index.html?27,133");
  await ready(page);
  await expect(page.locator("[data-steps]")).toHaveAttribute("data-steps", `${tid(27)},${tid(133)}`);
  await expect(page.getByRole("note")).toContainText("Gap");
});

test("composer without a query offers start options, no random drill; Surprise me makes one", async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto("composer/");
  await ready(page);
  await expect(page.getByTestId("drill-start")).toBeVisible();
  await page.waitForTimeout(300);
  await expect(page).toHaveURL(/composer\/$/);
  await expect(page.getByTestId("composer-player")).toHaveCount(0);
  // A common starting position…
  await page.getByRole("list", { name: "Common starting positions" }).getByRole("link").first().click();
  await expect(page).toHaveURL(new RegExp(`composer/\\?p_${ID}$`));
  await expect(page.getByTestId("drill-chain")).toContainText("Start:");
  // …the picker…
  await page.goto("composer/");
  await ready(page);
  await page.getByLabel("Start from a position").fill("mount");
  await page.getByRole("option").first().click();
  await expect(page).toHaveURL(new RegExp(`composer/\\?p_${ID}$`));
  // …or a random drill, on request.
  await page.goto("composer/");
  await ready(page);
  await page.getByTestId("surprise-me").click();
  await expect(page).toHaveURL(new RegExp(`composer/\\?-?t_${ID}(,-?t_${ID})+$`));
  expect(errors).toEqual([]);
});

test("position Map tab: graph, tap a dot to go there (animating the move), Back returns", async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto(`position/${pid(0)}`);
  await ready(page);
  await page.getByRole("tab", { name: "Map" }).click();
  await expect(page).toHaveURL(new RegExp(`position/${pid(0)}\\?tab=map$`));
  await expect(page.getByRole("tab", { name: "Map" })).toHaveAttribute("aria-selected", "true");
  const graph = page.getByTestId("map-graph");
  await expect(graph.locator("[data-node]").first()).toBeVisible();
  expect(await graph.locator("[data-node]").count()).toBeGreaterThan(3);
  await expect(graph.locator("[aria-current]")).toHaveAttribute("data-node", pid(0));

  // A neighbour reached by a move from here: go there, playing that move, still on the Map tab.
  const out = json.positions[0]?.outgoing[0] as { transition: string; reverse: boolean };
  const t = json.transitions.find((x) => x.id === out.transition) as unknown as {
    from: { position: string };
    to: { position: string };
  };
  const next = out.reverse ? t.from.position : t.to.position;
  await graph.locator(`[data-node="${next}"] circle`).click();
  await expect(page).toHaveURL(new RegExp(`position/${next}\\?m=-?t_${ID}&tab=map$`));
  await expect(page.getByTestId("now-playing")).toBeVisible();
  await expect(page.getByTestId("map-graph").locator("[aria-current]")).toHaveAttribute("data-node", next);
  await expectFigures(page.getByTestId("position-player").locator("canvas"));
  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`position/${pid(0)}\\?tab=map$`));

  // Tapping a line plays that move here.
  await page.getByTestId("map-graph").locator(`[data-transition="${out.transition}"]`).dispatchEvent("click");
  await expect(page).toHaveURL(new RegExp(`position/${pid(0)}\\?m=${out.transition}&tab=map$`));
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
  // The app's content-addressed copies (export-data.ts), not the stable index.json/details.json.
  expect(data[0]).toMatch(/^index\.[0-9a-f]{8}\.json$/);
  // Then the detail labels (doc/details-format.md), once.
  expect(data.filter((p) => !p.startsWith("frames/") && p !== data[0])).toEqual([
    expect.stringMatching(/^details\.[0-9a-f]{8}\.json$/),
  ]);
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
