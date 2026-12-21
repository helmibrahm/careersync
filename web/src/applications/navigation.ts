import {
  CalendarDays,
  Columns3,
  FileText,
  Files,
  Inbox,
  Plug,
  Sun,
} from "lucide-react";

export const pages = [
  {
    id: "today",
    name: "Today",
    Icon: Sun,
    search: "next actions home focus queue agenda",
  },
  {
    id: "applications",
    name: "Applications",
    Icon: Files,
    search: "records jobs archive list table",
  },
  {
    id: "cv-library",
    name: "CV Library",
    Icon: FileText,
    search: "cv resume version submissions career",
  },
  {
    id: "pipeline",
    name: "Pipeline",
    Icon: Columns3,
    search: "kanban stages board status",
  },
  {
    id: "inbox",
    name: "Smart Inbox",
    Icon: Inbox,
    search: "messages suggestions sources review",
  },
  {
    id: "calendar",
    name: "Calendar",
    Icon: CalendarDays,
    search: "week schedule meetings agenda",
  },
  {
    id: "integrations",
    name: "Integrations",
    Icon: Plug,
    search: "connections settings gmail outlook providers",
  },
] as const;
export type Page = (typeof pages)[number]["id"];
export function visiblePages() {
  return import.meta.env.VITE_CAREERSYNC_MODE === "production"
    ? pages.filter(
        ({ id }) => !["inbox", "calendar", "integrations"].includes(id),
      )
    : pages;
}
export function getPage(): Page {
  return (
    visiblePages().find((page) => `#${page.id}` === window.location.hash)?.id ??
    "today"
  );
}
