import {
  Archive,
  CalendarDays,
  FileText,
  MapPin,
  Pencil,
  RotateCcw,
} from "lucide-react";
import { useState } from "react";
import {
  dayKey,
  fullDate,
  salaryLabel,
  shortDate,
  time,
} from "../../common/format";
import { Modal } from "../../common/Modal";
import { InlineAction, StageBadge } from "../../common/ui";
import type { Commit } from "../../common/ui";
import { demoDate, emptyDraft, stages } from "../../repositories/model";
import type {
  Activity,
  Application,
  Draft,
  Stage,
} from "../../repositories/model";

export function ApplicationEditor({
  record,
  close,
  commit,
}: {
  record?: Application;
  close: () => void;
  commit: Commit;
}) {
  const [draft, setDraft] = useState<Draft>(() =>
    record
      ? {
          company: record.company,
          role: record.role,
          location: record.location,
          stage: record.stage,
          nextAction: record.nextAction,
          due: record.due,
          salary: record.salary,
        }
      : { ...emptyDraft },
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  function set<K extends keyof Draft>(key: K, value: Draft[K]) {
    setDraft((prior) => ({ ...prior, [key]: value }));
    setError("");
  }
  return (
    <Modal
      title={record ? "Edit application" : "New application"}
      description="Changes are local to this fictional demo session."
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
          setBusy(true);
          if (
            await commit(
              { type: "save", id: record?.id, draft },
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
            Due date
            <input
              type="date"
              value={draft.due}
              onChange={(event) => set("due", event.target.value)}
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
          <label className="form-wide">
            Next action
            <input
              maxLength={120}
              value={draft.nextAction}
              onChange={(event) => set("nextAction", event.target.value)}
            />
          </label>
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
          <time dateTime={entry.at}>
            {shortDate(entry.at)} · {time(entry.at)} MYT
          </time>
        </li>
      ))}
    </ul>
  );
}
export function ApplicationDetail({
  record,
  close,
  edit,
  commit,
}: {
  record: Application;
  close: () => void;
  edit: () => void;
  commit: Commit;
}) {
  const [note, setNote] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(false);
  return (
    <Modal
      title={record.role}
      description={`${record.company} · Fictional demo record`}
      close={close}
      kind="drawer"
      closeLabel="Close application details"
    >
      <div className="detail-body">
        <div className="detail-lead">
          <StageBadge stage={record.stage} />
          {record.archived && <span className="subtext">Archived</span>}
          {!record.archived && (
            <button type="button" className="button secondary" onClick={edit}>
              <Pencil size={14} /> Edit application
            </button>
          )}
        </div>
        <dl className="record-facts">
          <div>
            <dt>
              <MapPin size={14} /> Location
            </dt>
            <dd>{record.location || "Not set"}</dd>
          </div>
          <div>
            <dt>Monthly salary</dt>
            <dd>{salaryLabel(record.salary)}</dd>
          </div>
          <div>
            <dt>
              <CalendarDays size={14} /> Action due
            </dt>
            <dd>{record.due ? fullDate(record.due) : "Not set"}</dd>
          </div>
          <div>
            <dt>Updated</dt>
            <dd>
              {dayKey(record.updated) === demoDate
                ? "Demo day"
                : shortDate(record.updated)}
            </dd>
          </div>
        </dl>
        {!record.archived && (
          <label className="detail-stage">
            Stage
            <select
              aria-label="Change application stage"
              value={record.stage}
              onChange={(event) => {
                const stage = stages.find(
                  (item) => item === event.target.value,
                );
                if (stage)
                  void commit(
                    { type: "stage", id: record.id, stage },
                    `Stage changed to ${stage}.`,
                  );
              }}
            >
              {stages.map((stage) => (
                <option key={stage}>{stage}</option>
              ))}
            </select>
          </label>
        )}
        <section className="detail-section">
          <h3>Next action</h3>
          <InlineAction record={record} commit={commit} />
        </section>
        <section className="detail-section">
          <h3>
            <FileText size={15} aria-hidden="true" /> Notes
          </h3>
          {record.notes.length > 0 ? (
            <DetailEntries entries={record.notes} />
          ) : (
            <p className="subtext">No notes yet.</p>
          )}
          {!record.archived && (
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
                if (ok) setNote("");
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
        <section className="detail-section">
          <h3>Activity</h3>
          <DetailEntries entries={record.activity} />
        </section>
        <button
          type="button"
          className="button secondary"
          onClick={() => {
            void commit(
              { type: record.archived ? "restore" : "archive", id: record.id },
              record.archived
                ? "Application restored."
                : "Application archived. Restore it from the Archived view.",
            );
          }}
        >
          {record.archived ? <RotateCcw size={14} /> : <Archive size={14} />}
          {record.archived ? "Restore application" : "Archive application"}
        </button>
      </div>
    </Modal>
  );
}
