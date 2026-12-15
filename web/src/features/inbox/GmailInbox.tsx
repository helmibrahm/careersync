import { useLayoutEffect, useRef, useState } from "react";
import { Badge, PageHeading } from "../../common/ui";
import type { OpenRecord } from "../../common/ui";
import type { Application } from "../../repositories/model";
import { useGmailReview } from "./use-gmail-review";

const eventsByName: Record<string, string> = {
  application_confirmation: "Application confirmation",
  screening: "Recruiter screening",
  interview_invitation: "Interview invitation",
  interview_confirmation: "Interview confirmation",
  interview_reschedule: "Interview rescheduling",
  interview_cancellation: "Interview cancellation",
  assessment: "Technical assessment",
  document_request: "Document request",
  salary_request: "Salary request",
  follow_up: "Follow-up",
  rejection: "Rejection",
  offer: "Offer",
  ambiguous: "Unclear recruitment message",
};
const statusByName = {
  pending: "Needs review",
  approved: "Approved",
  dismissed: "Dismissed",
  corrected: "Corrected",
};
const fields = {
  company: "Company",
  position: "Position",
  reference: "Application reference",
  interview_at: "Interview time",
  assessment_due: "Assessment deadline",
  requested_action: "Suggested action",
};
const tabs = ["Pending", "Reviewed"] as const;
type QueueTab = (typeof tabs)[number];
const narrow = () => window.matchMedia?.("(max-width: 650px)").matches;
const normalize = (value: string) => value.trim().toLowerCase();

