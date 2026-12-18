import { useState } from "react";
import type { Commit } from "../../common/ui";
import type {
  CVVersion,
  Submission,
  SubmissionDraft,
} from "../../repositories/cv";
import type { Application } from "../../repositories/model";
import {
  useCvHistoryQuery,
  useCvVersionsQuery,
  useWorkspaceQuery,
} from "../../repositories/workspace";

type Selection = { id: string; version: number; keep?: boolean };

export function useCVSelection(enabled: boolean, prior?: Submission) {
  const list = useCvVersionsQuery(
    { status: "active", search: "" },
    { skip: !enabled, refetchOnMountOrArgChange: true },
  );
  const [request] = useState(() => crypto.randomUUID());
  const [selection, setSelection] = useState<Selection | undefined>(
    prior ? { id: prior.cv_version_id, version: 1, keep: true } : undefined,
  );
  const [date, setDate] = useState(prior?.submitted_on ?? "");
  const current = list.currentData?.find((row) => row.id === selection?.id);
  const valid =
    selection?.keep ||
    (!list.isFetching &&
      !list.isError &&
      !!current &&
      current.version === selection?.version &&
      !current.retired);
  const payload: SubmissionDraft | undefined =
    selection && date && valid
      ? {
          id: request,
          cv_version_id: selection.id,
          cv_revision: selection.version,
          submitted_on: date,
          ...(prior ? { corrects_id: prior.id } : {}),
        }
      : undefined;
  function select(row?: CVVersion) {
    setSelection(row ? { id: row.id, version: row.version } : undefined);
  }
  function keep() {
    if (prior)
      setSelection({ id: prior.cv_version_id, version: 1, keep: true });
  }
  return { list, date, setDate, selection, select, keep, valid, payload };
}

type Editor = { revision: number; prior?: Submission };

export function useCVSubmissions(record: Application, commit: Commit) {
  const history = useCvHistoryQuery(record.id, {
    refetchOnMountOrArgChange: true,
  });
  const [editor, setEditor] = useState<Editor>();
  const [notice, setNotice] = useState("");
  const workspace = useWorkspaceQuery();
  const [refreshFailed, setRefreshFailed] = useState(false);
  const destination = history.currentData;
  const mismatch =
    destination !== undefined &&
    record.version !== undefined &&
    record.version !== destination.version;
  async function refresh() {
    setRefreshFailed(false);
    const results = await Promise.all([workspace.refetch(), history.refetch()]);
    setRefreshFailed(results.some((result) => result.isError));
  }
  const ready =
    !!destination &&
    !history.isFetching &&
    !history.isError &&
    !workspace.isFetching &&
    !workspace.isError &&
    !mismatch;
  function open(prior?: Submission) {
    if (destination && ready) {
      setNotice("");
      setEditor({ revision: destination.version, prior });
    }
  }
  function close() {
    setEditor(undefined);
  }
  async function save(draft: SubmissionDraft) {
    if (!editor || !ready || destination.version !== editor.revision)
      return false;
    const message = editor.prior
      ? "CV association corrected."
      : "CV submission recorded.";
    const done = await commit(
      { type: "cv-submit", id: record.id, version: editor.revision, draft },
      message,
    );
    if (done) {
      close();
      setNotice(message);
    }
    return done;
  }
  return {
    state: {
      history,
      destination,
      editor,
      notice,
      ready,
      mismatch,
      refreshFailed,
      workspaceError: workspace.isError,
      refreshing: history.isFetching || workspace.isFetching,
    },
    events: { open, close, save, refresh },
  };
}
