import { useState } from "react";
import { dayKey } from "../../common/format";
import { taskDeadline } from "../../common/task-dates";
import type { Commit } from "../../common/ui";
import {
  interviewTypes,
  roundStatuses,
} from "../../repositories/interview-hub";
import type {
  Description,
  Preparation,
  RoundDraft,
} from "../../repositories/interview-hub";
import { zone } from "../../repositories/model";
import type { Application } from "../../repositories/model";
import { templates, useInterviewHub } from "./use-interview-hub";
import type { Template } from "./use-interview-hub";

const postingFields = {
  responsibilities: "Responsibilities",
  requirements: "Requirements",
  preferred: "Preferred qualifications",
  salary_details: "Published salary details",
  employment_type: "Employment type",
  arrangement: "Work arrangement",
} as const;
const prepFields = {
  notes: "Preparation notes",
  technical_qa: "Technical questions and answers",
  interviewer_questions: "Questions to ask interviewers",
  company_research: "Company research notes",
} as const;
const roundFields = {
  location: "Location or meeting link",
  interviewer_notes: "Interviewer notes",
  feedback: "Feedback",
  follow_up: "Follow-up action",
} as const;
const templateLabels = {
  software: "Software engineering",
  frontend: "Frontend development",
  backend: "Backend development",
  analyst: "Data analyst",
  hr: "General HR screening",
} as const;
const labelStatus = (status: string) =>
  status[0].toUpperCase() + status.slice(1);

