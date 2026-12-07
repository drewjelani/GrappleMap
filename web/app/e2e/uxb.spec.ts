import { expect, type Page, test } from "@playwright/test";
import { collectErrors, expectFigures, ID, json, loadIndex, pid, ready } from "./helpers.ts";

// UX round B: the search home (ranking, typos, starting chips, recents), first paint before the
// data, the path finder, the Map tab, drill playback state and "I'm playing Top/Bottom".

loadIndex();

interface Step {
  transition: string;
  reverse: boolean;
}
interface Graph {
  positions: { id: string; name: string | null; outgoing: Step[]; incoming: Step[] }[];
  transitions: { id: string; from: { position: string }; to: { position: string } }[];
}
const graph = () => json as unknown as Graph;
const stepTo = (s: Step) => {
  const t = graph().transitions.find((x) => x.id === s.transition);
  if (!t) throw new Error(s.transition);
  return s.reverse ? t.from.position : t.to.position;
};

/** A named position exactly `n` moves (shortest) from `from`. */
function positionAtDistance(from: string, n: number): string {
  const byId = new Map(graph().positions.map((p) => [p.id, p]));
  const dist = new Map([[from, 0]]);
  let frontier = [from];
  for (let d = 1; d <= n; d++) {
    const next: string[] = [];
    for (const id of frontier)
      for (const s of byId.get(id)?.outgoing ?? []) {
        const m = stepTo(s);
        if (dist.has(m)) continue;
        dist.set(m, d);
        next.push(m);
      }
    frontier = next;
  }
  const hit = frontier.find((id) => byId.get(id)?.name !== null);
  if (!hit) throw new Error(`nothing ${n} moves from ${from}`);
  return hit;
}

const noOverflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test("search: name matches first, stopwords ignored (“armbar from guard”)", async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto("./?q=armbar+from+guard");
  await ready(page);
  const moves = page.getByTestId("transition-results").locator("[data-caption]");
  await expect(moves.first()).toHaveText(/^arm ?bar$/);
  expect(Number(await page.getByTestId("transition-count").textContent())).toBeGreaterThan(0);
  await expect(page.getByTestId("no-results")).toHaveCount(0);
  // The same as without the stopword.
  const count = await page.getByTestId("transition-count").textContent();
  await page.getByLabel("Search positions and moves").fill("armbar guard");
  await expect(page).toHaveURL(/q=armbar\+guard/);
  await expect(page.getByTestId("transition-count")).toHaveText(count ?? "");
  // A name match beats a tag match: "kimura" positions start with ones named so.
  await page.getByLabel("Search positions and moves").fill("kimura");
  await expect(page.getByTestId("position-results").locator("[data-caption]").first()).toContainText("kimura");
  expect(errors).toEqual([]);
});

