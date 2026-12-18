import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { CareerSync } from "./CareerSync";
import { getPage, visiblePages } from "./navigation";

it("excludes unfinished integrations from production navigation and deep links", () => {
  vi.stubEnv("VITE_CAREERSYNC_MODE", "production");
  const original = window.location.href;
  try {
    for (const page of ["inbox", "calendar", "integrations"]) {
      window.history.replaceState(null, "", `#${page}`);
      expect(getPage()).toBe("today");
      expect(visiblePages().some((candidate) => candidate.id === page)).toBe(
        false,
      );
    }
    expect(
      visiblePages().some((candidate) => candidate.id === "cv-library"),
    ).toBe(true);
  } finally {
    window.history.replaceState(null, "", original);
  }
});

it("production uses the private session gate despite a local query parameter", async () => {
  vi.stubEnv("VITE_CAREERSYNC_MODE", "production");
  const original = window.location.href;
  reset = () => window.history.replaceState(null, "", original);
  window.history.replaceState(null, "", "?mode=local#inbox");
  const fetch = vi.fn(async () => new Response(null, { status: 401 }));
  vi.stubGlobal("fetch", fetch);
  render(<CareerSync />);
  await screen.findByRole("button", { name: /sign in with google/i });
  expect(fetch.mock.calls).toHaveLength(1);
  expect(fetch).toHaveBeenCalledWith("/api/v1/session", expect.anything());
});

let reset: () => void;
afterEach(() => {
  cleanup();
  reset?.();
  localStorage.clear();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
function start() {
  const hash = window.location.hash;
  window.history.replaceState(null, "", window.location.pathname);
  reset = () =>
    window.history.replaceState(null, "", window.location.pathname + hash);
  render(<CareerSync />);
  return userEvent.setup();
}

it("does not resubmit a committed create while the refresh retry is pending", async () => {
  let writes = 0;
  let retry = false;
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, request: RequestInit) => {
      if (request.method === "POST") {
        writes++;
        return Response.json({}, { status: 201 });
      }
      if (writes > 0 && !retry) throw new Error("read failed");
      if (retry) await gate;
      return Response.json(
        url.endsWith("/today")
          ? { date: "2026-12-12", time_zone: "UTC", overdue: [], today: [] }
          : { items: [], next_cursor: null },
      );
    }),
  );
  const original =
    window.location.pathname + window.location.search + window.location.hash;
  window.history.replaceState(
    null,
    "",
    `${window.location.pathname}?mode=local`,
  );
  reset = () => window.history.replaceState(null, "", original);
  render(<CareerSync />);
  const user = userEvent.setup();
  await screen.findByRole("heading", { name: "Today" });
  async function save() {
    await user.click(screen.getByRole("button", { name: "New application" }));
    const dialog = within(
      screen.getByRole("dialog", { name: "New application" }),
    );
    await user.type(
      dialog.getByLabelText("Company"),
      "Paper Lantern Fictional",
    );
    await user.type(dialog.getByLabelText("Role"), "Synthetic Tester");
    await user.click(
      dialog.getByRole("button", { name: "Create application" }),
    );
  }
  try {
    await save();
    const retryButton = await screen.findByRole("button", {
      name: "Try again",
    });
    retry = true;
    await user.click(retryButton);
    await save();
    expect(writes).toBe(1);
  } finally {
    release();
  }
});

it("archives and restores a record through the Applications row menu", async () => {
  const user = start();
  await user.click(screen.getByRole("link", { name: "Applications" }));
  await user.click(
    await screen.findByRole("button", { name: "Actions for Product Designer" }),
  );
  await user.click(
    screen.getByRole("menuitem", { name: "Archive application" }),
  );
  await waitFor(() =>
    expect(
      screen.queryByRole("button", { name: "Product Designer" }),
    ).toBeNull(),
  );
  await user.click(screen.getByRole("button", { name: /Archived 1/ }));
  await user.click(
    screen.getByRole("button", { name: "Actions for Product Designer" }),
  );
  await user.click(
    screen.getByRole("menuitem", { name: "Restore application" }),
  );
  await waitFor(() =>
    expect(
      screen.queryByRole("button", { name: "Product Designer" }),
    ).toBeNull(),
  );
  await user.click(screen.getByRole("button", { name: /Active 7/ }));
  expect(screen.getByRole("button", { name: "Product Designer" })).toBeTruthy();
});

it("opens a calendar result via the Search keyboard shortcut, then returns focus on Escape", async () => {
  const user = start();
  await screen.findByRole("heading", { name: "Today" });
  const trigger = screen.getByRole("button", { name: "Command search" });
  trigger.focus();
  await user.keyboard("{Control>}k{/Control}");
  expect(screen.getByRole("dialog", { name: "Command search" })).toBeTruthy();
  await user.keyboard("{Escape}");
  await waitFor(() => expect(document.activeElement).toBe(trigger));
  await user.click(trigger);
  const dialog = screen.getByRole("dialog", { name: "Command search" });
  await user.type(
    within(dialog).getByRole("combobox", { name: "Search pages and records" }),
    "calendar",
  );
  await user.keyboard("{ArrowDown}{Enter}");
  expect(await screen.findByRole("heading", { name: "Calendar" })).toBeTruthy();
  expect(screen.queryByRole("dialog", { name: "Command search" })).toBeNull();
});

it("moves an application between Pipeline stages without replacing its next action", async () => {
  const user = start();
  await user.click(screen.getByRole("link", { name: "Applications" }));
  await user.click(await screen.findByRole("link", { name: "Pipeline" }));
  const stage = await screen.findByRole("button", {
    name: "Move Product Designer to stage",
  });
  await user.click(stage);
  await user.click(screen.getByRole("menuitemradio", { name: "Offered" }));
  const offer = screen.getByRole("region", { name: "Offered" });
  expect(
    await within(offer).findByRole("button", { name: "Product Designer" }),
  ).toBeTruthy();
  expect(within(offer).getByText("Review portfolio walkthrough")).toBeTruthy();
});

