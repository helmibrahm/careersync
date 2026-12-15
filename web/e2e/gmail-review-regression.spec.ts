import { expect, test } from "@playwright/test";

test("a stale Gmail task approval refreshes the CRM and requires explicit reselection", async ({
  page,
}) => {
  let version = 3;
  let applicationReads = 0;
  let approved = false;
  const submitted: number[] = [];
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path.endsWith("/gmail/review/invite")) {
      submitted.push(request.postDataJSON().expected_application_version);
      if (submitted.length === 1) {
        version = 4;
        return route.fulfill({
          status: 412,
          json: { error: { code: "stale_version" } },
        });
      }
      approved = true;
      return route.fulfill({ status: 204 });
    }
    if (path.endsWith("/gmail/review"))
      return route.fulfill({
        json: {
          connected: false,
          last_sync_at: null,
          items: [
            {
              id: "invite",
              received_at: "2026-12-14T00:00:00Z",
              direction: "incoming",
              status: approved ? "approved" : "pending",
              decided_at: null,
              details: { event: "interview_invitation" },
              suggested_application_id: "fiction",
              related_application_id: null,
            },
          ],
        },
      });
    if (path.endsWith("/applications")) {
      applicationReads++;
      return route.fulfill({
        json: {
          next_cursor: null,
          items: [
            {
              id: "fiction",
              version,
              company: { name: "Fable Data" },
              role_title: "Analyst",
              stage: "applied",
              location: "",
              salary: null,
              on_hold: false,
              archived: false,
              updated_at: "2026-12-14T00:00:00Z",
              tasks: [],
              next_action: null,
            },
          ],
        },
      });
    }
    if (path.endsWith("/today"))
      return route.fulfill({
        json: { date: "2026-12-14", time_zone: "UTC", today: [], overdue: [] },
      });
    return route.fulfill({ json: { items: [], next_cursor: null } });
  });
  await page.goto("/?mode=local#inbox");
  await page.getByRole("button", { name: /Interview invitation/ }).click();
  const select = page.getByLabel("Related application");
  await select.selectOption("fiction");
  await page.getByRole("button", { name: "Add interview task" }).click();
  await expect.poll(() => applicationReads).toBeGreaterThan(1);
  await expect(select).toHaveValue("");
  await expect(
    page.getByRole("button", { name: "Add interview task" }),
  ).toHaveCount(0);
  expect(submitted).toEqual([3]);
  await select.selectOption("fiction");
  await page.getByRole("button", { name: "Add interview task" }).click();
  await expect(
    page
      .getByRole("region", { name: "Message preview" })
      .getByText("Approved", { exact: true }),
  ).toBeVisible();
  expect(submitted).toEqual([3, 4]);
});