function TextBlocks({ fields }: { fields: [string, string][] }) {
  return (
    <dl className="hub-text-list">
      {fields
        .filter(([, value]) => value.trim())
        .map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
    </dl>
  );
}

function SaveBar({
  label,
  cancel,
  disabled,
}: {
  label: string;
  cancel: () => void;
  disabled: boolean;
}) {
  return (
    <div className="task-actions">
      <button type="button" className="button secondary" onClick={cancel}>
        Cancel
      </button>
      <button className="button primary" type="submit" disabled={disabled}>
        {label}
      </button>
    </div>
  );
}

function Checklist({
  data,
  change,
}: {
  data: Preparation;
  change: (value: Preparation) => void;
}) {
  const [item, setItem] = useState("");
  const [template, setTemplate] = useState<Template>("software");
  function append(titles: readonly string[]) {
    if (data.checklist.length + titles.length > 50) return;
    change({
      ...data,
      checklist: [
        ...data.checklist,
        ...titles.map((title) => ({ title, done: false })),
      ],
    });
  }
  return (
    <div className="hub-checklist">
      <h4>Preparation checklist</h4>
      <div className="hub-inline">
        <label>
          Checklist template
          <select
            value={template}
            onChange={(e) => setTemplate(e.target.value as Template)}
          >
            {Object.entries(templateLabels).map(([key, value]) => (
              <option value={key} key={key}>
                {value}
              </option>
            ))}
          </select>
        </label>
        <button
          className="button secondary"
          type="button"
          disabled={data.checklist.length + templates[template].length > 50}
          onClick={() => {
            const present = new Set(
              data.checklist.map((x) => x.title.toLowerCase()),
            );
            append(
              templates[template].filter(
                (title) => !present.has(title.toLowerCase()),
              ),
            );
          }}
        >
          Add template
        </button>
      </div>
      {data.checklist.map((entry, index) => (
        <div className="hub-check-row" key={index}>
          <input
            type="checkbox"
            checked={entry.done}
            aria-label={`Complete: ${entry.title}`}
            onChange={(e) =>
              change({
                ...data,
                checklist: data.checklist.map((x, i) =>
                  i === index ? { ...x, done: e.target.checked } : x,
                ),
              })
            }
          />
          <input
            required
            maxLength={120}
            aria-label={`Checklist item ${index + 1}`}
            value={entry.title}
            onChange={(e) =>
              change({
                ...data,
                checklist: data.checklist.map((x, i) =>
                  i === index ? { ...x, title: e.target.value } : x,
                ),
              })
            }
          />
          <button
            type="button"
            className="button secondary"
            aria-label={`Remove checklist item ${index + 1}`}
            onClick={() =>
              change({
                ...data,
                checklist: data.checklist.filter((_, i) => i !== index),
              })
            }
          >
            Remove
          </button>
        </div>
      ))}
      <div className="hub-inline">
        <label>
          New checklist item
          <input
            maxLength={120}
            value={item}
            onChange={(e) => setItem(e.target.value)}
          />
        </label>
        <button
          className="button secondary"
          type="button"
          disabled={!item.trim() || data.checklist.length >= 50}
          onClick={() => {
            append([item.trim()]);
            setItem("");
          }}
        >
          Add item
        </button>
      </div>
    </div>
  );
}

export function InterviewHub({
  section,
  record,
  commit,
  timeZone = zone,
}: {
  section: "Interview Hub" | "Job description";
  record: Application;
  commit: Commit;
  timeZone?: string;
}) {
  const { state, events } = useInterviewHub(record, timeZone, commit);
  const { editor, hub, query, canEdit, pending, error, confirmDelete } = state;
  const allowed = canEdit && !pending;
  if (!hub)
    return (
      <section className="detail-section">
        <h3>{section}</h3>
        {query.isError || query.error ? (
          <p role="alert">
            Could not load the application workspace.{" "}
            <button
              className="button secondary"
              type="button"
              onClick={() => void events.retry()}
            >
              Retry
            </button>
          </p>
        ) : (
          <p role="status">Loading application workspace…</p>
        )}
      </section>
    );
  const handle = (event: React.FormEvent) => {
    event.preventDefault();
    void events.save();
  };
  const setDescription = (key: keyof Description, value: string) => {
    if (editor?.kind === "description")
      events.setEditor({ ...editor, data: { ...editor.data, [key]: value } });
  };
  const setRound = <K extends keyof RoundDraft>(
    key: K,
    value: RoundDraft[K],
  ) => {
    if (editor?.kind === "round")
      events.setEditor({ ...editor, data: { ...editor.data, [key]: value } });
  };
  const progress = `${hub.preparation.checklist.filter((item) => item.done).length} of ${hub.preparation.checklist.length} complete`;
  return (
    <section className="detail-section app-hub" aria-label={section}>
      <h3>{section}</h3>
      {record.archived && (
        <p className="subtext">Restore the application before editing.</p>
      )}
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      {pending && <span role="status">Saving…</span>}
      {section === "Job description" ? (
        <>
          <p className="subtext">
            {record.role} · {record.company}
            {record.location ? ` · ${record.location}` : ""}
            {record.salary
              ? ` · MYR ${record.salary} monthly (application)`
              : ""}
          </p>
          {editor?.kind === "description" ? (
            <form className="hub-form editor-form" onSubmit={handle}>
              <label>
                Job posting URL
                <input
                  type="url"
                  maxLength={2048}
                  value={editor.data.url}
                  onChange={(e) => setDescription("url", e.target.value)}
                />
              </label>
              <label>
                Capture date
                <input
                  type="date"
                  required
                  value={editor.data.captured_on}
                  onChange={(e) =>
                    setDescription("captured_on", e.target.value)
                  }
                />
              </label>
              <label>
                Original job description
                <textarea
                  rows={7}
                  required
                  maxLength={20000}
                  value={editor.data.body}
                  onChange={(e) => setDescription("body", e.target.value)}
                />
              </label>
              {(
                Object.keys(postingFields) as (keyof typeof postingFields)[]
              ).map((key) => (
                <label key={key}>
                  {postingFields[key]}
                  {key === "responsibilities" ||
                  key === "requirements" ||
                  key === "preferred" ? (
                    <textarea
                      rows={3}
                      maxLength={4000}
                      value={editor.data[key]}
                      onChange={(e) => setDescription(key, e.target.value)}
                    />
                  ) : (
                    <input
                      maxLength={240}
                      value={editor.data[key]}
                      onChange={(e) => setDescription(key, e.target.value)}
                    />
                  )}
                </label>
              ))}
              <SaveBar
                label="Save job description"
                cancel={events.cancel}
                disabled={!allowed}
              />
            </form>
          ) : (
            <>
              {hub.description ? (
                <TextBlocks
                  fields={[
                    ["Captured", hub.description.captured_on],
                    ["Job posting URL (text only)", hub.description.url],
                    ["Original job description", hub.description.body],
                    ...Object.entries(postingFields).map(
                      ([key, label]): [string, string] => [
                        label,
                        hub.description![key as keyof typeof postingFields],
                      ],
                    ),
                  ]}
                />
              ) : (
                <p className="subtext">
                  No description captured. Paste the posting here to keep a
                  copy.
                </p>
              )}
              {confirmDelete !== undefined ? (
                <div className="hub-actions">
                  <p>Delete the saved description? The application is kept.</p>
                  <button
                    className="button secondary"
                    type="button"
                    onClick={events.cancel}
                  >
                    Cancel
                  </button>
                  <button
                    className="button secondary"
                    type="button"
                    disabled={!allowed}
                    onClick={() => void events.deleteDescription()}
                  >
                    Confirm deletion
                  </button>
                </div>
              ) : (
                <div className="hub-actions">
                  <button
                    className="button secondary"
                    type="button"
                    disabled={!allowed}
                    onClick={events.description}
                  >
                    Edit job description
                  </button>
                  {hub.description && (
                    <button
                      className="button secondary"
                      type="button"
                      disabled={!allowed}
                      onClick={() => events.setConfirmDelete(hub.version)}
                    >
                      Delete job description
                    </button>
                  )}
                </div>
              )}
            </>
          )}
        </>
      ) : (
        <>
          <section
            className="hub-subsection"
            aria-label="Interview preparation"
          >
            <h4>Interview preparation</h4>
            <p className="subtext">{progress}</p>
            {editor?.kind === "preparation" ? (
              <form className="hub-form editor-form" onSubmit={handle}>
                <Checklist
                  data={editor.data}
                  change={(data) => events.setEditor({ ...editor, data })}
                />
                {(Object.keys(prepFields) as (keyof typeof prepFields)[]).map(
                  (key) => (
                    <label key={key}>
                      {prepFields[key]}
                      <textarea
                        maxLength={4000}
                        rows={3}
                        value={editor.data[key]}
                        onChange={(e) =>
                          events.setEditor({
                            ...editor,
                            data: { ...editor.data, [key]: e.target.value },
                          })
                        }
                      />
                    </label>
                  ),
                )}
                <SaveBar
                  label="Save preparation"
                  cancel={events.cancel}
                  disabled={!allowed}
                />
              </form>
            ) : (
              <>
                {hub.preparation.checklist.length ? (
                  <ul className="hub-check-view">
                    {hub.preparation.checklist.map((item, index) => (
                      <li key={index}>
                        <span aria-hidden="true">{item.done ? "✓" : "○"}</span>{" "}
                        <span className="sr-only">
                          {item.done ? "Complete: " : "Open: "}
                        </span>
                        {item.title}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="subtext">
                    Build a checklist from scratch or start from a template.
                  </p>
                )}
                <TextBlocks
                  fields={Object.entries(prepFields).map(([key, label]) => [
                    label,
                    hub.preparation[key as keyof typeof prepFields],
                  ])}
                />
                {!editor && (
                  <div className="hub-actions">
                    <button
                      className="button secondary"
                      type="button"
                      disabled={!allowed}
                      onClick={events.preparation}
                    >
                      Edit preparation
                    </button>
                    <button
                      className="button secondary"
                      type="button"
                      disabled={!allowed}
                      onClick={events.task}
                    >
                      Schedule preparation task
                    </button>
                  </div>
                )}
              </>
            )}
            {editor?.kind === "task" && (
              <form className="hub-form editor-form" onSubmit={handle}>
                <label>
                  Preparation task name
                  <input
                    maxLength={120}
                    required
                    value={editor.title}
                    onChange={(e) =>
                      events.setEditor({ ...editor, title: e.target.value })
                    }
                  />
                </label>
                <label>
                  Preparation deadline
                  <input
                    type="date"
                    required
                    value={editor.due}
                    onChange={(e) =>
                      events.setEditor({ ...editor, due: e.target.value })
                    }
                  />
                </label>
                <SaveBar
                  label="Create preparation task"
                  cancel={events.cancel}
                  disabled={!allowed}
                />
              </form>
            )}
          </section>
          <section className="hub-subsection" aria-label="Interview rounds">
            <h4>Interview rounds</h4>
            {!hub.rounds.length && (
              <p className="subtext">
                No rounds yet. Plan one now or add its confirmed time.
              </p>
            )}
            {hub.rounds.map((round) => (
              <section
                className="hub-round"
                key={round.id}
                aria-label={`Round: ${round.title}`}
              >
                <div className="hub-round-title">
                  <strong>{round.title}</strong>{" "}
                  <span className="subtext">{labelStatus(round.status)}</span>
                </div>
                <p className="subtext">
                  {interviewTypes[round.interview_type]}
                  {round.due_at && (
                    <>
                      {" "}
                      ·{" "}
                      <time dateTime={round.due_at}>
                        {taskDeadline(
                          dayKey(round.due_at, round.timezone),
                          round.due_at,
                          round.timezone,
                          dayKey(new Date().toISOString(), round.timezone),
                        )}
                      </time>{" "}
                      · {round.timezone}
                    </>
                  )}
                </p>
                <TextBlocks
                  fields={Object.entries(roundFields).map(([key, label]) => [
                    label,
                    round[key as keyof typeof roundFields],
                  ])}
                />
                {!editor && (
                  <button
                    type="button"
                    className="button secondary"
                    disabled={!allowed}
                    aria-label={`Edit round: ${round.title}`}
                    onClick={() => events.round(round)}
                  >
                    Edit round
                  </button>
                )}
              </section>
            ))}
            {editor?.kind === "round" ? (
              <form
                className="hub-form editor-form"
                onSubmit={handle}
                aria-label="Edit interview round"
              >
                <label>
                  Round name
                  <input
                    required
                    maxLength={120}
                    value={editor.data.title}
                    onChange={(e) => setRound("title", e.target.value)}
                  />
                </label>
                <label>
                  Interview type
                  <select
                    value={editor.data.interview_type}
                    onChange={(e) =>
                      setRound(
                        "interview_type",
                        e.target.value as RoundDraft["interview_type"],
                      )
                    }
                  >
                    {Object.entries(interviewTypes).map(([key, label]) => (
                      <option key={key} value={key}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Interview status
                  <select
                    value={editor.data.status}
                    onChange={(e) =>
                      setRound("status", e.target.value as RoundDraft["status"])
                    }
                  >
                    {roundStatuses.map((status) => (
                      <option key={status} value={status}>
                        {labelStatus(status)}
                      </option>
                    ))}
                  </select>
                </label>
                {editor.data.status !== "planned" && (
                  <>
                    <label>
                      Interview date
                      <input
                        type="date"
                        value={editor.date}
                        onChange={(e) =>
                          events.setEditor({ ...editor, date: e.target.value })
                        }
                      />
                    </label>
                    <label>
                      Interview time
                      <input
                        type="time"
                        value={editor.time}
                        onChange={(e) =>
                          events.setEditor({ ...editor, time: e.target.value })
                        }
                      />
                    </label>
                  </>
                )}
                <label>
                  Timezone (IANA name)
                  <input
                    maxLength={80}
                    required
                    value={editor.data.timezone}
                    onChange={(e) => setRound("timezone", e.target.value)}
                  />
                </label>
                {(Object.keys(roundFields) as (keyof typeof roundFields)[]).map(
                  (key) => (
                    <label key={key}>
                      {roundFields[key]}
                      <textarea
                        rows={2}
                        maxLength={4000}
                        value={editor.data[key]}
                        onChange={(e) => setRound(key, e.target.value)}
                      />
                    </label>
                  ),
                )}
                <SaveBar
                  label="Save round"
                  cancel={events.cancel}
                  disabled={!allowed}
                />
              </form>
            ) : (
              !editor && (
                <button
                  className="button secondary"
                  type="button"
                  disabled={!allowed}
                  onClick={() => events.round()}
                >
                  Add interview round
                </button>
              )
            )}
          </section>
        </>
      )}
    </section>
  );
}
