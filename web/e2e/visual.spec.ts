import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { resolve } from "node:path";

const evidence = resolve(
  "artifacts",
  process.env.CAREERSYNC_EVIDENCE || "final",
);

async function verifyShell(page: Page) {
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  const dimensions = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    document: document.documentElement.scrollWidth,
  }));
  expect(dimensions.document).toBeLessThanOrEqual(dimensions.viewport + 1);
}

async function capture(page: Page, name: string) {
  await verifyShell(page);
  await page.screenshot({
    path: resolve(evidence, `${name}.png`),
    animations: "disabled",
  });
}

for (const { width, height } of [
  { width: 1440, height: 900 },
  { width: 1920, height: 1080 },
  { width: 390, height: 844 },
]) {
  test(`Today renders privately without overflow at ${width}×${height}`, async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    const outside: string[] = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));
    page.on("console", (log) => {
      if (log.type() === "error") pageErrors.push(log.text());
    });
    await page.route("**/*", async (route) => {
      const url = new URL(route.request().url());
      if (url.origin === "http://127.0.0.1:4178") await route.continue();
      else {
        outside.push(url.origin);
        await route.abort();
      }
    });
    await page.setViewportSize({ width, height });
    await page.goto("/");
    await expect(
      page.getByRole("heading", { level: 1, name: "Today", exact: true }),
    ).toBeVisible();
    if (width === 390) {
      const next = page.getByRole("button", { name: /^Next scheduled event:/ });
      await expect(next).toBeInViewport({ ratio: 1 });
      await expect(next).toContainText("Portfolio interview");
      await expect(next).toContainText(/\d{2}:\d{2} MYT/);
      await expect(
        page.getByRole("heading", { name: /Next actions/ }),
      ).toBeInViewport();
    }
    await capture(page, `today-${width}x${height}`);
    if (width === 390) {
      const next = page.getByRole("button", { name: /^Next scheduled event:/ });
      await next.click();
      await expect(
        page.getByRole("dialog", { name: "Portfolio interview" }),
      ).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(next).toBeFocused();
    }
    expect(outside).toEqual([]);
    expect(pageErrors).toEqual([]);
  });
}
