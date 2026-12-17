import type { Hub, HubChange, RoundDraft } from "./interview-hub";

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
export type Activity = { text: string; at: string; detail?: string };
export const priorities = ["high", "normal", "low"] as const;
export const taskCategories = {
  general: "General action",
  recruiter_follow_up: "Recruiter follow-up",
  interview_preparation: "Interview preparation",
  interview: "Upcoming interview",
  assessment: "Technical assessment",
  document_submission: "Document submission",
  application_deadline: "Application deadline",
} as const;
export type TaskCategory = keyof typeof taskCategories;
export const taskGroups = [
  "overdue",
  "today",
  "tomorrow",
  "upcoming",
  "undated",
] as const;
export type TaskGroup = (typeof taskGroups)[number];
export type TaskDraft = {
  category?: TaskCategory;
  title: string;
  due: string;
  dueAt?: string;
  priority: (typeof priorities)[number];
};
export type Task = TaskDraft & {
  id: string;
  completed: boolean;
  completedAt?: string;
  roundStatus?: RoundDraft["status"];
  version?: number;
};
const compareText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
export function compareTasks(a: Task, b: Task) {
  return (
    priorities.indexOf(a.priority) - priorities.indexOf(b.priority) ||
    Number(!a.due) - Number(!b.due) ||
    compareText(a.due, b.due) ||
    compareText(a.dueAt ?? "\uffff", b.dueAt ?? "\uffff") ||
    compareText(a.id, b.id)
  );
}
export function nextTask({
  tasks,
  nextActionId,
}: {
  tasks: readonly Task[];
  nextActionId?: string | null;
}): Task | undefined {
  if (nextActionId !== undefined)
    return tasks.find((task) => task.id === nextActionId);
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
  version?: number;
  demoHub?: Hub;
  nextActionId?: string | null;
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
  localToday?: {
    date: string;
    zone: string;
    groups: Record<TaskGroup, { recordId: string; task: Task }[]>;
  };
  inbox: InboxItem[];
  events: AgendaEvent[];
};
import type { SubmissionDraft } from "./cv";

export type Change =
  | HubChange
  | {
      type: "save";
      id?: string;
      version?: number;
      draft: Draft;
      initialTask?: TaskDraft;
      initialCV?: SubmissionDraft;
    }
  | { type: "cv-submit"; id: string; version: number; draft: SubmissionDraft }
  | { type: "stage"; id: string; stage: Stage }
  | { type: "hold"; id: string; held: boolean }
  | {
      type: "task-save";
      id: string;
      taskId?: string;
      version?: number;
      draft: TaskDraft;
    }
  | {
      type: "task-status";
      id: string;
      taskId: string;
      version?: number;
      completed: boolean;
    }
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
