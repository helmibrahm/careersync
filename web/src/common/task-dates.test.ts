import { expect, it } from "vitest";
import { dayKey } from "./format";
import { scheduledInstant, taskTime } from "./task-dates";

it("preserves the calendar date while converting a Kuala Lumpur interview to UTC", () => {
  const zone = "Asia/Kuala_Lumpur";
  const scheduled = scheduledInstant("2040-01-02", "00:01", zone);
  expect(scheduled).toBe("2040-01-01T16:01:00.000Z");
  expect(dayKey(scheduled, zone)).toBe("2040-01-02");
  expect(taskTime(scheduled, zone)).toBe("00:01");
  expect(dayKey("2040-01-02", "Pacific/Honolulu")).toBe("2040-01-02");
});

it("rejects a DST gap or repeated time unless preserving a known instant", () => {
  const zone = "America/New_York";
  expect(() => scheduledInstant("2026-03-08", "02:30", zone)).toThrow(
    /skipped or repeated/,
  );
  expect(() => scheduledInstant("2026-11-01", "01:30", zone)).toThrow(
    /skipped or repeated/,
  );
  expect(
    scheduledInstant("2026-11-01", "01:30", zone, "2026-11-01T06:30:15Z"),
  ).toBe("2026-11-01T06:30:15Z");
});
