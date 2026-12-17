import { configureStore } from "@reduxjs/toolkit";
import { createApi, fakeBaseQuery } from "@reduxjs/toolkit/query/react";
import {
  loadLocalCRM,
  localCRMTransport,
  privateCRMTransport,
  stale,
  writeLocalCRM,
} from "./local-crm";
import { applyDemoHub, demoHub } from "./interview-hub";
import type { Hub } from "./interview-hub";
import { cvPages, cvPath, DemoCV, submissionPath } from "./cv";
import type {
  CVApplication,
  CVFilter,
  CVHistory,
  CVVersion,
  CVWrite,
} from "./cv";
import { fixtures } from "./fixtures";
import type { GmailCommand, GmailResult, GmailReviewPage } from "./gmail";
import { demoClock, priorities, stages } from "./model";
import type {
  Application,
  Change,
  Draft,
  Task,
  TaskDraft,
  Workspace,
} from "./model";

type Failure = { message: string; stale?: true };
type Adapter =
  | { snapshot: Workspace; sequence: number; cv: DemoCV }
  | { local: true; transport?: ReturnType<typeof privateCRMTransport> };
const failure = (error: unknown) => ({
  error: {
    message:
      error instanceof Error ? error.message : "The workspace request failed.",
  },
});
const fail = (message: string) => {
  throw new Error(message);
};

function validateDraft(draft: Draft): Draft {
  const trimmed = {
    ...draft,
    company: draft.company.trim(),
    role: draft.role.trim(),
    location: draft.location.trim(),

    salary: draft.salary.trim(),
  };
  if (!trimmed.company || !trimmed.role)
    fail("Enter both a company and a role.");
  if (!stages.includes(trimmed.stage)) fail("Choose a valid stage.");
  if (
    trimmed.salary &&
    (!/^\d{1,8}$/.test(trimmed.salary) || Number(trimmed.salary) < 1)
  )
    fail("Enter a positive whole monthly salary in MYR.");
  return trimmed;
}

function validateTask({
  title,
  due,
  dueAt,
  priority,
  category,
}: TaskDraft): TaskDraft {
  if (!title.trim() || title.trim().length > 120)
    fail("Enter a task name up to 120 characters.");
  if (!priorities.includes(priority)) fail("Choose a valid priority.");
  if (
    due &&
    (!/^\d{4}-\d{2}-\d{2}$/.test(due) ||
      Number.isNaN(Date.parse(due)) ||
      new Date(due).toISOString().slice(0, 10) !== due)
  )
    fail("Enter a valid due date.");
  if (category === "interview" && !dueAt)
    fail("An interview needs a date and time.");
  return { title: title.trim(), due, dueAt, priority, category };
}

