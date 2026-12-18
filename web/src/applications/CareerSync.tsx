import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { Provider } from "react-redux";
import type { Commit } from "../common/ui";
import {
  ApplicationDetail,
  ApplicationEditor,
} from "../features/applications/ApplicationDialogs";
import { SignIn } from "../features/auth/SignIn";
import { usePrivateSession } from "../features/auth/use-private-session";
import { privateCRMTransport } from "../repositories/local-crm";
import { CVLibrary } from "../features/cv-library/CVLibrary";
import { Calendar, EventDetail } from "../features/calendar/Calendar";
import { SmartInbox } from "../features/inbox/SmartInbox";
import { GmailInbox } from "../features/inbox/GmailInbox";
import { Integrations } from "../features/integrations/Integrations";
import { Today } from "../features/today/Today";
import {
  makeStore,
  useChangeMutation,
  useWorkspaceQuery,
  workspaceApi,
} from "../repositories/workspace";
import { CommandSearch } from "./CommandSearch";
import { getPage } from "./navigation";
import type { Page } from "./navigation";
import { Shell } from "./Shell";

type Overlay =
  | { kind: "search" | "new" }
  | { kind: "detail" | "edit" | "event"; id: string };

const ApplicationsWorkspace = lazy(async () => ({
  default: (await import("../features/applications/ApplicationsWorkspace"))
    .ApplicationsWorkspace,
}));

type Account = { label: string; pending: boolean; logout: () => void };

