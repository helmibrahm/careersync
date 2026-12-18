import { expect, test } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";

test("local CRM persists tasks, stage and activity across browser reload", async ({
  page,
  request,
}) => {
  test.skip(
    process.env.CAREERSYNC_LOCAL_E2E !== "1",
    "Requires real local API and a synthetic PostgreSQL database",
  );
  const api = `http://127.0.0.1:${process.env.CAREERSYNC_LOCAL_API_PORT || "8000"}`;
  const ready = await request.get(`${api}/ready`);
  expect(ready.ok()).toBeTruthy();
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const role = `Fictional QA ${randomUUID().slice(0, 8)}`;
  const company = `Paper Lantern Labs ${role.slice(-8)}`;
  const high = `Send priority follow-up ${role.slice(-8)}`;
  const normal = `Prepare case study ${role.slice(-8)}`;
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/?mode=local#applications");
  await expect(
    page.getByRole("heading", { name: "Applications", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "New application", exact: true })
    .click();
  const editor = page.getByRole("dialog", { name: "New application" });
  await editor.getByLabel("Company").fill(company);
  await editor.getByLabel("Role").fill(role);
  const created = page.waitForResponse(
    (r) =>
      r.url().endsWith("/api/v1/applications") &&
      r.request().method() === "POST",
  );
  await editor.getByRole("button", { name: "Create application" }).click();
  const response = await created;
  expect(response.status()).toBe(201);
  const url = `${api}${response.headers().location}`;
  const open = () =>
    page.getByRole("button", { name: role, exact: true }).first().click();
  await open();
  const drawer = page.getByRole("dialog", { name: role });
  await drawer.getByRole("button", { name: "Tasks", exact: true }).click();
  for (const [title, due, priority] of [
    [normal, "2000-01-01", "normal"],
    [high, "2000-01-02", "high"],
  ]) {
    await drawer.getByRole("button", { name: "Add task" }).click();
    await drawer.getByLabel("Task name").fill(title);
    await drawer.getByLabel("Due date").fill(due);
    await drawer.getByLabel("Priority").selectOption(priority);
    await drawer.getByRole("button", { name: "Save task" }).click();
    await expect(drawer.getByText(title, { exact: true })).toBeVisible();
  }
  const before = await (await request.get(url)).json();
  expect(before.next_action.title).toBe(high);
  await page.keyboard.press("Escape");
  // Today renders cached rows while its route-entry workspace read is pending.
  let markRefreshing!: () => void;
  let releaseRefresh!: () => void;
  const refreshing = new Promise<void>((resolve) => {
    markRefreshing = resolve;
  });
  const released = new Promise<void>((resolve) => {
    releaseRefresh = resolve;
  });
  await page.route(
    "**/api/v1/today",
    async (route) => {
      markRefreshing();
      await released;
      await route.continue();
    },
    { times: 1 },
  );
  const queue = page.getByRole("region", { name: /Next actions/ });
  const work = queue
    .getByRole("listitem")
    .filter({ has: page.getByRole("button", { name: role, exact: true }) });
  const stage = drawer.getByRole("combobox", {
    name: "Change application stage",
  });
  try {
    await page.goto("/?mode=local#today");
    await refreshing;
    await expect(work.first().getByText(high, { exact: true })).toBeVisible();
    await expect(work.first().locator("time")).toContainText("2000");
    await work.first().getByRole("button", { name: role, exact: true }).click();
    await expect(stage).toBeDisabled();
  } finally {
    releaseRefresh();
  }
  await expect(stage).toBeEnabled();
  const [patched] = await Promise.all([
    page.waitForResponse(
      (r) =>
        new URL(r.url()).pathname === new URL(url).pathname &&
        r.request().method() === "PATCH",
    ),
    stage.selectOption("Interviewing"),
  ]);
  expect(patched.status()).toBe(200);
  await expect
    .poll(async () => (await (await request.get(url)).json()).stage)
    .toBe("interviewing");
  await expect(
    drawer.getByRole("combobox", { name: "Change application stage" }),
  ).toHaveValue("Interviewing");
  const after = await (await request.get(url)).json();
  expect(after.tasks).toEqual(before.tasks);
  await page.keyboard.press("Escape");
  await queue.getByRole("button", { name: `Complete task: ${high}` }).click();
  await expect(
    queue.getByRole("button", { name: `Complete task: ${high}` }),
  ).toHaveCount(0);
  await expect(work.first().getByText(normal, { exact: true })).toBeVisible();
  await page.reload();
  await expect(work.first().getByText(normal, { exact: true })).toBeVisible();
  const output = resolve(
    "artifacts",
    process.env.CAREERSYNC_EVIDENCE || "phase-1.1",
  );
  await page.screenshot({
    path: resolve(output, "local-today-desktop.png"),
    animations: "disabled",
  });
  await open();
  await drawer.getByRole("button", { name: "Activity", exact: true }).click();
  await expect(
    drawer.getByText("Task completed", { exact: true }),
  ).toBeVisible();
  await expect(
    drawer.getByText("Stage changed to Interviewing", { exact: true }),
  ).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(drawer).toBeVisible();
  expect(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    ),
  ).toBeLessThanOrEqual(1);
  await page.screenshot({
    path: resolve(output, "local-activity-mobile.png"),
    animations: "disabled",
  });
  expect(errors).toEqual([]);
});
