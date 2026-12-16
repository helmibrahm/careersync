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
  expect(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    ),
  ).toBeLessThanOrEqual(1);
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
  const trigger = page.getByRole("button", {
    name: "Command search",
    exact: true,
  });
  await trigger.focus();
  await page.keyboard.press("Control+k");
  const command = page.getByRole("dialog", { name: "Command search" });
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
  const views = page.getByRole("navigation", { name: "Application views" });
  await views.getByRole("link", { name: "Pipeline" }).click();
  await expect(
    page.getByText("Review portfolio walkthrough", { exact: true }),
  ).toBeInViewport();
  await shot(page, "pipeline-1440x900");
  await views.getByRole("link", { name: "Table" }).click();
  const record = page.getByRole("button", {
    name: "Product Designer",
    exact: true,
  });
  await record.click();
  await expect(
    page.getByRole("dialog", { name: "Product Designer" }),
  ).toBeVisible();
  await shot(page, "application-detail-1440x900");
  await page.getByRole("button", { name: "Tasks", exact: true }).click();
  await shot(page, "application-tasks-1440x900");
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
  await page.getByRole("link", { name: "Pipeline", exact: true }).click();
  await expect(
    page.getByRole("region", { name: /Pipeline lanes/ }),
  ).toBeVisible();
  await expect(
    page.getByText("Next action saved.", { exact: true }),
  ).toHaveCount(0);
  const card = page.getByRole("listitem").filter({ has: record });
  const offer = page.getByRole("region", { name: "Offered", exact: true });
  const target = offer.getByRole("heading");
  await target.scrollIntoViewIfNeeded();
  await card.locator("[draggable=true]").dragTo(target);
  await expect(
    offer.getByRole("button", { name: "Product Designer", exact: true }),
  ).toBeVisible();
  await expect(offer.getByText("Confirm portfolio discussion")).toBeVisible();
  const move = offer.getByRole("button", {
    name: "Move Product Designer to stage",
  });
  await move.focus();
  await page.keyboard.press("Enter");
  const stages = page.getByRole("menu").getByRole("menuitemradio");
  await expect(stages.first()).toBeFocused();
  await page.keyboard.press("End");
  await expect(stages.last()).toBeFocused();
  await page.keyboard.press("Enter");
  const closed = page.getByRole("region", { name: "Withdrawn", exact: true });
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
      .getByText("Withdrawn", { exact: true }),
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
    page.getByText("Review portfolio walkthrough", { exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("heading", { name: /Next actions/ }),
  ).toBeFocused();
});