function WorkspaceApp({
  local,
  account,
}: {
  local: boolean;
  account?: Account;
}) {
  const [page, setPage] = useState(getPage);
  const [overlay, setOverlay] = useState<Overlay | null>(null);
  const opener = useRef<HTMLElement | null>(null);
  const [feedback, setFeedback] = useState({
    message: "",
    error: false,
    seq: 0,
  });
  const { data, isError, isFetching, refetch } = useWorkspaceQuery(undefined, {
    pollingInterval: local && page === "today" && !overlay ? 60_000 : 0,
  });
  const previousPage = useRef(page);
  useEffect(() => {
    const returningToToday =
      previousPage.current !== "today" && page === "today";
    previousPage.current = page;
    if (local && returningToToday) void refetch();
  }, [local, page, refetch]);
  const [change] = useChangeMutation({ selectFromResult: () => ({}) });
  const workspaceReady = !isError && !isFetching;
  const canWrite = useRef(!local);
  useLayoutEffect(() => {
    // Keep the commit callback stable: table cell definitions retain open drafts.
    canWrite.current = !local || Boolean(data && workspaceReady);
  }, [data, workspaceReady, local]);
  const commit = useCallback<Commit>(
    async (command, success) => {
      try {
        if (!canWrite.current)
          throw new Error(
            "Wait for the local workspace to refresh before making changes.",
          );
        const result = await change(command).unwrap();
        setFeedback((item) => ({
          message: result.refreshFailed
            ? "Saved to the database. Refresh the workspace to see the change."
            : success,
          error: result.refreshFailed,
          seq: item.seq + 1,
        }));
        return true;
      } catch (error) {
        const message =
          typeof error === "object" &&
          error !== null &&
          "message" in error &&
          typeof error.message === "string"
            ? error.message
            : "Change could not be saved.";
        setFeedback((item) => ({ message, error: true, seq: item.seq + 1 }));
        return false;
      }
    },
    [change],
  );
  useEffect(() => {
    if (feedback.error || !feedback.message) return;
    const token = window.setTimeout(
      () =>
        setFeedback((item) =>
          item.seq === feedback.seq ? { ...item, message: "" } : item,
        ),
      3600,
    );
    return () => window.clearTimeout(token);
  }, [feedback]);
  const begin = useCallback((next: Overlay) => {
    opener.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    setOverlay(next);
  }, []);
  const close = useCallback(() => {
    setOverlay(null);
    const previous = opener.current;
    opener.current = null;
    requestAnimationFrame(() => {
      const focus =
        previous && previous.isConnected && previous !== document.body
          ? previous
          : document.getElementById("search-trigger");
      focus?.focus();
    });
  }, []);
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (
        !(event.ctrlKey || event.metaKey) ||
        event.altKey ||
        event.key.toLowerCase() !== "k"
      )
        return;
      event.preventDefault();
      if (!overlay && !document.querySelector('[role="dialog"]'))
        begin({ kind: "search" });
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [begin, overlay]);
  function focusMain() {
    requestAnimationFrame(() => {
      document.getElementById("main-content")?.focus({ preventScroll: true });
      if (document.scrollingElement) document.scrollingElement.scrollTop = 0;
    });
  }
  const navigate = useCallback((next: Page, keepFocus = false) => {
    if (getPage() === next) return;
    window.history.pushState(null, "", `#${next}`);
    setPage(next);
    setFeedback((item) => ({ ...item, message: "" }));
    if (!keepFocus) focusMain();
  }, []);
  useEffect(() => {
    const update = () => {
      setPage(getPage());
      setFeedback((item) => ({ ...item, message: "" }));
      focusMain();
    };
    window.addEventListener("hashchange", update);
    window.addEventListener("popstate", update);
    return () => {
      window.removeEventListener("hashchange", update);
      window.removeEventListener("popstate", update);
    };
  }, []);
  const openRecord = useCallback(
    (id: string) => begin({ kind: "detail", id }),
    [begin],
  );
  const edit = useCallback(
    (id: string) => begin({ kind: "edit", id }),
    [begin],
  );
  const create = useCallback(() => begin({ kind: "new" }), [begin]);
  const openEvent = useCallback(
    (id: string) => begin({ kind: "event", id }),
    [begin],
  );
  const record =
    overlay && "id" in overlay
      ? data?.records.find((item) => item.id === overlay.id)
      : undefined;
  const event =
    overlay?.kind === "event"
      ? data?.events.find((item) => item.id === overlay.id)
      : undefined;
  return (
    <Shell
      page={page}
      navigate={navigate}
      search={() => begin({ kind: "search" })}
      create={create}
      feedback={feedback}
      local={local}
      account={account}
    >
      {isError && (
        <div className="empty" role="alert">
          <p>
            {data
              ? "Showing the last loaded records. Refresh before making changes."
              : local
                ? account
                  ? "The private workspace could not load. Check the backend and retry."
                  : "The local database workspace could not load. Check the backend and retry."
                : "The demo workspace could not load."}
          </p>
          <button
            type="button"
            className="button secondary"
            onClick={() => {
              void refetch();
            }}
          >
            Try again
          </button>
        </div>
      )}
      {!data ? (
        !isError && (
          <p role="status" className="empty">
            {local
              ? account
                ? "Loading private workspace…"
                : "Loading local database workspace…"
              : "Loading demo workspace…"}
          </p>
        )
      ) : (
        <>
          {page === "today" && (
            <Today
              workspace={data}
              privateWorkspace={Boolean(account)}
              integrationsLink={
                import.meta.env.VITE_CAREERSYNC_MODE !== "production"
              }
              openRecord={openRecord}
              openEvent={openEvent}
              commit={commit}
            />
          )}
          {(page === "applications" || page === "pipeline") && (
            <Suspense
              fallback={
                <p role="status" className="empty">
                  Loading applications…
                </p>
              }
            >
              <ApplicationsWorkspace
                view={page}
                show={(view) => navigate(view, true)}
                records={data.records}
                open={openRecord}
                edit={edit}
                commit={commit}
              />
            </Suspense>
          )}
          {local && page === "calendar" && (
            <p className="empty">
              Provider features are unavailable in this workspace.
            </p>
          )}
          {local && page === "inbox" && (
            <GmailInbox
              fixtures={!account}
              records={data.records}
              workspaceReady={workspaceReady}
              open={openRecord}
            />
          )}
          {!local && page === "inbox" && (
            <SmartInbox workspace={data} open={openRecord} commit={commit} />
          )}
          {!local && page === "calendar" && (
            <Calendar events={data.events} open={openEvent} />
          )}
          {page === "cv-library" && <CVLibrary openApplication={openRecord} />}
          {page === "integrations" && (
            <Integrations database={local} fixtures={local && !account} />
          )}
        </>
      )}
      {overlay?.kind === "search" && (
        <CommandSearch
          records={data?.records ?? []}
          close={close}
          navigate={(next) => {
            if (next === page) close();
            else {
              setOverlay(null);
              opener.current = null;
              navigate(next);
            }
          }}
          openRecord={(id) => setOverlay({ kind: "detail", id })}
        />
      )}
      {overlay?.kind === "detail" && record && (
        <ApplicationDetail
          key={record.id}
          record={record}
          stageChangeDisabled={local && !workspaceReady}
          taskZone={data?.localToday?.zone}
          close={close}
          edit={() => setOverlay({ kind: "edit", id: record.id })}
          commit={commit}
        />
      )}
      {(overlay?.kind === "new" || (overlay?.kind === "edit" && record)) && (
        <ApplicationEditor
          key={record?.id ?? "new"}
          local={local}
          record={record}
          close={close}
          commit={commit}
        />
      )}
      {event && (
        <EventDetail
          event={event}
          close={close}
          openRelated={() => setOverlay({ kind: "detail", id: event.recordId })}
        />
      )}
    </Shell>
  );
}

