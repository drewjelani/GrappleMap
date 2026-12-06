import { expect, type Page, test } from "@playwright/test";
import { collectErrors, expectFigures, ID, json, loadIndex, pid, ready, tid } from "./helpers.ts";

// The UX round's flows: scroll restoration, move cards → Move page, playback, touch scrolling over
// players, the mobile nav, empty states and the explorer's start.

loadIndex();

const scrollY = (page: Page) => page.evaluate(() => window.scrollY);

test("navigation: a new page opens at the top, Back returns to where you were", async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto("./");
  await ready(page);
  const card = page.getByTestId("transition-results").locator("li").nth(6);
  await card.scrollIntoViewIfNeeded();
  await page.evaluate(() => window.scrollBy(0, 100));
  const before = await scrollY(page);
  expect(before).toBeGreaterThan(300);
  await card.getByRole("link").click();
  await expect(page).toHaveURL(new RegExp(`/move/t_${ID}$`));
  await ready(page);
  await expect.poll(() => scrollY(page)).toBe(0);
  await page.goBack();
  await ready(page);
  await expect.poll(async () => Math.abs((await scrollY(page)) - before)).toBeLessThan(30);
  // Query-only changes (paging, filters) keep the scroll position.
  await page.getByRole("button", { name: "Next page" }).last().click();
  await expect(page).toHaveURL(/tp=2/);
  expect(await scrollY(page)).toBeGreaterThan(300);
  expect(errors).toEqual([]);
});

test("search: a move card is one link, captioned name · from → to, to the Move page", async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto("./?q=kimura");
  await ready(page);
  const card = page.getByTestId("transition-results").locator("li").first();
  await expect(card.getByRole("link")).toHaveCount(1);
  await expect(card).toContainText("→");
  await expect(card).not.toContainText(/[pt]_[0-9a-z]{8}/);
  const name = (await card.locator("[data-caption]").textContent()) ?? "";
  await card.getByRole("link").click();
  await expect(page).toHaveURL(new RegExp(`/move/t_${ID}$`));
  await ready(page);
  await expect(page.locator("h1")).toHaveText(name);
  // From → To links, the performer, the legend.
  await expect(page.locator("article header").getByRole("link")).toHaveCount(2);
  await expect(page.getByTestId("performer")).toBeVisible();
  await expect(page.getByTestId("legend")).toContainText("Red");
  expect(errors).toEqual([]);
});

test("move page: plays, pauses, scrubs; What next carries the drill to Add to drill", async ({ page }) => {
  const errors = collectErrors(page);
  // A move with something to do afterwards.
  const t = json.transitions.find((x) => x.name !== "..." && x.tags.length > 0) ?? json.transitions[0];
  await page.goto(`move/${t?.id}`);
  await ready(page);
  const canvas = page.getByTestId("move-player").locator("canvas");
  await expectFigures(canvas);
  const scrub = page.getByLabel("Position in the move");
  await expect.poll(async () => Number(await scrub.inputValue())).toBeGreaterThan(0);
  const a = await canvas.screenshot();
  await page.waitForTimeout(400);
  expect(a.equals(await canvas.screenshot())).toBe(false);

  // Pause: the scrubber stops; seeking moves it.
  await page.getByRole("button", { name: /Pause/ }).click();
  await expect(page.getByRole("button", { name: /Play/ })).toBeVisible();
  const paused = await scrub.inputValue();
  await page.waitForTimeout(300);
  expect(await scrub.inputValue()).toBe(paused);
  for (let i = 0; i < 5; i++) await scrub.press("ArrowLeft");
  await expect.poll(async () => Number(await scrub.inputValue())).toBe(Math.max(0, Number(paused) - 50));

  // What next → another move page carrying this move as the drill so far → Add to drill.
  const next = page.getByTestId("what-next").getByRole("link").first();
  await next.click();
  await expect(page).toHaveURL(new RegExp(`/move/t_${ID}\\?(rev=1&)?d=${t?.id}$`));
  await ready(page);
  await page.getByRole("link", { name: "Add to drill (2 moves)" }).click();
  await expect(page).toHaveURL(new RegExp(`/composer/\\?${t?.id},-?t_${ID}$`));
  await expect(page.getByTestId("drill-chain").locator("li")).toHaveCount(3);
  expect(errors).toEqual([]);
});

