import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { fixtures } from "../../repositories/fixtures";
import { GmailInbox } from "./GmailInbox";

const perform = vi.hoisted(() => vi.fn());
vi.mock("./use-gmail-review", () => ({
  useGmailReview: () => ({
    state: {
      query: { data: {} },
      items: [],
      selected: {
        id: "invite",
        status: "pending",
        details: { event: "interview_invitation" },
      },
    },
    events: { perform },
  }),
}));

afterEach(() => {
  cleanup();
  perform.mockReset();
});

it("does not silently apply a newer cached application revision", async () => {
  const record = { ...fixtures.records[0], archived: false, version: 3 };
  const open = vi.fn();
  const user = userEvent.setup();
  const { rerender } = render(
    <GmailInbox fixtures records={[record]} workspaceReady open={open} />,
  );
  const select = screen.getByRole<HTMLSelectElement>("combobox", {
    name: "Related application",
  });
  const addTask = () =>
    screen.getByRole<HTMLButtonElement>("button", {
      name: "Add interview task",
    });
  await user.selectOptions(select, record.id);
  expect(addTask().disabled).toBe(false);
  rerender(
    <GmailInbox
      fixtures
      records={[record]}
      workspaceReady={false}
      open={open}
    />,
  );
  expect(addTask().disabled).toBe(true);
  rerender(
    <GmailInbox
      fixtures
      records={[{ ...record, version: 4 }]}
      workspaceReady
      open={open}
    />,
  );
  expect(select.value).toBe("");
  expect(
    screen.queryByRole("button", { name: "Add interview task" }),
  ).toBeNull();
  expect(perform).not.toHaveBeenCalled();
  await user.selectOptions(select, record.id);
  await user.click(screen.getByRole("button", { name: "Add interview task" }));
  expect(perform).toHaveBeenCalledWith(
    expect.objectContaining({ version: 4, target: record.id }),
  );
});
