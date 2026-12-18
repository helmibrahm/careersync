import { useEffect, useRef, useState } from "react";
import type { Commit } from "../../common/ui";
import type { Application } from "../../repositories/model";
import type { Submission, SubmissionDraft } from "../../repositories/cv";
import { useCVSelection, useCVSubmissions } from "./use-cv-submissions";

export function CVSelection({
  picker,
  prior,
  optional,
}: {
  picker: ReturnType<typeof useCVSelection>;
  prior?: Submission;
  optional?: boolean;
}) {
  const { list, selection, select, keep, valid, date, setDate } = picker;
  const rows = (list.currentData ?? []).filter(
    (row) => row.id !== prior?.cv_version_id,
  );
  const missing =
    selection &&
    !selection.keep &&
    !rows.find((row) => row.id === selection.id);
  return (
    <>
      <label>
        CV version{optional ? " (optional)" : ""}
        <select
          aria-label={optional ? "CV version (optional)" : "CV version"}
          required={!optional}
          value={selection?.keep ? "keep" : (selection?.id ?? "")}
          disabled={list.isFetching || list.isError}
          onChange={(event) => {
            if (event.target.value === "keep") keep();
            else select(rows.find((row) => row.id === event.target.value));
          }}
        >
          <option value="">
            {optional ? "No CV selected" : "Select a version"}
          </option>
          {prior && (
            <option value="keep">
              Keep {prior.name} · {prior.label} as recorded
            </option>
          )}
          {missing && (
            <option value={selection.id} disabled>
              Previously selected version is unavailable
            </option>
          )}
          {rows.map((row) => (
            <option key={row.id} value={row.id}>
              {row.name} · {row.label} ({row.category})
            </option>
          ))}
        </select>
      </label>
      {selection && (
        <label>
          Submission date
          <input
            type="date"
            required
            value={date}
            onChange={(event) => setDate(event.target.value)}
            min="1900-01-01"
            max="2199-12-31"
          />
        </label>
      )}
      {list.isError ? (
        <p role="alert" className="subtext">
          Could not load CV versions.{" "}
          <button
            type="button"
            className="button secondary"
            onClick={() => void list.refetch()}
          >
            Retry
          </button>
        </p>
      ) : list.isFetching ? (
        <p role="status" className="subtext">
          Loading active CV versions…
        </p>
      ) : selection && !valid ? (
        <p role="alert" className="form-error">
          This version changed. Select a current version again.{" "}
          <button
            type="button"
            className="button secondary"
            onClick={() => select()}
          >
            Clear selection
          </button>
        </p>
      ) : !rows.length && !prior ? (
        <p className="subtext">
          No active versions. Add one in the CV Library.
        </p>
      ) : null}
    </>
  );
}

function SubmissionEditor({
  prior,
  ready,
  close,
  save,
}: {
  prior?: Submission;
  ready: boolean;
  close: () => void;
  save: (draft: SubmissionDraft) => Promise<boolean>;
}) {
  const picker = useCVSelection(true, prior);
  const heading = useRef<HTMLHeadingElement>(null);
  const writing = useRef(false);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  useEffect(() => {
    heading.current?.focus();
  }, []);
  return (
    <form
      className="editor-form cv-submission-editor"
      onSubmit={async (event) => {
        event.preventDefault();
        if (
          writing.current ||
          !ready ||
          !picker.payload ||
          (prior && !confirmed)
        )
          return;
        writing.current = true;
        setBusy(true);
        setError(false);
        try {
          if (!(await save(picker.payload))) setError(true);
        } finally {
          writing.current = false;
          setBusy(false);
        }
      }}
    >
      <h4 ref={heading} tabIndex={-1}>
        {prior ? "Correct recorded association" : "Record CV submission"}
      </h4>
      {prior && (
        <p className="subtext">
          Correcting {prior.name} · {prior.label}, recorded for{" "}
          {prior.submitted_on}. The original entry remains marked as corrected.
        </p>
      )}
      <div className="form-grid cv-fields">
        <CVSelection picker={picker} prior={prior} />
      </div>
      {prior && (
        <label className="cv-confirm">
          <input
            type="checkbox"
            checked={confirmed}
            onChange={(event) => setConfirmed(event.target.checked)}
          />{" "}
          Confirm this correction to the historical record
        </label>
      )}
      {(!ready || error) && (
        <p role="alert" className="form-error">
          {!ready
            ? "The application changed or is refreshing. If this persists, cancel and reopen the editor to review the latest history."
            : "Could not record the submission. Review the current date and version before retrying."}
        </p>
      )}
      <div className="cv-actions">
        <button
          type="button"
          className="button secondary"
          disabled={busy}
          onClick={close}
        >
          Cancel
        </button>
        <button
          type="submit"
          className="button primary"
          disabled={
            busy || !ready || !picker.payload || (!!prior && !confirmed)
          }
        >
          {busy ? "Saving…" : prior ? "Save correction" : "Save submission"}
        </button>
      </div>
    </form>
  );
}

