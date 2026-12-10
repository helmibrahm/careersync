import {
  Activity,
  ArrowUpRight,
  CalendarDays,
  CircleDashed,
  Clock,
  Plug,
  Sun,
} from "lucide-react";
import { useRef } from "react";
import { dayKey, fullDate, shortDate, time } from "../../common/format";
import {
  Badge,
  InlineAction,
  OpenRecordButton,
  PageHeading,
  StageBadge,
} from "../../common/ui";
import type { Commit, OpenEvent, OpenRecord } from "../../common/ui";
import { demoClock, demoDate } from "../../repositories/model";
import type { Workspace } from "../../repositories/model";

export function Today({
  workspace,
  openRecord,
  openEvent,
  commit,
}: {
  workspace: Workspace;
  openRecord: OpenRecord;
  openEvent: OpenEvent;
  commit: Commit;
}) {
  const queueHeading = useRef<HTMLHeadingElement>(null);
  const active = workspace.records.filter((record) => !record.archived);
  const queue = active
    .filter(
      (record) => record.nextAction && record.due && record.due <= demoDate,
    )
    .sort((a, b) => a.due.localeCompare(b.due));
  const agenda = workspace.events
    .filter((event) => dayKey(event.starts) === demoDate)
    .sort((a, b) => a.starts.localeCompare(b.starts));
  const nextEvent = agenda.find(
    (event) => Date.parse(event.starts) >= Date.parse(demoClock),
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
        description="Your next moves, meetings and recent changes."
        action={
          <span className="date-chip">
            <Sun size={15} aria-hidden="true" />
            {fullDate(demoDate)}{" "}
            <span className="date-chip-demo">· Demo date</span>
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
            <small>UP NEXT</small>
            <strong>{nextEvent.title}</strong>
          </span>
          <time dateTime={nextEvent.starts}>{time(nextEvent.starts)} MYT</time>
          <ArrowUpRight size={14} aria-hidden="true" />
        </button>
      )}
      <div className="today-grid">
        <section className="panel queue-panel" aria-labelledby="queue-heading">
          <div className="section-heading">
            <div className="section-kicker">
              <CircleDashed size={14} aria-hidden="true" /> FOCUS QUEUE
            </div>
            <h2 id="queue-heading" ref={queueHeading} tabIndex={-1}>
              Next actions <span className="numeric-tag">{queue.length}</span>
            </h2>
            <p>
              Open applications with an action due on or before the demo date.
            </p>
          </div>
          {queue.length ? (
            <>
              <div className="queue-labels">
                <span>APPLICATION</span>
                <span>NEXT ACTION</span>
                <span>DUE</span>
              </div>
              <ul className="queue-list">
                {queue.map((record) => (
                  <li key={record.id}>
                    <div className="queue-role">
                      <OpenRecordButton record={record} open={openRecord} />
                      <span className="subtext">{record.company}</span>
                      <StageBadge stage={record.stage} />
                    </div>
                    <InlineAction
                      record={record}
                      commit={commit}
                      onTriggerRemoved={() => queueHeading.current?.focus()}
                    />
                    <span className="due">
                      <Clock size={13} aria-hidden="true" />
                      {record.due === demoDate
                        ? "Today"
                        : shortDate(record.due)}
                    </span>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p className="empty">No actions due on the demo date.</p>
          )}
          <div className="panel-foot">
            <a href="#applications" className="text-link">
              View all applications{" "}
              <ArrowUpRight size={15} aria-hidden="true" />
            </a>
          </div>
        </section>
        <div className="today-side">
          <section className="panel" aria-labelledby="agenda-heading">
            <div className="section-heading">
              <div className="section-kicker">
                <CalendarDays size={14} aria-hidden="true" /> KUALA LUMPUR · MYT
              </div>
              <h2 id="agenda-heading">Local agenda</h2>
              <p>Scheduled around the demo date.</p>
            </div>
            <ul className="agenda-list">
              {agenda.map((event) => (
                <li key={event.id}>
                  <button type="button" onClick={() => openEvent(event.id)}>
                    <time dateTime={event.starts}>{time(event.starts)}</time>
                    <span>
                      <strong>{event.title}</strong>
                      <small>{event.company}</small>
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
          <section className="panel" aria-labelledby="activity-heading">
            <div className="section-heading">
              <div className="section-kicker">
                <Activity size={14} aria-hidden="true" /> WORKSPACE
              </div>
              <h2 id="activity-heading">Recent activity</h2>
            </div>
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
        <section className="connection-strip" aria-label="Integration preview">
          <Plug size={18} aria-hidden="true" />
          <div>
            <strong>Connections are off</strong>
            <span>
              This is a fictional demo. No inbox or calendar is being monitored.
            </span>
          </div>
          <Badge>Offline preview</Badge>
          <a href="#integrations" className="text-link">
            Integration settings <ArrowUpRight size={15} aria-hidden="true" />
          </a>
        </section>
      </div>
    </div>
  );
}
