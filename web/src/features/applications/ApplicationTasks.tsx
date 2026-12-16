import { Check, Pencil, Plus, RotateCcw } from "lucide-react";
import { useRef, useState } from "react";
import { dayKey } from "../../common/format";
import {
  scheduledInstant,
  taskDeadline,
  taskTime,
} from "../../common/task-dates";
import type { Commit } from "../../common/ui";
import {
  compareTasks,
  priorities,
  taskCategories,
  zone,
} from "../../repositories/model";
import type { Application, Task, TaskDraft } from "../../repositories/model";

const blank: TaskDraft = { title: "", due: "", priority: "normal" };
const priorityNames = { high: "High", normal: "Normal", low: "Low" };

export function ApplicationTasks({
  record,
  commit,
  timeZone = zone,
}: {
  record: Application;
  commit: Commit;
  timeZone?: string;
}) {
  const [editor, setEditor] = useState<{
    draft: TaskDraft;
    time: string;
    managed: boolean;
    taskId?: string;
    version?: number;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [announcement, setAnnouncement] = useState("");
  const editorTrigger = useRef<HTMLButtonElement | null>(null);
  const tasksHeading = useRef<HTMLHeadingElement>(null);
  const tasks = [...record.tasks].sort(
    (a, b) =>
      Number(a.completed) - Number(b.completed) ||
      (a.completed && b.completed
        ? (b.completedAt ?? "").localeCompare(a.completedAt ?? "")
        : 0) ||
      compareTasks(a, b),
  );
  function start(trigger: HTMLButtonElement, task?: Task) {
    editorTrigger.current = trigger;
    const draft = task
      ? {
          title: task.title,
          due: task.due,
          dueAt: task.dueAt,
          priority: task.priority,
          category: task.category ?? "general",
        }
      : blank;
    setEditor({
      taskId: task?.id,
      version: task?.version,
      managed: !!task?.roundStatus,
      draft,
      time: task?.dueAt ? taskTime(task.dueAt, timeZone) : "",
    });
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
        <h3 id="detail-tasks-title" tabIndex={-1} ref={tasksHeading}>
          Tasks
        </h3>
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
            let dueAt: string | undefined;
            try {
              if (editor.time)
                dueAt = scheduledInstant(
                  editor.draft.due,
                  editor.time,
                  timeZone,
                  editor.draft.dueAt,
                );
            } catch (issue) {
              setError(
                issue instanceof Error ? issue.message : "Check the due time.",
              );
              return;
            }
            if (editor.draft.category === "interview" && !dueAt) {
              setError("An interview needs a date and time.");
              return;
            }
            setBusy(true);
            const message = editor.taskId ? "Task saved." : "Task added.";
            const ok = await commit(
              {
                type: "task-save",
                id: record.id,
                taskId: editor.taskId,
                version: editor.version,
                draft: { ...editor.draft, dueAt },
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
            Category
            {editor.managed && (
              <span className="subtext">
                This is an interview round. Use Interview Hub to change its
                status and details.
              </span>
            )}
            <select
              disabled={editor.managed}
              value={editor.draft.category ?? "general"}
              onChange={(event) => {
                const category = (
                  Object.keys(taskCategories) as (keyof typeof taskCategories)[]
                ).find((key) => key === event.target.value);
                if (category)
                  setEditor({
                    ...editor,
                    draft: { ...editor.draft, category },
                  });
              }}
            >
              {Object.entries(taskCategories).map(([key, name]) => (
                <option key={key} value={key}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Due date
            <input
              type="date"
              required={editor.managed}
              value={editor.draft.due}
              onChange={(event) =>
                setEditor({
                  ...editor,
                  draft: {
                    ...editor.draft,
                    due: event.target.value,
                  },
                })
              }
            />
          </label>
          <label>
            Due time ({timeZone})
            <input
              type="time"
              required={editor.managed}
              value={editor.time}
              onChange={(event) =>
                setEditor({ ...editor, time: event.target.value })
              }
            />
          </label>
          <label>
            Priority
            <select
              disabled={editor.managed}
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
        [false, true].map((completed) => {
          const group = tasks.filter((task) => task.completed === completed);
          if (!group.length) return null;
          return (
            <div key={String(completed)}>
              <h4 className="task-group-heading">
                {completed ? "Completed tasks" : "Open tasks"}
              </h4>
              <ul className="task-list">
                {group.map((task) => (
                  <li key={task.id}>
                    <div>
                      <strong>{task.title}</strong>
                      <p className="subtext">
                        {taskCategories[task.category ?? "general"]} ·{" "}
                        {priorityNames[task.priority]} priority ·{" "}
                        {task.due ? (
                          <time dateTime={task.dueAt ?? task.due}>
                            {taskDeadline(task.due, task.dueAt, timeZone)}
                          </time>
                        ) : (
                          "No due date"
                        )}
                        {task.completed &&
                          (task.completedAt
                            ? ` · Completed ${taskDeadline(dayKey(task.completedAt, timeZone), task.completedAt, timeZone)}`
                            : " · Complete")}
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
                          title={
                            task.completed ? "Reopen task" : "Complete task"
                          }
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
                            else
                              setError(
                                "Could not update this task. Try again.",
                              );
                            requestAnimationFrame(() => {
                              if (trigger.isConnected) trigger.focus();
                              else tasksHeading.current?.focus();
                            });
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
            </div>
          );
        })
      ) : (
        <p className="subtext">No tasks yet.</p>
      )}
    </section>
  );
}
