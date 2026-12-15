import { expect, test, type Page } from "@playwright/test";
import type { GmailReviewItem } from "../src/repositories/gmail";

const at = "2026-12-14T10:00:00Z";
const base = {
  received_at: at,
  decided_at: null,
  suggested_application_id: null,
  related_application_id: null,
};
const inbox: GmailReviewItem[] = [
  {
    ...base,
    id: "invite",
    direction: "incoming",
    status: "pending",
    suggested_application_id: "analyst",
    details: {
      event: "interview_invitation",
      company: "Fable Data",
      position: "Data Analyst",
      reference: "FICTION-INTERVIEW-204",
      requested_action: "Confirm availability",
    },
  },
  {
    ...base,
    id: "unclear",
    direction: "incoming",
    status: "pending",
    details: { event: "ambiguous", company: "Northwind Example" },
  },
  {
    ...base,
    id: "sent",
    direction: "sent",
    status: "pending",
    details: { event: "follow_up", company: "Lumen Example" },
  },
  {
    ...base,
    id: "assessment",
    direction: "incoming",
    status: "pending",
    details: {
      event: "assessment",
      company: "Fable Data",
      assessment_due: "2026-12-23",
    },
  },
  {
    ...base,
    id: "reviewed",
    direction: "incoming",
    status: "dismissed",
    decided_at: at,
    details: { event: "rejection", company: "Lumen Example" },
  },
];

async function fixture(page: Page, extra: GmailReviewItem[] = []) {
  let items = [...inbox, ...extra];
  const writes: unknown[] = [];
  await page.route("**/api/v1/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.includes("/gmail/review/")) {
      const request = route.request().postDataJSON();
      writes.push(request);
      items = items.map((item) =>
        item.id === path.split("/").at(-1)
          ? {
              ...item,
              status: request.decision,
              related_application_id: request.related_application_id ?? null,
              decided_at: at,
            }
          : item,
      );
      return route.fulfill({ status: 204 });
    }
    if (path.endsWith("/gmail/review"))
      return route.fulfill({
        json: { connected: false, last_sync_at: at, items },
      });
    if (path.endsWith("/applications"))
      return route.fulfill({
        json: {
          next_cursor: null,
          items: [
            {
              id: "analyst",
              version: 3,
              company: { name: "Fable Data" },
              role_title: "Data Analyst",
              stage: "applied",
              location: "",
              salary: null,
              on_hold: false,
              archived: false,
              updated_at: at,
              tasks: [],
              next_action: null,
            },
          ],
        },
      });
    if (path.endsWith("/today"))
      return route.fulfill({
        json: { date: "2026-12-14", time_zone: "UTC", today: [], overdue: [] },
      });
    return route.fulfill({ json: { items: [], next_cursor: null } });
  });
  await page.goto("/?mode=local#inbox");
  return writes;
}

const shots = process.env.CAREERSYNC_GMAIL_UI_ARTIFACTS;

