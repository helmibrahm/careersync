import { Check, Pencil, Plus, RotateCcw } from "lucide-react";
import { useRef, useState } from "react";
import { shortDate } from "../../common/format";
import type { Commit } from "../../common/ui";
import { compareTasks, priorities } from "../../repositories/model";
import type { Application, Task, TaskDraft } from "../../repositories/model";

const blank: TaskDraft = { title: "", due: "", priority: "normal" };
const priorityNames = { high: "High", normal: "Normal", low: "Low" };

export function ApplicationTasks({
  record,
  commit,
}: {
  record: Application;
  commit: Commit;
}) {
  const [editor, setEditor] = useState<{
    draft: TaskDraft;
    taskId?: string;
    version?: number;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [announcement, setAnnouncement] = useState("");
  const editorTrigger = useRef<HTMLButtonElement | null>(null);
  const tasks = [...record.tasks].sort(
    (a, b) => Number(a.completed) - Number(b.completed) || compareTasks(a, b),
  );
  function start(trigger: HTMLButtonElement, task?: Task) {
    editorTrigger.current = trigger;
    const draft = task
      ? {
          title: task.title,
          due: task.due,
          dueAt: task.dueAt,
          priority: task.priority,
        }
      : blank;
    setEditor({ taskId: task?.id, version: task?.version, draft });
    setError("");
    setAnnouncement("");
  }
  function stop() {
    setEditor(null);
    setError("");
    requestAnimationFrame(() => editorTrigger.current?.focus());
  }
  return (
    <section
      className="detail-section task-section"
      aria-labelledby="detail-tasks-title"
    >
      <div className="detail-section-heading">
        <h3 id="detail-tasks-title">Tasks</h3>
        {!record.archived && (
          <button
            className="button secondary"
            type="button"
            disabled={busy || !!editor}
            onClick={(event) => start(event.currentTarget)}
          >
            <Plus size={15} aria-hidden="true" /> Add task
          </button>
        )}
      </div>
      {editor && (
        <form
          className="task-form"
          data-inline-editor
          onKeyDown={(event) => {
            if (event.key === "Escape" && !busy) {
              event.stopPropagation();
              stop();
            }
          }}
          onSubmit={async (event) => {
            event.preventDefault();
            if (busy || !editor.draft.title.trim()) return;
            setBusy(true);
            const message = editor.taskId ? "Task saved." : "Task added.";
            const ok = await commit(
              {
                type: "task-save",
                id: record.id,
                taskId: editor.taskId,
                version: editor.version,
                draft: editor.draft,
              },
              message,
            );
            setBusy(false);
            if (ok) {
              stop();
              setAnnouncement(message);
            } else
              setError(
                "Could not save this task. Check the name and due date.",
              );
          }}
        >
          <label className="form-wide">
            Task name
            <input
              required
              maxLength={120}
              value={editor.draft.title}
              autoFocus
              onChange={(event) =>
                setEditor({
                  ...editor,
                  draft: { ...editor.draft, title: event.target.value },
                })
              }
            />
          </label>
          <label>
            Due date
            <input
              type="date"
              value={editor.draft.due}
              onChange={(event) =>
                setEditor({
                  ...editor,
                  draft: {
                    ...editor.draft,
                    due: event.target.value,
                    dueAt: undefined,
                  },
                })
              }
            />
          </label>
          <label>
            Priority
            <select
              value={editor.draft.priority}
              onChange={(event) => {
                const priority = priorities.find(
                  (item) => item === event.target.value,
                );
                if (priority)
                  setEditor({
                    ...editor,
                    draft: { ...editor.draft, priority },
                  });
              }}
            >
              {priorities.map((priority) => (
                <option key={priority} value={priority}>
                  {priorityNames[priority]}
                </option>
              ))}
            </select>
          </label>
          <div className="task-actions form-wide">
            <button
              type="button"
              className="button secondary"
              disabled={busy}
              onClick={stop}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="button primary"
              disabled={busy || !editor.draft.title.trim()}
            >
              Save task
            </button>
          </div>
        </form>
      )}
      {error && (
        <p role="alert" className="form-error">
          {error}
        </p>
      )}
      <span role="status" className="sr-only">
        {announcement}
      </span>
      {tasks.length ? (
        <ul className="task-list">
          {tasks.map((task) => (
            <li key={task.id}>
              <div>
                <strong>{task.title}</strong>
                <p className="subtext">
                  {priorityNames[task.priority]} priority ·{" "}
                  {task.due ? (
                    <time dateTime={task.due}>{shortDate(task.due)}</time>
                  ) : (
                    "No due date"
                  )}
                  {task.completed && " · Complete"}
                </p>
              </div>
              {!record.archived && (
                <div className="task-actions">
                  <button
                    type="button"
                    className="icon-button"
                    disabled={busy || !!editor}
                    title="Edit task"
                    aria-label={`Edit task: ${task.title}`}
                    onClick={(event) => start(event.currentTarget, task)}
                  >
                    <Pencil size={15} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className="icon-button"
                    disabled={busy || !!editor}
                    title={task.completed ? "Reopen task" : "Complete task"}
                    aria-label={`${task.completed ? "Reopen" : "Complete"} task: ${task.title}`}
                    onClick={async (event) => {
                      const trigger = event.currentTarget;
                      setBusy(true);
                      setError("");
                      const message = task.completed
                        ? "Task reopened."
                        : "Task completed.";
                      const ok = await commit(
                        {
                          type: "task-status",
                          id: record.id,
                          taskId: task.id,
                          version: task.version,
                          completed: !task.completed,
                        },
                        message,
                      );
                      setBusy(false);
                      if (ok) setAnnouncement(message);
                      else setError("Could not update this task. Try again.");
                      requestAnimationFrame(() => trigger.focus());
                    }}
                  >
                    {task.completed ? (
                      <RotateCcw size={16} aria-hidden="true" />
                    ) : (
                      <Check size={16} aria-hidden="true" />
                    )}
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="subtext">No tasks yet.</p>
      )}
    </section>
  );
}
