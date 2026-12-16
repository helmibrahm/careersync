import { dayKey, shortDate } from "./format";

export function taskTime(instant: string, zone: string) {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: zone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(instant));
}

export function scheduledInstant(
  day: string,
  time: string,
  zone: string,
  existing?: string,
) {
  if (
    existing &&
    dayKey(existing, zone) === day &&
    taskTime(existing, zone) === time
  )
    return existing;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !/^\d{2}:\d{2}$/.test(time))
    throw new Error("Enter a date and time.");
  const target = Date.parse(`${day}T${time}:00Z`);
  if (!Number.isFinite(target)) throw new Error("Enter a valid date and time.");
  // Sample both sides of an offset transition and only accept exact round trips.
  const matches = new Set<string>();
  for (const hours of [-36, 0, 36]) {
    const sample = new Date(target + hours * 3_600_000).toISOString();
    const offset =
      Date.parse(`${dayKey(sample, zone)}T${taskTime(sample, zone)}:00Z`) -
      Date.parse(sample);
    const instant = new Date(target - offset).toISOString();
    if (dayKey(instant, zone) === day && taskTime(instant, zone) === time)
      matches.add(instant);
  }
  if (matches.size !== 1)
    throw new Error(
      "This time is skipped or repeated in your timezone. Choose another time.",
    );
  return [...matches][0];
}

export function taskDeadline(
  due: string,
  dueAt: string | undefined,
  zone: string,
  currentDay?: string,
) {
  if (!due) return "No due date";
  const day = `${shortDate(due)}${currentDay && due.slice(0, 4) !== currentDay.slice(0, 4) ? ` ${due.slice(0, 4)}` : ""}`;
  return dueAt ? `${day} · ${taskTime(dueAt, zone)}` : day;
}