test("desktop keeps queue and preview together, counts decisions and prevents ambiguous approval", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const writes = await fixture(page);
  const queue = page.getByRole("region", { name: "Review queue" });
  const pending = queue.getByRole("tab", { name: "Pending (4)" });
  await expect(pending).toHaveAttribute("aria-selected", "true");
  await expect(
    queue.getByRole("button", { name: /Follow-up.*Sent/ }),
  ).toBeVisible();
  await queue
    .getByRole("button", { name: /Interview invitation.*Incoming/ })
    .click();
  const preview = page.getByRole("region", { name: "Message preview" });
  await expect(queue).toBeVisible();
  await expect(
    preview.getByRole("heading", { name: "Suggested application" }),
  ).toBeVisible();
  await expect(
    preview.getByText(/does not change.*application.*task/i),
  ).toBeVisible();
  await expect(
    preview.getByRole("button", { name: "Back to review queue" }),
  ).toBeHidden();
  const queueBox = await queue.boundingBox();
  const previewBox = await preview.boundingBox();
  expect(previewBox!.x).toBeGreaterThan(queueBox!.x + queueBox!.width);
  await preview.getByLabel("Related application").selectOption("analyst");
  await expect(
    preview.getByRole("button", { name: "Add interview task" }),
  ).toBeEnabled();
  if (shots)
    await page.screenshot({
      path: `${shots}/inbox-desktop.png`,
      fullPage: true,
    });
  await queue
    .getByRole("button", { name: /Unclear recruitment message/ })
    .click();
  await expect(
    preview.getByRole("button", { name: "Approve proposal" }),
  ).toBeDisabled();
  expect(writes).toEqual([]);
  await preview.getByLabel("Related application").selectOption("analyst");
  await preview.getByRole("button", { name: "Correct link" }).click();
  const remaining = queue.getByRole("tab", { name: "Pending (3)" });
  await expect(remaining).toBeVisible();
  expect(writes).toEqual([
    { decision: "corrected", related_application_id: "analyst" },
  ]);
  await expect(preview.getByText("Corrected", { exact: true })).toBeVisible();
  await remaining.focus();
  await page.keyboard.press("ArrowRight");
  await expect(queue.getByRole("tab", { name: "Reviewed (2)" })).toBeFocused();
  await queue.getByRole("button", { name: /Rejection.*Dismissed/ }).click();
  await expect(
    preview.getByText("Saved in review history", { exact: false }),
  ).toBeVisible();
  await expect(
    preview.getByRole("button", { name: "Approve proposal" }),
  ).toHaveCount(0);
  await page.getByRole("link", { name: "Integrations" }).click();
  await expect(
    page.getByText("Not connected", { exact: true }).first(),
  ).toBeVisible();
  if (shots)
    await page.screenshot({
      path: `${shots}/gmail-settings-desktop.png`,
      fullPage: true,
    });
});

test("mobile list and detail are exclusive and return restores focus and scroll", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const extra: GmailReviewItem[] = Array.from({ length: 14 }, (_, i) => ({
    ...base,
    id: `extra-${i}`,
    direction: "incoming",
    status: "pending",
    details: {
      event: "offer",
      company: `Fictional Company ${i}`,
      reference: "X".repeat(120),
    },
  }));
  await fixture(page, extra);
  const queue = page.getByRole("region", { name: "Review queue" });
  await expect(queue.getByRole("tab", { name: "Pending (18)" })).toBeVisible();
  await expect(
    page.getByRole("region", { name: "Message preview" }),
  ).toBeHidden();
  if (shots) await page.screenshot({ path: `${shots}/inbox-mobile-queue.png` });
  const row = queue.getByRole("button", {
    name: /Fictional Company 11.*Incoming/,
  });
  await row.scrollIntoViewIfNeeded();
  const scroll = await page.evaluate(() => window.scrollY);
  expect(scroll).toBeGreaterThan(0);
  await row.click();
  await expect(queue).toBeHidden();
  const preview = page.getByRole("region", { name: "Message preview" });
  await expect(
    preview.getByRole("heading", { name: "Message preview" }),
  ).toBeFocused();
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
    .toBeLessThanOrEqual(390);
  const back = preview.getByRole("button", { name: "Back to review queue" });
  expect((await back.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await back.click();
  await expect(row).toBeFocused();
  await expect(preview).toBeHidden();
  await expect
    .poll(() => page.evaluate((y) => Math.abs(window.scrollY - y), scroll))
    .toBeLessThan(3);
  await queue.getByRole("button", { name: /Interview invitation/ }).click();
  if (shots)
    await page.screenshot({
      path: `${shots}/inbox-mobile-detail.png`,
      fullPage: true,
    });
  await preview.getByRole("button", { name: "Dismiss" }).click();
  await expect(preview.getByText("Dismissed", { exact: true })).toBeVisible();
  await back.click();
  await expect(queue.getByRole("tab", { name: "Pending (17)" })).toBeFocused();
  await page.getByRole("button", { name: "Open navigation" }).click();
  await page.getByRole("link", { name: "Integrations" }).click();
  await expect(page.getByText(/Last fictional sync:/)).toBeVisible();
  if (shots)
    await page.screenshot({
      path: `${shots}/gmail-settings-mobile.png`,
      fullPage: true,
    });
});
