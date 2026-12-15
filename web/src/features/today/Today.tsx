import { ArrowUpRight, CalendarDays, Check, Clock } from "lucide-react";
import { useRef } from "react";
import { dayKey, fullDate, shortDate, time } from "../../common/format";
import {
  InlineAction,
  OpenRecordButton,
  PageHeading,
  StageBadge,
} from "../../common/ui";
import type { Commit, OpenEvent, OpenRecord } from "../../common/ui";
import { compareTasks, demoClock, demoDate } from "../../repositories/model";
import type { Workspace } from "../../repositories/model";

export function Today({
  workspace,
  privateWorkspace = false,
  openRecord,
  openEvent,
  commit,
}: {
  workspace: Workspace;
  privateWorkspace?: boolean;
  openRecord: OpenRecord;
  openEvent: OpenEvent;
  commit: Commit;
}) {
  const queueHeading = useRef<HTMLHeadingElement>(null);
  const active = workspace.records.filter((record) => !record.archived);
  const worklist = workspace.localToday;
  const date = worklist?.date ?? demoDate;
  const queue = (
    worklist
      ? worklist.queue.flatMap(({ recordId, task }) => {
          const record = active.find((row) => row.id === recordId);
          return record ? [{ record, task }] : [];
        })
      : active.flatMap((record) =>
          record.tasks
            .filter(
              (task) => !task.completed && task.due && task.due <= demoDate,
            )
            .map((task) => ({ record, task })),
        )
  ).sort((a, b) => compareTasks(a.task, b.task));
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
              Next actions <span className="numeric-tag">{queue.length}</span>
            </h2>
            <p>Tasks due today or earlier.</p>
          </div>
          {queue.length ? (
            <>
              <div className="queue-labels">
                <span>APPLICATION</span>
                <span>NEXT ACTION</span>
                <span>DUE</span>
              </div>
              <ul className="queue-list">
                {queue.map(({ record, task }) => (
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
                      />
                      {task.priority === "high" && (
                        <span className="subtext priority">High priority</span>
                      )}
                    </div>
                    <div className="queue-end">
                      <time className="due" dateTime={task.due}>
                        <Clock size={13} aria-hidden="true" />
                        {task.due === date
                          ? "Today"
                          : `${shortDate(task.due)}${task.due.slice(0, 4) === date.slice(0, 4) ? "" : ` ${task.due.slice(0, 4)}`}`}
                      </time>
                      <button
                        className="icon-button task-complete"
                        type="button"
                        aria-label={`Complete task: ${task.title}`}
                        title="Complete task"
                        onClick={async (event) => {
                          const button = event.currentTarget;
                          if (
                            (await commit(
                              {
                                type: "task-status",
                                id: record.id,
                                taskId: task.id,
                                version: task.version,
                                completed: true,
                              },
                              "Task completed.",
                            )) &&
                            !button.isConnected
                          )
                            queueHeading.current?.focus();
                        }}
                      >
                        <Check size={16} aria-hidden="true" />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p className="empty">You’re caught up. No tasks are due.</p>
          )}
          <div className="panel-foot">
            <a href="#applications" className="text-link">
              View all applications{" "}
              <ArrowUpRight size={15} aria-hidden="true" />
            </a>
          </div>
        </section>
        <div className="today-side">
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
          <a href="#integrations" className="text-link">
            {privateWorkspace
              ? "No Gmail or Calendar connections"
              : "No live connections"}{" "}
            <ArrowUpRight size={14} aria-hidden="true" />
          </a>
        </p>
      </div>
    </div>
  );
}
