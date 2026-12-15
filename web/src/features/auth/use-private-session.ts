import { useCallback, useEffect, useRef, useState } from "react";
import type { OwnerSession } from "../../repositories/session";
import { endSession, readSession } from "../../repositories/session";

type View =
  | {
      phase:
        "loading" | "anonymous" | "unavailable" | "ending" | "logout-failed";
    }
  | { phase: "ready"; session: OwnerSession };

const notices: Readonly<Record<string, string>> = {
  denied:
    "This account was not authorised or the sign-in link expired. Try again with the owner account.",
  configuration:
    "No owner has been configured. Ask the administrator to complete local enrolment.",
  unavailable: "Google sign-in is temporarily unavailable. Try again later.",
};

export function usePrivateSession() {
  const [view, setView] = useState<View>({ phase: "loading" });
  const [notice, setNotice] = useState(() => {
    const value = new URLSearchParams(window.location.search).get("signin");
    return value && Object.hasOwn(notices, value) ? notices[value] : "";
  });
  const pending = useRef<AbortController | null>(null);
  const logoutBusy = useRef(false);
  const logoutToken = useRef<string | null>(null);
  const confirmedExpiry = useRef(0);
  const seenSession = useRef(false);
  const expire = useCallback(() => {
    if (logoutToken.current) return;
    pending.current?.abort();
    confirmedExpiry.current = 0;
    seenSession.current = false;
    setNotice("Your session ended. Sign in again.");
    setView({ phase: "anonymous" });
  }, []);
  const check = useCallback(async () => {
    if (confirmedExpiry.current && confirmedExpiry.current <= Date.now()) {
      expire();
      return;
    }
    if (
      logoutToken.current ||
      (pending.current && !pending.current.signal.aborted)
    )
      return;
    const controller = new AbortController();
    pending.current = controller;
    try {
      const session = await readSession(controller.signal);
      if (controller.signal.aborted) return;
      if (!session || Date.parse(session.expires_at) <= Date.now()) {
        if (seenSession.current) expire();
        else setView({ phase: "anonymous" });
        return;
      }
      confirmedExpiry.current = Date.parse(session.expires_at);
      seenSession.current = true;
      setView({ phase: "ready", session });
    } catch {
      if (!controller.signal.aborted) setView({ phase: "unavailable" });
    } finally {
      if (pending.current === controller) pending.current = null;
    }
  }, [expire]);
  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.has("signin")) {
      url.searchParams.delete("signin");
      window.history.replaceState(null, "", url);
    }
    const refresh = () => {
      if (!document.hidden) void check();
    };
    void check();
    const timer = window.setInterval(refresh, 30_000);
    window.addEventListener("focus", refresh);
    window.addEventListener("pageshow", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      pending.current?.abort();
      clearInterval(timer);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("pageshow", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [check]);
  const expiration = view.phase === "ready" ? view.session.expires_at : null;
  useEffect(() => {
    if (!expiration) return;
    const timer = window.setTimeout(
      expire,
      Math.max(Date.parse(expiration) - Date.now(), 0),
    );
    return () => clearTimeout(timer);
  }, [expire, expiration]);

  const logout = async () => {
    if (logoutBusy.current) return;
    const token =
      logoutToken.current ??
      (view.phase === "ready" ? view.session.csrf_token : null);
    if (!token) return;
    logoutToken.current = token;
    logoutBusy.current = true;
    pending.current?.abort();
    confirmedExpiry.current = 0;
    setView({ phase: "ending" });
    setNotice("");
    try {
      await endSession(token);
      logoutToken.current = null;
      seenSession.current = false;
      setView({ phase: "anonymous" });
    } catch {
      setView({ phase: "logout-failed" });
    } finally {
      logoutBusy.current = false;
    }
  };
  return { view, notice, expire, logout, check };
}