test("search: typos are tolerated, with “Did you mean” (“triangel”)", async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto("./?q=triangel");
  await ready(page);
  await expect(page.getByTestId("position-results").locator("[data-caption]").first()).toContainText("triangle");
  await expect(page.getByTestId("transition-results").locator("[data-caption]").first()).toContainText("triangle");
  await expect(page.getByTestId("did-you-mean")).toContainText("triangle");
  await page.getByTestId("did-you-mean").getByRole("button", { name: "triangle" }).click();
  await expect(page.getByLabel("Search positions and moves")).toHaveValue("triangle");
  await expect(page).toHaveURL(/q=triangle$/);
  await expect(page.getByTestId("did-you-mean")).toHaveCount(0);
  // Gibberish: the empty state, no suggestion.
  await page.getByLabel("Search positions and moves").fill("zzqqxx");
  await expect(page.getByTestId("no-results")).toBeVisible();
  await expect(page.getByTestId("did-you-mean")).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("home: one search box first, starting chips filter by tag, recents, path entry", async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto("./");
  await ready(page);
  // The search box is the first thing in the page.
  const box = page.getByLabel("Search positions and moves");
  const chips = page.getByTestId("start-chips");
  expect((await box.boundingBox())?.y ?? 999).toBeLessThan((await chips.boundingBox())?.y ?? 0);
  await expect(box).toBeInViewport();
  await expect(chips).toBeInViewport();
  await expect(page.getByTestId("path-entry")).toBeVisible();
  // Filters stay collapsed.
  await expect(page.getByLabel("Add a required tag")).not.toBeVisible();

  await chips.getByRole("button", { name: "Closed guard" }).click();
  await expect(page).toHaveURL(/\/grapplemap\/\?closed_guard$/);
  await expect(chips.getByRole("button", { name: "Closed guard" })).toHaveAttribute("aria-pressed", "true");
  const expected = json.positions.filter((p) => p.tags.includes("closed_guard")).length;
  await expect(page.getByTestId("position-count")).toHaveText(String(expected));
  await chips.getByRole("button", { name: "Closed guard" }).click();
  await expect(page).toHaveURL(/\/grapplemap\/$/);

  // Every chip is a real tag.
  for (const tag of await chips.getByRole("button").evaluateAll((bs) => bs.map((b) => b.getAttribute("data-tag"))))
    expect(
      json.positions.some((p) => p.tags.includes(tag ?? "")),
      tag ?? "",
    ).toBe(true);

  // Recent: the positions and moves opened last, newest first.
  await page.goto(`position/${pid(3)}`);
  await ready(page);
  await page.goto(`move/${json.transitions[5]?.id}`);
  await ready(page);
  await page.goto("./");
  await ready(page);
  const recent = page.getByTestId("recent").getByRole("link");
  await expect(recent).toHaveCount(2);
  await expect(recent.first()).toHaveAttribute("href", new RegExp(`/move/${json.transitions[5]?.id}$`));
  await expect(recent.nth(1)).toHaveAttribute("href", new RegExp(`/position/${pid(3)}$`));
  await page.getByTestId("recent").getByRole("button", { name: "clear" }).click();
  await expect(page.getByTestId("recent")).toHaveCount(0);
  await page.getByTestId("path-entry").click();
  await expect(page).toHaveURL(/\/path\/$/);
  expect(errors).toEqual([]);
});

test("first paint: the header, search box and chips show before the data, with progress", async ({ page }) => {
  const errors = collectErrors(page);
  let release: () => void = () => {};
  const held = new Promise<void>((r) => {
    release = r;
  });
  await page.route("**/data/v2/index.*.json", async (route) => {
    await held;
    await route.continue();
  });
  await page.goto("./", { waitUntil: "commit" });
  await expect(page.getByLabel("Search positions and moves")).toBeVisible();
  await expect(page.getByTestId("start-chips")).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible();
  await expect(page.getByRole("progressbar", { name: "Loading the database" })).toBeVisible();
  // Typing already works; the results follow once the data is there.
  await page.getByLabel("Search positions and moves").fill("kimura");
  release();
  await ready(page);
  await expect(page.getByRole("progressbar")).toHaveCount(0);
  await expect(page.getByTestId("position-results").locator("[data-caption]").first()).toContainText("kimura");
  expect(errors).toEqual([]);
});

test("path finder: pick From and To, see the moves with who does them, play, open in Drills", async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto("path/");
  await ready(page);
  await expect(page.locator("[data-result]")).toHaveAttribute("data-result", "incomplete");
  // Typeahead pickers backed by the ranked search.
  await page.getByLabel("From", { exact: true }).fill("closed guard");
  await page.getByRole("option").first().click();
  await expect(page).toHaveURL(new RegExp(`/path/\\?from=p_${ID}$`));
  await page.getByLabel("To", { exact: true }).fill("mount");
  await page.getByRole("option").first().click();
  await expect(page).toHaveURL(new RegExp(`/path/\\?from=p_${ID}&to=p_${ID}$`));
  await expect(page.locator("[data-result]")).toHaveAttribute("data-result", /found|none/);

  // A known path: 3 moves from the first position.
  const to = positionAtDistance(pid(0), 3);
  await page.goto(`path/?from=${pid(0)}&to=${to}`);
  await ready(page);
  await expect(page.locator("[data-result]")).toHaveAttribute("data-result", "found");
  const steps = page.getByTestId("path-steps").locator("li");
  await expect(steps).toHaveCount(4);
  await expect(page.getByTestId("path-steps").locator("[data-performer]").first()).toHaveText(/Top|Bottom/);
  await expect(page.getByLabel("From", { exact: true })).toHaveValue(/.+/);
  await expectFigures(page.getByTestId("path-player").locator("canvas"));
  await page.getByTestId("open-in-drills").click();
  await expect(page).toHaveURL(new RegExp(`/composer/\\?-?t_${ID},-?t_${ID},-?t_${ID}$`));
  await expect(page.getByTestId("drill-chain").locator("li")).toHaveCount(4);
  expect(errors).toEqual([]);
});

