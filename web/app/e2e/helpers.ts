import { expect, type Locator, type Page, test } from "@playwright/test";
import { countPixels, decodePng } from "../../packages/demo/e2e/png.ts";

// Helpers shared by the app's e2e specs.

/** The parts of the v2 index (data/v2/index.json) the tests use. */
export interface Entry {
  id: string;
  name: string | null;
  tags: string[];
  properties: string[];
  references: { text: string }[];
  notes: string[];
}
export interface IndexJson {
  positions: (Entry & { outgoing: unknown[] })[];
  transitions: (Entry & { frames_hash: string })[];
}

export let json: IndexJson;
/** Position / transition id by legacy (export-order) index. */
export let pid: (i: number) => string;
export let tid: (i: number) => string;
/** Load the index for `json`, `pid` and `tid` (call once per spec file). */
export function loadIndex() {
  test.beforeAll(async ({ request }) => {
    json = await (await request.get("data/v2/index.json")).json();
    pid = (i) => json.positions[i]?.id ?? "";
    tid = (i) => json.transitions[i]?.id ?? "";
  });
}

export const ID = "[0-9a-hjkmnp-tv-z]{8}";

export function collectErrors(page: Page): string[] {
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

export async function ready(page: Page) {
  await expect(page.locator("[data-ready]")).toBeVisible({ timeout: 30_000 });
}

export async function pixels(target: Locator) {
  return countPixels(decodePng(await target.screenshot()));
}

/** Both players visible in a rendered figure (thumbnail or player canvas). */
export async function expectFigures(target: Locator) {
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
