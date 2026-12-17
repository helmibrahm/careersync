import type { Application } from "./model";
import type { localCRMTransport } from "./local-crm";

export type CVMetadata = {
  name: string;
  label: string;
  category: string;
  filename: string;
  notes: string;
};
export type CVVersion = CVMetadata & {
  id: string;
  version: number;
  retired: boolean;
  predecessor_id: string | null;
  created_at: string;
  updated_at: string;
  application_count: number;
};
export type CVFilter = { search: string; status: "all" | "active" | "retired" };
export type CVWrite =
  | { kind: "create"; metadata: CVMetadata; predecessor?: string }
  | {
      kind: "edit";
      target: CVVersion;
      changes: Partial<CVMetadata & { retired: boolean }>;
    };
export type SubmissionDraft = {
  id: string;
  cv_version_id: string;
  cv_revision: number;
  submitted_on: string;
  corrects_id?: string;
};
export type Submission = Omit<SubmissionDraft, "cv_revision" | "corrects_id"> &
  Omit<CVMetadata, "notes"> & {
    corrects_id: string | null;
    recorded_at: string;
    superseded_at: string | null;
    retired: boolean;
  };
export type CVHistory = { version: number; items: Submission[] };
export type CVApplication = Pick<
  Application,
  "id" | "role" | "company" | "archived"
>;
type Transport = typeof localCRMTransport;
type Page<T> = { items: T[]; next_cursor: string | null };

export const cvPath = (id: string) => `/cv-versions/${encodeURIComponent(id)}`;
export const submissionPath = (app: string) =>
  `/applications/${encodeURIComponent(app)}/cv-submissions`;

export async function cvPages<T>(
  send: Transport,
  path: string,
  options: Record<string, string>,
  signal: AbortSignal,
) {
  const query = new URLSearchParams({ ...options, limit: "100" });
  const items: T[] = [];
  for (let page = 0; page < 50; page++) {
    const result = await send<Page<T>>(`${path}?${query}`, signal);
    items.push(...result.items);
    if (!result.next_cursor) return items;
    query.set("cursor", result.next_cursor);
  }
  throw new Error("Too many matching records. Narrow your search.");
}

export class DemoCV {
  private versions = new Map<string, CVVersion>();
  private records = new Map<string, Submission[]>();
  private requests = new Map<string, string>();

  history(app: string, version: number): CVHistory {
    return {
      version,
      items: (this.records.get(app) ?? [])
        .map((row) => ({
          ...row,
          retired: this.versions.get(row.cv_version_id)?.retired ?? false,
        }))
        .sort(
          (a, b) =>
            b.submitted_on.localeCompare(a.submitted_on) ||
            b.recorded_at.localeCompare(a.recorded_at),
        ),
    };
  }

  associated(id: string, applications: Application[]): CVApplication[] {
    return applications
      .filter((app) =>
        this.records
          .get(app.id)
          ?.some((row) => !row.superseded_at && row.cv_version_id === id),
      )
      .map(({ id, role, company, archived }) => ({
        id,
        role,
        company,
        archived,
      }));
  }

  list(filter: CVFilter, applications: Application[]): CVVersion[] {
    const search = filter.search.trim().toLowerCase();
    return [...this.versions.values()]
      .filter(
        (row) =>
          (filter.status === "all" ||
            row.retired === (filter.status === "retired")) &&
          [row.name, row.label, row.category, row.filename].some((text) =>
            text.toLowerCase().includes(search),
          ),
      )
      .map((row) => ({
        ...row,
        application_count: this.associated(row.id, applications).length,
      }));
  }

  change(command: CVWrite) {
    if (command.kind === "create") {
      if (command.predecessor && !this.versions.has(command.predecessor))
        throw new Error("CV version not found.");
      const id = crypto.randomUUID();
      const at = new Date().toISOString();
      this.versions.set(id, {
        ...command.metadata,
        id,
        version: 1,
        retired: false,
        predecessor_id: command.predecessor ?? null,
        created_at: at,
        updated_at: at,
        application_count: 0,
      });
    } else {
      const actual = this.versions.get(command.target.id);
      if (!actual || actual.version !== command.target.version)
        throw new Error("This version changed. Reopen it before saving.");
      if (
        Object.entries(command.changes).some(
          ([key, value]) => actual[key as keyof CVVersion] !== value,
        )
      ) {
        this.versions.set(actual.id, {
          ...actual,
          ...command.changes,
          version: actual.version + 1,
          updated_at: new Date().toISOString(),
        });
      }
    }
  }

  record(
    app: string,
    draft: SubmissionDraft,
    at: string,
    initial = false,
  ): string | undefined {
    const body = JSON.stringify([
      app,
      draft.cv_version_id,
      draft.cv_revision,
      draft.submitted_on,
      draft.corrects_id ?? null,
      initial,
    ]);
    const replay = this.requests.get(draft.id);
    if (replay !== undefined) {
      if (!initial && replay === body) return;
      throw new Error("That submission request has already been used.");
    }
    const rows = this.records.get(app) ?? [];
    const prior = draft.corrects_id
      ? rows.find((row) => row.id === draft.corrects_id && !row.superseded_at)
      : undefined;
    const cv = this.versions.get(draft.cv_version_id);
    if (!cv || (draft.corrects_id && !prior))
      throw new Error("CV version or submission not found.");
    const duplicate = rows.find(
      (row) =>
        row.cv_version_id === cv.id &&
        !row.superseded_at &&
        row.submitted_on === draft.submitted_on,
    );
    if (duplicate) {
      if (prior && prior.id !== duplicate.id)
        throw new Error("That version and date are already recorded.");
      this.requests.set(draft.id, body);
      return;
    }
    const source = prior?.cv_version_id === cv.id ? prior : cv;
    if (source === cv && (cv.retired || cv.version !== draft.cv_revision))
      throw new Error("Choose a current active CV version.");
    const row = {
      id: draft.id,
      cv_version_id: cv.id,
      submitted_on: draft.submitted_on,
      name: source.name,
      label: source.label,
      category: source.category,
      filename: source.filename,
      recorded_at: at,
      corrects_id: prior?.id ?? null,
      superseded_at: null,
      retired: cv.retired,
    };
    this.records.set(app, [
      row,
      ...rows.map((old) =>
        old.id === prior?.id ? { ...old, superseded_at: at } : old,
      ),
    ]);
    this.requests.set(draft.id, body);
    return initial
      ? "CV version associated"
      : prior
        ? "CV association corrected"
        : rows.length
          ? "Updated CV submission recorded"
          : "CV submission recorded";
  }
}
