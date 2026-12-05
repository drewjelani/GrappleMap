import { expect, type Page, test } from "@playwright/test";
import { countPixels, decodePng } from "./png.ts";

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

async function canvasPixels(page: Page) {
  const shot = await page.locator(".stage canvas").screenshot();
  return countPixels(decodePng(shot));
}

test("plays a transition: canvas shows both players and animates", async ({ page }, info) => {
  const errors = collectErrors(page);
  await page.goto("./?t=0&v=e");
  await expect(page.locator("[data-ready]")).toBeVisible({ timeout: 30_000 });
  await expect(page.locator(".title")).toContainText("let head go");
  const canvas = page.locator(".stage canvas");
  await expect(canvas).toBeVisible();
  await page.waitForTimeout(1500);

  const a = await canvasPixels(page);
  expect(a.nonWhite / a.total).toBeGreaterThan(0.02);
  expect(a.red).toBeGreaterThan(200);
  expect(a.blue).toBeGreaterThan(200);

  // The animation moves: two screenshots a moment apart differ.
  const s1 = await canvas.screenshot();
  await page.waitForTimeout(400);
  const s2 = await canvas.screenshot();
  expect(s1.equals(s2)).toBe(false);

  await page.screenshot({ path: info.outputPath("transition.png") });
  expect(errors).toEqual([]);
});

test("shows a position and switches views", async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto("./?p=0");
  await expect(page.locator("[data-ready]")).toBeVisible({ timeout: 30_000 });
  await expect(page.locator(".title")).toContainText("side ctrl w/ near open elbow and crossface");
  await page.waitForTimeout(1000);
  const before = await canvasPixels(page);
  expect(before.red).toBeGreaterThan(200);
  expect(before.blue).toBeGreaterThan(200);
  await page.getByTitle("mirror").click();
  await expect(page).toHaveURL(/v=W/);
  expect(errors).toEqual([]);
});

test("orbit by drag/touch changes the picture", async ({ page }) => {
  await page.goto("./?p=0");
  await expect(page.locator("[data-ready]")).toBeVisible({ timeout: 30_000 });
  const canvas = page.locator(".stage canvas");
  await page.waitForTimeout(1000);
  const s1 = await canvas.screenshot();
  const box = await canvas.boundingBox();
  if (!box) throw new Error("no canvas box");
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx + 150, cy, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(800);
  const s2 = await canvas.screenshot();
  expect(s1.equals(s2)).toBe(false);
});
