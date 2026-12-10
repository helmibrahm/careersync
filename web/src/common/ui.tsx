import { ArrowUpRight, Check, Pencil, X } from "lucide-react";
import { useRef, useState } from "react";
import type { Application, Change, Stage } from "../repositories/model";
export type Commit = (change: Change, success: string) => Promise<boolean>;
export type OpenRecord = (id: string) => void;
export type OpenEvent = (id: string) => void;
export function Badge({
  children,
  tone = "neutral",
}: {
  children: string;
  tone?: "neutral" | "sage" | "amber";
}) {
  return (
    <span className={`badge ${tone}`}>
      <span className="badge-dot" aria-hidden="true" />
      {children}
    </span>
  );
}
export function StageBadge({ stage }: { stage: Stage }) {
  return (
    <Badge
      tone={
        stage === "Interview" || stage === "Offer"
          ? "sage"
          : stage === "Wishlist"
            ? "amber"
            : "neutral"
      }
    >
      {stage}
    </Badge>
  );
}
export function PageHeading({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <header className="page-heading">
      <div>
        <h1>{title}</h1>
        <p>{description}</p>
      </div>
      {action}
    </header>
  );
}
export function OpenRecordButton({
  record,
  open,
}: {
  record: Application;
  open: OpenRecord;
}) {
  return (
    <button
      type="button"
      className="record-link"
      onClick={() => open(record.id)}
    >
      {record.role}
      <ArrowUpRight size={13} aria-hidden="true" />
    </button>
  );
}
export function InlineAction({
  record,
  commit,
  onTriggerRemoved,
}: {
  record: Application;
  commit: Commit;
  onTriggerRemoved?: () => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const end = () => {
    setDraft(null);
    setError(false);
    requestAnimationFrame(() => {
      if (button.current?.isConnected) button.current.focus();
      else onTriggerRemoved?.();
    });
  };
  if (record.archived) return <span>{record.nextAction || "—"}</span>;
  return (
    <div className="inline-action">
      <button
        type="button"
        hidden={draft !== null}
        ref={button}
        className="inline-trigger"
        aria-label={`Edit next action for ${record.role}`}
        onClick={() => setDraft(record.nextAction)}
      >
        <span>{record.nextAction || "Set next action"}</span>
        <Pencil size={13} aria-hidden="true" />
      </button>
      {draft !== null && (
        <form
          className="inline-form"
          onSubmit={async (event) => {
            event.preventDefault();
            if (busy) return;
            setBusy(true);
            const ok = await commit(
              { type: "action", id: record.id, nextAction: draft },
              "Next action saved.",
            );
            setBusy(false);
            if (ok) end();
            else setError(true);
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape" && !busy) {
              event.stopPropagation();
              end();
            }
          }}
        >
          <input
            aria-label={`Next action for ${record.role}`}
            value={draft}
            maxLength={120}
            onChange={(event) => setDraft(event.target.value)}
            autoFocus
            aria-invalid={error || undefined}
          />
          <button
            type="submit"
            className="icon-button"
            disabled={busy}
            aria-label="Save next action"
          >
            <Check size={15} />
          </button>
          <button
            type="button"
            className="icon-button"
            disabled={busy}
            aria-label="Cancel next action"
            onClick={end}
          >
            <X size={15} />
          </button>
          {error && <span role="alert">Could not save this action.</span>}
        </form>
      )}
    </div>
  );
}