function modify(
  adapter: Exclude<Adapter, { local: true }>,
  change: Change,
): Workspace {
  const current = adapter.snapshot;
  const at = new Date(
    Date.parse(demoClock) + (adapter.sequence + 1) * 60_000,
  ).toISOString();
  const entry = (text: string) => ({ text, at });
  const update = (
    record: Application,
    patch: Partial<Application>,
    text: string,
  ) => ({
    ...record,
    ...patch,
    updated: at,
    activity: [entry(text), ...record.activity],
  });
  if (change.type === "inbox") {
    const item = current.inbox.find((row) => row.id === change.id);
    if (!item || item.status !== "Pending")
      return fail("This source has already been triaged.");
    const linked =
      change.status === "Linked"
        ? current.records.find(
            (row) => row.id === change.recordId && !row.archived,
          )
        : undefined;
    if (change.status === "Linked" && !linked)
      return fail("Choose an active application.");
    return {
      ...current,
      inbox: current.inbox.map((row) =>
        row.id === change.id
          ? { ...row, status: change.status, recordId: linked?.id }
          : row,
      ),
      records: linked
        ? current.records.map((row) =>
            row.id === linked.id
              ? update(row, {}, `Inbox source linked: ${item.subject}`)
              : row,
          )
        : current.records,
    };
  }
  if (change.type === "save" && !change.id) {
    const tasks: Task[] = change.initialTask
      ? [
          {
            ...validateTask(change.initialTask),
            id: `task-${adapter.sequence + 1}`,
            completed: false,
          },
        ]
      : [];
    const record: Application = {
      ...validateDraft(change.draft),
      id: `local-${adapter.sequence + 1}`,
      updated: at,
      archived: false,
      held: false,
      tasks,
      notes: [],
      activity: [entry("Application added")],
    };
    if (change.initialCV) {
      const text = adapter.cv.record(record.id, change.initialCV, at, true);
      if (text) record.activity.unshift(entry(text));
    }
    return { ...current, records: [record, ...current.records] };
  }
  const record = current.records.find((row) => row.id === change.id);
  if (!record) return fail("Application not found.");
  if (record.archived && change.type !== "restore")
    return fail("Restore this application before changing it.");
  let updated = record;
  switch (change.type) {
    case "cv-submit": {
      if ((record.version ?? 1) !== change.version)
        fail("The application changed. Review the latest record.");
      const text = adapter.cv.record(record.id, change.draft, at);
      if (text)
        updated = update(record, { version: (record.version ?? 1) + 1 }, text);
      break;
    }
    case "save": {
      const draft = validateDraft(change.draft);
      updated = update(
        record,
        draft,
        draft.stage !== record.stage
          ? `Application edited · stage changed to ${draft.stage}`
          : "Application edited",
      );
      break;
    }
    case "stage":
      if (!stages.includes(change.stage)) return fail("Choose a valid stage.");
      if (change.stage !== record.stage)
        updated = update(
          record,
          { stage: change.stage },
          `Stage changed to ${change.stage}`,
        );
      break;
    case "hold":
      if (record.held !== change.held)
        updated = update(
          record,
          { held: change.held },
          change.held ? "Application put on hold" : "Application resumed",
        );
      break;
    case "hub-description":
    case "hub-preparation":
    case "hub-round": {
      const patch = applyDemoHub(
        record,
        change,
        `round-${adapter.sequence + 1}`,
      );
      if (patch.event)
        updated = update(
          record,
          { demoHub: patch.hub, tasks: patch.tasks },
          patch.event,
        );
      break;
    }
    case "task-save": {
      const draft = validateTask(change.draft);
      const previous = record.tasks.find((task) => task.id === change.taskId);
      if (change.taskId && !previous) return fail("Task not found.");
      if (previous?.roundStatus) {
        if (
          (draft.category ?? previous.category) !== "interview" ||
          !draft.dueAt ||
          draft.priority !== "normal" ||
          previous.version !== change.version
        )
          return fail(
            "Reopen this interview in the Interview Hub before editing it.",
          );
        if (
          record.tasks.some(
            (t) =>
              t.id !== previous.id &&
              t.category === "interview" &&
              t.title.toLowerCase() === draft.title.toLowerCase() &&
              (t.roundStatus || t.dueAt === draft.dueAt),
          )
        )
          return fail("An interview with that name already exists.");
      }
      const tasks = previous
        ? record.tasks.map((task) =>
            task === previous
              ? {
                  ...task,
                  ...draft,
                  ...(task.roundStatus
                    ? {
                        category: "interview" as const,
                        version: (task.version ?? 0) + 1,
                        roundStatus:
                          !task.completed && task.dueAt !== draft.dueAt
                            ? "rescheduled"
                            : task.roundStatus,
                      }
                    : {}),
                }
              : task,
          )
        : [
            ...record.tasks,
            { ...draft, id: `task-${adapter.sequence + 1}`, completed: false },
          ];
      updated = update(
        record,
        { tasks },
        `${previous ? "Task updated" : "Task added"}: ${draft.title}`,
      );
      break;
    }
    case "task-status": {
      const previous = record.tasks.find((task) => task.id === change.taskId);
      if (!previous) return fail("Task not found.");
      if (previous.roundStatus && previous.version !== change.version)
        return fail("Reopen this interview to review newer changes.");
      if (previous.completed !== change.completed) {
        const tasks = record.tasks.map<Task>((task) =>
          task === previous
            ? {
                ...task,
                completed: change.completed,
                completedAt: change.completed ? at : undefined,
                ...(task.roundStatus
                  ? {
                      version: (task.version ?? 0) + 1,
                      roundStatus: change.completed ? "completed" : "scheduled",
                    }
                  : {}),
              }
            : task,
        );
        updated = update(
          record,
          { tasks },
          `${change.completed ? "Task completed" : "Task reopened"}: ${previous.title}`,
        );
      }
      break;
    }
    case "archive":
      updated = update(record, { archived: true }, "Application archived");
      break;
    case "restore":
      if (record.archived)
        updated = update(record, { archived: false }, "Application restored");
      break;
    case "note":
      if (!change.text.trim()) return fail("Enter a note first.");
      updated = update(
        record,
        { notes: [entry(change.text.trim()), ...record.notes] },
        "Note added",
      );
      break;
  }
  return {
    ...current,
    records: current.records.map((row) =>
      row.id === record.id ? updated : row,
    ),
  };
}