test("move page: a reversed step and an unknown id", async ({ page }) => {
  await page.goto(`move/${tid(0)}?rev=1`);
  await ready(page);
  await expect(page.locator("[data-move]")).toHaveAttribute("data-move", `-${tid(0)}`);
  await page.goto("move/t_zzzzzzzz");
  await expect(page.getByRole("heading", { name: "Not found" })).toBeVisible();
});

test("old explorer links: a picker, then the last position viewed, on its Map tab", async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto("explorer/");
  await ready(page);
  await expect(page.getByTestId("explorer-picker")).toBeVisible();
  await expect(page).toHaveURL(/\/explorer\/$/);
  await page.getByTestId("explorer-picker").getByRole("link").first().click();
  await expect(page).toHaveURL(new RegExp(`/position/p_${ID}\\?tab=map$`));
  await expect(page.getByText("Tap a dot to go there")).toBeVisible();

  await page.goto(`position/${pid(5)}`);
  await ready(page);
  await page.goto("explorer/");
  await expect(page).toHaveURL(new RegExp(`/position/${pid(5)}\\?tab=map$`));
  await expect(page.getByTestId("map-graph").locator("[aria-current]")).toHaveAttribute("data-node", pid(5));
  expect(errors).toEqual([]);
});

test("map: a position without moves out says so", async ({ page }) => {
  const dead = json.positions.find((p) => p.outgoing.length === 0 && p.name !== null);
  test.skip(!dead, "every named position has moves out");
  await page.goto(`explorer/?${dead?.id}`);
  await ready(page);
  await expect(page.getByTestId("map-dead-end")).toContainText("No recorded moves from here");
});

test("search: empty state keeps the filters and clears them", async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto("./?side_control&q=zzqqxx");
  await ready(page);
  await expect(page.getByTestId("no-results")).toContainText("zzqqxx");
  await expect(page.getByLabel("Add a required tag")).toBeVisible();
  await expect(page.getByLabel("Required tags")).toContainText("side control");
  await page.getByRole("button", { name: "Clear search and filters" }).click();
  await expect(page.getByTestId("position-count")).toHaveText(String(json.positions.length));
  await expect(page).toHaveURL(/\/grapplemap\/$/);
  expect(errors).toEqual([]);
});

test("nav: Search, Paths, Drills and a menu with the editor; no horizontal overflow", async ({ page }) => {
  await page.goto("./");
  await ready(page);
  const nav = page.getByRole("navigation", { name: "Main" });
  for (const name of ["Search", "Paths", "Drills"]) await expect(nav.getByRole("link", { name })).toBeInViewport();
  await expect(nav.getByRole("link", { name: "Explore" })).toHaveCount(0);
  await expect(nav.getByRole("link", { name: "Editor" })).not.toBeVisible();
  const width = await page.evaluate(() => window.innerWidth);
  const overflow = await page.evaluate(() => ({
    doc: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    header: (document.querySelector("header")?.scrollWidth ?? 0) - (document.querySelector("header")?.clientWidth ?? 0),
  }));
  expect(overflow).toEqual({ doc: 0, header: 0 });
  const more = nav.getByText("⋯");
  const box = await more.boundingBox();
  expect((box?.x ?? width) + (box?.width ?? 0)).toBeLessThanOrEqual(width);
  await more.click();
  await expect(nav.getByRole("link", { name: /Editor/ })).toBeVisible();
  await nav.getByRole("link", { name: "Drills" }).click();
  await expect(page).toHaveURL(/\/composer\//);
});

test("touch: a vertical swipe over the player scrolls the page", async ({ page }, info) => {
  test.skip(info.project.name !== "mobile", "touch only");
  await page.goto(`position/${pid(0)}`);
  await ready(page);
  const player = page.getByTestId("position-player");
  await expectFigures(player.locator("canvas"));
  await page.evaluate(() => window.scrollTo(0, 0));
  const box = await player.boundingBox();
  if (!box) throw new Error("no player");
  const cdp = await page.context().newCDPSession(page);
  const x = box.x + box.width / 2;
  const y0 = box.y + box.height * 0.8;
  const y1 = box.y + box.height * 0.1;
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y: y0 }] });
  for (let i = 1; i <= 12; i++)
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [{ x, y: y0 + ((y1 - y0) * i) / 12 }],
    });
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await expect.poll(() => scrollY(page)).toBeGreaterThan(50);
});
