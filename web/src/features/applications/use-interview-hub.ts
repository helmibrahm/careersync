import { useRef, useState } from "react";
import { dayKey } from "../../common/format";
import { scheduledInstant, taskTime } from "../../common/task-dates";
import type { Commit } from "../../common/ui";
import {
  emptyDescription,
  emptyPreparation,
} from "../../repositories/interview-hub";
import type {
  Description,
  HubChange,
  Preparation,
  Round,
  RoundDraft,
} from "../../repositories/interview-hub";
import { demoDate } from "../../repositories/model";
import type { Application, Change } from "../../repositories/model";
import { useInterviewHubQuery } from "../../repositories/workspace";

export const templates = {
  software: [
    "Review core algorithms and data structures",
    "Practice a system design explanation",
    "Prepare examples of engineering trade-offs",
  ],
  frontend: [
    "Review accessibility and keyboard interaction",
    "Explain browser performance trade-offs",
    "Prepare a component design example",
  ],
  backend: [
    "Review API contracts and error handling",
    "Practice a database design discussion",
    "Prepare a reliability trade-off example",
  ],
  analyst: [
    "Practice a SQL analysis question",
    "Explain a metric and its limitations",
    "Prepare a data quality example",
  ],
  hr: [
    "Prepare a short introduction",
    "Review the role and company",
    "Prepare questions about the hiring process",
  ],
} as const;
export type Template = keyof typeof templates;
type Editor =
  | { kind: "description"; data: Description; version: number }
  | { kind: "preparation"; data: Preparation; version: number }
  | {
      kind: "round";
      data: RoundDraft;
      roundId?: string;
      version?: number;
      date: string;
      time: string;
    }
  | { kind: "task"; title: string; due: string };

export function useInterviewHub(
  record: Application,
  zone: string,
  commit: Commit,
) {
  const query = useInterviewHubQuery(record.id, {
    refetchOnMountOrArgChange: true,
  });
  const [editor, setEditor] = useState<Editor>();
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<number>();
  const inFlight = useRef(false);
  const hub = query.data;
  const available = Boolean(hub && !query.isError && !query.error);
  const canEdit = available && !record.archived && !query.isFetching;
  const id = record.id;
  function begin(value: Editor) {
    setError("");
    setConfirmDelete(undefined);
    setEditor(value);
  }
  async function send(change: Change, message: string) {
    if (inFlight.current || !canEdit) return;
    inFlight.current = true;
    setError("");
    setPending(true);
    try {
      if (await commit(change, message)) {
        setEditor(undefined);
        setConfirmDelete(undefined);
      } else
        setError(
          "Could not save. Check the workspace message and review the latest version before retrying.",
        );
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  }
  function round(existing?: Round) {
    const data: RoundDraft = existing
      ? {
          title: existing.title,
          status: existing.status,
          timezone: existing.timezone,
          due_at: existing.due_at,
          interview_type: existing.interview_type,
          location: existing.location,
          interviewer_notes: existing.interviewer_notes,
          feedback: existing.feedback,
          follow_up: existing.follow_up,
        }
      : {
          title: "",
          status: "planned",
          timezone: zone,
          due_at: null,
          interview_type: "other",
          location: "",
          interviewer_notes: "",
          feedback: "",
          follow_up: "",
        };
    begin({
      kind: "round",
      data,
      roundId: existing?.id,
      version: existing?.version,
      date: data.due_at ? dayKey(data.due_at, data.timezone) : "",
      time: data.due_at ? taskTime(data.due_at, data.timezone) : "",
    });
  }
  function save() {
    if (!editor) return;
    let change: HubChange | Change;
    switch (editor.kind) {
      case "description":
        change = {
          type: "hub-description",
          id,
          version: editor.version,
          description: editor.data,
        };
        break;
      case "preparation":
        change = {
          type: "hub-preparation",
          id,
          version: editor.version,
          preparation: editor.data,
        };
        break;
      case "task":
        change = {
          type: "task-save",
          id,
          draft: {
            title: editor.title.trim(),
            category: "interview_preparation",
            priority: "normal",
            due: editor.due,
          },
        };
        break;
      case "round": {
        try {
          const value = editor.data;
          const needsTime =
            value.status !== "planned" && value.status !== "cancelled";
          if (needsTime && (!editor.date || !editor.time))
            throw new Error("This status requires an interview date and time.");
          if (
            value.status !== "planned" &&
            Boolean(editor.date) !== Boolean(editor.time)
          )
            throw new Error("Enter both the interview date and time.");
          const due_at =
            value.status !== "planned" && editor.date && editor.time
              ? scheduledInstant(
                  editor.date,
                  editor.time,
                  value.timezone,
                  value.due_at ?? undefined,
                )
              : null;
          change = {
            type: "hub-round",
            id,
            roundId: editor.roundId,
            version: editor.version,
            round: { ...value, title: value.title.trim(), due_at },
          };
        } catch (issue) {
          setError(
            issue instanceof Error
              ? issue.message
              : "Check the interview schedule.",
          );
          return;
        }
        break;
      }
    }
    return send(
      change,
      editor.kind === "task"
        ? "Preparation task created."
        : "Application workspace saved.",
    );
  }
  return {
    state: {
      query,
      hub: available ? hub : undefined,
      editor,
      pending,
      error,
      canEdit,
      confirmDelete,
    },
    events: {
      retry: query.refetch,
      save,
      round,
      setEditor,
      setConfirmDelete,
      cancel() {
        if (!inFlight.current) {
          setEditor(undefined);
          setConfirmDelete(undefined);
          setError("");
        }
      },
      description() {
        if (hub)
          begin({
            kind: "description",
            data:
              hub.description ??
              emptyDescription(
                record.version === undefined
                  ? demoDate
                  : dayKey(new Date().toISOString(), zone),
              ),
            version: hub.version,
          });
      },
      preparation() {
        if (hub)
          begin({
            kind: "preparation",
            data: hub.preparation ?? emptyPreparation(),
            version: hub.version,
          });
      },
      task() {
        begin({ kind: "task", title: "", due: "" });
      },
      deleteDescription() {
        if (confirmDelete !== undefined)
          return send(
            {
              type: "hub-description",
              id,
              version: confirmDelete,
              description: null,
            },
            "Job description deleted.",
          );
      },
    },
  };
}
