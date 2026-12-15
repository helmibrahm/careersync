import { useEffect, useState } from "react";
import type { GmailCommand } from "../../repositories/gmail";
import {
  useGmailCommandMutation,
  useGmailReviewQuery,
} from "../../repositories/workspace";

export function useGmailReview(fixtures: boolean) {
  const [id, select] = useState<string>();
  const query = useGmailReviewQuery(undefined, {
    pollingInterval: fixtures ? 0 : 15_000,
    refetchOnMountOrArgChange: !fixtures,
  });
  const { refetch } = query;
  useEffect(() => {
    if (fixtures) return;
    const refresh = () => void refetch();
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [fixtures, refetch]);
  const [send, mutation] = useGmailCommandMutation();
  const [feedback, setFeedback] = useState("");
  const available = !!query.data && !query.isError && !query.error;
  const items = (fixtures || available ? query.data?.items : undefined) ?? [];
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
      available,
      items,
      selected,
      busy,
      feedback,
      failed: mutation.isError && !feedback,
    },
    events: { select, perform },
  };
}