test("a stale inline draft cannot rename the next task after drawer completion", async ({
  page,
}) => {
  await page.goto("/#applications");
  const record = page.getByRole("button", {
    name: "Product Designer",
    exact: true,
  });
  await page
    .getByRole("button", { name: "Edit next action for Product Designer" })
    .click();
  const editor = page.getByRole("textbox", {
    name: "Next action for Product Designer",
  });
  await editor.fill("Stale portfolio draft");
  await record.click();
  const detail = page.getByRole("dialog", { name: "Product Designer" });
  await detail.getByRole("button", { name: "Tasks", exact: true }).click();
  await detail
    .getByRole("button", {
      name: "Complete task: Review portfolio walkthrough",
    })
    .click();
  await expect(
    detail.getByRole("button", {
      name: "Reopen task: Review portfolio walkthrough",
    }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await editor.press("Enter");
  await expect(
    page.getByText("Gather panel questions", { exact: true }),
  ).toBeVisible({ timeout: 2500 });
  await expect(
    page.getByText("Stale portfolio draft", { exact: true }),
  ).toHaveCount(0);
  await expect(page.getByRole("alert")).toHaveText(/action changed/i);

  const views = page.getByRole("navigation", { name: "Application views" });
  await views.getByRole("link", { name: "Pipeline" }).click();
  const card = page.getByRole("listitem").filter({ has: record });
  await expect(
    card.getByText("Gather panel questions", { exact: true }),
  ).toBeVisible();
  await card
    .getByRole("button", { name: "Product Designer", exact: true })
    .click();
  await detail.getByRole("button", { name: "Tasks", exact: true }).click();
  await expect(
    detail.getByRole("button", {
      name: "Reopen task: Review portfolio walkthrough",
    }),
  ).toBeVisible();
  await expect(
    detail.getByRole("button", {
      name: "Complete task: Gather panel questions",
    }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await go(page, "Today");
  await expect(
    page.getByRole("heading", { name: /Next actions/ }),
  ).toBeVisible();
  await expect(
    page.getByText("Review portfolio walkthrough", { exact: true }),
  ).toHaveCount(0);
  await expect(
    page
      .getByRole("region", { name: /^No due date/ })
      .getByText("Gather panel questions", { exact: true }),
  ).toBeVisible();
});

test("saving an inline edit that removes the filtered row returns focus to search", async ({
  page,
}) => {
  await page.goto("/#applications");
  const search = page.getByRole("searchbox", { name: "Search applications" });
  await search.fill("Review portfolio walkthrough");
  await page
    .getByRole("button", { name: "Edit next action for Product Designer" })
    .click();
  const editor = page.getByRole("textbox", {
    name: "Next action for Product Designer",
  });
  await editor.fill("Confirm portfolio discussion");
  await editor.press("Enter");
  await expect(page.getByText("No matching applications.")).toBeVisible();
  await expect(search).toBeFocused({ timeout: 2500 });
});

test("Applications view switch preserves table state and Pipeline has a deep link", async ({
  page,
}) => {
  await page.goto("/#applications");
  const search = page.getByRole("searchbox", { name: "Search applications" });
  await search.fill("Sela Embun");
  const filter = page.getByRole("combobox", { name: "Filter by stage" });
  await filter.selectOption("Interviewing");
  const sort = page.getByRole("combobox", { name: "Sort applications" });
  await sort.selectOption("due:false");
  await page.getByRole("button", { name: "Columns" }).click();
  await page.getByRole("menuitemcheckbox", { name: "Salary (MYR)" }).click();
  await page.keyboard.press("Escape");
  const views = page.getByRole("navigation", { name: "Application views" });
  await views.getByRole("link", { name: "Pipeline" }).click({ timeout: 2500 });
  await expect(page).toHaveURL(/#pipeline$/);
  await expect(nav(page, "Applications")).toHaveAttribute(
    "aria-current",
    "page",
  );
  await expect(nav(page, "Pipeline")).toHaveCount(0);
  await expect(
    page.getByRole("region", { name: /Pipeline lanes/ }),
  ).toBeVisible();
  await views.getByRole("link", { name: "Table" }).click();
  await expect(search).toHaveValue("Sela Embun");
  await expect(filter).toHaveValue("Interviewing");
  await expect(sort).toHaveValue("due:false");
  await expect(
    page.getByRole("columnheader", { name: "Salary" }),
  ).toBeVisible();
  await expect(page.getByText("1 of 7 applications")).toBeVisible();
  await page.keyboard.press("Control+k");
  await page
    .getByRole("combobox", { name: "Search pages and records" })
    .fill("pipeline");
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("region", { name: /Pipeline lanes/ }),
  ).toBeVisible();
});

test("Pipeline scroll buttons reveal Withdrawn without scrolling the page", async ({
  page,
}) => {
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/#pipeline");
    const views = page.getByRole("navigation", { name: "Application views" });
    const previous = page.getByRole("button", { name: "Scroll stages left" });
    const next = page.getByRole("button", { name: "Scroll stages right" });
    const withdrawn = page.getByRole("heading", { name: "Withdrawn" });
    await expect(next).toBeVisible({ timeout: 2500 });
    await expect(previous).toBeDisabled();
    await expect(withdrawn).not.toBeInViewport();
    await views.getByRole("link", { name: "Pipeline" }).focus();
    await page.keyboard.press("Tab");
    await expect(previous).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(next).toBeFocused();
    for (let step = 0; step < 9 && !(await next.isDisabled()); step++) {
      await page.keyboard.press("Enter");
    }
    await expect(withdrawn).toBeInViewport({ ratio: 1 });
    await expect(next).toBeDisabled();
    await expect(next).toBeFocused();
    expect(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth,
      ),
    ).toBeLessThanOrEqual(1);
    expect(await page.evaluate(() => window.scrollX)).toBe(0);
    await previous.click();
    await expect(next).toBeEnabled();
  }
});

test("keyboard stage menu moves non-linearly, announces and restores focus", async ({
  page,
}) => {
  await page.goto("/#pipeline");
  await expect(
    page.getByRole("region", { name: /Pipeline lanes/ }).getByRole("region"),
  ).toHaveCount(9);
  const mover = page.getByRole("button", {
    name: "Move Product Designer to stage",
  });
  await expect(mover).toBeVisible({ timeout: 2500 });
  await mover.focus();
  await page.keyboard.press("Enter");
  const menu = page.getByRole("menu");
  const firstStage = menu.getByRole("menuitemradio").first();
  await expect(firstStage).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await expect(mover).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(firstStage).toBeFocused();
  await page.keyboard.press("End");
  await expect(
    menu.getByRole("menuitemradio", { name: "Withdrawn" }),
  ).toBeFocused();
  await page.keyboard.press("Enter");
  const lane = page.getByRole("region", { name: "Withdrawn", exact: true });
  await expect(lane.getByText("Review portfolio walkthrough")).toBeVisible();
  await expect(
    lane.getByRole("button", { name: "Move Product Designer to stage" }),
  ).toBeFocused();
  await expect(
    page
      .getByRole("status")
      .filter({ hasText: "Product Designer moved to Withdrawn." }),
  ).toBeVisible();
});

test("detail task edits, completion and reopening update the queue", async ({
  page,
}) => {
  await page.goto("/");
  await page
    .getByRole("region", { name: /^Today \d/ })
    .getByRole("button", { name: "Product Designer", exact: true })
    .click();
  const detail = page.getByRole("dialog", { name: "Product Designer" });
  await detail
    .getByRole("button", { name: "Tasks", exact: true })
    .click({ timeout: 2500 });
  await detail.getByRole("button", { name: "Add task" }).click();
  await detail.getByLabel("Task name").fill("Share the case study");
  await detail.getByLabel("Due date").fill("2026-12-10");
  await detail.getByLabel("Priority").selectOption("high");
  await detail.getByRole("button", { name: "Save task" }).click();
  await detail
    .getByRole("button", { name: "Edit task: Share the case study" })
    .click();
  await detail.getByLabel("Task name").fill("Share updated case study");
  await detail.getByRole("button", { name: "Save task" }).click();
  await detail
    .getByRole("button", { name: "Complete task: Share updated case study" })
    .click();
  await expect(
    detail.getByRole("button", {
      name: "Reopen task: Share updated case study",
    }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(
    page.getByText("Share updated case study", { exact: true }),
  ).toHaveCount(0);
  await page
    .getByRole("region", { name: /^Today \d/ })
    .getByRole("button", { name: "Product Designer", exact: true })
    .click();
  await detail.getByRole("button", { name: "Tasks", exact: true }).click();
  await detail
    .getByRole("button", { name: "Reopen task: Share updated case study" })
    .click();
  await page.keyboard.press("Escape");
  await expect(
    page.getByText("Share updated case study", { exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Complete task: Share updated case study" })
    .click();
  await expect(
    page.getByText("Share updated case study", { exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("heading", { name: /Next actions/ }),
  ).toBeFocused();
});

test("detail notes and tasks survive a move while held and archived", async ({
  page,
}) => {
  await page.goto("/#applications");
  const role = page.getByRole("button", {
    name: "Product Designer",
    exact: true,
  });
  await role.click();
  const detail = page.getByRole("dialog", { name: "Product Designer" });
  await detail.getByRole("button", { name: "Notes", exact: true }).click();
  await detail
    .getByLabel("Add a note")
    .fill("Share portfolio before the call.");
  await detail.getByRole("button", { name: "Save note" }).click();
  await expect(
    detail.getByText("Share portfolio before the call."),
  ).toBeVisible();
  await detail.getByRole("button", { name: "Overview", exact: true }).click();
  const stage = detail.getByRole("combobox", {
    name: "Change application stage",
  });
  await detail.getByRole("button", { name: "Put on hold" }).click();
  await expect(stage).toHaveValue("Interviewing");
  await stage.selectOption("Accepted");
  await detail.getByRole("button", { name: "Archive application" }).click();
  await expect(detail.getByText("Accepted", { exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(role).toHaveCount(0);
  await page.getByRole("button", { name: /Archived 1/ }).click();
  await role.click();
  await detail.getByRole("button", { name: "Tasks", exact: true }).click();
  await expect(
    detail.getByText("Review portfolio walkthrough", { exact: true }),
  ).toBeVisible();
  await expect(
    detail.getByText("Gather panel questions", { exact: true }),
  ).toBeVisible();
  await detail.getByRole("button", { name: "Activity", exact: true }).click();
  await expect(
    detail.getByText("Stage changed to Accepted", { exact: true }),
  ).toBeVisible();
  await detail.getByRole("button", { name: "Notes", exact: true }).click();
  await expect(
    detail.getByText("Share portfolio before the call."),
  ).toBeVisible();
  await detail.getByRole("button", { name: "Overview", exact: true }).click();
  await detail.getByRole("button", { name: "Restore application" }).click();
  await expect(
    detail.getByRole("button", { name: "Resume application" }),
  ).toBeVisible();
  await expect(stage).toHaveValue("Accepted");
});

test("detail inline edit cancels with Escape without closing its modal", async ({
  page,
}) => {
  await page.goto("/#applications");
  const record = page.getByRole("button", {
    name: "Product Designer",
    exact: true,
  });
  await record.click();
  const detail = page.getByRole("dialog", { name: "Product Designer" });
  await detail.getByRole("button", { name: "Archive application" }).focus();
  await page.keyboard.press("Tab");
  await expect(
    detail.getByRole("button", { name: "Close application details" }),
  ).toBeFocused();
  await page.keyboard.press("Control+k");
  await expect(
    page.getByRole("dialog", { name: "Command search" }),
  ).toHaveCount(0);
  const edit = detail.getByRole("button", {
    name: "Edit next action for Product Designer",
  });
  await edit.click();
  await detail
    .getByRole("textbox", { name: "Next action for Product Designer" })
    .fill("Do not save this draft");
  await page.keyboard.press("Escape");
  await expect(detail).toBeVisible();
  await expect(edit).toBeFocused();
  await expect(detail.getByText("Review portfolio walkthrough")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(record).toBeFocused();
});

test("inbox decisions are explicit and sample calendar and integrations remain separate", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await go(page, "Smart Inbox");
  await expect(
    page.getByRole("heading", { name: "Message preview" }),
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
  await expect(
    page.getByRole("button", { name: /Portfolio interview.*Confirmed/ }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: /Technical screen.*Proposed/ }),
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

test("mobile Pipeline, Inbox and Calendar stay within the viewport", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/#pipeline");
  const board = page.getByRole("region", { name: /Pipeline lanes/ });
  await expect(board).toBeVisible();
  expect(
    await board.evaluate(
      (element) => element.scrollWidth > element.clientWidth,
    ),
  ).toBe(true);
  await shot(page, "pipeline-390x844");
  await page.getByRole("button", { name: "Open navigation" }).click();
  await go(page, "Smart Inbox");
  await expect(
    page.getByRole("heading", { name: "Message preview" }),
  ).toBeVisible();
  await shot(page, "smart-inbox-390x844");
  await page.getByRole("button", { name: "Open navigation" }).click();
  await go(page, "Calendar");
  await expect(
    page.getByRole("button", { name: "Agenda", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(
    page.getByRole("button", { name: /Portfolio interview.*Confirmed/ }),
  ).toBeInViewport();
  await expect(
    page.getByRole("button", { name: /Technical screen.*Proposed/ }),
  ).toBeInViewport();
  await shot(page, "calendar-390x844");
});

test("wide Pipeline and Calendar capture their desktop layouts", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto("/#pipeline");
  await expect(
    page.getByRole("region", { name: /Pipeline lanes/ }),
  ).toBeVisible();
  await shot(page, "pipeline-1920x1080");
  await go(page, "Calendar");
  await expect(
    page.getByRole("button", { name: /Portfolio interview/ }),
  ).toBeVisible();
  await shot(page, "calendar-1920x1080");
});
