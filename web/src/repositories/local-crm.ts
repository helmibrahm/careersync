import { dayKey } from "../common/format";
import { taskTime } from "../common/task-dates";
import { stages, taskGroups } from "./model";
import type {
  Application,
  Change,
  Stage,
  Task,
  TaskDraft,
  Workspace,
} from "./model";

type WireTask = {
  round_status?: Task["roundStatus"] | null;
  category?: Task["category"];
  id: string;
  application_id: string;
  version: number;
  title: string;
  priority: Task["priority"];
  due_date: string | null;
  due_at: string | null;
  completed_at: string | null;
};
type WireRecord = {
  id: string;
  version: number;
  company: { name: string };
  role_title: string;
  stage: Lowercase<Stage>;
  location: string;
  salary: number | null;
  on_hold: boolean;
  archived: boolean;
  updated_at: string;
  tasks: WireTask[];
  next_action: WireTask | null;
};
type WireEvent = {
  interview_schedule?: {
    round_id: string;
    before: string | null;
    after: string | null;
  } | null;
  occurred_at: string;
  type: string;
  stage_after: Lowercase<Stage> | null;
};
type Page<T> = { items: T[]; next_cursor: string | null };
type Worklist = {
  date: string;
  time_zone: string;
} & Partial<Record<(typeof taskGroups)[number], WireTask[]>>;

class RequestError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