export function GmailInbox({
  fixtures,
  records,
  workspaceReady,
  open,
}: {
  fixtures: boolean;
  records: Application[];
  workspaceReady: boolean;
  open: OpenRecord;
}) {
  const { state, events } = useGmailReview(fixtures);
  const { query, available, items, selected, busy, feedback, failed } = state;
  const connected = (fixtures || available) && query.data?.connected;
  const preview = useRef<HTMLHeadingElement>(null);
  const queueOpener = useRef<HTMLButtonElement>(null);
  const queueScroll = useRef<number | null>(null);
  const tabButtons = useRef<Partial<Record<QueueTab, HTMLButtonElement>>>({});
  const [tab, setTab] = useState<QueueTab>("Pending");
  const [choice, setChoice] = useState<{
    message: string;
    application: string;
    version: number | undefined;
  }>();
  const selectedId = selected?.id;
  useLayoutEffect(() => {
    if (selectedId) {
      preview.current?.focus({ preventScroll: true });
      if (narrow()) window.scrollTo({ top: 0, behavior: "instant" });
    } else if (queueScroll.current !== null) {
      const row = queueOpener.current;
      if (row?.isConnected && row.getClientRects().length) {
        row.focus({ preventScroll: true });
        if (narrow())
          window.scrollTo({ top: queueScroll.current, behavior: "instant" });
      } else {
        tabButtons.current[tab]?.focus();
      }
      queueScroll.current = null;
    }
  }, [selectedId, tab]);
  const groups = {
    Pending: items.filter(({ status }) => status === "pending"),
    Reviewed: items.filter(({ status }) => status !== "pending"),
  };
  function switchTab(next: QueueTab) {
    if (next === tab) return;
    queueScroll.current = null;
    setTab(next);
    events.select(undefined);
  }
  const target = records.find(
    (record) =>
      record.id ===
      (selected?.related_application_id ?? selected?.suggested_application_id),
  );
  const chosen = records.find(
    (record) =>
      choice?.message === selectedId &&
      record.id === choice?.application &&
      !record.archived,
  );
  const staleChoice =
    choice?.message === selectedId &&
    !!choice &&
    (!chosen || choice.version !== chosen.version);
  const crmBlocked = !workspaceReady || busy || query.isError;
  const event = selected?.details.event ?? "";
  const approvalBlocked =
    event === "ambiguous" || !Object.hasOwn(eventsByName, event);
  const company = selected?.details.company;
  const position = selected?.details.position;
  const duplicateApplication =
    event === "application_confirmation" &&
    company &&
    position &&
    records.some(
      (record) =>
        normalize(record.company) === normalize(company) &&
        normalize(record.role) === normalize(position),
    );
  const canCreate =
    event === "application_confirmation" &&
    company &&
    position &&
    !target &&
    !chosen &&
    !duplicateApplication;
  const duplicateTask = chosen?.tasks?.some(
    (task) => task.title === "Prepare for interview",
  );
  return (
    <>
      <PageHeading
        title="Smart Inbox"
        description="Review recruitment proposals without automatically changing applications or tasks."
        action={
          <Badge>
            {!fixtures && !available
              ? "Gmail status unavailable"
              : connected
                ? "Gmail connected"
                : "Gmail not connected"}
          </Badge>
        }
      />
      <div className="section-banner gmail-banner" data-detail={!!selected}>
        <span>
          {fixtures
            ? "Fictional messages only. No mailbox is read."
            : connected
              ? "Manually sync Gmail from Integrations. Only extracted recruitment fields appear here."
              : "Open Integrations to check Gmail access. Previously imported proposals may remain until deleted or expired."}
        </span>
        {fixtures && (
          <button
            type="button"
            className="button secondary"
            disabled={busy || !query.data || query.isError}
            onClick={() => void events.perform({ kind: "fixtures" })}
          >
            Sync fictional messages
          </button>
        )}
      </div>
      {query.isLoading && (
        <p className="empty" role="status">
          Loading review queue…
        </p>
      )}
      {query.isError && (
        <p className="empty" role="alert">
          Could not refresh the queue.{" "}
          <button
            type="button"
            className="text-link"
            onClick={() => void query.refetch()}
          >
            Retry
          </button>
        </p>
      )}
      {failed && (
        <p className="form-error" role="alert">
          Could not save the change. Refresh and try again.
        </p>
      )}
      <p role="status" className="subtext">
        {feedback}
      </p>
      {query.data && (fixtures || available) && (
        <div className="inbox-layout gmail-layout" data-detail={!!selected}>
          <section className="panel gmail-queue" aria-labelledby="gmail-queue">
            <div className="section-heading">
              <h2 id="gmail-queue">Review queue</h2>
            </div>
            <div
              className="gmail-tabs"
              role="tablist"
              aria-label="Proposal status"
            >
              {tabs.map((name) => (
                <button
                  key={name}
                  type="button"
                  role="tab"
                  id={`gmail-tab-${name}`}
                  aria-controls={`gmail-group-${name}`}
                  aria-selected={tab === name}
                  tabIndex={tab === name ? 0 : -1}
                  ref={(node) => {
                    if (node) tabButtons.current[name] = node;
                  }}
                  onClick={() => switchTab(name)}
                  onKeyDown={(keyboard) => {
                    const { key } = keyboard;
                    const next =
                      key === "Home"
                        ? "Pending"
                        : key === "End"
                          ? "Reviewed"
                          : key === "ArrowLeft" || key === "ArrowRight"
                            ? name === "Pending"
                              ? "Reviewed"
                              : "Pending"
                            : undefined;
                    if (!next) return;
                    keyboard.preventDefault();
                    switchTab(next);
                    tabButtons.current[next]?.focus();
                  }}
                >
                  {name} ({groups[name].length})
                </button>
              ))}
            </div>
            {tabs.map((name) => (
              <div
                key={name}
                id={`gmail-group-${name}`}
                role="tabpanel"
                aria-labelledby={`gmail-tab-${name}`}
                hidden={tab !== name}
              >
                {groups[name].length === 0 ? (
                  <p className="empty">
                    {name === "Pending"
                      ? "No proposals awaiting review."
                      : "No reviewed proposals yet."}
                  </p>
                ) : (
                  <ul className="inbox-list">
                    {groups[name].map((item) => (
                      <li key={item.id}>
                        <button
                          type="button"
                          aria-pressed={selectedId === item.id}
                          onClick={(event) => {
                            queueOpener.current = event.currentTarget;
                            queueScroll.current = window.scrollY;
                            events.select(item.id);
                          }}
                        >
                          <span className="inbox-subject">
                            {Object.hasOwn(eventsByName, item.details.event)
                              ? eventsByName[item.details.event]
                              : "Needs review"}
                          </span>
                          <span className="subtext">
                            {item.details.company ?? "Unidentified company"}
                          </span>
                          <span className="gmail-row-meta">
                            <span
                              className="gmail-direction"
                              data-direction={item.direction}
                            >
                              {item.direction === "sent" ? "Sent" : "Incoming"}
                            </span>
                            {item.status !== "pending" && (
                              <span>{statusByName[item.status]}</span>
                            )}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ))}
          </section>
          {selected ? (
            <section
              className="panel gmail-preview"
              aria-labelledby="gmail-preview"
            >
              <div className="section-heading">
                <button
                  type="button"
                  className="text-link gmail-back"
                  onClick={() => events.select(undefined)}
                >
                  Back to review queue
                </button>
                <h2 id="gmail-preview" tabIndex={-1} ref={preview}>
                  Message preview
                </h2>
                <p>
                  {Object.hasOwn(eventsByName, event)
                    ? eventsByName[event]
                    : "Needs review"}{" "}
                  · {selected.direction === "sent" ? "Sent" : "Incoming"}
                </p>
              </div>
              <div className="inbox-inner gmail-preview-body">
                <dl className="gmail-fields">
                  {Object.entries(fields).map(
                    ([key, label]) =>
                      selected.details[key] && (
                        <div key={key}>
                          <dt>{label}</dt>
                          <dd>{selected.details[key]}</dd>
                        </div>
                      ),
                  )}
                </dl>
                <p className="subtext">
                  Only extracted fields are shown. Full messages and attachments
                  are not stored.
                </p>
                <div className="gmail-match">
                  <h3>
                    {selected.related_application_id
                      ? "Linked application"
                      : "Suggested application"}
                  </h3>
                  {target ? (
                    <>
                      <p className="gmail-match-record">
                        <strong>{target.role}</strong>
                        <Badge>
                          {target.archived ? "Archived" : target.stage}
                        </Badge>
                      </p>
                      <p className="subtext">{target.company}</p>
                      <button
                        type="button"
                        className="text-link"
                        onClick={() => open(target.id)}
                      >
                        Open application
                      </button>
                    </>
                  ) : (
                    <p className="subtext">
                      {selected.related_application_id
                        ? "The linked application isn’t in this view."
                        : "No confident application match."}
                    </p>
                  )}
                </div>
                {selected.status === "pending" ? (
                  <>
                    {records.some((record) => !record.archived) && (
                      <label className="link-target">
                        Related application
                        <select
                          value={staleChoice ? "" : (chosen?.id ?? "")}
                          disabled={crmBlocked}
                          onChange={(event) => {
                            const record = records.find(
                              (item) =>
                                item.id === event.target.value &&
                                !item.archived,
                            );
                            setChoice(
                              record
                                ? {
                                    message: selected.id,
                                    application: record.id,
                                    version: record.version,
                                  }
                                : undefined,
                            );
                          }}
                        >
                          <option value="">Choose an active application</option>
                          {records
                            .filter((record) => !record.archived)
                            .map((record) => (
                              <option key={record.id} value={record.id}>
                                {record.role} · {record.company}
                              </option>
                            ))}
                        </select>
                      </label>
                    )}
                    {staleChoice && (
                      <p className="subtext">
                        Application changed. Select it again before making a
                        decision.
                      </p>
                    )}
                    <div className="gmail-decision-help">
                      <h3>What approval does</h3>
                      <p className="subtext">
                        {approvalBlocked
                          ? "This proposal is unclear. Confirm the related application with Correct link, or dismiss it."
                          : "Approve proposal saves the review decision and links only the application you choose. It does not change an application’s stage or add a task."}
                      </p>
                      {canCreate && (
                        <p className="subtext">
                          Create application adds a new record at the Applied
                          stage and approves this proposal.
                        </p>
                      )}
                      {duplicateApplication && (
                        <p className="subtext">
                          This company and role already exist. Select the
                          existing application instead of creating a duplicate.
                        </p>
                      )}
                      {event === "interview_invitation" && (
                        <p className="subtext">
                          {duplicateTask
                            ? "The selected application already has an interview preparation task."
                            : chosen
                              ? "Add interview task creates one preparation task for the selected application without moving its stage."
                              : "Select an active application to add an interview preparation task."}
                        </p>
                      )}
                    </div>
                    <div className="inbox-actions">
                      <button
                        type="button"
                        className="button primary"
                        disabled={
                          busy ||
                          query.isError ||
                          approvalBlocked ||
                          staleChoice ||
                          (!!chosen && !workspaceReady)
                        }
                        onClick={() =>
                          void events.perform({
                            kind: "decision",
                            id: selected.id,
                            decision: "approved",
                            target: chosen?.id,
                          })
                        }
                      >
                        Approve proposal
                      </button>
                      {chosen && (
                        <button
                          type="button"
                          className="button secondary"
                          disabled={crmBlocked || staleChoice}
                          onClick={() =>
                            void events.perform({
                              kind: "decision",
                              id: selected.id,
                              decision: "corrected",
                              target: chosen.id,
                            })
                          }
                        >
                          Correct link
                        </button>
                      )}
                      {canCreate && (
                        <button
                          type="button"
                          className="button secondary"
                          disabled={crmBlocked || staleChoice}
                          onClick={() =>
                            void events.perform({
                              kind: "decision",
                              id: selected.id,
                              decision: "approved",
                              apply: true,
                            })
                          }
                        >
                          Create application
                        </button>
                      )}
                      {selected.details.event === "interview_invitation" &&
                        chosen &&
                        !duplicateTask &&
                        !staleChoice &&
                        choice?.version !== undefined && (
                          <button
                            type="button"
                            className="button secondary"
                            disabled={crmBlocked}
                            onClick={async () => {
                              if (crmBlocked || staleChoice) return;
                              const result = await events.perform({
                                kind: "decision",
                                id: selected.id,
                                decision: "approved",
                                target: chosen.id,
                                apply: true,
                                version: choice.version,
                              });
                              if (result === "stale")
                                setChoice((current) =>
                                  current === choice ? undefined : current,
                                );
                            }}
                          >
                            Add interview task
                          </button>
                        )}
                      <button
                        type="button"
                        className="button secondary"
                        disabled={busy || query.isError}
                        onClick={() =>
                          void events.perform({
                            kind: "decision",
                            id: selected.id,
                            decision: "dismissed",
                          })
                        }
                      >
                        Dismiss
                      </button>
                    </div>
                  </>
                ) : (
                  <div>
                    <Badge>{statusByName[selected.status]}</Badge>
                    <p className="subtext">
                      Saved in review history.{" "}
                      {selected.decided_at
                        ? new Date(selected.decided_at).toLocaleString()
                        : ""}
                    </p>
                  </div>
                )}
              </div>
            </section>
          ) : (
            <div className="panel gmail-empty-preview">
              <p className="empty">Select a proposal to preview its details.</p>
            </div>
          )}
        </div>
      )}
    </>
  );
}