export const workspaceApi = createApi({
  reducerPath: "careerWorkspace",
  baseQuery: fakeBaseQuery<Failure>(),
  tagTypes: [
    "GmailReview",
    "Workspace",
    "InterviewHub",
    "CVVersions",
    "CVHistory",
  ],
  endpoints: (builder) => ({
    cvVersions: builder.query<CVVersion[], CVFilter>({
      providesTags: ["CVVersions"],
      keepUnusedDataFor: 0,
      queryFn: async (filter, { extra, signal }) => {
        const adapter = extra as Adapter;
        try {
          return {
            data:
              "local" in adapter
                ? await cvPages<CVVersion>(
                    adapter.transport ?? localCRMTransport,
                    "/cv-versions",
                    filter,
                    signal,
                  )
                : adapter.cv.list(filter, adapter.snapshot.records),
          };
        } catch (error) {
          return failure(error);
        }
      },
    }),
    cvApplications: builder.query<CVApplication[], string>({
      providesTags: ["CVVersions"],
      keepUnusedDataFor: 0,
      queryFn: async (id, { extra, signal }) => {
        const adapter = extra as Adapter;
        try {
          return {
            data:
              "local" in adapter
                ? await cvPages<CVApplication>(
                    adapter.transport ?? localCRMTransport,
                    `${cvPath(id)}/applications`,
                    {},
                    signal,
                  )
                : adapter.cv.associated(id, adapter.snapshot.records),
          };
        } catch (error) {
          return failure(error);
        }
      },
    }),
    cvHistory: builder.query<CVHistory, string>({
      providesTags: (_, __, id) => [{ type: "CVHistory", id }],
      keepUnusedDataFor: 0,
      queryFn: async (id, { extra, signal }) => {
        const adapter = extra as Adapter;
        try {
          if ("local" in adapter)
            return {
              data: await (adapter.transport ?? localCRMTransport)<CVHistory>(
                submissionPath(id),
                signal,
              ),
            };
          const record = adapter.snapshot.records.find((row) => row.id === id);
          if (!record) throw new Error("Application not found.");
          return { data: adapter.cv.history(id, record.version ?? 1) };
        } catch (error) {
          return failure(error);
        }
      },
    }),
    cvWrite: builder.mutation<null, CVWrite>({
      invalidatesTags: ["CVVersions", "CVHistory"],
      queryFn: async (command, { extra, signal }) => {
        const adapter = extra as Adapter;
        try {
          if ("local" in adapter) {
            const send = adapter.transport ?? localCRMTransport;
            if (command.kind === "create")
              await send("/cv-versions", signal, "POST", {
                ...command.metadata,
                predecessor_id: command.predecessor,
              });
            else
              await send(
                cvPath(command.target.id),
                signal,
                "PATCH",
                command.changes,
                command.target.version,
              );
          } else adapter.cv.change(command);
          return { data: null };
        } catch (error) {
          return failure(error);
        }
      },
    }),
    interviewHub: builder.query<Hub, string>({
      keepUnusedDataFor: 0,
      providesTags: (_, __, id) => [{ type: "InterviewHub", id }],
      queryFn: async (id, { extra, signal }) => {
        const adapter = extra as Adapter;
        try {
          if ("local" in adapter) {
            const send = adapter.transport ?? localCRMTransport;
            return {
              data: await send<Hub>(
                `/applications/${encodeURIComponent(id)}/hub`,
                signal,
              ),
            };
          }
          const record = adapter.snapshot.records.find((r) => r.id === id);
          if (!record) throw new Error("Application not found.");
          return { data: demoHub(record) };
        } catch (error) {
          return failure(error);
        }
      },
    }),
    gmailReview: builder.query<GmailReviewPage, void>({
      providesTags: ["GmailReview"],
      queryFn: async (_, { extra, signal }) => {
        const adapter = extra as Adapter;
        if (!("local" in adapter))
          return failure(new Error("Demo has no mailbox API."));
        try {
          const send = adapter.transport ?? localCRMTransport;
          return { data: await send<GmailReviewPage>("/gmail/review", signal) };
        } catch {
          return failure(new Error("Could not load Gmail review. Try again."));
        }
      },
    }),
    gmailCommand: builder.mutation<GmailResult, GmailCommand>({
      invalidatesTags: (_, error, command) =>
        (!error || error.stale) && command.kind === "decision" && command.apply
          ? ["GmailReview", "Workspace"]
          : ["GmailReview"],
      queryFn: async (command, { extra, signal }) => {
        const adapter = extra as Adapter;
        if (!("local" in adapter))
          return failure(new Error("Demo has no mailbox API."));
        try {
          const send = adapter.transport ?? localCRMTransport;
          if (command.kind === "fixtures") {
            return {
              data: await send<GmailResult>(
                "/gmail/fixture-sync",
                signal,
                "POST",
                {},
              ),
            };
          }
          await send(
            `/gmail/review/${encodeURIComponent(command.id)}`,
            signal,
            "PATCH",
            {
              decision: command.decision,
              related_application_id: command.target,
              apply_to_crm: command.apply,
              expected_application_version: command.version,
            },
          );
          return { data: null };
        } catch (error) {
          if (stale(error))
            return {
              error: {
                message: "Application changed. Select it again after refresh.",
                stale: true,
              },
            };
          return failure(
            new Error(
              "Could not save the Gmail review change. Refresh and try again.",
            ),
          );
        }
      },
    }),
    workspace: builder.query<Workspace, void>({
      providesTags: ["Workspace"],
      queryFn: async (_, { extra, signal }) => {
        const adapter = extra as Adapter;
        try {
          return {
            data:
              "local" in adapter
                ? await loadLocalCRM(signal, adapter.transport)
                : adapter.snapshot,
          };
        } catch (error) {
          return failure(error);
        }
      },
    }),
    change: builder.mutation<{ refreshFailed: boolean }, Change>({
      invalidatesTags: (_, __, change) => {
        if (change.type === "cv-submit")
          return [
            "CVVersions",
            { type: "CVHistory", id: change.id },
            { type: "InterviewHub", id: change.id },
          ];
        if (
          change.type === "save" ||
          change.type === "archive" ||
          change.type === "restore"
        )
          return ["CVVersions", "CVHistory"];
        if (
          change.id &&
          (change.type.startsWith("hub-") || change.type.startsWith("task-"))
        )
          return [
            { type: "InterviewHub", id: change.id },
            { type: "CVHistory", id: change.id },
          ];
        if (change.id && (change.type === "stage" || change.type === "hold"))
          return [{ type: "CVHistory", id: change.id }];
        return [];
      },
      queryFn: async (change, { extra, dispatch, getState, signal }) => {
        async function refreshAfterWrite(): Promise<boolean> {
          const running = dispatch(
            workspaceApi.util.getRunningQueryThunk("workspace", undefined),
          );
          if (running) await running;
          const result = await dispatch(
            workspaceApi.endpoints.workspace.initiate(undefined, {
              subscribe: false,
              forceRefetch: true,
            }),
          );
          return result.isError;
        }
        try {
          const adapter = extra as Adapter;
          if ("local" in adapter) {
            const cached = workspaceApi.endpoints.workspace.select()(
              getState() as {
                careerWorkspace: ReturnType<typeof workspaceApi.reducer>;
              },
            ).data;
            const record = cached?.records.find(
              (item) => item.id === change.id,
            );
            await writeLocalCRM(change, record, signal, adapter.transport);
            return { data: { refreshFailed: await refreshAfterWrite() } };
          }
          adapter.snapshot = modify(adapter, change);
          adapter.sequence += 1;
          dispatch(
            workspaceApi.util.updateQueryData(
              "workspace",
              undefined,
              () => adapter.snapshot,
            ),
          );
          return { data: { refreshFailed: false } };
        } catch (error) {
          if (stale(error)) void refreshAfterWrite();
          return {
            error: {
              message:
                error instanceof Error
                  ? error.message
                  : "Change could not be saved.",
            },
          };
        }
      },
    }),
  }),
});

export function makeStore(
  mode: "demo" | "local" = "demo",
  transport?: ReturnType<typeof privateCRMTransport>,
) {
  const adapter: Adapter =
    mode === "local"
      ? { local: true, transport }
      : { snapshot: structuredClone(fixtures), sequence: 0, cv: new DemoCV() };
  return configureStore({
    reducer: { [workspaceApi.reducerPath]: workspaceApi.reducer },
    middleware: (get) =>
      get({ thunk: { extraArgument: adapter } }).concat(
        workspaceApi.middleware,
      ),
  });
}
export const {
  useWorkspaceQuery,
  useCvVersionsQuery,
  useCvApplicationsQuery,
  useCvHistoryQuery,
  useCvWriteMutation,
  useInterviewHubQuery,
  useChangeMutation,
  useGmailReviewQuery,
  useGmailCommandMutation,
} = workspaceApi;
