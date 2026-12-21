import {
  ArrowUpRight,
  CalendarDays,
  Check,
  Clock,
  CalendarClock,
} from "lucide-react";
import { useRef } from "react";
import { dayKey, fullDate, shortDate, time } from "../../common/format";
import {
  InlineAction,
  OpenRecordButton,
  PageHeading,
  StageBadge,
} from "../../common/ui";
import type { Commit, OpenEvent, OpenRecord } from "../../common/ui";
import {
  demoClock,
  demoDate,
  taskCategories,
  taskGroups,
} from "../../repositories/model";
import type { Workspace } from "../../repositories/model";

import { Modal } from "../../common/Modal";
import { taskDeadline } from "../../common/task-dates";
import { useToday } from "./use-today";

const labels = {
  overdue: "Overdue",
  today: "Today",
  tomorrow: "Tomorrow",
  upcoming: "Upcoming",
  undated: "No due date",
};

export function Today({
  workspace,
  privateWorkspace = false,
  integrationsLink = true,
  openRecord,
  openEvent,
  commit,
}: {
  workspace: Workspace;
  privateWorkspace?: boolean;
  integrationsLink?: boolean;
  openRecord: OpenRecord;
  openEvent: OpenEvent;
  commit: Commit;
}) {
  const queueHeading = useRef<HTMLHeadingElement>(null);
  const { state, events } = useToday(workspace, commit);
  const { date, zone, groups, editing, pending, error } = state;
  const worklist = workspace.localToday;
  const count = taskGroups.reduce((sum, key) => sum + groups[key].length, 0);
  const scheduleTrigger = useRef<HTMLButtonElement>(null);
  const agenda = workspace.events
    .filter((event) => dayKey(event.starts) === demoDate)
    .sort((a, b) => a.starts.localeCompare(b.starts));
  const nextEvent = agenda.find(
    (event) =>
      event.status && Date.parse(event.starts) >= Date.parse(demoClock),
  );
  const activity = workspace.records
    .flatMap((record) =>
      record.activity.map((entry, i) => ({
        ...entry,
        record,
        key: `${record.id}-${i}`,
      })),
    )
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
    .slice(0, 3);
  return (
    <div className="today-workspace">
      <PageHeading
        title="Today"
        description="Follow up, prepare for interviews, and see what changed."
        action={
          <span className="date-chip">
            {fullDate(date)}{" "}
            <span className="date-chip-demo">
              {privateWorkspace
                ? "· Private workspace"
                : worklist
                  ? "· Local database"
                  : "· Demo date"}
            </span>
          </span>
        }
      />
      {nextEvent && (
        <button
          type="button"
          className="next-event-compact"
          aria-label={`Next scheduled event: ${nextEvent.title}, ${time(nextEvent.starts)} MYT`}
          onClick={() => openEvent(nextEvent.id)}
        >
          <CalendarDays size={16} aria-hidden="true" />
          <span>
            <small>Next interview</small>
            <strong>{nextEvent.title}</strong>
          </span>
          <time dateTime={nextEvent.starts}>{time(nextEvent.starts)} MYT</time>
          <ArrowUpRight size={14} aria-hidden="true" />
        </button>
      )}
      <div className="today-grid">
        <section
          className="worklist queue-panel"
          aria-labelledby="queue-heading"
        >
          <div className="section-heading">
            <h2 id="queue-heading" ref={queueHeading} tabIndex={-1}>
              Next actions <span className="numeric-tag">{count}</span>
            </h2>
            <p>{zone} · Open tasks by deadline</p>
          </div>
          {taskGroups.map((key) => (
            <section
              className="command-group"
              aria-labelledby={`today-${key}`}
              key={key}
            >
              <h3
                id={`today-${key}`}
                className={
                  key === "overdue" && groups[key].length
                    ? "command-overdue"
                    : undefined
                }
              >
                {labels[key]}{" "}
                <span className="numeric-tag">{groups[key].length}</span>
              </h3>
              {groups[key].length ? (
                <ul className="queue-list">
                  {groups[key].map(({ record, task }) => (
                    <li key={task.id}>
                      <div className="queue-role">
                        <OpenRecordButton record={record} open={openRecord} />
                        <span className="subtext">{record.company}</span>
                        <div className="stage-cell">
                          <StageBadge stage={record.stage} />
                          {record.held && (
                            <span className="subtext">On hold</span>
                          )}
                        </div>
                      </div>
                      <div className="queue-action">
                        <InlineAction
                          record={record}
                          task={task}
                          commit={commit}
                          onTriggerRemoved={() => queueHeading.current?.focus()}
                          onEditingChange={(active) =>
                            events.pin(task.id, active ? key : undefined)
                          }
                        />
                        <span
                          className={`subtext${task.priority === "high" ? " priority" : ""}`}
                        >
                          {taskCategories[task.category ?? "general"]} ·{" "}
                          {task.priority === "high"
                            ? "High"
                            : task.priority === "low"
                              ? "Low"
                              : "Normal"}{" "}
                          priority
                        </span>
                      </div>
                      <div className="queue-end">
                        {task.due ? (
                          <time
                            className="due"
                            dateTime={task.dueAt ?? task.due}
                          >
                            <Clock size={13} aria-hidden="true" />
                            {taskDeadline(task.due, task.dueAt, zone, date)}
                          </time>
                        ) : (
                          <span className="subtext">No due date</span>
                        )}
                        <div className="command-actions">
                          <button
                            className="icon-button task-reschedule"
                            type="button"
                            disabled={pending}
                            aria-label={`Reschedule task: ${task.title}`}
                            title="Reschedule task"
                            onClick={(event) => {
                              scheduleTrigger.current = event.currentTarget;
                              events.begin({ record, task });
                            }}
                          >
                            <CalendarClock size={16} aria-hidden="true" />
                          </button>
                          <button
                            className="icon-button task-complete"
                            type="button"
                            disabled={pending}
                            aria-label={`Complete task: ${task.title}`}
                            title="Complete task"
                            onClick={async (event) => {
                              const button = event.currentTarget;
                              if (await events.complete({ record, task }))
                                requestAnimationFrame(() => {
                                  if (!button.isConnected)
                                    queueHeading.current?.focus();
                                });
                            }}
                          >
                            <Check size={16} aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="command-empty">No tasks.</p>
              )}
            </section>
          ))}
          <div className="panel-foot">
            <a href="#applications" className="text-link">
              View all applications{" "}
              <ArrowUpRight size={15} aria-hidden="true" />
            </a>
          </div>
        </section>
        <div className="today-side">
          <section className="worklist" aria-labelledby="command-agenda">
            <div className="section-heading">
              <h2 id="command-agenda">Interviews and assessments</h2>
              <p>Today and the next seven days · {zone}</p>
            </div>
            {state.agenda.length ? (
              <ul className="agenda-list command-agenda">
                {state.agenda.map(({ record, task }) => (
                  <li key={task.id}>
                    <button type="button" onClick={() => openRecord(record.id)}>
                      <span>
                        <strong>{task.title}</strong>
                        <small>
                          {record.company} ·{" "}
                          {taskCategories[task.category ?? "general"]}
                        </small>
                      </span>
                      <time dateTime={task.dueAt ?? task.due}>
                        {taskDeadline(task.due, task.dueAt, zone, date)}
                      </time>
                      <ArrowUpRight size={14} aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="empty">
                No upcoming interviews or assessment deadlines.
              </p>
            )}
          </section>
          {!worklist && (
            <section className="worklist" aria-labelledby="agenda-heading">
              <div className="section-heading">
                <h2 id="agenda-heading">Local agenda</h2>
                <p>Kuala Lumpur time · MYT</p>
              </div>
              <ul className="agenda-list">
                {agenda.map((event) => (
                  <li key={event.id}>
                    <button type="button" onClick={() => openEvent(event.id)}>
                      <time dateTime={event.starts}>{time(event.starts)}</time>
                      <span>
                        <strong>{event.title}</strong>
                        <small>
                          {event.company}
                          {event.status && <> · {event.status}</>}
                        </small>
                      </span>
                      <ArrowUpRight size={14} aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
              {!agenda.length && (
                <p className="empty">Nothing scheduled on the demo date.</p>
              )}
              <div className="panel-foot">
                <a href="#calendar" className="text-link">
                  Open calendar <ArrowUpRight size={15} aria-hidden="true" />
                </a>
              </div>
            </section>
          )}
          <section className="worklist" aria-labelledby="activity-heading">
            <div className="section-heading">
              <h2 id="activity-heading">Recent activity</h2>
            </div>
            {worklist && !activity.length && (
              <p className="empty">No activity yet.</p>
            )}
            <ul className="activity-list">
              {activity.map((item) => (
                <li key={item.key}>
                  <span className="timeline-dot" aria-hidden="true" />
                  <div>
                    <strong>{item.text}</strong>
                    <small>
                      {item.record.company} · {shortDate(item.at)}
                    </small>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        </div>
        <p className="today-demo-note">
          {privateWorkspace
            ? "Private workspace · fictional records only."
            : worklist
              ? "Local database · fictional records only."
              : "Sample data only."}{" "}
          {integrationsLink && (
            <a href="#integrations" className="text-link">
              {privateWorkspace
                ? "No Gmail or Calendar connections"
                : "No live connections"}{" "}
              <ArrowUpRight size={14} aria-hidden="true" />
            </a>
          )}
        </p>
      </div>
      {editing && (
        <Modal
          title="Reschedule task"
          description={`${editing.task.title} · ${zone}`}
          close={events.close}
          initialFocus="input[type=date]"
          onRestoreFocus={() => {
            if (scheduleTrigger.current?.isConnected)
              scheduleTrigger.current.focus();
            else queueHeading.current?.focus();
          }}
        >
          <form
            className="editor-form"
            onSubmit={(event) => {
              event.preventDefault();
              void events.save();
            }}
          >
            <label>
              Due date
              <input
                type="date"
                value={editing.due}
                onChange={(event) => events.change("due", event.target.value)}
              />
            </label>
            <label>
              Due time
              <input
                type="time"
                value={editing.time}
                onChange={(event) => events.change("time", event.target.value)}
              />
            </label>
            {error && (
              <p className="form-error" role="alert">
                {error}
              </p>
            )}
            <div className="task-actions">
              <button
                type="button"
                className="button secondary"
                disabled={pending}
                onClick={events.close}
              >
                Cancel
              </button>
              <button
                className="button primary"
                type="submit"
                disabled={pending}
              >
                Save schedule
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
