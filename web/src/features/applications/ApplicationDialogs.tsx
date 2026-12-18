import { Archive, Pause, Play, Pencil, RotateCcw } from "lucide-react";
import { useState } from "react";
import { salaryLabel, shortDate, time } from "../../common/format";
import { Modal } from "../../common/Modal";
import { InlineAction, StageBadge } from "../../common/ui";
import type { Commit } from "../../common/ui";
import { emptyDraft, nextTask, stages } from "../../repositories/model";
import type {
  Activity,
  Application,
  Draft,
  Stage,
  TaskDraft,
} from "../../repositories/model";

import { CVSelection, CVSubmissions } from "./CVSubmissions";
import { useCVSelection } from "./use-cv-submissions";
import { InterviewHub } from "./InterviewHub";
import { ApplicationTasks } from "./ApplicationTasks";

export function ApplicationEditor({
  record,
  close,
  commit,
  local = false,
}: {
  local?: boolean;
  record?: Application;
  close: () => void;
  commit: Commit;
}) {
  const [version] = useState(record?.version);
  const cvPicker = useCVSelection(!record);
  const [draft, setDraft] = useState<Draft>(() =>
    record
      ? {
          company: record.company,
          role: record.role,
          location: record.location,
          stage: record.stage,
          salary: record.salary,
        }
      : { ...emptyDraft },
  );
  const [initialTask, setInitialTask] = useState<TaskDraft>({
    title: "",
    due: "",
    priority: "normal",
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  function set<K extends keyof Draft>(key: K, value: Draft[K]) {
    setDraft((prior) => ({ ...prior, [key]: value }));
    setError("");
  }
  return (
    <Modal
      title={record ? "Edit application" : "New application"}
      description={
        local
          ? "Changes are saved to the local database. Use fictional records only."
          : "Changes are local to this fictional demo session."
      }
      close={() => {
        if (!busy) close();
      }}
      initialFocus="input[name=company]"
    >
      <form
        className="editor-form"
        onSubmit={async (event) => {
          event.preventDefault();
          if (busy) return;
          if (!draft.company.trim() || !draft.role.trim()) {
            setError("Enter both a company and a role.");
            return;
          }
          if (!record && cvPicker.selection && !cvPicker.payload) {
            setError(
              "Choose a current CV version and enter the submission date, or remove the selection.",
            );
            return;
          }
          setBusy(true);
          if (
            await commit(
              {
                type: "save",
                id: record?.id,
                version,
                draft,
                initialCV: !record ? cvPicker.payload : undefined,
                initialTask:
                  !record && initialTask.title.trim()
                    ? { ...initialTask, category: "recruiter_follow_up" }
                    : undefined,
              },
              record ? "Application saved." : "Application created.",
            )
          )
            close();
          else {
            setError("Could not save. Check your entries and try again.");
            setBusy(false);
          }
        }}
      >
        <div className="form-grid">
          <label>
            Company
            <input
              required
              name="company"
              maxLength={100}
              value={draft.company}
              onChange={(event) => set("company", event.target.value)}
            />
          </label>
          <label>
            Role
            <input
              required
              maxLength={100}
              value={draft.role}
              onChange={(event) => set("role", event.target.value)}
            />
          </label>
          <label>
            Stage
            <select
              aria-label="Stage"
              value={draft.stage}
              onChange={(event) => set("stage", event.target.value as Stage)}
            >
              {stages.map((stage) => (
                <option key={stage}>{stage}</option>
              ))}
            </select>
          </label>
          <label>
            Location
            <input
              maxLength={100}
              placeholder="e.g. Kuala Lumpur · Hybrid"
              value={draft.location}
              onChange={(event) => set("location", event.target.value)}
            />
          </label>
          <label>
            Monthly salary (MYR)
            <input
              inputMode="numeric"
              pattern="[0-9]{1,8}"
              maxLength={8}
              value={draft.salary}
              onChange={(event) => set("salary", event.target.value)}
            />
          </label>
          {!record && (
            <>
              <CVSelection picker={cvPicker} optional />
              <label>
                First task (optional)
                <input
                  maxLength={120}
                  value={initialTask.title}
                  onChange={(event) =>
                    setInitialTask({
                      ...initialTask,
                      title: event.target.value,
                    })
                  }
                />
              </label>
              <label>
                Task due date
                <input
                  type="date"
                  disabled={!initialTask.title.trim()}
                  value={initialTask.due}
                  onChange={(event) =>
                    setInitialTask({ ...initialTask, due: event.target.value })
                  }
                />
              </label>
            </>
          )}
        </div>
        {error && (
          <p role="alert" className="form-error">
            {error}
          </p>
        )}
        <div className="modal-actions">
          <button
            type="button"
            className="button secondary"
            disabled={busy}
            onClick={close}
          >
            Cancel
          </button>
          <button type="submit" className="button primary" disabled={busy}>
            {busy
              ? "Saving…"
              : record
                ? "Save application"
                : "Create application"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function DetailEntries({ entries }: { entries: Activity[] }) {
  return (
    <ul className="detail-entries">
      {entries.map((entry, index) => (
        <li key={`${entry.at}-${index}`}>
          <p>{entry.text}</p>
          {entry.detail && <p className="subtext">{entry.detail}</p>}
          <time dateTime={entry.at}>
            <span>{shortDate(entry.at)}</span>
            {" · "}
            <span>{time(entry.at)} MYT</span>
          </time>
        </li>
      ))}
    </ul>
  );
}
export function ApplicationDetail({
  record,
  stageChangeDisabled,
  close,
  edit,
  commit,
  taskZone,
}: {
  record: Application;
  stageChangeDisabled: boolean;
  close: () => void;
  edit: () => void;
  commit: Commit;
  taskZone?: string;
}) {
  const [note, setNote] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(false);
  const [recordError, setRecordError] = useState(false);
  const [announcement, setAnnouncement] = useState("");
  const sections = [
    "Overview",
    "Interview Hub",
    "Job description",
    "Activity",
    "Tasks",
    "Notes",
  ] as const;
  const [section, setSection] = useState<(typeof sections)[number]>("Overview");
  const action = nextTask(record);
  const state = record.archived
    ? record.held
      ? "Archived · On hold"
      : "Archived"
    : record.held
      ? "On hold"
      : "Active";
  async function update(change: Parameters<Commit>[0], message: string) {
    const ok = await commit(change, message);
    setRecordError(!ok);
    setAnnouncement(ok ? message : "");
  }
  return (
    <Modal
      title={record.role}
      description={record.company}
      close={close}
      kind="drawer record-drawer"
      closeLabel="Close application details"
    >
      <div className="detail-body">
        <div className="detail-lead">
          <span className="record-kind">
            Application <span aria-hidden="true">/</span> {state}
          </span>
          {!record.archived && (
            <button type="button" className="button secondary" onClick={edit}>
              <Pencil size={14} aria-hidden="true" /> Edit application
            </button>
          )}
        </div>
        <div
          className="detail-views segmented"
          role="group"
          aria-label="Record sections"
        >
          {sections.map((item) => (
            <button
              type="button"
              key={item}
              aria-pressed={section === item}
              onClick={() => setSection(item)}
            >
              {item}
            </button>
          ))}
        </div>
        <span role="status" className="sr-only">
          {announcement}
        </span>
        {recordError && (
          <p role="alert" className="form-error">
            Could not update this application. Try again.
          </p>
        )}
        {section === "Overview" && (
          <>
            <section className="detail-section" aria-label="Overview">
              <h3>Properties</h3>
              <dl className="record-facts">
                <div>
                  <dt>
                    <label
                      htmlFor={record.archived ? undefined : "detail-stage"}
                    >
                      Stage
                    </label>
                  </dt>
                  <dd>
                    {record.archived ? (
                      <StageBadge stage={record.stage} />
                    ) : (
                      <select
                        id="detail-stage"
                        aria-label="Change application stage"
                        disabled={stageChangeDisabled}
                        value={record.stage}
                        onChange={(event) => {
                          const stage = stages.find(
                            (item) => item === event.target.value,
                          );
                          if (stage)
                            void update(
                              { type: "stage", id: record.id, stage },
                              `Stage changed to ${stage}.`,
                            );
                        }}
                      >
                        {stages.map((stage) => (
                          <option key={stage}>{stage}</option>
                        ))}
                      </select>
                    )}
                  </dd>
                </div>
                <div>
                  <dt>Location</dt>
                  <dd>{record.location || "Not set"}</dd>
                </div>
                <div>
                  <dt>Monthly salary</dt>
                  <dd>{salaryLabel(record.salary)}</dd>
                </div>
                <div>
                  <dt>Updated</dt>
                  <dd>
                    <time dateTime={record.updated}>
                      {shortDate(record.updated)}
                    </time>
                  </dd>
                </div>
              </dl>
            </section>
            <section className="detail-section">
              <h3>Next action</h3>
              <InlineAction record={record} task={action} commit={commit} />
              {action?.due && (
                <p className="subtext">
                  Due <time dateTime={action.due}>{shortDate(action.due)}</time>
                </p>
              )}
            </section>
            <CVSubmissions record={record} commit={commit} />
            <div className="detail-management">
              {!record.archived && (
                <button
                  className="button secondary"
                  type="button"
                  onClick={() =>
                    void update(
                      { type: "hold", id: record.id, held: !record.held },
                      record.held
                        ? "Application resumed."
                        : "Application put on hold.",
                    )
                  }
                >
                  {record.held ? (
                    <Play size={14} aria-hidden="true" />
                  ) : (
                    <Pause size={14} aria-hidden="true" />
                  )}
                  {record.held ? "Resume application" : "Put on hold"}
                </button>
              )}
              <button
                type="button"
                className="button secondary"
                onClick={() =>
                  void update(
                    {
                      type: record.archived ? "restore" : "archive",
                      id: record.id,
                    },
                    record.archived
                      ? "Application restored."
                      : "Application archived. Restore it from the Archived view.",
                  )
                }
              >
                {record.archived ? (
                  <RotateCcw size={14} aria-hidden="true" />
                ) : (
                  <Archive size={14} aria-hidden="true" />
                )}
                {record.archived
                  ? "Restore application"
                  : "Archive application"}
              </button>
            </div>
          </>
        )}
        {(section === "Interview Hub" || section === "Job description") && (
          <InterviewHub
            key={section}
            section={section}
            record={record}
            commit={commit}
            timeZone={taskZone}
          />
        )}
        {section === "Tasks" && (
          <ApplicationTasks
            record={record}
            commit={commit}
            timeZone={taskZone}
          />
        )}
        {section === "Notes" && (
          <section className="detail-section">
            <h3>Notes</h3>
            {record.notes.length > 0 ? (
              <DetailEntries entries={record.notes} />
            ) : (
              <p className="subtext">
                {record.version === undefined
                  ? "No notes yet."
                  : "Notes are not available in local database mode yet."}
              </p>
            )}
            {!record.archived && record.version === undefined && (
              <form
                className="note-form"
                onSubmit={async (event) => {
                  event.preventDefault();
                  if (pending || !note.trim()) return;
                  setPending(true);
                  const ok = await commit(
                    { type: "note", id: record.id, text: note },
                    "Note added.",
                  );
                  if (ok) {
                    setNote("");
                    setAnnouncement("Note added.");
                  }
                  setError(!ok);
                  setPending(false);
                }}
              >
                <label htmlFor="application-note">Add a note</label>
                <textarea
                  id="application-note"
                  rows={3}
                  maxLength={1200}
                  value={note}
                  onChange={(event) => setNote(event.target.value)}
                />
                {error && (
                  <p role="alert" className="form-error">
                    Could not save this note.
                  </p>
                )}
                <button
                  type="submit"
                  className="button secondary"
                  disabled={!note.trim() || pending}
                >
                  {pending ? "Saving…" : "Save note"}
                </button>
              </form>
            )}
          </section>
        )}
        {section === "Activity" && (
          <section className="detail-section">
            <h3>Activity</h3>
            <DetailEntries entries={record.activity} />
          </section>
        )}
      </div>
    </Modal>
  );
}
