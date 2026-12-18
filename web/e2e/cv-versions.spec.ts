import { expect, test } from "@playwright/test";
import { randomUUID } from "node:crypto";

for (const [layout, viewport] of [
  ["desktop", { width: 1440, height: 1000 }],
  ["mobile", { width: 390, height: 844 }],
] as const) {
  for (const mode of ["demo", "local"] as const)
    test(`CV library and explicit submission history — ${layout} ${mode}`, async ({
      page,
    }, info) => {
      test.skip(
        mode === "local" && process.env.CAREERSYNC_LOCAL_E2E !== "1",
        "Isolated PostgreSQL required",
      );
      const suffix = mode === "local" ? ` ${randomUUID().slice(0, 6)}` : "";
      const name = `Fictional Orbit CV${suffix}`;
      const role = `Fictional Platform Engineer${suffix}`;
      const errors: string[] = [];
      const requests: string[] = [];
      page.on("pageerror", (error) => errors.push(error.message));
      page.on("request", (request) => {
        if (request.url().includes("/api/v1/")) requests.push(request.url());
      });
      await page.route("https://**/*", (route) => {
        errors.push("Unexpected external request");
        return route.abort();
      });
      const screenshot = async (name: string) => {
        await expect
          .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
          .toBe(viewport.width);
        await page.screenshot({
          path: info.outputPath(name),
          animations: "disabled",
        });
      };
      await page.setViewportSize(viewport);
      await page.goto(
        mode === "local" ? "/?mode=local#cv-library" : "/#cv-library",
      );
      await expect(
        page.getByRole("heading", { name: "CV Library", exact: true }),
      ).toBeVisible();
      await page.getByRole("button", { name: "New CV version" }).click();
      const editor = page.getByRole("dialog");
      await expect(editor.getByLabel("CV name")).toBeFocused();
      await editor.getByLabel("CV name").fill(name);
      await editor.getByLabel("Version label").fill("v1");
      await editor.getByLabel("Career category").fill("Cloud Engineering");
      await editor.getByLabel("Original filename").fill("Orbit <draft>.pdf");
      await editor
        .getByLabel("Revision notes")
        .fill("Fictional portfolio summary");
      await screenshot("02-create.png");
      await editor.getByRole("button", { name: "Create version" }).click();
      await page
        .getByRole("searchbox", { name: "Search CV versions" })
        .fill(name);
      await expect(
        page.getByRole("heading", { name, exact: true }),
      ).toBeVisible();
      await page
        .getByRole("button", { name: "New revision", exact: true })
        .click();
      await editor.getByLabel("Version label").fill("v2");
      await editor.getByRole("button", { name: "Create version" }).click();
      await expect(
        page.getByRole("heading", { name, exact: true }),
      ).toHaveCount(2);
      const draft = page.getByRole("dialog", { name: "New application" });
      await page
        .getByRole("button", { name: "New application", exact: true })
        .click();
      await draft.getByLabel("Company").fill("Fictional Paper Orbit");
      await draft.getByLabel("Role", { exact: true }).fill(role);
      await draft.getByLabel("Stage", { exact: true }).selectOption("Applied");
      await draft
        .getByLabel("CV version (optional)")
        .selectOption({ label: `${name} · v1 (Cloud Engineering)` });
      await draft.getByLabel("Submission date").fill("2026-12-10");
      await screenshot("04-application-association.png");
      await draft.getByRole("button", { name: "Create application" }).click();
      await expect(draft).toBeHidden();
      const v1 = page
        .getByRole("listitem")
        .filter({ has: page.getByRole("heading", { name, exact: true }) })
        .filter({ hasText: "v1 · Cloud Engineering" });
      await screenshot("01-library.png");
      await v1
        .getByRole("button", { name: "1 application", exact: true })
        .click();
      await page
        .getByRole("dialog", { name: "Associated applications" })
        .getByRole("button", { name: `${role} · Fictional Paper Orbit` })
        .click();
      const detail = page.getByRole("dialog", { name: role });
      const history = detail.getByRole("region", {
        name: "CV submission history",
      });
      await expect(
        history.getByText(`${name} · v1`, { exact: true }),
      ).toBeVisible();
      await history.getByRole("button", { name: "Record updated CV" }).click();
      await history
        .getByLabel("CV version", { exact: true })
        .selectOption({ label: `${name} · v2 (Cloud Engineering)` });
      await history.getByLabel("Submission date").fill("2026-12-12");
      await history.getByRole("button", { name: "Save submission" }).click();
      await expect(
        history.getByText(`${name} · v2`, { exact: true }),
      ).toBeVisible();
      await expect(detail.getByLabel("Change application stage")).toHaveValue(
        "Applied",
      );
      await history
        .getByRole("button", { name: "Correct record for v2 on 2026-12-12" })
        .click();
      await history.getByLabel("Submission date").fill("2026-12-11");
      await expect(
        history.getByRole("button", { name: "Save correction" }),
      ).toBeDisabled();
      await history
        .getByLabel("Confirm this correction to the historical record")
        .check();
      await history.getByRole("button", { name: "Save correction" }).click();
      await expect(
        history.getByText("2026-12-12", { exact: true }),
      ).toBeVisible();
      await expect(
        history.getByText("2026-12-11", { exact: true }),
      ).toBeVisible();
      await expect(page.locator(".feedback")).toBeEmpty();
      await history.scrollIntoViewIfNeeded();
      await expect
        .poll(() =>
          detail.evaluate((node) => node.scrollWidth - node.clientWidth),
        )
        .toBeLessThanOrEqual(1);
      await screenshot("05-submission-history.png");
      await page.keyboard.press("Escape");
      const retire = v1.getByRole("button", { name: "Retire", exact: true });
      await retire.click();
      await page
        .getByRole("dialog", { name: "Retire CV version?" })
        .getByRole("button", { name: "Cancel" })
        .click();
      await expect(retire).toBeFocused();
      await retire.click();
      await page
        .getByRole("dialog", { name: "Retire CV version?" })
        .getByRole("button", { name: "Retire version" })
        .click();
      await expect(
        page.getByRole("searchbox", { name: "Search CV versions" }),
      ).toBeFocused();
      await page.getByRole("button", { name: "Retired", exact: true }).click();
      await expect(
        v1.getByRole("button", { name: "1 application" }),
      ).toBeVisible();
      await screenshot("03-retired.png");
      await v1.getByRole("button", { name: "Restore", exact: true }).click();
      await page
        .getByRole("dialog", { name: "Restore CV version?" })
        .getByRole("button", { name: "Restore version" })
        .click();
      await expect(
        page.getByText("No CV versions match your search."),
      ).toBeVisible();
      if (mode === "demo") {
        expect(requests).toEqual([]);
        await page.reload();
        await expect(
          page.getByRole("heading", { name, exact: true }),
        ).toHaveCount(0);
      } else {
        expect(
          requests.some((request) => request.includes("/cv-submissions")),
        ).toBeTruthy();
        await page.reload();
        await page
          .getByRole("searchbox", { name: "Search CV versions" })
          .fill(name);
        await expect(
          v1.getByRole("button", { name: "1 application" }),
        ).toBeVisible();
        await page.goto("/#cv-library");
        await expect(
          page.getByRole("heading", { name, exact: true }),
        ).toHaveCount(0);
      }
      expect(errors).toEqual([]);
    });
}

