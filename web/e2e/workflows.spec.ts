import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { resolve } from "node:path";

const evidence = resolve(
  "artifacts",
  process.env.CAREERSYNC_EVIDENCE || "final",
);
const observations = new WeakMap<Page, string[]>();
test.beforeEach(async ({ page }) => {
  const issues: string[] = [];
  observations.set(page, issues);
  page.on("pageerror", (error) => issues.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") issues.push(message.text());
  });
  await page.route("**/*", async (route) => {
    const { origin } = new URL(route.request().url());
    if (origin === "http://127.0.0.1:4178") await route.continue();
    else {
      issues.push(`Unexpected origin: ${origin}`);
      await route.abort();
    }
  });
});
test.afterEach(({ page }) => {
  expect(observations.get(page)).toEqual([]);
});

const nav = (page: Page, name: string) =>
  page
    .getByRole("navigation", { name: "Primary navigation" })
    .getByRole("link", { name, exact: true });

async function go(page: Page, name: string) {
  await nav(page, name).click();
  await expect(
    page.getByRole("heading", { level: 1, name, exact: true }),
  ).toBeVisible();
}

async function shot(page: Page, name: string) {
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({
    path: resolve(evidence, `${name}.png`),
    animations: "disabled",
  });
}

test("commands and sidebar preferences work with the keyboard", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  const trigger = page.getByRole("button", { name: "Search", exact: true });
  await trigger.focus();
  await page.keyboard.press("Control+k");
  const command = page.getByRole("dialog", { name: "Search" });
  const query = command.getByRole("combobox", {
    name: "Search pages and records",
  });
  await expect(query).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(trigger).toBeFocused();
  await page.keyboard.press("Control+k");
  await query.fill("calendar");
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("heading", { level: 1, name: "Calendar" }),
  ).toBeVisible();
  const resize = page.getByRole("separator", { name: "Resize sidebar" });
  await resize.focus();
  await page.keyboard.press("ArrowRight");
  await expect(resize).toHaveAttribute("aria-valuenow", "232");
  await page.reload();
  await expect(resize).toHaveAttribute("aria-valuenow", "232");
  await page.getByRole("button", { name: "Collapse sidebar" }).click();
  await page.reload();
  await expect(
    page.getByRole("button", { name: "Expand sidebar" }),
  ).toBeVisible();
});

test("application edit, drag, and stage picker keep the next action independent", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await go(page, "Applications");
  await expect(
    page.getByRole("table", { name: "Applications table" }),
  ).toBeVisible();
  await shot(page, "applications-1440x900");
  const record = page.getByRole("button", {
    name: "Product Designer",
    exact: true,
  });
  await record.click();
  await expect(
    page.getByRole("dialog", { name: "Product Designer" }),
  ).toBeVisible();
  await shot(page, "application-detail-1440x900");
  await page.keyboard.press("Escape");
  await expect(record).toBeFocused();
  await page
    .getByRole("button", { name: "Edit next action for Product Designer" })
    .click();
  const input = page.getByRole("textbox", {
    name: "Next action for Product Designer",
  });
  await input.fill("Confirm portfolio discussion");
  await input.press("Enter");
  await expect(
    page.getByText("Confirm portfolio discussion", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Columns", exact: true }).click();
  await page.getByRole("menuitemcheckbox", { name: "Salary (MYR)" }).click();
  await page.keyboard.press("Escape");
  await expect(
    page.getByRole("columnheader", { name: "Salary" }),
  ).toBeVisible();
  await go(page, "Pipeline");
  await expect(
    page.getByText("Next action saved.", { exact: true }),
  ).toHaveCount(0);
  await shot(page, "pipeline-1440x900");
  const card = page.getByRole("listitem").filter({ has: record });
  const offer = page.getByRole("region", { name: "Offer", exact: true });
  await card.locator("[draggable=true]").dragTo(offer.getByRole("heading"));
  await expect(
    offer.getByRole("button", { name: "Product Designer" }),
  ).toBeVisible();
  await expect(offer.getByText("Confirm portfolio discussion")).toBeVisible();
  const move = offer.getByRole("combobox", {
    name: "Move Product Designer to stage",
  });
  await move.focus();
  await page.keyboard.press("End");
  const closed = page.getByRole("region", { name: "Closed", exact: true });
  await expect(closed.getByText("Confirm portfolio discussion")).toBeVisible();
  await go(page, "Today");
  await expect(
    page.getByText("Confirm portfolio discussion", { exact: true }),
  ).toBeVisible();
  await go(page, "Applications");
  await expect(
    page
      .getByRole("row")
      .filter({ has: record })
      .getByText("Closed", { exact: true }),
  ).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole("columnheader", { name: "Salary" }),
  ).toBeVisible();
  await expect(
    page.getByText("Confirm portfolio discussion", { exact: true }),
  ).toHaveCount(0);
});

test("clearing a due action keeps keyboard focus in Today", async ({
  page,
}) => {
  await page.goto("/");
  await page
    .getByRole("button", { name: "Edit next action for Product Designer" })
    .click();
  const editor = page.getByRole("textbox", {
    name: "Next action for Product Designer",
  });
  await editor.fill("");
  await editor.press("Enter");
  await expect(
    page.getByRole("button", { name: "Product Designer", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("heading", { name: /Next actions/ }),
  ).toBeFocused();
});

test("inbox decisions are explicit and sample calendar and integrations remain separate", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await go(page, "Smart Inbox");
  await expect(
    page.getByRole("heading", { name: "Source preview" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Link to application" }),
  ).toBeEnabled();
  await expect(page.getByText(/Linked to Data Analyst/)).toHaveCount(0);
  await shot(page, "smart-inbox-1440x900");
  await page.getByRole("button", { name: "Link to application" }).click();
  await expect(page.getByText(/Linked to Data Analyst/)).toBeVisible();
  await go(page, "Calendar");
  await expect(
    page.getByRole("button", { name: /Portfolio interview/ }),
  ).toBeVisible();
  await shot(page, "calendar-1440x900");
  await page.getByRole("button", { name: "Next week" }).click();
  await expect(
    page.getByRole("button", { name: /Case study review/ }),
  ).toBeVisible();
  await go(page, "Integrations");
  await expect(
    page.getByText("Not connected", { exact: true }).first(),
  ).toBeVisible();
  await expect(
    page.getByText("Disabled", { exact: true }).first(),
  ).toBeVisible();
  await expect(
    page.getByText("Demo source linked.", { exact: true }),
  ).toHaveCount(0);
  await shot(page, "integrations-1440x900");
});

test("mobile menu and detail are usable without page-wide scrolling", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.getByRole("button", { name: "Open navigation" }).click();
  await go(page, "Applications");
  const record = page.getByRole("button", {
    name: "Product Designer",
    exact: true,
  });
  await expect(record).toBeVisible();
  await shot(page, "applications-390x844");
  await record.click();
  await expect(
    page.getByRole("dialog", { name: "Product Designer" }),
  ).toBeVisible();
  await shot(page, "application-detail-390x844");
  await page.keyboard.press("Escape");
  await expect(record).toBeFocused();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(391);
});