test("path finder: no path, offering the reverse; Position page links to it", async ({ page }) => {
  const errors = collectErrors(page);
  const dead = graph().positions.find((p) => p.outgoing.length === 0 && p.incoming.length > 0 && p.name !== null);
  test.skip(!dead, "no dead-end position");
  const from = dead?.id ?? "";
  // A position the dead end can be reached from.
  const t = graph().transitions.find((x) => x.id === dead?.incoming[0]?.transition);
  const other = dead?.incoming[0]?.reverse ? t?.to.position : t?.from.position;
  await page.goto(`path/?from=${from}&to=${other}`);
  await ready(page);
  await expect(page.getByTestId("no-path")).toContainText("No sequence of recorded moves");
  await page.getByRole("button", { name: "Show the reverse path" }).click();
  await expect(page).toHaveURL(new RegExp(`/path/\\?from=${other}&to=${from}$`));
  await expect(page.locator("[data-result]")).toHaveAttribute("data-result", "found");

  await page.goto(`position/${pid(4)}`);
  await ready(page);
  await page.getByTestId("path-to").click();
  await expect(page).toHaveURL(new RegExp(`/path/\\?from=${pid(4)}$`));
  await page.goBack();
  await page.getByTestId("path-from").click();
  await expect(page).toHaveURL(new RegExp(`/path/\\?to=${pid(4)}$`));
  await expect(page.getByLabel("To", { exact: true })).toHaveValue(/.+/);
  expect(errors).toEqual([]);
});

test("position tabs: Moves from here, Ways in, Map; the tab is in the URL", async ({ page }) => {
  const errors = collectErrors(page);
  const p = graph().positions.find((x) => x.incoming.length > 0 && x.outgoing.length > 0);
  if (!p) throw new Error("test data");
  await page.goto(`position/${p.id}`);
  await ready(page);
  await expect(page.getByRole("tab", { name: /Moves from here/ })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByTestId("out-transitions")).toBeVisible();
  await page.getByRole("tab", { name: /Ways in/ }).click();
  await expect(page).toHaveURL(new RegExp(`position/${p.id}\\?tab=in$`));
  await expect(page.getByTestId("in-transitions").locator("li")).toHaveCount(p.incoming.length);
  await page.getByRole("tab", { name: /Ways in/ }).press("ArrowRight");
  await expect(page).toHaveURL(new RegExp(`position/${p.id}\\?tab=map$`));
  await expect(page.getByRole("tab", { name: "Map" })).toBeFocused();
  await expect(page.getByTestId("map-graph")).toBeVisible();
  await page.reload();
  await ready(page);
  await expect(page.getByTestId("map-graph")).toBeVisible();
  expect(errors).toEqual([]);
});

test("drills: the playing step is highlighted; prev/next step; loop a step", async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto(`path/?from=${pid(0)}&to=${positionAtDistance(pid(0), 3)}`);
  await ready(page);
  await page.getByTestId("open-in-drills").click();
  await ready(page);
  const chain = page.getByTestId("drill-chain");
  const current = chain.locator('[aria-current="step"]');
  await expect(current).toHaveCount(1);
  await expect(current).toHaveAttribute("data-step", "0");
  // Each step says who does it.
  expect(await chain.locator("[data-performer]").count()).toBeGreaterThan(0);
  // Playback moves on to the next steps by itself.
  await expect(current).not.toHaveAttribute("data-step", "0", { timeout: 15_000 });

  await page.getByRole("button", { name: /Pause/ }).click();
  await chain.getByRole("button", { name: "Play from step 1" }).click();
  await expect(current).toHaveAttribute("data-step", "0");
  await page.getByRole("button", { name: /Next step/ }).click();
  await expect(current).toHaveAttribute("data-step", "1");
  await page.getByRole("button", { name: /Next step/ }).click();
  await expect(current).toHaveAttribute("data-step", "2");
  await expect(page.getByRole("button", { name: /Next step/ })).toBeDisabled();
  await page.getByRole("button", { name: /Prev step/ }).click();
  await expect(current).toHaveAttribute("data-step", "1");

  // Loop step 2: playing on, it never leaves it.
  await page.getByLabel("Loop this step").check();
  await page.getByRole("button", { name: "▶ Play" }).click();
  for (let i = 0; i < 12; i++) {
    await page.waitForTimeout(400);
    await expect(current).toHaveAttribute("data-step", "1");
  }
  await page.getByLabel("Loop this step").uncheck();
  await expect(current).not.toHaveAttribute("data-step", "1", { timeout: 15_000 });
  expect(errors).toEqual([]);
});