function UnauthenticatedMode() {
  const [local] = useState(
    () =>
      import.meta.env.DEV &&
      new URLSearchParams(window.location.search).get("mode") === "local",
  );
  const [store] = useState(() => makeStore(local ? "local" : "demo"));
  return (
    <Provider store={store}>
      <WorkspaceApp local={local} />
    </Provider>
  );
}

function PrivateWorkspace({
  account,
  csrf,
  expire,
  notice,
}: {
  account: Account;
  csrf: string;
  expire: () => void;
  notice: string;
}) {
  const [store] = useState(() =>
    makeStore("local", privateCRMTransport(csrf, expire)),
  );
  useEffect(
    () => () => {
      for (const operation of [
        ...store.dispatch(workspaceApi.util.getRunningQueriesThunk()),
        ...store.dispatch(workspaceApi.util.getRunningMutationsThunk()),
      ])
        operation.abort();
      store.dispatch(workspaceApi.util.resetApiState());
    },
    [store],
  );
  return (
    <Provider store={store}>
      {notice && (
        <p className="auth-workspace-notice" role="alert">
          {notice}
        </p>
      )}
      <WorkspaceApp local account={account} />
    </Provider>
  );
}

function PrivateMode() {
  const { view, notice, expire, logout, check } = usePrivateSession();
  if (view.phase !== "ready")
    return (
      <SignIn
        loading={view.phase === "loading"}
        unavailable={view.phase === "unavailable"}
        notice={notice}
        ending={view.phase === "ending"}
        logoutFailed={view.phase === "logout-failed"}
        retry={() => void (view.phase === "logout-failed" ? logout() : check())}
      />
    );
  return (
    <PrivateWorkspace
      key={view.session.csrf_token}
      account={{
        label: view.session.account,
        pending: false,
        logout: () => void logout(),
      }}
      csrf={view.session.csrf_token}
      expire={expire}
      notice={notice}
    />
  );
}

export function CareerSync() {
  const mode = import.meta.env.VITE_CAREERSYNC_MODE as string | undefined;
  if (mode === "private" || mode === "production") return <PrivateMode />;
  if (mode !== undefined && mode !== "demo")
    return (
      <SignIn unavailable notice="" retry={() => window.location.reload()} />
    );
  return <UnauthenticatedMode />;
}
