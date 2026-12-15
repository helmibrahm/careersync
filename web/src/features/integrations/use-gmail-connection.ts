import { useEffect, useRef, useState } from "react";
import type {
  GmailConnectionCommand,
  GmailStatus,
} from "../../repositories/gmail";
import {
  useGmailConnectionCommandMutation,
  useGmailConnectionQuery,
} from "../../repositories/workspace";

const messages: Record<GmailStatus, string> = {
  not_configured: "Not configured",
  not_connected: "Not connected",
  connecting: "Connecting",
  connected: "Connected",
  synchronising: "Synchronising",
  sync_failed: "Sync failed",
  reconnect_required: "Reconnection required",
  disconnected: "Disconnected",
};

export function useGmailConnection(enabled: boolean) {
  const query = useGmailConnectionQuery(undefined, {
    skip: !enabled,
    refetchOnMountOrArgChange: true,
    pollingInterval: enabled ? 5000 : 0,
  });
  const [mutate] = useGmailConnectionCommandMutation({
    selectFromResult: () => ({}),
  });
  const pending = useRef<GmailConnectionCommand | null>(null);
  const syncPending = useRef(false);
  const cancellingSync = useRef(false);
  const [active, setActive] = useState<GmailConnectionCommand | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [feedback, setFeedback] = useState("");
  const data = query.isError ? undefined : query.data;
  const status =
    syncing && data?.can_disconnect
      ? "synchronising"
      : active === "connect"
        ? "connecting"
        : data?.status;
  const label = status
    ? messages[status]
    : query.isError
      ? "Unavailable"
      : "Checking…";
  const writable = Boolean(data && !query.isFetching && !active && !syncing);
  const canDisconnect = Boolean(data?.can_disconnect && !active);
  useEffect(() => {
    if (!enabled) return;
    const url = new URL(window.location.href);
    if (url.searchParams.has("gmail")) {
      url.searchParams.delete("gmail");
      window.history.replaceState(window.history.state, "", url);
    }
  }, [enabled]);

  async function perform(command: GmailConnectionCommand) {
    if (command === "sync") {
      if (!writable || pending.current || syncPending.current) return;
      syncPending.current = true;
      cancellingSync.current = false;
      setSyncing(true);
      setFeedback("");
      try {
        await mutate("sync").unwrap();
      } catch {
        if (!cancellingSync.current) reportUnconfirmed();
      } finally {
        syncPending.current = false;
        setSyncing(false);
      }
      return;
    }
    if (
      !(command === "disconnect" ? canDisconnect : writable) ||
      pending.current
    )
      return;
    pending.current = command;
    if (command === "disconnect") cancellingSync.current = syncPending.current;
    setActive(command);
    setFeedback("");
    try {
      const result = await mutate(command).unwrap();
      if (command === "connect") {
        const url = new URL(result?.authorization_url ?? "");
        if (
          url.origin !== "https://accounts.google.com" ||
          url.pathname !== "/o/oauth2/v2/auth" ||
          url.username ||
          url.password
        )
          throw new Error("Unexpected authorization destination");
        window.location.assign(url);
      } else if (command === "delete-imports") {
        setFeedback("Imported Gmail data deleted. CRM records were kept.");
      }
    } catch {
      reportUnconfirmed();
    } finally {
      pending.current = null;
      setActive(null);
    }
  }
  function reportUnconfirmed() {
    setFeedback(
      "The Gmail request could not be confirmed. Check the current status before retrying.",
    );
  }
  return {
    data,
    label,
    status,
    writable,
    canDisconnect,
    active,
    feedback,
    perform,
    retry: query.refetch,
    unavailable: query.isError,
  };
}
