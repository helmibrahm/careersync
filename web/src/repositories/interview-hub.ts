import { dayKey } from "../common/format";
import type { Application, Task } from "./model";

export type Description = {
  body: string;
  captured_on: string;
  url: string;
  responsibilities: string;
  requirements: string;
  preferred: string;
  salary_details: string;
  employment_type: string;
  arrangement: string;
};
export const emptyDescription = (day: string): Description => ({
  body: "",
  captured_on: day,
  url: "",
  responsibilities: "",
  requirements: "",
  preferred: "",
  salary_details: "",
  employment_type: "",
  arrangement: "",
});
export type Preparation = {
  checklist: { title: string; done: boolean }[];
  notes: string;
  technical_qa: string;
  interviewer_questions: string;
  company_research: string;
};
export const emptyPreparation = (): Preparation => ({
  checklist: [],
  notes: "",
  technical_qa: "",
  interviewer_questions: "",
  company_research: "",
});
export const roundStatuses = [
  "planned",
  "scheduled",
  "completed",
  "rescheduled",
  "cancelled",
] as const;
export const interviewTypes = {
  hr: "HR screening",
  technical: "Technical",
  panel: "Panel",
  case: "Case interview",
  other: "Other",
} as const;
export type RoundDraft = {
  title: string;
  status: (typeof roundStatuses)[number];
  due_at: string | null;
  timezone: string;
  interview_type: keyof typeof interviewTypes;
  location: string;
  interviewer_notes: string;
  feedback: string;
  follow_up: string;
};
export type Round = RoundDraft & { id: string; version: number };
export type Hub = {
  version: number;
  description: Description | null;
  preparation: Preparation;
  rounds: Round[];
};
export type HubChange =
  | {
      type: "hub-description";
      id: string;
      version: number;
      description: Description | null;
    }
  | {
      type: "hub-preparation";
      id: string;
      version: number;
      preparation: Preparation;
    }
  | {
      type: "hub-round";
      id: string;
      roundId?: string;
      version?: number;
      round: RoundDraft;
    };
export const emptyHub = (): Hub => ({
  version: 1,
  description: null,
  preparation: emptyPreparation(),
  rounds: [],
});

export function demoHub(record: Application): Hub {
  const base = record.demoHub ?? emptyHub();
  return {
    ...base,
    rounds: base.rounds.map((round) => {
      const task = record.tasks.find((t) => t.id === round.id);
      return task
        ? {
            ...round,
            title: task.title,
            due_at: task.dueAt ?? null,
            status: task.roundStatus ?? round.status,
            version: task.version ?? round.version,
          }
        : round;
    }),
  };
}

export function applyDemoHub(
  record: Application,
  change: HubChange,
  id: string,
): { hub: Hub; tasks: Task[]; event: string } {
  const hub = demoHub(record);
  let tasks = record.tasks;
  let event: string;
  if (change.type === "hub-round") {
    const previous = hub.rounds.find((r) => r.id === change.roundId);
    if (change.roundId && (!previous || previous.version !== change.version))
      throw new Error("Reopen this round to review newer changes.");
    const next: Round = {
      ...change.round,
      id: previous?.id ?? id,
      version: previous ? previous.version + 1 : 1,
    };
    if (
      previous?.due_at &&
      next.status === "scheduled" &&
      previous.due_at !== next.due_at
    )
      next.status = "rescheduled";
    if (
      hub.rounds.some(
        (r) =>
          r.id !== next.id &&
          r.status !== "cancelled" &&
          next.status !== "cancelled" &&
          r.title.toLowerCase() === next.title.toLowerCase(),
      )
    )
      throw new Error("An interview with that name already exists.");
    if (
      previous &&
      JSON.stringify({ ...next, version: previous.version }) ===
        JSON.stringify(previous)
    )
      return { hub, tasks, event: "" };
    if (!previous && hub.rounds.length >= 50)
      throw new Error("This application already has 50 rounds.");
    hub.rounds = previous
      ? hub.rounds.map((r) => (r.id === next.id ? next : r))
      : [...hub.rounds, next];
    tasks = tasks.filter((t) => t.id !== next.id);
    if (next.due_at && next.status !== "cancelled")
      tasks = [
        ...tasks,
        {
          id: next.id,
          version: next.version,
          title: next.title,
          category: "interview",
          roundStatus: next.status,
          priority: "normal",
          dueAt: next.due_at,
          due: dayKey(next.due_at),
          completed: next.status === "completed",
        },
      ];
    event = previous
      ? `Interview ${next.status === "rescheduled" ? "rescheduled" : next.status === "completed" ? "completed" : "updated"}`
      : `Interview ${next.status === "scheduled" ? "scheduled" : "round added"}`;
  } else {
    if (change.version !== hub.version)
      throw new Error("Reopen this editor to review newer changes.");
    if (change.type === "hub-description") {
      if (
        JSON.stringify(hub.description) === JSON.stringify(change.description)
      )
        return { hub, tasks, event: "" };
      event = change.description
        ? hub.description
          ? "Job description updated"
          : "Job description saved"
        : "Job description deleted";
      hub.description = change.description;
    } else {
      if (
        JSON.stringify(hub.preparation) === JSON.stringify(change.preparation)
      )
        return { hub, tasks, event: "" };
      event =
        JSON.stringify(hub.preparation.checklist) !==
        JSON.stringify(change.preparation.checklist)
          ? "Preparation checklist updated"
          : "Preparation notes updated";
      hub.preparation = change.preparation;
    }
  }
  hub.version++;
  return { hub, tasks, event };
}
