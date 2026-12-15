export type GmailReviewItem = {
  id: string;
  received_at: string;
  direction: "incoming" | "sent";
  status: "pending" | "approved" | "dismissed" | "corrected";
  decided_at: string | null;
  details: Record<string, string> & { event: string };
  suggested_application_id: string | null;
  related_application_id: string | null;
};

export type GmailReviewPage = {
  connected: boolean;
  last_sync_at: string | null;
  items: GmailReviewItem[];
};

export type GmailCommand =
  | { kind: "fixtures" }
  | {
      kind: "decision";
      id: string;
      decision: "approved" | "dismissed" | "corrected";
      target?: string;
      apply?: boolean;
      version?: number;
    };

export type GmailResult = { added: number; recovered: boolean } | null;

export type GmailStatus =
  | "not_configured"
  | "not_connected"
  | "connecting"
  | "connected"
  | "synchronising"
  | "sync_failed"
  | "reconnect_required"
  | "disconnected";

export type GmailConnection = {
  status: GmailStatus;
  last_success_at: string | null;
  processed: number;
  added: number;
  error: string | null;
  revocation: "confirmed" | "unconfirmed" | "pending" | "manual" | null;
  can_connect: boolean;
  can_disconnect: boolean;
  can_delete: boolean;
};

export type GmailConnectionCommand =
  "connect" | "sync" | "disconnect" | "confirm-removal" | "delete-imports";
export type GmailAuthorization = { authorization_url: string };
