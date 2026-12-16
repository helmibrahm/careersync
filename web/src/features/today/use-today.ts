import { useRef, useState } from "react";
import { plusDays } from "../../common/format";
import { scheduledInstant, taskTime } from "../../common/task-dates";
import type { Commit } from "../../common/ui";
import {
  compareTasks,
  demoClock,
  demoDate,
  taskGroups,
  zone as demoZone,
} from "../../repositories/model";
import type {
  Application,
  Task,
  TaskGroup,
  Workspace,
} from "../../repositories/model";

type Row = { record: Application; task: Task };

export function useToday(workspace: Workspace, commit: Commit) {
  const [editing, setEditing] = useState<
    (Row & { due: string; time: string }) | null
  >(null);
  const [pinned, setPinned] = useState<ReadonlyMap<string, TaskGroup>>(
    new Map(),
  );
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const busy = useRef(false);
  const date = workspace.localToday?.date ?? demoDate;
  const zone = workspace.localToday?.zone ?? demoZone;
  const tomorrow = plusDays(date, 1);
  const records = new Map(
    workspace.records.filter((r) => !r.archived).map((r) => [r.id, r]),
  );
  const groups: Record<TaskGroup, Row[]> = {
    overdue: [],
    today: [],
    tomorrow: [],
    upcoming: [],
    undated: [],
  };
  if (workspace.localToday) {
    for (const key of taskGroups) {
      for (const { recordId, task } of workspace.localToday.groups[key]) {
        const record = records.get(recordId);
        if (record) groups[key].push({ record, task });
      }
    }
  } else {
    for (const record of records.values()) {
      for (const task of record.tasks) {
        if (task.completed) continue;
        const key = !task.due
          ? "undated"
          : task.due < date ||
              (task.dueAt && Date.parse(task.dueAt) < Date.parse(demoClock))
            ? "overdue"
            : task.due === date
              ? "today"
              : task.due === tomorrow
                ? "tomorrow"
                : "upcoming";
        groups[key].push({ record, task });
      }
    }
    for (const key of taskGroups)
      groups[key].sort((a, b) => compareTasks(a.task, b.task));
  }
  const nextWeek = plusDays(date, 7);
  const agenda = [...groups.today, ...groups.tomorrow, ...groups.upcoming]
    .filter(
      ({ task }) =>
        (task.category === "interview" || task.category === "assessment") &&
        task.due <= nextWeek,
    )
    .sort(
      (a, b) =>
        a.task.due.localeCompare(b.task.due) ||
        Number(!a.task.dueAt) - Number(!b.task.dueAt) ||
        (a.task.dueAt && b.task.dueAt
          ? Date.parse(a.task.dueAt) - Date.parse(b.task.dueAt)
          : 0) ||
        a.task.id.localeCompare(b.task.id),
    );

  // Keep the active row mounted if the clock moves it to a different group.
  // Work from the refreshed row, so an inline save still checks its revision.
  for (const key of taskGroups) {
    groups[key] = groups[key].filter((row) => {
      const target = pinned.get(row.task.id);
      if (!target || target === key) return true;
      groups[target].push(row);
      return false;
    });
  }

  async function run(action: Parameters<Commit>[0], message: string) {
    if (busy.current) return false;
    busy.current = true;
    setPending(true);
    try {
      return await commit(action, message);
    } finally {
      busy.current = false;
      setPending(false);
    }
  }

  return {
    state: { date, zone, groups, agenda, editing, pending, error },
    events: {
      pin(id: string, group: TaskGroup | undefined) {
        setPinned((previous) => {
          const next = new Map(previous);
          if (group) next.set(id, group);
          else next.delete(id);
          return next;
        });
      },
      begin(row: Row) {
        setError("");
        setEditing({
          ...row,
          due: row.task.due,
          time: row.task.dueAt ? taskTime(row.task.dueAt, zone) : "",
        });
      },
      close() {
        if (!busy.current) setEditing(null);
      },
      change(field: "due" | "time", value: string) {
        setEditing((draft) => draft && { ...draft, [field]: value });
      },
      complete({ record, task }: Row) {
        return run(
          {
            type: "task-status",
            id: record.id,
            taskId: task.id,
            version: task.version,
            completed: true,
          },
          "Task completed.",
        );
      },
      async save() {
        if (!editing || busy.current) return;
        const { record, task, due, time } = editing;
        const current = records
          .get(record.id)
          ?.tasks.find((item) => item.id === task.id);
        if (
          !current ||
          current.completed ||
          current.version !== task.version ||
          current.due !== task.due ||
          current.dueAt !== task.dueAt
        ) {
          setError("This task changed. Close and reopen rescheduling.");
          return;
        }
        try {
          const dueAt = time
            ? scheduledInstant(due, time, zone, task.dueAt)
            : undefined;
          if (task.category === "interview" && !dueAt)
            throw new Error("An interview needs a date and time.");
          setError("");
          if (
            await run(
              {
                type: "task-save",
                id: record.id,
                taskId: task.id,
                version: task.version,
                draft: {
                  title: task.title,
                  category: task.category,
                  priority: task.priority,
                  due,
                  dueAt,
                },
              },
              "Task rescheduled.",
            )
          )
            setEditing(null);
          else
            setError(
              "Could not reschedule this task. Review the latest data and try again.",
            );
        } catch (issue) {
          setError(
            issue instanceof Error
              ? issue.message
              : "Check the due date and time.",
          );
        }
      },
    },
  };
}
