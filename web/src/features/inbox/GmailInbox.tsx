import { useEffect, useRef, useState } from "react";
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
  const { state, events } = useGmailReview();
  const { query, items, selected, busy, feedback, failed } = state;
  const preview = useRef<HTMLHeadingElement>(null);
  const queueOpener = useRef<HTMLButtonElement>(null);
  const [choice, setChoice] = useState<{
    message: string;
    application: string;
    version: number | undefined;
  }>();
  const selectedId = selected?.id;
  useEffect(() => {
    if (selectedId) preview.current?.focus();
  }, [selectedId]);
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
  return (
    <>
      <PageHeading
        title="Smart Inbox"
        description="Review recruitment proposals without automatically changing applications or tasks."
        action={<Badge>Gmail not connected</Badge>}
      />
      <div className="section-banner">
        <span>
          {fixtures
            ? "Fictional messages only. No mailbox is read."
            : "Live Gmail access is disabled."}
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
      {query.data && (
        <div className="inbox-layout">
          <section className="panel" aria-labelledby="gmail-queue">
            <div className="section-heading">
              <h2 id="gmail-queue">Review queue</h2>
              <p>
                {items.filter((item) => item.status === "pending").length}{" "}
                awaiting review
              </p>
            </div>
            {items.length === 0 ? (
              <p className="empty">No proposals to review.</p>
            ) : (
              <ul className="inbox-list">
                {items.map((item) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      aria-pressed={selectedId === item.id}
                      onClick={(event) => {
                        queueOpener.current = event.currentTarget;
                        events.select(item.id);
                      }}
                    >
                      <span className="inbox-subject">
                        {eventsByName[item.details.event] ?? "Needs review"}
                      </span>
                      <span className="subtext">
                        {item.details.company ?? "Unidentified company"} ·{" "}
                        {item.direction === "sent" ? "Sent" : "Incoming"}
                        {item.status === "pending" ? "" : " · Reviewed"}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
          {selected && (
            <section className="panel" aria-labelledby="gmail-preview">
              <div className="section-heading">
                <h2 id="gmail-preview" tabIndex={-1} ref={preview}>
                  Message preview
                </h2>
                <p>{eventsByName[selected.details.event] ?? "Needs review"}</p>
              </div>
              <div className="inbox-inner source-message">
                <button
                  type="button"
                  className="text-link gmail-back"
                  onClick={() => queueOpener.current?.focus()}
                >
                  Back to review queue
                </button>
                <dl>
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
                <p>
                  {target ? (
                    <button
                      type="button"
                      className="text-link"
                      onClick={() => open(target.id)}
                    >
                      {selected.related_application_id
                        ? "Open linked application"
                        : "Open suggested application"}
                      : {target.role}
                    </button>
                  ) : (
                    "No confident application match."
                  )}
                </p>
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
                              (item) => item.id === event.target.value,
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
                    <div className="inbox-actions">
                      <button
                        type="button"
                        className="button primary"
                        disabled={
                          busy ||
                          query.isError ||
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
                      {selected.details.event === "application_confirmation" &&
                        selected.details.company &&
                        selected.details.position &&
                        !target &&
                        !chosen && (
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
          )}
        </div>
      )}
    </>
  );
}