test("drills: Share copies the link (Web Share on phones)", async ({ page, context }, info) => {
  test.skip(info.project.name === "mobile", "the share sheet can't be driven in a test");
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto(`path/?from=${pid(0)}&to=${positionAtDistance(pid(0), 2)}`);
  await ready(page);
  await page.getByTestId("open-in-drills").click();
  await ready(page);
  await page.getByRole("button", { name: "Share" }).click();
  await expect(page.getByRole("button", { name: "Link copied" })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(page.url());
});

test("I'm playing: a persistent toggle that orders moves, collapses the opponent's and turns the camera", async ({
  page,
}) => {
  const errors = collectErrors(page);
  // A position with moves for both sides.
  const p = graph().positions.find((x) => {
    const tops = x.outgoing.filter((s) =>
      json.transitions.find((t) => t.id === s.transition)?.properties.includes("top"),
    );
    const bottoms = x.outgoing.filter((s) =>
      json.transitions.find((t) => t.id === s.transition)?.properties.includes("bottom"),
    );
    return x.name !== null && tops.length > 0 && bottoms.length > 0;
  });
  if (!p) throw new Error("test data");
  await page.goto(`position/${p.id}`);
  await ready(page);
  const toggle = page.getByTestId("playing-as");
  await expect(toggle.getByRole("button", { name: "Both" })).toHaveAttribute("aria-pressed", "true");
  const groups = page.getByTestId("out-transitions").locator(":scope > [data-performer]");
  await expect(groups.first()).toHaveAttribute("data-performer", "top");
  const player = page.getByTestId("position-player").locator("canvas");
  await expectFigures(player);
  const before = await player.screenshot();

  await toggle.getByRole("button", { name: "Bottom" }).click();
  await expect(toggle.getByRole("button", { name: "Bottom" })).toHaveAttribute("aria-pressed", "true");
  await expect(groups.first()).toHaveAttribute("data-performer", "bottom");
  await expect(groups.first()).toContainText("Your options (Bottom)");
  const opponent = page.getByTestId("out-transitions").locator('details[data-performer="top"]');
  await expect(opponent).toBeVisible();
  await expect(opponent).not.toHaveAttribute("open");
  // The camera moved round to the bottom player's side.
  await expect.poll(async () => (await player.screenshot()).equals(before), { timeout: 10_000 }).toBe(false);

  // It persists: reload, and on other pages.
  await page.reload();
  await ready(page);
  await expect(page.getByTestId("playing-as").getByRole("button", { name: "Bottom" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.goto(`move/${p.outgoing[0]?.transition}`);
  await ready(page);
  await expect(page.getByTestId("playing-as")).toHaveAttribute("data-playing", "bottom");
  // …and is reversible.
  await page.getByTestId("playing-as").getByRole("button", { name: "Show both" }).click();
  await expect(page.getByTestId("playing-as")).toHaveAttribute("data-playing", "both");
  expect(errors).toEqual([]);
});

test("no horizontal overflow on the new and changed pages", async ({ page }) => {
  const to = positionAtDistance(pid(0), 3);
  for (const url of [
    "./",
    "./?q=triangel",
    "path/",
    `path/?from=${pid(0)}&to=${to}`,
    `position/${pid(0)}?tab=map`,
    `position/${pid(0)}?tab=in`,
    "composer/",
    `composer/?${pid(0)}`,
  ]) {
    await page.goto(url);
    await ready(page);
    expect(await noOverflow(page), url).toBe(0);
  }
});
