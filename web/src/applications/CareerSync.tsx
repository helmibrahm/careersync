import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { Provider } from "react-redux";
import type { Commit } from "../common/ui";
import {
  ApplicationDetail,
  ApplicationEditor,
} from "../features/applications/ApplicationDialogs";
import { Calendar, EventDetail } from "../features/calendar/Calendar";
import { SmartInbox } from "../features/inbox/SmartInbox";
import { Integrations } from "../features/integrations/Integrations";
import { Today } from "../features/today/Today";
import {
  makeStore,
  useChangeMutation,
  useWorkspaceQuery,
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

function WorkspaceApp() {
  const [page, setPage] = useState(getPage);
  const [overlay, setOverlay] = useState<Overlay | null>(null);
  const opener = useRef<HTMLElement | null>(null);
  const [feedback, setFeedback] = useState({
    message: "",
    error: false,
    seq: 0,
  });
  const { data, isError, refetch } = useWorkspaceQuery();
  const [change] = useChangeMutation({ selectFromResult: () => ({}) });
  const commit = useCallback<Commit>(
    async (command, success) => {
      try {
        await change(command).unwrap();
        setFeedback((item) => ({
          message: success,
          error: false,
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
    >
      {isError ? (
        <div className="empty" role="alert">
          <p>The demo workspace could not load.</p>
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
      ) : !data ? (
        <p role="status" className="empty">
          Loading demo workspace…
        </p>
      ) : (
        <>
          {page === "today" && (
            <Today
              workspace={data}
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
          {page === "inbox" && (
            <SmartInbox workspace={data} open={openRecord} commit={commit} />
          )}
          {page === "calendar" && (
            <Calendar events={data.events} open={openEvent} />
          )}
          {page === "integrations" && <Integrations />}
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
          close={close}
          edit={() => setOverlay({ kind: "edit", id: record.id })}
          commit={commit}
        />
      )}
      {(overlay?.kind === "new" || (overlay?.kind === "edit" && record)) && (
        <ApplicationEditor
          key={record?.id ?? "new"}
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

export function CareerSync() {
  const [store] = useState(makeStore);
  return (
    <Provider store={store}>
      <WorkspaceApp />
    </Provider>
  );
}
