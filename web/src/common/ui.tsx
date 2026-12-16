import { ArrowUpRight, Check, Pencil, X } from "lucide-react";
import { useRef, useState } from "react";
import { nextTask } from "../repositories/model";
import type { Application, Change, Stage, Task } from "../repositories/model";
export type Commit = (change: Change, success: string) => Promise<boolean>;
export type OpenRecord = (id: string) => void;
export type OpenEvent = (id: string) => void;
export function Badge({
  children,
  tone = "neutral",
}: {
  children: string;
  tone?: "neutral" | "sage" | "amber";
}) {
  return (
    <span className={`badge ${tone}`}>
      <span className="badge-dot" aria-hidden="true" />
      {children}
    </span>
  );
}
export function StageBadge({ stage }: { stage: Stage }) {
  return (
    <Badge
      tone={
        ["Interviewing", "Offered", "Accepted"].includes(stage)
          ? "sage"
          : stage === "Assessment"
            ? "amber"
            : "neutral"
      }
    >
      {stage}
    </Badge>
  );
}
export function PageHeading({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <header className="page-heading">
      <div>
        <h1>{title}</h1>
        <p>{description}</p>
      </div>
      {action}
    </header>
  );
}
export function OpenRecordButton({
  record,
  open,
}: {
  record: Application;
  open: OpenRecord;
}) {
  return (
    <button
      type="button"
      className="record-link"
      onClick={() => open(record.id)}
    >
      {record.role}
      <ArrowUpRight size={13} aria-hidden="true" />
    </button>
  );
}
export function InlineAction({
  record,
  commit,
  task = nextTask(record),
  onTriggerRemoved,
  onEditingChange,
}: {
  record: Application;
  commit: Commit;
  task?: Task;
  onTriggerRemoved?: () => void;
  onEditingChange?: (editing: boolean) => void;
}) {
  const [draft, setDraft] = useState<{
    task: Task | undefined;
    title: string;
    label: string;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const button = useRef<HTMLButtonElement>(null);
  const end = (message?: string) => {
    setDraft(null);
    setError(message);
    onEditingChange?.(false);
    requestAnimationFrame(() => {
      if (button.current?.isConnected) button.current.focus();
      else onTriggerRemoved?.();
    });
  };
  const label =
    task && task.id !== nextTask(record)?.id
      ? `Task: ${task.title}`
      : `Next action for ${record.role}`;
  if (record.archived) return <span>{task?.title || "—"}</span>;
  return (
    <div className="inline-action">
      <button
        type="button"
        hidden={draft !== null}
        ref={button}
        className="inline-trigger"
        aria-label={
          task
            ? `Edit ${label[0].toLowerCase()}${label.slice(1)}`
            : `Add a task for ${record.role}`
        }
        title={task ? "Edit this action" : "Add a task"}
        onClick={() => {
          setError(undefined);
          setDraft({ task, title: task?.title ?? "", label });
          onEditingChange?.(true);
        }}
      >
        <span>{task?.title || "Add a task"}</span>
        <Pencil size={13} aria-hidden="true" />
      </button>
      {draft !== null && (
        <form
          className="inline-form"
          data-inline-editor
          onSubmit={async (event) => {
            event.preventDefault();
            if (busy) return;
            const original = draft.task;
            if (
              task?.id !== original?.id ||
              task?.title !== original?.title ||
              task?.version !== original?.version ||
              task?.due !== original?.due ||
              task?.dueAt !== original?.dueAt ||
              task?.category !== original?.category ||
              task?.priority !== original?.priority ||
              task?.completed
            ) {
              end(
                "The action changed. Open it again to edit the current action.",
              );
              return;
            }
            setBusy(true);
            const title = draft.title.trim();
            const ok = title
              ? await commit(
                  {
                    type: "task-save",
                    id: record.id,
                    taskId: original?.id,
                    version: original?.version,
                    draft: {
                      title,
                      due: original?.due ?? "",
                      dueAt: original?.dueAt,
                      category: original?.category,
                      priority: original?.priority ?? "normal",
                    },
                  },
                  "Next action saved.",
                )
              : original
                ? await commit(
                    {
                      type: "task-status",
                      id: record.id,
                      taskId: original.id,
                      version: original.version,
                      completed: true,
                    },
                    "Task completed.",
                  )
                : true;
            setBusy(false);
            if (ok) end();
            else setError("Could not save this action.");
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape" && !busy) {
              event.stopPropagation();
              end();
            }
          }}
        >
          <input
            aria-label={draft.label}
            aria-description={
              draft.task
                ? "Saving an empty action completes the task."
                : undefined
            }
            placeholder={draft.task ? "Clear to complete" : "Task name"}
            value={draft.title}
            maxLength={120}
            onChange={(event) =>
              setDraft({ ...draft, title: event.target.value })
            }
            autoFocus
            aria-invalid={Boolean(error) || undefined}
          />
          <button
            type="submit"
            className="icon-button"
            disabled={busy}
            aria-label="Save next action"
          >
            <Check size={15} />
          </button>
          <button
            type="button"
            className="icon-button"
            disabled={busy}
            aria-label="Cancel next action"
            onClick={() => end()}
          >
            <X size={15} />
          </button>
        </form>
      )}
      {error && (
        <span className="inline-error" role="alert">
          {error}
        </span>
      )}
    </div>
  );
}
