import { expect, test } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";

const local = process.env.CAREERSYNC_LOCAL_E2E === "1";

test("command centre groups categorized work and supports mobile task actions", async ({
  page,
}) => {
  test.skip(!local, "Requires isolated local CRM");
  await page.setViewportSize({ width: 390, height: 844 });
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/?mode=local#applications");
  await page
    .getByRole("button", { name: "New application", exact: true })
    .click();
  const editor = page.getByRole("dialog", { name: "New application" });
  const role = process.env.CAREERSYNC_COMMAND_EVIDENCE
    ? "Platform Engineer"
    : `Fictional Command Centre Analyst ${randomUUID().slice(0, 8)}`;
  await editor.getByLabel("Company").fill("Fictional Paper Orbit");
  await editor.getByLabel("Role").fill(role);
  await editor.getByRole("button", { name: "Create application" }).click();
  await page.getByRole("button", { name: role, exact: true }).first().click();
  const detail = page.getByRole("dialog", { name: role });
  await detail.getByRole("button", { name: "Tasks", exact: true }).click();
  const date = (await (await page.request.get("/api/v1/today")).json())
    .date as string;
  const shift = (n: number) =>
    new Date(Date.parse(`${date}T12:00:00Z`) + n * 86_400_000)
      .toISOString()
      .slice(0, 10);
  for (const [title, category, due, time] of [
    ["Contact recruiter", "recruiter_follow_up", shift(-1), ""],
    ["Panel interview", "interview", shift(1), "10:30"],
    ["Submit exercise", "assessment", date, ""],
    ["Practice answers", "interview_preparation", "", ""],
  ]) {
    await detail.getByRole("button", { name: "Add task" }).click();
    await detail.getByLabel("Task name").fill(title);
    await detail.getByLabel("Category").selectOption(category);
    if (due) await detail.getByLabel("Due date").fill(due);
    if (time) await detail.getByLabel("Due time").fill(time);
    await detail.getByRole("button", { name: "Save task" }).click();
    await expect(detail.getByText(title, { exact: true })).toBeVisible();
  }
  const stage = detail.getByLabel("Change application stage");
  await page.keyboard.press("Escape");
  await page.goto("/?mode=local#today");
  const overdue = page.getByRole("region", { name: /^Overdue/ });
  const tomorrow = page.getByRole("region", { name: /^Tomorrow/ });
  const tomorrowTasks = tomorrow
    .getByRole("listitem")
    .filter({ has: page.getByRole("button", { name: role, exact: true }) });
  const followUp = overdue
    .getByRole("listitem")
    .filter({ has: page.getByRole("button", { name: role, exact: true }) });
  await expect(
    followUp.getByText("Contact recruiter", { exact: true }),
  ).toBeVisible();
  await expect(
    tomorrowTasks.getByText("Panel interview", { exact: true }),
  ).toBeVisible();
  await expect(
    tomorrowTasks.locator("time").filter({ hasText: "10:30" }),
  ).toBeVisible();
  await expect(
    page
      .getByRole("region", { name: "Interviews and assessments" })
      .getByText("Submit exercise")
      .first(),
  ).toBeVisible();
  const evidence = process.env.CAREERSYNC_COMMAND_EVIDENCE;
  if (evidence) {
    await page.screenshot({
      path: resolve(evidence, "today-mobile.png"),
      fullPage: true,
      animations: "disabled",
    });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.screenshot({
      path: resolve(evidence, "today-desktop.png"),
      fullPage: true,
      animations: "disabled",
    });
    await page.setViewportSize({ width: 390, height: 844 });
  }
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
  await followUp
    .getByRole("button", { name: "Reschedule task: Contact recruiter" })
    .click();
  await page
    .getByRole("dialog", { name: "Reschedule task" })
    .getByLabel("Due date")
    .fill(shift(1));
  await page.getByRole("button", { name: "Save schedule" }).click();
  await expect(
    followUp.getByText("Contact recruiter", { exact: true }),
  ).toHaveCount(0);
  await tomorrowTasks
    .getByRole("button", { name: "Complete task: Contact recruiter" })
    .click();
  await expect(
    tomorrowTasks.getByText("Contact recruiter", { exact: true }),
  ).toHaveCount(0);
  await tomorrow
    .getByRole("button", { name: role, exact: true })
    .first()
    .click();
  await detail.getByRole("button", { name: "Tasks", exact: true }).click();
  await expect(
    detail.getByRole("heading", { name: "Completed tasks" }),
  ).toBeVisible();
  await detail
    .getByRole("button", { name: "Reopen task: Contact recruiter" })
    .click();
  await detail.getByRole("button", { name: "Overview", exact: true }).click();
  await expect(stage).toHaveValue("Interested");
  await page.keyboard.press("Escape");
  await expect(
    tomorrowTasks.getByText("Contact recruiter", { exact: true }),
  ).toBeVisible();
  expect(errors).toEqual([]);
});