it("creates an application and keeps a detail drawer keyboard-closeable", async () => {
  const user = start();
  await user.click(screen.getByRole("link", { name: "Applications" }));
  await user.click(screen.getByRole("button", { name: "New application" }));
  const dialog = screen.getByRole("dialog", { name: "New application" });
  await user.type(within(dialog).getByLabelText("Company"), "Contoh Reka");
  await user.type(within(dialog).getByLabelText("Role"), "Prototype Analyst");
  await user.click(
    within(dialog).getByRole("button", { name: "Create application" }),
  );
  const row = await screen.findByRole("button", { name: "Prototype Analyst" });
  await user.click(row);
  expect(
    screen.getByRole("dialog", { name: "Prototype Analyst" }),
  ).toBeTruthy();
  await user.keyboard("{Escape}");
  await waitFor(() => expect(document.activeElement).toBe(row));
});

it("links a Smart Inbox source to a record without sending mail", async () => {
  const user = start();
  await user.click(screen.getByRole("link", { name: "Smart Inbox" }));
  await screen.findByRole("heading", { name: "Message preview" });
  await user.click(screen.getByRole("button", { name: "Link to application" }));
  expect(await screen.findByText(/Linked to Data Analyst/)).toBeTruthy();
});

it("shows the same demo event on Today and Calendar and steps to the next week", async () => {
  const user = start();
  const agenda = await screen.findByRole("region", { name: "Local agenda" });
  const event = within(agenda).getByRole("button", {
    name: /Portfolio interview/,
  });
  await user.click(event);
  expect(
    screen.getByRole("dialog", { name: "Portfolio interview" }),
  ).toBeTruthy();
  await user.keyboard("{Escape}");
  await user.click(screen.getByRole("link", { name: "Calendar" }));
  expect(
    screen.getByRole("button", { name: /Portfolio interview/ }),
  ).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "Next week" }));
  expect(
    screen.getByRole("button", { name: /Case study review/ }),
  ).toBeTruthy();
});

it("labels both disconnected and disabled integration states explicitly", async () => {
  const user = start();
  await user.click(screen.getByRole("link", { name: "Integrations" }));
  expect(
    await screen.findByRole("heading", { name: "Integrations" }),
  ).toBeTruthy();
  expect(screen.getAllByText("Not connected").length).toBeGreaterThan(0);
  expect(screen.getAllByText("Disabled").length).toBeGreaterThan(0);
  expect(
    screen
      .getAllByRole("heading", { level: 3 })
      .map((heading) => heading.textContent),
  ).toEqual([
    "Gmail Email",
    "Google Calendar Calendar",
    "Telegram Bot",
    "AI assistance Optional",
  ]);
});

it("keeps the Today action editable independently of its stage", async () => {
  const user = start();
  await user.click(
    await screen.findByRole("button", {
      name: "Edit next action for Product Designer",
    }),
  );
  const input = screen.getByRole("textbox", {
    name: "Next action for Product Designer",
  });
  fireEvent.change(input, { target: { value: "Prepare prototype notes" } });
  await user.keyboard("{Enter}");
  expect(await screen.findByText("Prepare prototype notes")).toBeTruthy();
  expect(screen.getAllByText("Interviewing").length).toBeGreaterThan(0);
});

it("sorts scheduled applications ahead of applications with no due date", async () => {
  const user = start();
  await user.click(screen.getByRole("link", { name: "Applications" }));
  await user.selectOptions(
    await screen.findByRole("combobox", { name: "Sort applications" }),
    "due:false",
  );
  const rows = within(screen.getByRole("table", { name: "Applications table" }))
    .getAllByRole("row")
    .slice(1);
  expect(within(rows[0]).getByText("10 Dec")).toBeTruthy();
  expect(
    within(rows.at(-1)!).getByRole("button", {
      name: "Product Operations Associate",
    }),
  ).toBeTruthy();
});

it("filters by search and stage without changing the application total", async () => {
  const user = start();
  await user.click(screen.getByRole("link", { name: "Applications" }));
  await user.type(
    await screen.findByRole("searchbox", { name: "Search applications" }),
    "Sela Embun",
  );
  expect(screen.getByText("1 of 7 applications")).toBeTruthy();
  await user.selectOptions(
    screen.getByRole("combobox", { name: "Filter by stage" }),
    "Applied",
  );
  expect(screen.getByText("No matching applications.")).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "Clear filters" }));
  expect(screen.getByText("7 of 7 applications")).toBeTruthy();
});

it("persists column choices while discarding unknown stored settings", async () => {
  const user = start();
  localStorage.setItem(
    "careersync:columns-v1",
    JSON.stringify({ role: false, nextAction: "bad", salary: false }),
  );
  await user.click(screen.getByRole("link", { name: "Applications" }));
  expect(
    await screen.findByRole("columnheader", { name: "Next action" }),
  ).toBeTruthy();
  expect(
    screen.getByRole("columnheader", { name: "Application" }),
  ).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "Columns" }));
  await user.click(
    screen.getByRole("menuitemcheckbox", { name: "Salary (MYR)" }),
  );
  await user.keyboard("{Escape}");
  expect(screen.getByRole("columnheader", { name: "Salary" })).toBeTruthy();
  await user.click(screen.getByRole("link", { name: "Pipeline" }));
  await user.click(screen.getByRole("link", { name: "Table" }));
  expect(screen.getByRole("columnheader", { name: "Salary" })).toBeTruthy();
});