export function CVSubmissions({
  record,
  commit,
}: {
  record: Application;
  commit: Commit;
}) {
  const { state, events } = useCVSubmissions(record, commit);
  const {
    history,
    destination,
    editor,
    ready,
    notice,
    mismatch,
    refreshFailed,
    workspaceError,
    refreshing,
  } = state;
  const opener = useRef<HTMLElement | null>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const close = () => {
    events.close();
    requestAnimationFrame(() =>
      (opener.current?.isConnected ? opener.current : title.current)?.focus(),
    );
  };
  const save = async (draft: SubmissionDraft) => {
    const done = await events.save(draft);
    if (done) requestAnimationFrame(() => title.current?.focus());
    return done;
  };
  return (
    <section
      className="detail-section cv-submissions"
      aria-labelledby="cv-history-title"
    >
      <h3 id="cv-history-title" ref={title} tabIndex={-1}>
        CV submission history
      </h3>
      <p className="subtext">
        Manual records only. CareerSync does not send or upload CVs.
      </p>
      <p role="status" className="subtext">
        {notice || (history.isFetching ? "Loading CV history…" : "")}
      </p>
      {(history.isError || workspaceError || refreshFailed || mismatch) && (
        <div role="alert" className="form-error">
          {mismatch
            ? "The application changed in another view. Refresh before recording a submission."
            : "Could not load the current application and CV history."}{" "}
          <button
            type="button"
            className="button secondary"
            disabled={refreshing}
            onClick={() => void events.refresh()}
          >
            Refresh application and CV history
          </button>
        </div>
      )}
      {!history.isError && (
        <>
          {!history.isFetching && !destination?.items.length && (
            <p className="subtext">No CV submissions recorded.</p>
          )}
          {!record.archived && !editor && (
            <button
              type="button"
              className="button secondary"
              disabled={!ready}
              onClick={(e) => {
                opener.current = e.currentTarget;
                events.open();
              }}
            >
              {destination?.items.length
                ? "Record updated CV"
                : "Record submitted CV"}
            </button>
          )}
          {editor && !record.archived && (
            <SubmissionEditor
              prior={editor.prior}
              ready={ready && destination?.version === editor.revision}
              close={close}
              save={save}
            />
          )}
          {!!destination?.items.length && (
            <ul className="cv-history-list">
              {destination.items.map((item) => (
                <li key={item.id}>
                  <div>
                    <strong>
                      {item.name} · {item.label}
                    </strong>
                    <p className="subtext">
                      Submitted{" "}
                      <time dateTime={item.submitted_on}>
                        {item.submitted_on}
                      </time>{" "}
                      · {item.category}
                      {item.retired ? " · Retired version" : ""}
                      {item.superseded_at
                        ? " · Corrected"
                        : item.corrects_id
                          ? " · Correction"
                          : ""}
                    </p>
                    {item.filename && (
                      <p className="subtext">{item.filename}</p>
                    )}
                  </div>
                  {!record.archived && !item.superseded_at && !editor && (
                    <button
                      type="button"
                      className="button secondary"
                      disabled={!ready}
                      onClick={(e) => {
                        opener.current = e.currentTarget;
                        events.open(item);
                      }}
                    >
                      Correct record
                      <span className="sr-only">
                        {" "}
                        for {item.label} on {item.submitted_on}
                      </span>
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
