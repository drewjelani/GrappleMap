import { expect, type Locator, type Page, test } from "@playwright/test";
import { decodePng } from "../../packages/demo/e2e/png.ts";
import { collectErrors, expectFigures, ready } from "./helpers.ts";

// The detail layer (doc/details-format.md): the Details list on labelled positions and moves,
// highlighting a label in the player, search over labels and the "With details" filter.

const ARM_TRIANGLE = "p_66r2yn4n"; // mounted arm triangle (4 labels)
const ARM_TRIANGLE_MOVE = "t_yktqhtv7"; // "arm triangle", mount w/ head&armpit → mounted arm triangle

interface DetailsJson {
  positions: Record<string, { id: string; status: string }[]>;
  transitions: Record<string, { id: string; frames?: [number, number] }[]>;
}
let details: DetailsJson;
test.beforeAll(async ({ request }) => {
  details = await (await request.get("data/v2/details.json")).json();
});

/** Pixels in the highlight colour (green, see DETAIL_COLORS) in a screenshot of `target`. */
async function greenPixels(target: Locator): Promise<number> {
  const img = decodePng(await target.screenshot());
  let n = 0;
  for (let i = 0; i < img.data.length; i += img.channels) {
    const r = img.data[i] as number;
    const g = img.data[i + 1] as number;
    const b = img.data[i + 2] as number;
    if (g > 140 && g > 1.6 * r && g > 1.3 * b) n++;
  }
  return n;
}

const noOverflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test("a labelled position lists its details, marked unreviewed", async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto(`position/${ARM_TRIANGLE}`);
  await ready(page);
  const list = page.getByTestId("details");
  await expect(list).toBeVisible();
  const items = list.locator("[data-detail]");
  await expect(items).toHaveCount(details.positions[ARM_TRIANGLE]?.length ?? -1);
  await expect(list).toContainText("Top: head on the mat side, low, beside bottom's");
  await expect(list).toContainText("gable grip");
  await expect(items.first().getByText("unreviewed")).toBeVisible();
  await expect(items.first()).toContainText("agent draft");
  await expectFigures(page.getByTestId("position-player"));
  // A position without labels has no Details section.
  await page.goto("position/p_xb6tgvhp");
  await ready(page);
  await expect(page.getByTestId("details")).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("tapping a label highlights it in the player", async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto(`position/${ARM_TRIANGLE}`);
  await ready(page);
  const player = page.getByTestId("position-player");
  await expectFigures(player);
  const head = page.getByTestId("details").locator("[data-detail]").first();
  await expect(head).toHaveAttribute("aria-pressed", "false");
  const before = await greenPixels(player);
  await head.click();
  await expect(head).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => greenPixels(player), { timeout: 10_000 }).toBeGreaterThan(before + 30);
  // Tap again: unpinned. (Focus still lights it; move focus away.)
  await head.click();
  await expect(head).toHaveAttribute("aria-pressed", "false");
  await page.getByRole("heading", { level: 1 }).click();
  await expect.poll(() => greenPixels(player), { timeout: 10_000 }).toBeLessThan(before + 30);
  // Markers can be turned off.
  await page.getByLabel("Contact markers").uncheck();
  await expect(page.getByLabel("Contact markers")).not.toBeChecked();
  expect(errors).toEqual([]);
});

test("a labelled move lists its details; tapping one pauses at its keyframes", async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto(`move/${ARM_TRIANGLE_MOVE}`);
  await ready(page);
  const list = page.getByTestId("details");
  await expect(list.locator("[data-detail]")).toHaveCount(details.transitions[ARM_TRIANGLE_MOVE]?.length ?? -1);
  await expect(list).toContainText("of the move");
  await expectFigures(page.getByTestId("move-player"));
  await list.locator("[data-detail]").first().click();
  await expect(list.locator("[data-detail]").first()).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("playback").getByRole("button").first()).toHaveText(/Play/);
  expect(errors).toEqual([]);
});

test("search finds details: “gable grip”, “hooks in”", async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto("./?q=gable+grip");
  await ready(page);
  const positions = page.getByTestId("position-results");
  await expect(positions.locator(`a[href*="${ARM_TRIANGLE}"]`)).toBeVisible();
  await expect(positions.locator(`a[href*="${ARM_TRIANGLE}"]`).locator("[data-badge=details]")).toBeVisible();
  await expect(page.getByTestId("did-you-mean")).toHaveCount(0);
  await page.getByLabel("Search positions and moves").fill("hooks in");
  await expect(positions.locator('a[href*="p_1rfvehe2"]')).toBeVisible();
  expect(errors).toEqual([]);
});

test("the “With details” filter shows only labelled positions and moves", async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto("./");
  await ready(page);
  await page.getByTestId("details-filter").click();
  await expect(page).toHaveURL(/d=1/);
  await expect(page.getByTestId("details-filter")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("position-count")).toHaveText(String(Object.keys(details.positions).length));
  await expect(page.getByTestId("transition-count")).toHaveText(String(Object.keys(details.transitions).length));
  await page.getByLabel("Search positions and moves").fill("kimura");
  await expect(page.getByTestId("position-count")).not.toHaveText(String(Object.keys(details.positions).length));
  const n = Number(await page.getByTestId("position-count").textContent());
  expect(n).toBeGreaterThan(0);
  await expect(page.getByTestId("position-results").locator("[data-badge=details]")).toHaveCount(Math.min(n, 20));
  expect(errors).toEqual([]);
});

test("no horizontal overflow at 412px on the detail pages", async ({ page }) => {
  await page.setViewportSize({ width: 412, height: 839 });
  for (const url of [`position/${ARM_TRIANGLE}`, `move/${ARM_TRIANGLE_MOVE}`, "./?q=gable+grip&d=1"]) {
    await page.goto(url);
    await ready(page);
    expect(await noOverflow(page), url).toBe(0);
  }
});