test("CV history mismatch offers an explicit workspace refresh", async ({
  page,
}) => {
  test.skip(
    process.env.CAREERSYNC_LOCAL_E2E !== "1",
    "Isolated PostgreSQL required",
  );
  const role = `Fictional Cross-tab ${randomUUID().slice(0, 6)}`;
  await page.goto("/?mode=local#applications");
  const version = await (
    await page.request.post("/api/v1/cv-versions", {
      data: { name: role, label: "v1", category: "General" },
    })
  ).json();
  await page
    .getByRole("button", { name: "New application", exact: true })
    .click();
  const form = page.getByRole("dialog", { name: "New application" });
  await form.getByLabel("Company").fill("Fictional Orbit");
  await form.getByLabel("Role", { exact: true }).fill(role);
  const saved = page.waitForResponse(
    (response) =>
      response.url().endsWith("/api/v1/applications") &&
      response.request().method() === "POST",
  );
  await form.getByRole("button", { name: "Create application" }).click();
  const created = await saved;
  expect(created.status()).toBe(201);
  const path = created.headers().location;
  await expect(form).toBeHidden();
  await expect(
    page.getByRole("button", { name: role, exact: true }),
  ).toBeVisible();
  const concurrent = await page.request.post(`${path}/cv-submissions`, {
    headers: { "If-Match": created.headers().etag },
    data: {
      id: randomUUID(),
      cv_version_id: version.id,
      cv_revision: version.version,
      submitted_on: "2026-12-10",
    },
  });
  expect(concurrent.status()).toBe(201);
  await page.getByRole("button", { name: role, exact: true }).click();
  const detail = page.getByRole("dialog", { name: role });
  await expect(
    detail.getByRole("button", { name: "Record updated CV" }),
  ).toBeDisabled();
  await detail
    .getByRole("button", { name: "Refresh application and CV history" })
    .click();
  await expect(
    detail.getByRole("button", { name: "Record updated CV" }),
  ).toBeEnabled();
});
