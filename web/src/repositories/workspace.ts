import { configureStore } from "@reduxjs/toolkit";
import { createApi, fakeBaseQuery } from "@reduxjs/toolkit/query/react";
import { fixtures } from "./fixtures";
import { demoClock, stages } from "./model";
import type { Application, Change, Draft, Workspace } from "./model";

type Failure = { message: string };
type Adapter = { snapshot: Workspace; sequence: number };
const fail = (message: string) => {
  throw new Error(message);
};

function validateDraft(draft: Draft): Draft {
  const trimmed = {
    ...draft,
    company: draft.company.trim(),
    role: draft.role.trim(),
    location: draft.location.trim(),
    nextAction: draft.nextAction.trim(),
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
  if (
    trimmed.due &&
    (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed.due) ||
      Number.isNaN(Date.parse(trimmed.due)) ||
      new Date(trimmed.due).toISOString().slice(0, 10) !== trimmed.due)
  )
    fail("Enter a valid due date.");
  return trimmed;
}

function modify(adapter: Adapter, change: Change): Workspace {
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
    const record: Application = {
      ...validateDraft(change.draft),
      id: `local-${adapter.sequence + 1}`,
      updated: at,
      archived: false,
      notes: [],
      activity: [entry("Application added")],
    };
    return { ...current, records: [record, ...current.records] };
  }
  const record = current.records.find((row) => row.id === change.id);
  if (!record) return fail("Application not found.");
  if (record.archived && change.type !== "restore")
    return fail("Restore this application before changing it.");
  let updated = record;
  switch (change.type) {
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
    case "action": {
      const nextAction = change.nextAction.trim();
      if (nextAction !== record.nextAction)
        updated = update(
          record,
          { nextAction },
          nextAction ? "Next action updated" : "Next action cleared",
        );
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
  endpoints: (builder) => ({
    workspace: builder.query<Workspace, void>({
      queryFn: (_, { extra }) => ({ data: (extra as Adapter).snapshot }),
    }),
    change: builder.mutation<null, Change>({
      queryFn: (
        change,
        { extra, dispatch },
      ): { data: null } | { error: Failure } => {
        try {
          const adapter = extra as Adapter;
          adapter.snapshot = modify(adapter, change);
          adapter.sequence += 1;
          dispatch(
            workspaceApi.util.updateQueryData(
              "workspace",
              undefined,
              () => adapter.snapshot,
            ),
          );
          return { data: null };
        } catch (error) {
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

export function makeStore() {
  const adapter: Adapter = { snapshot: structuredClone(fixtures), sequence: 0 };
  return configureStore({
    reducer: { [workspaceApi.reducerPath]: workspaceApi.reducer },
    middleware: (get) =>
      get({ thunk: { extraArgument: adapter } }).concat(
        workspaceApi.middleware,
      ),
  });
}
export const { useWorkspaceQuery, useChangeMutation } = workspaceApi;
