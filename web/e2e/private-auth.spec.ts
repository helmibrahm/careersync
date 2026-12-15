import { resolve } from "node:path";
import { expect, test } from "@playwright/test";

const isPrivate = process.env.CAREERSYNC_PRIVATE_E2E === "1";

test.describe("private frontend with synthetic API responses", () => {
  test.skip(!isPrivate, "Requires explicit private frontend mode");

  test("anonymous and denied states never load CRM records", async ({
    page,
  }) => {
    const requests: string[] = [];
    await page.route("**/api/v1/**", async (route) => {
      requests.push(new URL(route.request().url()).pathname);
      await route.fulfill({ status: 401, json: {} });
    });
    await page.goto("/?signin=denied&mode=demo#applications");
    await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
    await expect(page.getByRole("alert")).toContainText("not authorised");
    await expect(
      page.getByRole("button", { name: "Sign in with Google" }),
    ).toBeVisible();
    await expect(
      page.getByRole("navigation", { name: "Primary navigation" }),
    ).toHaveCount(0);
    expect([...new Set(requests)]).toEqual(["/api/v1/session"]);
  });
  test("captures accessible sign-in at desktop and mobile widths", async ({
    page,
  }) => {
    const dir = process.env.CAREERSYNC_AUTH_SCREENSHOTS;
    await page.route("**/api/v1/session", (route) =>
      route.fulfill({ status: 401, json: {} }),
    );
    for (const viewport of [
      { width: 1440, height: 900 },
      { width: 390, height: 844 },
    ]) {
      await page.setViewportSize(viewport);
      await page.goto("/");
      const button = page.getByRole("button", { name: "Sign in with Google" });
      await expect(button).toBeVisible();
      await page.keyboard.press("Tab");
      await expect(button).toBeFocused();
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBe(viewport.width);
      await page.evaluate(async () => {
        await document.fonts.ready;
      });
      if (dir)
        await page.screenshot({
          path: resolve(dir, `sign-in-${viewport.width}.png`),
        });
      // The real form performs a top-level same-origin POST; never call Google in CI.
      await page.route(
        "**/api/v1/auth/login",
        async (route) => {
          expect(route.request().method()).toBe("POST");
          expect((await route.request().allHeaders()).origin).toBe(
            new URL(route.request().url()).origin,
          );
          await route.fulfill({
            status: 303,
            headers: { Location: "/?signin=configuration" },
          });
        },
        { times: 1 },
      );
      await page.keyboard.press("Enter");
      await expect(page.getByRole("alert")).toContainText(
        "No owner has been configured",
      );
    }
  });

  test("session unlocks workspace; logout hides it and sends CSRF", async ({
    page,
  }) => {
    let signedIn = true;
    const csrf = "ab".repeat(32);
    const logoutTokens: (string | undefined)[] = [];
    await page.route("**/api/v1/**", async (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path.endsWith("/session"))
        return route.fulfill(
          signedIn
            ? {
                json: {
                  account: "Google owner",
                  csrf_token: csrf,
                  expires_at: new Date(Date.now() + 60_000).toISOString(),
                },
              }
            : { status: 401, json: {} },
        );
      if (path.endsWith("/logout")) {
        logoutTokens.push(route.request().headers()["x-csrf-token"]);
        signedIn = false;
        return route.fulfill({ status: 204 });
      }
      if (path.endsWith("/today"))
        return route.fulfill({
          json: {
            date: "2026-12-15",
            time_zone: "UTC",
            today: [],
            overdue: [],
          },
        });
      return route.fulfill({ json: { items: [], next_cursor: null } });
    });
    await page.goto("/");
    await expect(page.getByText("Google owner")).toBeVisible();
    await expect(page.getByText("Loading private workspace…")).toHaveCount(0);
    const dir = process.env.CAREERSYNC_AUTH_SCREENSHOTS;
    if (dir)
      await page.screenshot({ path: resolve(dir, "owner-workspace.png") });
    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
    await expect(
      page.getByRole("navigation", { name: "Primary navigation" }),
    ).toHaveCount(0);
    expect(logoutTokens).toEqual([csrf]);
  });

  test("workspace HTTP 401 removes private routes and shows expiry", async ({
    page,
  }) => {
    await page.route("**/api/v1/**", async (route) => {
      const session = new URL(route.request().url()).pathname.endsWith(
        "/session",
      );
      return route.fulfill(
        session
          ? {
              json: {
                account: "Google owner",
                csrf_token: "ab".repeat(32),
                expires_at: new Date(Date.now() + 60_000).toISOString(),
              },
            }
          : { status: 401, json: {} },
      );
    });
    await page.goto("/");
    await expect(page.getByRole("alert")).toContainText("Your session ended");
    await expect(
      page.getByRole("navigation", { name: "Primary navigation" }),
    ).toHaveCount(0);
  });
  test("confirmed expiry hides the workspace while a session recheck stalls", async ({
    page,
  }) => {
    let pause = false;
    let hold: () => void = () => {};
    const held = new Promise<void>((resolveHold) => {
      hold = resolveHold;
    });
    const now = Date.now();
    const expiry = now + 5000;
    await page.clock.install({ time: new Date(now) });
    await page.route("**/api/v1/**", async (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path.endsWith("/session")) {
        if (pause) {
          await held;
          return route.abort().catch(() => {});
        }
        return route.fulfill({
          json: {
            account: "Google owner",
            csrf_token: "ab".repeat(32),
            expires_at: new Date(expiry).toISOString(),
          },
        });
      }
      return route.fulfill({
        json: path.endsWith("/today")
          ? { date: "2026-12-15", time_zone: "UTC", today: [], overdue: [] }
          : { items: [], next_cursor: null },
      });
    });
    try {
      await page.goto("/");
      await expect(page.getByText("Google owner")).toBeVisible();
      pause = true;
      const recheck = page.waitForRequest("**/api/v1/session");
      await page.evaluate(() => window.dispatchEvent(new Event("focus")));
      await recheck;
      await page.clock.fastForward(5000);
      await expect(page.getByRole("alert")).toContainText("Your session ended");
      await expect(
        page.getByRole("navigation", { name: "Primary navigation" }),
      ).toHaveCount(0);
    } finally {
      hold();
    }
  });

  test("logout hides records before revocation and supports retry after failure", async ({
    page,
  }) => {
    let releaseFirst: () => void = () => {};
    const first = new Promise<void>((release) => {
      releaseFirst = release;
    });
    let logoutCount = 0;
    await page.route("**/api/v1/**", async (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path.endsWith("/session"))
        return route.fulfill({
          json: {
            account: "Google owner",
            csrf_token: "ab".repeat(32),
            expires_at: new Date(Date.now() + 60_000).toISOString(),
          },
        });
      if (path.endsWith("/logout")) {
        logoutCount++;
        if (logoutCount === 1) {
          await first;
          return route.fulfill({ status: 503, json: {} });
        }
        return route.fulfill({ status: 204 });
      }
      return route.fulfill({
        json: path.endsWith("/today")
          ? { date: "2026-12-15", time_zone: "UTC", today: [], overdue: [] }
          : { items: [], next_cursor: null },
      });
    });
    try {
      await page.goto("/");
      await page.getByRole("button", { name: "Sign out" }).click();
      await expect(page.getByRole("status")).toContainText("Signing out");
      await expect(
        page.getByRole("navigation", { name: "Primary navigation" }),
      ).toHaveCount(0);
      releaseFirst();
      await expect(page.getByRole("alert")).toContainText(
        "could not be confirmed",
      );
      await page.getByRole("button", { name: "Retry sign-out" }).click();
      await expect(
        page.getByRole("button", { name: "Sign in with Google" }),
      ).toBeVisible();
      expect(logoutCount).toBe(2);
    } finally {
      releaseFirst();
    }
  });
});
