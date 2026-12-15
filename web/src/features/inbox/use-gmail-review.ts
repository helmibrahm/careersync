import { useState } from "react";
import type { GmailCommand } from "../../repositories/gmail";
import {
  useGmailCommandMutation,
  useGmailReviewQuery,
} from "../../repositories/workspace";

export function useGmailReview() {
  const [id, select] = useState<string>();
  const query = useGmailReviewQuery();
  const [send, mutation] = useGmailCommandMutation();
  const [feedback, setFeedback] = useState("");
  const items = query.data?.items ?? [];
  const selected = items.find((item) => item.id === id);
  const busy = query.isFetching || mutation.isLoading;
  async function perform(command: GmailCommand) {
    if (busy || !query.data || query.isError) return;
    setFeedback("");
    try {
      const result = await send(command).unwrap();
      setFeedback(
        result ? `${result.added} new fictional proposals.` : "Decision saved.",
      );
    } catch (error) {
      if (
        typeof error === "object" &&
        error &&
        "stale" in error &&
        error.stale === true
      ) {
        setFeedback("Application changed. Select it again after refresh.");
        return "stale" as const;
      }
    }
  }
  return {
    state: {
      query,
      items,
      selected,
      busy,
      feedback,
      failed: mutation.isError && !feedback,
    },
    events: { select, perform },
  };
}
