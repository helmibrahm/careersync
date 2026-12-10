import {
  ArrowUpRight,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Clock,
} from "lucide-react";
import { useState } from "react";
import {
  dayKey,
  fullDate,
  plusDays,
  shortDate,
  time,
} from "../../common/format";
import { Modal } from "../../common/Modal";
import { Badge, PageHeading } from "../../common/ui";
import type { OpenEvent } from "../../common/ui";
import { demoDate, zone } from "../../repositories/model";
import type { AgendaEvent } from "../../repositories/model";

const demoMonday = "2026-12-07";
function EventButton({ event, open }: { event: AgendaEvent; open: OpenEvent }) {
  return (
    <button
      type="button"
      className="calendar-event"
      onClick={() => open(event.id)}
    >
      <time dateTime={event.starts}>{time(event.starts)}</time>
      <strong>{event.title}</strong>
      <small>{event.company}</small>
      {event.status && (
        <span className={`event-status ${event.status.toLowerCase()}`}>
          {event.status}
        </span>
      )}
    </button>
  );
}
export function Calendar({
  events,
  open,
}: {
  events: AgendaEvent[];
  open: OpenEvent;
}) {
  const [monday, setMonday] = useState(demoMonday);
  const [view, setView] = useState<"Week" | "Agenda">(() =>
    window.matchMedia?.("(max-width: 650px)").matches ? "Agenda" : "Week",
  );
  const days = Array.from({ length: 7 }, (_, i) => plusDays(monday, i));
  const weekEvents = events
    .filter((event) => days.includes(dayKey(event.starts)))
    .sort((a, b) => Date.parse(a.starts) - Date.parse(b.starts));
  return (
    <>
      <PageHeading
        title="Calendar"
        description="See sample interviews and time set aside to prepare."
        action={<Badge>Asia/Kuala_Lumpur · MYT</Badge>}
      />
      <section className="panel calendar-panel" aria-labelledby="week-heading">
        <div className="calendar-toolbar">
          <div className="calendar-nav">
            <button
              type="button"
              className="icon-button"
              aria-label="Previous week"
              onClick={() => setMonday(plusDays(monday, -7))}
            >
              <ChevronLeft size={18} />
            </button>
            <button
              type="button"
              className="icon-button"
              aria-label="Next week"
              onClick={() => setMonday(plusDays(monday, 7))}
            >
              <ChevronRight size={18} />
            </button>
            <button
              type="button"
              className="button secondary"
              onClick={() => setMonday(demoMonday)}
            >
              Demo week
            </button>
          </div>
          <h2 id="week-heading" aria-live="polite">
            <span>{shortDate(monday)}</span>
            {" – "}
            <span>
              {shortDate(days[6])} {days[6].slice(0, 4)}
            </span>
          </h2>
          <div className="segmented" aria-label="Calendar view">
            {(["Week", "Agenda"] as const).map((option) => (
              <button
                key={option}
                type="button"
                aria-pressed={option === view}
                onClick={() => setView(option)}
              >
                {option}
              </button>
            ))}
          </div>
        </div>
        {view === "Week" ? (
          <div
            className="calendar-scroll"
            role="region"
            aria-label="Calendar week, scroll horizontally"
            tabIndex={0}
          >
            <div className="week-grid">
              {days.map((date) => (
                <section
                  key={date}
                  aria-label={fullDate(date)}
                  className={`calendar-day ${date === demoDate ? "demo-day" : ""}`}
                >
                  <h3>
                    {new Intl.DateTimeFormat("en-MY", {
                      timeZone: zone,
                      weekday: "short",
                    }).format(new Date(`${date}T12:00:00+08:00`))}
                    <span>{shortDate(date)}</span>
                    {date === demoDate && (
                      <span className="demo-day-label">Demo day</span>
                    )}
                  </h3>
                  <ul>
                    {weekEvents
                      .filter((event) => dayKey(event.starts) === date)
                      .map((event) => (
                        <li key={event.id}>
                          <EventButton event={event} open={open} />
                        </li>
                      ))}
                  </ul>
                </section>
              ))}
            </div>
          </div>
        ) : (
          <div className="calendar-agenda">
            {days.map((date) => {
              const entries = weekEvents.filter(
                (event) => dayKey(event.starts) === date,
              );
              return entries.length ? (
                <section key={date}>
                  <h3>{fullDate(date)}</h3>
                  <ul>
                    {entries.map((event) => (
                      <li key={event.id}>
                        <EventButton event={event} open={open} />
                      </li>
                    ))}
                  </ul>
                </section>
              ) : null;
            })}
          </div>
        )}
        {!weekEvents.length && (
          <p className="empty">No demo events this week.</p>
        )}
        <div className="panel-foot">
          <span className="subtext">
            Demo events only. No calendar is connected.
          </span>
        </div>
      </section>
    </>
  );
}
export function EventDetail({
  event,
  close,
  openRelated,
}: {
  event: AgendaEvent;
  close: () => void;
  openRelated: () => void;
}) {
  return (
    <Modal
      title={event.title}
      description={`${event.company} · Demo event`}
      close={close}
      closeLabel="Close event details"
    >
      <div className="event-detail">
        <dl>
          <div>
            <dt>
              <CalendarDays size={15} /> Date
            </dt>
            <dd>{fullDate(event.starts)}</dd>
          </div>
          <div>
            <dt>
              <Clock size={15} /> Time
            </dt>
            <dd>
              <span className="time-range">
                {time(event.starts)}–{time(event.ends)} MYT
              </span>
            </dd>
          </div>
        </dl>
        {event.status && (
          <span className={`event-status ${event.status.toLowerCase()}`}>
            {event.status}
          </span>
        )}
        <p>{event.body}</p>
        <button
          type="button"
          className="button secondary"
          onClick={openRelated}
        >
          Open related application <ArrowUpRight size={15} />
        </button>
      </div>
    </Modal>
  );
}