test("scripted walkthrough: capture a follow-up and find its application", async ({
  page,
}) => {
  test.skip(!local, "Requires isolated local CRM");
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/?mode=local#today");
  await expect(
    page.getByRole("heading", { name: /^Next actions/ }),
  ).toBeVisible();
  const role = `Fictional Walkthrough ${randomUUID().slice(0, 8)}`;
  const title = "Confirm next steps with recruiter";
  const start = performance.now();
  await page
    .getByRole("button", { name: "New application", exact: true })
    .click();
  const editor = page.getByRole("dialog", { name: "New application" });
  await editor.getByLabel("Company").fill("Fictional Sandpiper Works");
  await editor.getByLabel("Role").fill(role);
  await editor.getByLabel("First task (optional)").fill(title);
  await editor.getByLabel("Task due date").fill("2001-01-01");
  await editor.getByRole("button", { name: "Create application" }).click();
  await expect(editor).toBeHidden();
  const capture = performance.now() - start;
  const locateStart = performance.now();
  const action = page
    .getByRole("region", { name: /^Overdue/ })
    .getByRole("listitem")
    .filter({ hasText: title });
  await action.getByRole("button", { name: role, exact: true }).click();
  await expect(page.getByRole("dialog", { name: role })).toBeVisible();
  const locate = performance.now() - locateStart;
  console.log(
    `Scripted Chromium only: capture ${(capture / 1000).toFixed(2)} s; find and open ${(locate / 1000).toFixed(2)} s`,
  );
  expect(capture).toBeLessThan(90_000);
  expect(locate).toBeLessThan(30_000);
});

test("Today refreshes on return and keeps an inline draft when a poll moves its deadline", async ({
  page,
}) => {
  test.skip(
    process.env.CAREERSYNC_PRIVATE_E2E === "1",
    "Local mode with mocked CRM only",
  );
  await page.clock.install({ time: new Date("2026-12-16T15:59:00Z") });
  let phase = 0;
  let reads = 0;
  const task = {
    id: "fictional-task",
    application_id: "fictional-application",
    version: 1,
    title: "Timed follow-up",
    category: "recruiter_follow_up",
    priority: "normal",
    due_date: null,
    due_at: "2026-12-16T16:01:00Z",
    completed_at: null,
  };
  const record = {
    id: task.application_id,
    version: 1,
    company: { name: "Fictional Orbit" },
    role_title: "Fictional Engineer",
    stage: "applied",
    location: "",
    salary: null,
    on_hold: false,
    archived: false,
    updated_at: "2026-12-16T00:00:00Z",
    tasks: [task],
    next_action: task,
  };
  await page.route("**/api/v1/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/today")) {
      reads++;
      return route.fulfill({
        json: {
          date: phase ? "2026-12-17" : "2026-12-16",
          time_zone: "Asia/Kuala_Lumpur",
          overdue: phase === 2 ? [task] : [],
          today: phase === 1 ? [task] : [],
          tomorrow: phase === 0 ? [task] : [],
          upcoming: [],
          undated: [],
        },
      });
    }
    expect(route.request().method()).toBe("GET");
    return route.fulfill({
      json: {
        items: path.endsWith("/applications") ? [record] : [],
        next_cursor: null,
      },
    });
  });
  await page.goto("/?mode=local#today");
  await expect(
    page.getByRole("region", { name: /^Tomorrow/ }).getByText(task.title),
  ).toBeVisible();
  await page
    .getByRole("navigation", { name: "Primary navigation" })
    .getByRole("link", { name: "Applications", exact: true })
    .click();
  phase = 1;
  await page
    .getByRole("navigation", { name: "Primary navigation" })
    .getByRole("link", { name: "Today", exact: true })
    .click();
  const today = page.getByRole("region", { name: /^Today \d/ });
  await expect(today.getByText(task.title)).toBeVisible({ timeout: 2500 });
  await today.getByRole("button", { name: /Edit next action/ }).click();
  const draft = today.getByRole("textbox", { name: /Next action/ });
  await draft.fill("Unsaved draft");
  phase = 2;
  const before = reads;
  await page.clock.runFor(61_000);
  await expect.poll(() => reads).toBeGreaterThan(before);
  await expect(draft).toHaveValue("Unsaved draft");
  await draft.press("Escape");
  await expect(
    page.getByRole("region", { name: /^Overdue/ }).getByText(task.title),
  ).toBeVisible();
});
