import { zone } from "../repositories/model";
const dayFormat = new Intl.DateTimeFormat("en-MY", {
  timeZone: zone,
  day: "numeric",
  month: "short",
});
const longFormat = new Intl.DateTimeFormat("en-MY", {
  timeZone: zone,
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
});
const timeFormat = new Intl.DateTimeFormat("en-MY", {
  timeZone: zone,
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
const keyFormat = new Intl.DateTimeFormat("en-CA", {
  timeZone: zone,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
const money = new Intl.NumberFormat("en-MY", {
  style: "currency",
  currency: "MYR",
  maximumFractionDigits: 0,
});
const local = (value: string) =>
  new Date(value.length === 10 ? `${value}T12:00:00+08:00` : value);
export const shortDate = (value: string) => dayFormat.format(local(value));
export const fullDate = (value: string) => longFormat.format(local(value));
export const time = (value: string) => timeFormat.format(local(value));
export function dayKey(value: string, timeZone = zone) {
  if (value.length === 10) return value;
  const parts = (
    timeZone === zone
      ? keyFormat
      : new Intl.DateTimeFormat("en-CA", {
          timeZone,
          year: "numeric",
          month: "2-digit",
          day: "2-digit",
        })
  ).formatToParts(local(value));
  return ["year", "month", "day"]
    .map((kind) => parts.find((part) => part.type === kind)?.value)
    .join("-");
}
export function plusDays(value: string, offset: number) {
  const day = new Date(`${value}T12:00:00Z`);
  day.setUTCDate(day.getUTCDate() + offset);
  return day.toISOString().slice(0, 10);
}
export const salaryLabel = (value: string) =>
  value ? `${money.format(Number(value))} / mo` : "—";
