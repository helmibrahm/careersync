export const stages = [
  "Interested",
  "Applied",
  "Screening",
  "Interviewing",
  "Assessment",
  "Offered",
  "Accepted",
  "Rejected",
  "Withdrawn",
] as const;
export type Stage = (typeof stages)[number];
export type Activity = { text: string; at: string };
export const priorities = ["high", "normal", "low"] as const;
export type TaskDraft = {
  title: string;
  due: string;
  priority: (typeof priorities)[number];
};
export type Task = TaskDraft & { id: string; completed: boolean };
const compareText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
export function compareTasks(a: Task, b: Task) {
  return (
    priorities.indexOf(a.priority) - priorities.indexOf(b.priority) ||
    Number(!a.due) - Number(!b.due) ||
    compareText(a.due, b.due) ||
    compareText(a.id, b.id)
  );
}
export function nextTask({
  tasks,
}: {
  tasks: readonly Task[];
}): Task | undefined {
  return tasks.filter((task) => !task.completed).sort(compareTasks)[0];
}
export type Draft = {
  company: string;
  role: string;
  location: string;
  stage: Stage;
  salary: string;
};
export type Application = Draft & {
  id: string;
  updated: string;
  archived: boolean;
  held: boolean;
  tasks: Task[];
  notes: Activity[];
  activity: Activity[];
};
export type InboxStatus = "Pending" | "Linked" | "Dismissed" | "Reviewed";
export type InboxItem = {
  id: string;
  sender: string;
  company: string;
  subject: string;
  excerpt: string;
  received: string;
  suggestion: string;
  suggestedRecordId: string;
  status: InboxStatus;
  recordId?: string;
};
export type AgendaEvent = {
  id: string;
  recordId: string;
  title: string;
  company: string;
  starts: string;
  ends: string;
  body: string;
  status?: "Proposed" | "Confirmed";
};
export type Workspace = {
  records: Application[];
  inbox: InboxItem[];
  events: AgendaEvent[];
};
export type Change =
  | { type: "save"; id?: string; draft: Draft; initialTask?: TaskDraft }
  | { type: "stage"; id: string; stage: Stage }
  | { type: "hold"; id: string; held: boolean }
  | { type: "task-save"; id: string; taskId?: string; draft: TaskDraft }
  | { type: "task-status"; id: string; taskId: string; completed: boolean }
  | { type: "archive" | "restore"; id: string }
  | { type: "note"; id: string; text: string }
  | {
      type: "inbox";
      id: string;
      status: Exclude<InboxStatus, "Pending">;
      recordId?: string;
    };
export const demoDate = "2026-12-10";
export const demoClock = `${demoDate}T09:00:00+08:00`;
export const zone = "Asia/Kuala_Lumpur";
export const emptyDraft: Draft = {
  company: "",
  role: "",
  location: "",
  stage: "Interested",
  salary: "",
};
