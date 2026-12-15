import { expect, test } from "@playwright/test";

const run = process.env.CAREERSYNC_LOCAL_E2E === "1";

test("loopback Gmail fixtures are reviewed without connecting to Gmail", async ({
  page,
}) => {
  test.skip(!run, "Needs the isolated migrated loopback API");
  const thirdParty: string[] = [];
  page.on("request", (request) => {
    if (new URL(request.url()).hostname !== "127.0.0.1")
      thirdParty.push(request.url());
  });
  await page.goto("/?mode=local#inbox");
  const sync = page.getByRole("button", { name: "Sync fictional messages" });
  await expect(sync).toBeVisible({ timeout: 5000 });
  await sync.click();
  const message = page.getByRole("button", { name: /Interview invitation/ });
  await expect(sync).toBeEnabled();
  if (!(await message.isVisible()))
    await page.getByRole("tab", { name: /^Reviewed/ }).click();
  await expect(message).toBeVisible();
  await message.click();
  await expect(
    page.getByRole("heading", { name: "Message preview" }),
  ).toBeVisible();
  await expect(
    page.getByText("Confirm availability", { exact: true }),
  ).toBeVisible();
  const output = process.env.CAREERSYNC_GMAIL_ARTIFACTS;
  if (output)
    await page.screenshot({
      path: `${output}/inbox-desktop.png`,
      fullPage: true,
    });
  const approve = page.getByRole("button", { name: "Approve proposal" });
  if (await approve.isVisible()) await approve.click();
  await expect(
    page
      .getByRole("region", { name: "Message preview" })
      .getByText("Approved", { exact: true }),
  ).toBeVisible();
  await page.reload();
  await sync.click();
  await page.getByRole("tab", { name: /^Reviewed/ }).click();
  await expect(message).toHaveCount(1);
  await message.click();
  await expect(
    page
      .getByRole("region", { name: "Message preview" })
      .getByText("Approved", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("Gmail not connected", { exact: true }),
  ).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Back to review queue" }).click();
  await page.getByRole("tab", { name: /^Pending/ }).click();
  await page.getByRole("button", { name: /Technical assessment/ }).click();
  await expect(
    page.getByRole("heading", { name: "Message preview" }),
  ).toBeFocused();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
  if (output) await page.screenshot({ path: `${output}/inbox-mobile.png` });
  await page.getByRole("button", { name: "Back to review queue" }).click();
  await expect(
    page.getByRole("button", { name: /Technical assessment/ }),
  ).toBeFocused();
  expect(thirdParty).toEqual([]);
});
