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
  connected: false;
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
