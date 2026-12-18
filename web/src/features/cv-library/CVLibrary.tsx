import "./cv.css";
import { useRef, useState } from "react";
import { Modal } from "../../common/Modal";
import { shortDate } from "../../common/format";
import type { CVMetadata, CVVersion, CVWrite } from "../../repositories/cv";
import { useCvApplicationsQuery } from "../../repositories/workspace";
import { blankCV, useCVLibrary } from "./use-cv-library";
import type { CVDialog } from "./use-cv-library";

const categories = [
  "Software Engineering",
  "Frontend Development",
  "Backend Development",
  "DevOps",
  "Cloud Engineering",
  "Data Analysis",
  "General",
];

function VersionEditor({
  dialog,
  close,
  restoreFocus,
  save,
  busy,
  error,
}: {
  dialog:
    | Extract<CVDialog, { kind: "create" }>
    | { kind: "edit" | "revision"; row: CVVersion };
  close: () => void;
  restoreFocus: () => void;
  save: (value: CVWrite, message: string) => Promise<void>;
  busy: boolean;
  error?: string;
}) {
  const row = "row" in dialog ? dialog.row : undefined;
  const [draft, setDraft] = useState<CVMetadata>(() =>
    row
      ? {
          name: row.name,
          label: dialog.kind === "revision" ? "" : row.label,
          category: row.category,
          filename: row.filename,
          notes: dialog.kind === "revision" ? "" : row.notes,
        }
      : blankCV,
  );
  const [validation, setValidation] = useState("");
  const writing = useRef(false);
  function change(field: keyof CVMetadata, value: string) {
    setDraft({ ...draft, [field]: value });
    setValidation("");
  }
  const editing = dialog.kind === "edit";
  const title = editing
    ? "Edit CV version"
    : dialog.kind === "revision"
      ? "New CV revision"
      : "New CV version";
  return (
    <Modal
      title={title}
      onRestoreFocus={restoreFocus}
      description={
        dialog.kind === "revision"
          ? "Creates a separate version. Earlier submissions keep their original details."
          : "Save metadata only. No document is uploaded or opened."
      }
      close={() => {
        if (!writing.current) close();
      }}
      initialFocus={
        dialog.kind === "revision"
          ? "input[name=cv-label]"
          : "input[name=cv-name]"
      }
    >
      <form
        className="editor-form"
        onSubmit={async (event) => {
          event.preventDefault();
          if (writing.current || busy) return;
          if (
            ![draft.name, draft.label, draft.category].every((value) =>
              value.trim(),
            )
          ) {
            setValidation("Enter a name, version label and category.");
            return;
          }
          const metadata = {
            ...draft,
            name: draft.name.trim(),
            label: draft.label.trim(),
            category: draft.category.trim(),
          };
          writing.current = true;
          try {
            await save(
              editing && row
                ? { kind: "edit", target: row, changes: metadata }
                : { kind: "create", metadata, predecessor: row?.id },
              editing ? "CV version saved." : "CV version created.",
            );
          } finally {
            writing.current = false;
          }
        }}
      >
        <div className="form-grid cv-fields">
          <label>
            CV name
            <input
              name="cv-name"
              required
              maxLength={160}
              value={draft.name}
              onChange={(e) => change("name", e.target.value)}
            />
          </label>
          <label>
            Version label
            <input
              name="cv-label"
              required
              maxLength={120}
              value={draft.label}
              onChange={(e) => change("label", e.target.value)}
            />
          </label>
          <label>
            Career category
            <input
              list="cv-categories"
              required
              maxLength={120}
              value={draft.category}
              onChange={(e) => change("category", e.target.value)}
            />
          </label>
          <datalist id="cv-categories">
            {categories.map((category) => (
              <option key={category} value={category} />
            ))}
          </datalist>
          <label>
            Original filename <span className="subtext">(optional)</span>
            <input
              maxLength={255}
              value={draft.filename}
              onChange={(e) => change("filename", e.target.value)}
            />
          </label>
          <label className="cv-wide">
            Revision notes <span className="subtext">(optional)</span>
            <textarea
              maxLength={4000}
              rows={3}
              value={draft.notes}
              onChange={(e) => change("notes", e.target.value)}
            />
          </label>
        </div>
        {(validation || error) && (
          <p role="alert" className="form-error">
            {validation || error}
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
          <button className="button primary" disabled={busy} type="submit">
            {busy ? "Saving…" : editing ? "Save version" : "Create version"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function AssociatedApplications({
  row,
  close,
  open,
  restoreFocus,
}: {
  row: CVVersion;
  close: () => void;
  restoreFocus: () => void;
  open: (id: string, element: HTMLElement) => void;
}) {
  const list = useCvApplicationsQuery(row.id, {
    refetchOnMountOrArgChange: true,
  });
  return (
    <Modal
      title="Associated applications"
      onRestoreFocus={restoreFocus}
      description={`${row.name} · ${row.label}. Includes archived applications; corrected links are excluded.`}
      close={close}
    >
      {list.isError ? (
        <p role="alert">
          Could not load applications.{" "}
          <button
            className="button secondary"
            onClick={() => void list.refetch()}
          >
            Retry
          </button>
        </p>
      ) : list.isFetching ? (
        <p role="status">Loading applications…</p>
      ) : list.currentData?.length ? (
        <ul className="cv-linked">
          {list.currentData.map((app) => (
            <li key={app.id}>
              <button
                type="button"
                className="button secondary"
                onClick={(event) => open(app.id, event.currentTarget)}
              >
                {app.role} · {app.company}
                {app.archived ? " · Archived" : ""}
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="empty">No applications reference this version.</p>
      )}
    </Modal>
  );
}

export function CVLibrary({
  openApplication,
}: {
  openApplication: (id: string, element: HTMLElement) => void;
}) {
  const { state, events } = useCVLibrary();
  const { dialog, list, rows, status, search, busy, error, notice } = state;
  const newButton = useRef<HTMLButtonElement>(null);
  const opener = useRef<HTMLButtonElement | null>(null);
  const searchField = useRef<HTMLInputElement>(null);
  const preferSearch = useRef(false);
  const transferringFocus = useRef(false);
  function show(dialog: CVDialog, trigger: HTMLButtonElement) {
    opener.current = trigger;
    preferSearch.current = false;
    transferringFocus.current = false;
    events.open(dialog);
  }
  function restoreFocus() {
    if (transferringFocus.current) return;
    const trigger = opener.current;
    const target =
      !preferSearch.current && trigger?.isConnected && !trigger.disabled
        ? trigger
        : searchField.current;
    target?.focus();
  }
  const close = () => {
    preferSearch.current = false;
    events.open();
  };
  return (
    <section className="cv-library" aria-labelledby="cv-library-title">
      <header className="page-heading cv-heading">
        <div>
          <h1 id="cv-library-title">CV Library</h1>
          <p className="subtext">
            Manage CV versions and see where each was submitted. Metadata only.
          </p>
        </div>
        <button
          ref={newButton}
          className="button primary"
          type="button"
          onClick={(event) => show({ kind: "create" }, event.currentTarget)}
        >
          New CV version
        </button>
      </header>
      <div className="cv-filters">
        <label>
          Search CV versions
          <input
            type="search"
            ref={searchField}
            value={search}
            maxLength={160}
            onChange={(event) => events.setSearch(event.target.value)}
          />
        </label>
        <div
          role="group"
          aria-label="Version status"
          className="cv-filter-buttons"
        >
          {(["active", "retired", "all"] as const).map((filter) => (
            <button
              type="button"
              className="button secondary"
              aria-pressed={status === filter}
              onClick={() => events.setStatus(filter)}
              key={filter}
            >
              {filter === "active"
                ? "Active"
                : filter === "retired"
                  ? "Retired"
                  : "All"}
            </button>
          ))}
        </div>
      </div>
      <p role="status" className="subtext">
        {notice ||
          (list.isFetching
            ? "Loading CV versions…"
            : !list.isError
              ? `${rows.length} ${rows.length === 1 ? "version" : "versions"}`
              : "")}
      </p>
      {list.isError ? (
        <p role="alert" className="form-error">
          Could not load CV versions.{" "}
          <button
            className="button secondary"
            onClick={() => void list.refetch()}
          >
            Retry
          </button>
        </p>
      ) : !list.isFetching && !rows.length ? (
        <p className="empty">
          {search
            ? "No CV versions match your search."
            : status === "retired"
              ? "No retired CV versions."
              : "No CV versions here yet. Create a version to start tracking submissions."}
        </p>
      ) : (
        <ul className="cv-rows" aria-label="CV versions">
          {rows.map((row) => (
            <li className="cv-row" key={row.id}>
              <div className="cv-row-copy">
                <h2>{row.name}</h2>
                <p>
                  {row.label} · {row.category}
                </p>
                {row.filename && <p className="subtext">{row.filename}</p>}
                {row.notes && <p className="cv-note subtext">{row.notes}</p>}
                <p className="subtext">
                  Created {shortDate(row.created_at)} · Updated{" "}
                  {shortDate(row.updated_at)}
                </p>
              </div>
              <div className="cv-row-controls">
                <p className="cv-status">
                  {row.retired ? "Retired" : "Active"}
                </p>
                <div className="cv-actions">
                  <button
                    type="button"
                    className="button secondary"
                    onClick={(event) =>
                      show({ kind: "applications", row }, event.currentTarget)
                    }
                  >
                    {row.application_count}{" "}
                    {row.application_count === 1
                      ? "application"
                      : "applications"}
                  </button>
                  <button
                    type="button"
                    className="button secondary"
                    disabled={list.isFetching}
                    onClick={(event) =>
                      show({ kind: "edit", row }, event.currentTarget)
                    }
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    className="button secondary"
                    disabled={list.isFetching}
                    onClick={(event) =>
                      show({ kind: "revision", row }, event.currentTarget)
                    }
                  >
                    New revision
                  </button>
                  <button
                    type="button"
                    className="button secondary"
                    disabled={list.isFetching}
                    onClick={(event) =>
                      show({ kind: "status", row }, event.currentTarget)
                    }
                  >
                    {row.retired ? "Restore" : "Retire"}
                  </button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
      {dialog?.kind === "applications" && (
        <AssociatedApplications
          row={dialog.row}
          close={close}
          restoreFocus={restoreFocus}
          open={(id) => {
            transferringFocus.current = true;
            close();
            const anchor = opener.current ?? newButton.current;
            if (anchor) openApplication(id, anchor);
          }}
        />
      )}
      {dialog?.kind === "status" && (
        <Modal
          title={
            dialog.row.retired ? "Restore CV version?" : "Retire CV version?"
          }
          description={
            dialog.row.retired
              ? "This version becomes available for new submissions."
              : "Existing submissions stay unchanged. This version will no longer be available for new submissions."
          }
          close={() => {
            if (!busy) close();
          }}
          initialFocus="button[data-cancel]"
          onRestoreFocus={restoreFocus}
        >
          <p>
            {dialog.row.name} · {dialog.row.label}
          </p>
          {error && (
            <p role="alert" className="form-error">
              {error}
            </p>
          )}
          <div className="modal-actions">
            <button
              data-cancel
              type="button"
              className="button secondary"
              disabled={busy}
              onClick={close}
            >
              Cancel
            </button>
            <button
              type="button"
              className="button primary"
              disabled={busy}
              onClick={() => {
                preferSearch.current = status !== "all";
                void events.save(
                  {
                    kind: "edit",
                    target: dialog.row,
                    changes: { retired: !dialog.row.retired },
                  },
                  dialog.row.retired
                    ? "CV version restored."
                    : "CV version retired.",
                );
              }}
            >
              {busy
                ? "Saving…"
                : dialog.row.retired
                  ? "Restore version"
                  : "Retire version"}
            </button>
          </div>
        </Modal>
      )}
      {dialog &&
        (dialog.kind === "create" ||
          dialog.kind === "edit" ||
          dialog.kind === "revision") && (
          <VersionEditor
            dialog={
              dialog.kind === "create"
                ? dialog
                : { kind: dialog.kind, row: dialog.row }
            }
            close={close}
            restoreFocus={restoreFocus}
            save={events.save}
            busy={busy}
            error={error}
          />
        )}
    </section>
  );
}
