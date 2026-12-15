import { useRef, useState } from "react";
import { Modal } from "../../common/Modal";
import { useGmailConnection } from "./use-gmail-connection";

const errors: Record<string, string> = {
  connection_failed:
    "Gmail authorisation was not completed. Try again with the enrolled owner’s Google account.",
  sync_failed:
    "The latest sync did not finish. The previous checkpoint was kept. Try again.",
  sync_interrupted: "The previous sync was interrupted. You can retry it.",
  reconnect_required:
    "The Gmail grant expired, was revoked or could not be read. Reconnect to continue.",
};

export function GmailConnectionControls({
  connection,
}: {
  connection: ReturnType<typeof useGmailConnection>;
}) {
  const {
    data,
    writable,
    canDisconnect,
    active,
    feedback,
    perform,
    retry,
    unavailable,
  } = connection;
  const [confirming, setConfirming] = useState(false);
  const remove = useRef<HTMLButtonElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  function close(removed = false) {
    setConfirming(false);
    requestAnimationFrame(() =>
      (removed ? heading.current : remove.current)?.focus(),
    );
  }
  return (
    <div className="gmail-settings">
      <p>
        Google grants read-only access to the mailbox, not just to recruitment
        messages. CareerSync only looks at selected incoming and sent mail from
        the past 30 days. Sync is manual and cannot send or modify mail.
      </p>
      {data && (
        <p className="subtext">
          {data.last_success_at
            ? `Last successful sync: ${new Date(data.last_success_at).toLocaleString()} · ${data.processed} processed · ${data.added} new proposals`
            : "No successful sync yet."}
        </p>
      )}
      {data?.error && errors[data.error] && (
        <p className="form-error" role="alert">
          {errors[data.error]}
        </p>
      )}
      {data?.revocation === "unconfirmed" && (
        <p className="form-error" role="status">
          No Gmail sync is active. Google revocation couldn’t be confirmed.
          Remove the dedicated integration in the Google Account used for
          consent, then confirm here to reconnect.
        </p>
      )}
      {data?.revocation === "confirmed" && (
        <p className="subtext">Google confirmed revocation.</p>
      )}
      {data?.revocation === "manual" && (
        <p className="subtext">You confirmed removal in your Google Account.</p>
      )}
      {data?.revocation === "pending" && (
        <p className="subtext" role="status">
          Gmail stopped locally. Checking revocation with Google…
        </p>
      )}
      {unavailable && (
        <p className="form-error" role="alert">
          The connection status is unavailable.{" "}
          <button
            type="button"
            className="text-link"
            onClick={() => void retry()}
          >
            Retry
          </button>
        </p>
      )}
      {feedback && (
        <p className="subtext" role="status">
          {feedback}
        </p>
      )}
      <div
        className="gmail-settings-actions"
        aria-label="Gmail connection actions"
      >
        {data?.can_connect && (
          <button
            type="button"
            className="button primary"
            disabled={!writable}
            onClick={() => void perform("connect")}
          >
            {data.status === "reconnect_required"
              ? "Reconnect Gmail"
              : "Connect Gmail"}
          </button>
        )}
        {data &&
          ["connected", "sync_failed", "synchronising"].includes(
            data.status,
          ) && (
            <button
              type="button"
              className="button primary"
              disabled={!writable || data.status === "synchronising"}
              onClick={() => void perform("sync")}
            >
              Sync now
            </button>
          )}
        {data?.can_disconnect && (
          <button
            type="button"
            className="button secondary"
            disabled={!canDisconnect}
            onClick={() => void perform("disconnect")}
          >
            {data.status === "connecting"
              ? "Cancel connection"
              : active === "disconnect"
                ? "Disconnecting…"
                : "Disconnect Gmail"}
          </button>
        )}
        {data?.revocation === "unconfirmed" && (
          <button
            type="button"
            className="button secondary"
            disabled={!writable}
            onClick={() => void perform("confirm-removal")}
          >
            I removed Gmail access in Google
          </button>
        )}
      </div>
      <div className="gmail-retention">
        <h4 tabIndex={-1} ref={heading}>
          Data retention
        </h4>
        <p>
          CareerSync keeps extracted recruitment fields, review decisions and
          sync records. It does not keep message bodies, attachments or Google
          access tokens. Proposals expire 30 days after the message date.
          Disconnect stops access but does not delete imports.
        </p>
        <details className="gmail-privacy">
          <summary>Google data use</summary>
          <p>
            Gmail data is used only to propose recruitment updates for your
            review in CareerSync. It isn’t sold, shared with external AI, or
            sent to another integration. CareerSync’s use of information
            received from Google Workspace scopes adheres to the Google API
            Services User Data Policy, including the Limited Use requirements.
          </p>
        </details>
        <button
          type="button"
          ref={remove}
          className="button secondary"
          disabled={!writable || !data?.can_delete}
          onClick={() => setConfirming(true)}
        >
          Delete imported data
        </button>
      </div>
      {confirming && (
        <Modal
          title="Delete imported Gmail data?"
          description="This removes imported proposals, review decisions and sync records. CRM records are kept, including applications or tasks you explicitly created from a proposal. It does not delete Gmail messages."
          close={close}
          initialFocus="[data-cancel]"
        >
          <div className="gmail-settings-actions gmail-delete-actions">
            <button
              type="button"
              className="button secondary"
              data-cancel
              onClick={() => close()}
            >
              Cancel
            </button>
            <button
              type="button"
              className="button primary"
              disabled={!writable || !data?.can_delete}
              onClick={() => {
                close(true);
                void perform("delete-imports");
              }}
            >
              Confirm deletion
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
