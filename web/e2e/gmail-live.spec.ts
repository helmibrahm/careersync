import { resolve } from "node:path";
import { expect, test } from "@playwright/test";

const isPrivate = process.env.CAREERSYNC_PRIVATE_E2E === "1";

test("demo Integrations never requests a Gmail adapter", async ({ page }) => {
  test.skip(isPrivate, "Demo build only");
  const calls: string[] = [];
  await page.route("**/api/v1/**", (route) => {
    calls.push(route.request().url());
    return route.abort();
  });
  await page.goto("/#integrations");
  await expect(page.getByRole("heading", { name: "Providers" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Connect Gmail" })).toHaveCount(
    0,
  );
  expect(calls).toEqual([]);
});

test("private Inbox hides stale Gmail status and refreshes imports without navigation", async ({
  page,
}) => {
  test.skip(!isPrivate, "Private build only");
  await page.clock.install();
  const company = "Fictional retention sample";
  let review = "connected";
  let reads = 0;
  await page.route("**/api/v1/**", (route) => {
    const path = new URL(route.request().url()).pathname.split("/").at(-1);
    if (path === "session")
      return route.fulfill({
        json: {
          account: "Google owner",
          csrf_token: "cd".repeat(32),
          expires_at: new Date(Date.now() + 120_000).toISOString(),
        },
      });
    if (path === "review") {
      reads++;
      if (review === "error") return route.fulfill({ status: 503, json: {} });
      return route.fulfill({
        json: {
          connected: review === "connected",
          last_sync_at: null,
          items:
            review === "connected"
              ? [
                  {
                    id: "fictional-retention",
                    received_at: new Date().toISOString(),
                    direction: "incoming",
                    status: "pending",
                    decided_at: null,
                    details: { event: "application_confirmation", company },
                    related_application_id: null,
                    suggested_application_id: null,
                  },
                ]
              : [],
        },
      });
    }
    return route.fulfill({
      json:
        path === "today"
          ? { date: "2026-12-15", time_zone: "UTC", today: [], overdue: [] }
          : { items: [], next_cursor: null },
    });
  });
  await page.goto("/#inbox");
  await expect(page.getByText(company)).toBeVisible();
  await expect(
    page.getByText("Gmail connected", { exact: true }),
  ).toBeVisible();

  review = "error";
  const beforeFocus = reads;
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect.poll(() => reads).toBeGreaterThan(beforeFocus);
  await expect(page.getByText("Gmail status unavailable")).toBeVisible();
  await expect(page.getByText(company)).toHaveCount(0);

  review = "connected";
  await page.getByRole("button", { name: "Retry" }).click();
  await expect(page.getByText(company)).toBeVisible();
  review = "deleted";
  await page.clock.runFor(16_000);
  await expect(page.getByText(company)).toHaveCount(0);
  await expect(
    page.getByText("Gmail not connected", { exact: true }),
  ).toBeVisible();
});

test("explicit Connect sends CSRF and only navigates to the allowed consent endpoint", async ({
  page,
}) => {
  test.skip(!isPrivate, "Private build only");
  const csrf = "cd".repeat(32);
  let destination = "https://untrusted.invalid/o/oauth2/v2/auth";
  const visits: string[] = [];
  await page.route("https://**/o/oauth2/v2/auth", (route) => {
    visits.push(new URL(route.request().url()).origin);
    return route.fulfill({
      contentType: "text/html",
      body: "Mock consent screen",
    });
  });
  await page.route("**/api/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname.split("/").at(-1);
    if (path === "session")
      return route.fulfill({
        json: {
          account: "Google owner",
          csrf_token: csrf,
          expires_at: new Date(Date.now() + 120_000).toISOString(),
        },
      });
    if (path === "connection")
      return route.fulfill({
        json: {
          status: "not_connected",
          can_connect: true,
          last_success_at: null,
        },
      });
    if (path === "connect") {
      expect(route.request().method()).toBe("POST");
      expect(route.request().headers()["x-csrf-token"]).toBe(csrf);
      return route.fulfill({ json: { authorization_url: destination } });
    }
    return route.fulfill({
      json:
        path === "today"
          ? { date: "2026-12-15", time_zone: "UTC", today: [], overdue: [] }
          : { items: [], next_cursor: null },
    });
  });
  await page.goto("/#integrations");
  const connect = page.getByRole("button", { name: "Connect Gmail" });
  await expect(connect).toBeEnabled();
  expect(visits).toEqual([]);
  await connect.click();
  await expect(
    page.getByText(/Gmail request could not be confirmed/),
  ).toBeVisible();
  expect(visits).toEqual([]);
  destination = "https://accounts.google.com/o/oauth2/v2/auth";
  await connect.click();
  await expect(page.getByText("Mock consent screen")).toBeVisible();
  expect(visits).toEqual(["https://accounts.google.com"]);
});

test("private Gmail settings show capability, sync and unconfirmed revocation", async ({
  page,
}) => {
  test.skip(!isPrivate, "Private build only");
  let status = "not_configured";
  let imported = false;
  let revocation: string | null = null;
  let error: string | null = null;
  const actions: string[] = [];
  const csrf = "cd".repeat(32);
  let release: () => void = () => {};
  const pending = new Promise<void>((done) => {
    release = done;
  });
  let failSync = true;
  let holdForDisconnect = false;
  let finishHeld: () => void = () => {};
  const held = new Promise<void>((done) => {
    finishHeld = done;
  });
  await page.route("https://accounts.google.com/**", (route) => route.abort());
  await page.route("**/api/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname.split("/").at(-1);
    if (route.request().method() === "POST") {
      expect(route.request().headers()["x-csrf-token"]).toBe(csrf);
      actions.push(path ?? "");
    }
    const view = () => ({
      status,
      last_success_at: imported ? "2026-12-14T02:00:00Z" : null,
      processed: imported ? 5 : 0,
      added: imported ? 2 : 0,
      error,
      revocation,
      can_disconnect: [
        "connected",
        "sync_failed",
        "reconnect_required",
        "connecting",
      ].includes(status),
      can_connect:
        revocation !== "unconfirmed" &&
        ["not_connected", "disconnected", "reconnect_required"].includes(
          status,
        ),
      can_delete: imported && status === "disconnected",
    });
    if (path === "session")
      return route.fulfill({
        json: {
          account: "Google owner",
          csrf_token: csrf,
          expires_at: new Date(Date.now() + 120_000).toISOString(),
        },
      });
    if (path === "connection") return route.fulfill({ json: view() });
    if (path === "sync") {
      if (holdForDisconnect) {
        await held;
        return route.fulfill({ status: 409, json: {} });
      }
      await pending;
      if (failSync) {
        status = "sync_failed";
        error = "sync_failed";
        return route.fulfill({ status: 503, json: {} });
      }
      imported = true;
      status = "connected";
      error = null;
      return route.fulfill({
        json: { added: 2, processed: 5, recovered: false },
      });
    }
    if (path === "disconnect") {
      status = "disconnected";
      revocation = "unconfirmed";
      return route.fulfill({ json: view() });
    }
    if (path === "delete-imports") {
      imported = false;
      return route.fulfill({ status: 204 });
    }
    if (path === "confirm-removal") {
      revocation = "manual";
      return route.fulfill({ json: view() });
    }
    return route.fulfill({
      json:
        path === "today"
          ? { date: "2026-12-15", time_zone: "UTC", today: [], overdue: [] }
          : { items: [], next_cursor: null },
    });
  });
  await page.goto("/#integrations");
  await expect(page.getByText("Not configured", { exact: true })).toBeVisible();
  status = "not_connected";
  await page.reload();
  await expect(
    page.getByRole("button", { name: "Connect Gmail" }),
  ).toBeEnabled();
  await expect(page.getByText(/read-only access/)).toBeVisible();
  status = "connecting";
  await page.reload();
  await expect(page.getByText("Connecting", { exact: true })).toBeVisible();
  status = "reconnect_required";
  await page.reload();
  await expect(
    page.getByRole("button", { name: "Reconnect Gmail" }),
  ).toBeEnabled();
  status = "connected";
  await page.reload();
  await page.getByRole("button", { name: "Sync now" }).click();
  await expect(page.getByText("Synchronising", { exact: true })).toBeVisible();
  release();
  await expect(page.getByText("Sync failed", { exact: true })).toBeVisible();
  failSync = false;
  await page.getByRole("button", { name: "Sync now" }).click();
  await expect(page.getByText(/5 processed · 2 new proposals/)).toBeVisible();
  const dir = process.env.CAREERSYNC_GMAIL_SCREENSHOTS;
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await page.evaluate(async () => {
      await document.fonts.ready;
    });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
    if (dir)
      await page.screenshot({
        path: resolve(dir, `gmail-connected-${width}.png`),
        fullPage: width !== 390,
      });
  }
  holdForDisconnect = true;
  await page.getByRole("button", { name: "Sync now" }).click();
  await expect(page.getByText("Synchronising", { exact: true })).toBeVisible();
  try {
    await page
      .getByRole("button", { name: "Disconnect Gmail" })
      .click({ timeout: 3000 });
    await expect(
      page.getByText(/revocation couldn’t be confirmed/),
    ).toBeVisible();
  } finally {
    finishHeld();
  }
  await expect(
    page.getByText(/revocation couldn’t be confirmed/),
  ).toBeVisible();
  const remove = page.getByRole("button", { name: "Delete imported data" });
  await expect(page.getByRole("button", { name: "Connect Gmail" })).toHaveCount(
    0,
  );
  await remove.click();
  await expect(page.getByRole("dialog")).toContainText("CRM records are kept");
  await page.getByRole("button", { name: "Cancel" }).click();
  expect(actions).toEqual(["sync", "sync", "sync", "disconnect"]);
  if (dir) {
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({
      path: resolve(dir, "gmail-disconnected-390.png"),
    });
  }
  await remove.click();
  await page.getByRole("button", { name: "Confirm deletion" }).click();
  await expect(page.getByText("No successful sync yet.")).toBeVisible();
  await page
    .getByRole("button", { name: "I removed Gmail access in Google" })
    .click();
  await expect(
    page.getByRole("button", { name: "Connect Gmail" }),
  ).toBeEnabled();
  expect(actions).toEqual([
    "sync",
    "sync",
    "sync",
    "disconnect",
    "delete-imports",
    "confirm-removal",
  ]);
});
