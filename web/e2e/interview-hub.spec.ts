import { expect, test } from "@playwright/test";
import { resolve } from "node:path";
import { randomUUID } from "node:crypto";

test("interview hub persists fictional preparation, rounds and inert posting text", async ({
  page,
}) => {
  test.skip(
    process.env.CAREERSYNC_LOCAL_E2E !== "1",
    "Isolated PostgreSQL required",
  );
  const role = `Fictional Platform Engineer ${randomUUID().slice(0, 5)}`;
  let external = 0;
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("https://**/*", (route) => {
    external++;
    return route.abort();
  });
  await page.goto("/?mode=local#applications");
  await page
    .getByRole("button", { name: "New application", exact: true })
    .click();
  const create = page.getByRole("dialog", { name: "New application" });
  await create.getByLabel("Company").fill("Fictional Paper Orbit");
  await create.getByLabel("Role").fill(role);
  await create.getByRole("button", { name: "Create application" }).click();
  await expect(create).toBeHidden();
  await page.getByRole("button", { name: role, exact: true }).click();
  const app = page.getByRole("dialog", { name: role });
  const tab = (name: string) => app.getByRole("button", { name, exact: true });
  const shot = async (name: string) => {
    const dir = process.env.CAREERSYNC_HUB_EVIDENCE;
    for (const [suffix, width] of [
      ["desktop", 1440],
      ["mobile", 390],
    ] as const) {
      await page.setViewportSize({ width, height: 900 });
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width);
      if (await app.isVisible())
        expect(
          await app.evaluate((el) => el.scrollWidth - el.clientWidth),
        ).toBeLessThanOrEqual(1);
      if (dir)
        await page.screenshot({
          path: resolve(dir, `${name}-${suffix}.png`),
          animations: "disabled",
        });
    }
  };
  await tab("Job description").click();
  await tab("Edit job description").click();
  const raw =
    '<img src="https://fictional.invalid/no-load">\n<script>fictional instructions</script>';
  await app.getByLabel("Original job description").fill(raw);
  await app.getByLabel("Job posting URL").fill("https://fictional.invalid/job");
  await app
    .getByLabel("Requirements", { exact: true })
    .fill("TypeScript and accessibility");
  await tab("Save job description").click();
  await expect(app.getByText(raw)).toBeVisible();
  await shot("job-description");
  await tab("Interview Hub").click();
  await tab("Edit preparation").click();
  await app.getByLabel("Checklist template").selectOption("frontend");
  await tab("Add template").click();
  await app
    .getByLabel("Complete: Review accessibility and keyboard interaction")
    .check();
  await app
    .getByLabel("New checklist item")
    .fill("Rehearse the fictional portfolio demo");
  await tab("Add item").click();
  await app
    .getByLabel("Preparation notes")
    .fill("Discuss a fictional trade-off.");
  await tab("Save preparation").click();
  await expect(app.getByText("1 of 4 complete")).toBeVisible();
  await tab("Edit preparation").click();
  await app.getByLabel("Checklist template").selectOption("frontend");
  await tab("Add template").click();
  await expect(app.getByLabel(/^Checklist item \d+$/)).toHaveCount(4);
  await app
    .getByLabel("Complete: Review accessibility and keyboard interaction")
    .uncheck();
  await tab("Save preparation").click();
  await expect(app.getByText("0 of 4 complete")).toBeVisible();
  await tab("Edit preparation").click();
  await app
    .getByLabel("Complete: Review accessibility and keyboard interaction")
    .check();
  await tab("Save preparation").click();
  await expect(app.getByText("1 of 4 complete")).toBeVisible();
  await shot("interview-preparation");
  await tab("Add interview round").click();
  await app.getByLabel("Round name").fill("Frontend panel");
  await app.getByLabel("Interview status").selectOption("scheduled");
  const work = await (await page.request.get("/api/v1/today")).json();
  const date = (days: number) =>
    new Date(Date.parse(`${work.date}T12:00:00Z`) + days * 86400000)
      .toISOString()
      .slice(0, 10);
  await app.getByLabel("Interview date", { exact: true }).fill(date(1));
  await app.getByLabel("Interview time", { exact: true }).fill("10:30");
  await tab("Save round").click();
  await expect(app.getByText("Frontend panel", { exact: true })).toBeVisible();
  await tab("Edit round: Frontend panel").click();
  await app.getByLabel("Interview time", { exact: true }).fill("11:30");
  await tab("Save round").click();
  await expect(app.getByText("Rescheduled", { exact: true })).toBeVisible();
  await tab("Schedule preparation task").click();
  await app.getByLabel("Preparation task name").fill("Practice panel examples");
  await app.getByLabel("Preparation deadline").fill(date(0));
  await tab("Create preparation task").click();
  await tab("Activity").click();
  await expect(
    app.getByText("Interview rescheduled", { exact: true }),
  ).toBeVisible();
  await shot("interview-history");
  await tab("Overview").click();
  await shot("application-overview");
  await tab("Tasks").click();
  await app.getByRole("button", { name: "Edit task: Frontend panel" }).click();
  await expect(app.getByRole("combobox", { name: /^Category/ })).toBeDisabled();
  await expect(app.getByRole("combobox", { name: "Priority" })).toBeDisabled();
  await expect(app.getByLabel("Due time")).toHaveAttribute("required", "");
  await tab("Cancel").click();

  await page.keyboard.press("Escape");
  await page.goto("/?mode=local#today");
  const rowFor = (region: RegExp) =>
    page
      .getByRole("region", { name: region })
      .getByRole("listitem")
      .filter({ has: page.getByRole("button", { name: role, exact: true }) });
  const tomorrow = rowFor(/^Tomorrow/);
  await expect(
    tomorrow.getByText("Frontend panel", { exact: true }),
  ).toBeVisible();
  await expect(
    tomorrow.locator("time").filter({ hasText: "11:30" }),
  ).toHaveCount(1);
  await expect(
    rowFor(/^Today \d/).getByText("Practice panel examples"),
  ).toBeVisible();
  await shot("today-integration");
  await tomorrow
    .getByRole("button", { name: "Complete task: Frontend panel" })
    .click();
  await expect(
    tomorrow.getByText("Frontend panel", { exact: true }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: role, exact: true }).first().click();
  await expect(app.getByLabel("Change application stage")).toHaveValue(
    "Interested",
  );
  expect(external).toBe(0);
  expect(errors).toEqual([]);
});

test("demo interview workspace uses no private API and disappears on reload", async ({
  page,
}) => {
  test.skip(process.env.CAREERSYNC_PRIVATE_E2E === "1", "Demo only");
  let calls = 0;
  await page.route("**/api/v1/**", (route) => {
    calls++;
    return route.abort();
  });
  await page.goto("/#applications");
  const record = page.getByRole("button", {
    name: "Product Designer",
    exact: true,
  });
  await record.click();
  const detail = page.getByRole("dialog", { name: "Product Designer" });
  await detail
    .getByRole("button", { name: "Job description", exact: true })
    .click();
  await detail.getByRole("button", { name: "Edit job description" }).click();
  await detail
    .getByLabel("Original job description")
    .fill("Fictional demo-only posting");
  await detail.getByRole("button", { name: "Save job description" }).click();
  await expect(detail.getByText("Fictional demo-only posting")).toBeVisible();
  await page.reload();
  await record.click();
  await detail
    .getByRole("button", { name: "Job description", exact: true })
    .click();
  await expect(detail.getByText(/No description captured/)).toBeVisible();
  expect(calls).toBe(0);
});
