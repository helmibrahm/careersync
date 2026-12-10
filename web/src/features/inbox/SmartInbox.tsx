import { Check, FileText, Inbox, Link2, X } from "lucide-react";
import { useState } from "react";
import { shortDate, time } from "../../common/format";
import { Badge, PageHeading } from "../../common/ui";
import type { Commit, OpenRecord } from "../../common/ui";
import type { InboxStatus, Workspace } from "../../repositories/model";

export function SmartInbox({
  workspace,
  commit,
  open,
}: {
  workspace: Workspace;
  commit: Commit;
  open: OpenRecord;
}) {
  const [selectedId, setSelectedId] = useState(workspace.inbox[0]?.id);
  const [targetId, setTargetId] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const source = workspace.inbox.find((item) => item.id === selectedId);
  const active = workspace.records.filter((row) => !row.archived);
  const linked = workspace.records.find((row) => row.id === source?.recordId);
  const suggested = active.find((row) => row.id === source?.suggestedRecordId);
  const proposed = targetId ?? suggested?.id ?? "";
  const target = active.find((row) => row.id === proposed);
  const pending = workspace.inbox.filter(
    (item) => item.status === "Pending",
  ).length;
  async function triage(status: Exclude<InboxStatus, "Pending">) {
    if (!source || busy) return;
    setBusy(true);
    const ok = await commit(
      {
        type: "inbox",
        id: source.id,
        status,
        recordId: status === "Linked" ? target?.id : undefined,
      },
      `Demo source ${status.toLowerCase()}.`,
    );
    setError(!ok);
    setBusy(false);
  }
  return (
    <>
      <PageHeading
        title="Smart Inbox"
        description="Review suggestions from fictional hiring messages before linking them to an application."
        action={<Badge>Sample messages only</Badge>}
      />
      <div className="section-banner">
        <Inbox size={17} aria-hidden="true" />
        <span>
          No mailbox is connected. Linking, dismissing and reviewing only change
          this demo workspace.
        </span>
      </div>
      <div className="inbox-layout">
        <section className="panel" aria-labelledby="source-queue">
          <div className="section-heading">
            <div className="section-kicker">TRIAGE</div>
            <h2 id="source-queue">
              Source queue{" "}
              <span className="numeric-tag">{pending} pending</span>
            </h2>
          </div>
          <ul className="inbox-list">
            {workspace.inbox.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  disabled={busy}
                  aria-pressed={selectedId === item.id}
                  onClick={() => {
                    setSelectedId(item.id);
                    setTargetId(undefined);
                    setError(false);
                  }}
                >
                  <span className="inbox-subject">{item.subject}</span>
                  <span className="subtext">
                    {item.sender} · {shortDate(item.received)}
                  </span>
                  <Badge
                    tone={
                      item.status === "Pending"
                        ? "amber"
                        : item.status === "Linked"
                          ? "sage"
                          : "neutral"
                    }
                  >
                    {item.status}
                  </Badge>
                </button>
              </li>
            ))}
          </ul>
          {!workspace.inbox.length && (
            <p className="empty">There are no sample sources.</p>
          )}
        </section>
        {source && (
          <div className="inbox-preview">
            <section className="panel" aria-labelledby="suggestion-heading">
              <div className="section-heading">
                <div className="section-kicker">RULE-BASED SAMPLE</div>
                <h2 id="suggestion-heading">Suggestion</h2>
                <p>{source.suggestion}</p>
              </div>
              <div className="inbox-inner">
                {source.status === "Pending" ? (
                  <>
                    <label className="link-target">
                      Application to link
                      <select
                        value={target?.id ?? ""}
                        onChange={(event) => setTargetId(event.target.value)}
                      >
                        <option value="">Choose an application</option>
                        {active.map((row) => (
                          <option key={row.id} value={row.id}>
                            {row.role} · {row.company}
                          </option>
                        ))}
                      </select>
                    </label>
                    <div className="inbox-actions">
                      <button
                        className="button primary"
                        type="button"
                        disabled={!target || busy}
                        onClick={() => void triage("Linked")}
                      >
                        <Link2 size={15} /> Link to application
                      </button>
                      <button
                        className="button secondary"
                        type="button"
                        disabled={busy}
                        onClick={() => void triage("Reviewed")}
                      >
                        <Check size={15} /> Mark reviewed
                      </button>
                      <button
                        className="button secondary"
                        type="button"
                        disabled={busy}
                        onClick={() => void triage("Dismissed")}
                      >
                        <X size={15} /> Dismiss
                      </button>
                    </div>
                  </>
                ) : linked ? (
                  <p className="inbox-outcome">
                    Linked to {linked.role} · {linked.company}.{" "}
                    <button
                      type="button"
                      className="text-link"
                      onClick={() => open(linked.id)}
                    >
                      Open application
                    </button>
                  </p>
                ) : (
                  <p className="inbox-outcome">
                    {source.status === "Reviewed"
                      ? "Reviewed without linking."
                      : "Dismissed without linking."}
                  </p>
                )}
                {error && (
                  <p role="alert" className="form-error">
                    Could not update this source. Try again.
                  </p>
                )}
              </div>
            </section>
            <section className="panel" aria-labelledby="source-heading">
              <div className="section-heading">
                <div className="section-kicker">
                  <FileText size={14} aria-hidden="true" /> FICTIONAL SOURCE
                </div>
                <h2 id="source-heading">Source preview</h2>
              </div>
              <div className="inbox-inner source-message">
                <dl>
                  <div>
                    <dt>From</dt>
                    <dd>
                      {source.sender} · {source.company}
                    </dd>
                  </div>
                  <div>
                    <dt>Received</dt>
                    <dd>
                      {shortDate(source.received)}, {time(source.received)} MYT
                    </dd>
                  </div>
                  <div>
                    <dt>Subject</dt>
                    <dd>{source.subject}</dd>
                  </div>
                </dl>
                <blockquote>{source.excerpt}</blockquote>
                <p className="subtext">
                  This is a static sample, not a received email.
                </p>
              </div>
            </section>
          </div>
        )}
      </div>
    </>
  );
}