async function request<T>(
  path: string,
  signal: AbortSignal,
  method = "GET",
  payload?: object,
  version?: number,
  security?: { csrf: string; onExpired: () => void },
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api/v1${path}`, {
      method,
      signal,
      cache: "no-store",
      credentials: security ? "same-origin" : "omit",
      redirect: "error",
      headers: {
        Accept: "application/json",
        ...(security && method !== "GET"
          ? { "X-CSRF-Token": security.csrf }
          : {}),
        ...(payload ? { "Content-Type": "application/json" } : {}),
        ...(version !== undefined ? { "If-Match": `"${version}"` } : {}),
      },
      body: payload && JSON.stringify(payload),
    });
  } catch {
    throw new RequestError(
      0,
      "Cannot reach the local CRM API. Check that it is running and try again.",
    );
  }
  if (!response.ok) {
    if (security && response.status === 401) security.onExpired();
    const message =
      response.status === 412
        ? "This record changed. Close and reopen the editor to review the latest version."
        : response.status === 422
          ? "Some values are invalid. Check the form and try again."
          : response.status === 409
            ? "Restore archived applications before editing, or check for a duplicate interview round."
            : response.status === 404
              ? "This record could not be found."
              : "The local CRM API could not process this request.";
    throw new RequestError(response.status, message);
  }
  if (response.status === 204) return undefined as T;
  if (!response.headers.get("content-type")?.includes("application/json")) {
    throw new RequestError(
      0,
      "The local CRM API did not return JSON. Check the backend setup.",
    );
  }
  return (await response.json()) as T;
}

export { request as localCRMTransport };

function stageLabel(stage: Lowercase<Stage>) {
  const label = stages.find((item) => item.toLowerCase() === stage);
  if (!label) throw new Error("The local CRM API returned an unknown stage.");
  return label;
}

function taskView(task: WireTask, zone: string): Task {
  return {
    id: task.id,
    version: task.version,
    title: task.title,
    priority: task.priority,
    category: task.category ?? "general",
    completed: task.completed_at !== null,
    completedAt: task.completed_at ?? undefined,
    roundStatus: task.round_status ?? undefined,
    due:
      task.due_date ??
      (task.due_at
        ? new Intl.DateTimeFormat("sv-SE", { timeZone: zone }).format(
            new Date(task.due_at),
          )
        : ""),
    dueAt: task.due_at ?? undefined,
  };
}

const eventLabels: Record<string, string> = {
  application_created: "Application added",
  cv_version_associated: "CV version associated",
  cv_submission_recorded: "CV submission recorded",
  cv_submission_updated: "Updated CV submission recorded",
  cv_association_corrected: "CV association corrected",
  application_updated: "Application edited",
  application_held: "Application put on hold",
  application_resumed: "Application resumed",
  application_archived: "Application archived",
  application_restored: "Application restored",
  task_created: "Task added",
  task_updated: "Task updated",
  task_completed: "Task completed",
  task_reopened: "Task reopened",
  follow_up_task_created: "Follow-up task created",
  job_description_saved: "Job description saved",
  job_description_updated: "Job description updated",
  job_description_deleted: "Job description deleted",
  prep_checklist_updated: "Preparation checklist updated",
  prep_notes_updated: "Preparation notes updated",
  interview_planned: "Interview round planned",
  interview_scheduled: "Interview round scheduled",
  interview_rescheduled: "Interview rescheduled",
  interview_completed: "Interview completed",
  interview_cancelled: "Interview cancelled",
  interview_updated: "Interview round updated",
};

type Transport = <T>(
  path: string,
  signal: AbortSignal,
  method?: string,
  payload?: object,
  version?: number,
) => Promise<T>;

export function privateCRMTransport(
  csrf: string,
  onExpired: () => void,
): Transport {
  return (path, signal, method, payload, version) =>
    request(path, signal, method, payload, version, { csrf, onExpired });
}

export async function loadLocalCRM(
  signal: AbortSignal,
  send: Transport = request,
): Promise<Workspace> {
  const [first, worklist] = await Promise.all([
    send<Page<WireRecord>>("/applications?limit=100", signal),
    send<Worklist>("/today", signal),
  ]);
  const rows = [...first.items];
  for (let cursor = first.next_cursor; cursor;) {
    const next = await send<Page<WireRecord>>(
      `/applications?limit=100&cursor=${encodeURIComponent(cursor)}`,
      signal,
    );
    rows.push(...next.items);
    cursor = next.next_cursor;
  }
  const scheduleLabel = (item: WireEvent) => {
    const schedule = item.interview_schedule;
    if (
      !schedule?.after ||
      !["interview_scheduled", "interview_rescheduled"].includes(item.type)
    )
      return undefined;
    const format = (value: string) =>
      `${dayKey(value, worklist.time_zone)} ${taskTime(value, worklist.time_zone)}`;
    return `${schedule.before && schedule.before !== schedule.after ? `${format(schedule.before)} → ` : ""}${format(schedule.after)} · ${worklist.time_zone}`;
  };
  const records: Application[] = [];
  for (let offset = 0; offset < rows.length; offset += 6) {
    const batch = await Promise.all(
      rows.slice(offset, offset + 6).map(async (row) => {
        const history = await send<Page<WireEvent>>(
          `/applications/${row.id}/history`,
          signal,
        );
        return {
          id: row.id,
          version: row.version,
          company: row.company.name,
          role: row.role_title,
          stage: stageLabel(row.stage),
          location: row.location,
          salary: row.salary?.toString() ?? "",
          held: row.on_hold,
          archived: row.archived,
          updated: row.updated_at,
          notes: [],
          tasks: row.tasks.map((task) => taskView(task, worklist.time_zone)),
          nextActionId: row.next_action?.id ?? null,
          activity: history.items.map((item) => ({
            at: item.occurred_at,
            detail: scheduleLabel(item),
            text:
              item.type === "stage_changed" && item.stage_after
                ? `Stage changed to ${stageLabel(item.stage_after)}`
                : (eventLabels[item.type] ?? "Application activity"),
          })),
        };
      }),
    );
    records.push(...batch);
  }
  const group = (key: (typeof taskGroups)[number]) =>
    (worklist[key] ?? []).map((task) => ({
      recordId: task.application_id,
      task: taskView(task, worklist.time_zone),
    }));
  return {
    records,
    inbox: [],
    events: [],
    localToday: {
      date: worklist.date,
      zone: worklist.time_zone,
      groups: {
        overdue: group("overdue"),
        today: group("today"),
        tomorrow: group("tomorrow"),
        upcoming: group("upcoming"),
        undated: group("undated"),
      },
    },
  };
}

function taskPayload(draft: TaskDraft) {
  return {
    title: draft.title,
    ...(draft.category === undefined ? {} : { category: draft.category }),
    priority: draft.priority,
    due_date: draft.dueAt ? null : draft.due || null,
    due_at: draft.dueAt ?? null,
  };
}

export async function writeLocalCRM(
  change: Change,
  record: Application | undefined,
  signal: AbortSignal,
  send: Transport = request,
) {
  const path = change.id ? `/applications/${change.id}` : "/applications";
  if (change.type === "save" && !change.id) {
    const { draft, initialTask, initialCV } = change;
    await send(path, signal, "POST", {
      company_name: draft.company,
      role_title: draft.role,
      location: draft.location,
      salary: draft.salary ? Number(draft.salary) : null,
      stage: draft.stage.toLowerCase(),
      initial_task: initialTask && taskPayload(initialTask),
      initial_cv: initialCV,
    });
    return;
  }
  if (!record) throw new Error("Open an application before changing it.");
  if (change.type === "cv-submit") {
    await send(
      `${path}/cv-submissions`,
      signal,
      "POST",
      change.draft,
      change.version,
    );
    return;
  }
  if (change.type === "hub-description") {
    await send(
      `${path}/hub/description`,
      signal,
      change.description ? "PUT" : "DELETE",
      change.description ?? {},
      change.version,
    );
    return;
  }
  if (change.type === "hub-preparation") {
    await send(
      `${path}/hub/preparation`,
      signal,
      "PUT",
      change.preparation,
      change.version,
    );
    return;
  }
  if (change.type === "hub-round") {
    await send(
      `${path}/hub/rounds${change.roundId ? `/${change.roundId}` : ""}`,
      signal,
      change.roundId ? "PUT" : "POST",
      change.round,
      change.version,
    );
    return;
  }
  if (change.type === "task-save" || change.type === "task-status") {
    const payload =
      change.type === "task-save"
        ? taskPayload(change.draft)
        : { completed: change.completed };
    if (change.taskId && change.version === undefined)
      throw new Error("Reopen this task to load its revision.");
    await send(
      change.taskId ? `${path}/tasks/${change.taskId}` : `${path}/tasks`,
      signal,
      change.taskId ? "PATCH" : "POST",
      payload,
      change.version,
    );
    return;
  }
  let payload: object;
  let version = record.version;
  switch (change.type) {
    case "save": {
      const { draft } = change;
      payload = {
        company_name: draft.company,
        role_title: draft.role,
        location: draft.location,
        salary: draft.salary ? Number(draft.salary) : null,
        stage: draft.stage.toLowerCase(),
      };
      version = change.version;
      break;
    }
    case "stage":
      payload = { stage: change.stage.toLowerCase() };
      break;
    case "hold":
      payload = { on_hold: change.held };
      break;
    case "archive":
    case "restore":
      payload = { archived: change.type === "archive" };
      break;
    default:
      throw new Error("This action is only available in the synthetic demo.");
  }
  await send(path, signal, "PATCH", payload, version);
}

export function stale(error: unknown) {
  return error instanceof RequestError && error.status === 412;
}
