import { afterEach, expect, it, vi } from "vitest";
import { makeStore, workspaceApi } from "./workspace";

afterEach(() => vi.unstubAllGlobals());

it("reports a committed write separately from failed refresh", async () => {
  let saved = false;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, options: RequestInit) => {
      if (options.method === "POST") {
        saved = true;
        return Response.json({}, { status: 201 });
      }
      if (saved) throw new Error("offline after commit");
      return Response.json(
        url.endsWith("/today")
          ? { date: "2026-12-12", time_zone: "UTC", overdue: [], today: [] }
          : { items: [], next_cursor: null },
      );
    }),
  );
  const store = makeStore("local");
  const query = store.dispatch(workspaceApi.endpoints.workspace.initiate());
  await query.unwrap();
  const mutation = store.dispatch(
    workspaceApi.endpoints.change.initiate({
      type: "save",
      draft: {
        company: "Fictional",
        role: "Tester",
        stage: "Interested",
        location: "",
        salary: "",
      },
    }),
  );
  await expect(mutation.unwrap()).resolves.toEqual({ refreshFailed: true });
  query.unsubscribe();
});

it("refreshes again if a read was already in flight when a write committed", async () => {
  let release!: () => void;
  let started!: () => void;
  const gate = new Promise<void>((done) => {
    release = done;
  });
  const held = new Promise<void>((done) => {
    started = done;
  });
  let lists = 0;
  const today = {
    date: "2026-12-12",
    time_zone: "UTC",
    overdue: [],
    today: [],
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, request: RequestInit) => {
      if (request.method === "POST") return Response.json({}, { status: 201 });
      if (url.startsWith("/api/v1/today")) return Response.json(today);
      if (url.includes("/history")) return Response.json({ items: [] });
      lists += 1;
      if (lists === 2) {
        started();
        await gate;
      }
      const items =
        lists === 3
          ? [
              {
                id: "new",
                version: 1,
                company: { name: "Fictional" },
                role_title: "Tester",
                stage: "interested",
                tasks: [],
                notes: [],
              },
            ]
          : [];
      return Response.json({ items, next_cursor: null });
    }),
  );
  const store = makeStore("local");
  const { workspace, change } = workspaceApi.endpoints;
  const first = store.dispatch(workspace.initiate());
  await first.unwrap();
  const earlier = first.refetch();
  await held;
  const saved = store.dispatch(
    change.initiate({
      type: "save",
      draft: {
        company: "Fictional",
        role: "Tester",
        location: "",
        salary: "",
        stage: "Interested",
      },
    }),
  );
  await new Promise((resolve) => setTimeout(resolve, 0));
  release();
  await earlier;
  await saved.unwrap();
  expect(
    workspace
      .select()(store.getState())
      .data?.records.map((row) => row.id),
  ).toEqual(["new"]);
  first.unsubscribe();
});

it("shows an API query error instead of loading demo records", async () => {
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("offline")));
  const store = makeStore("local");
  const query = store.dispatch(workspaceApi.endpoints.workspace.initiate());
  await expect(query.unwrap()).rejects.toMatchObject({
    message: expect.any(String),
  });
  expect(
    workspaceApi.endpoints.workspace.select()(store.getState()).data,
  ).toBeUndefined();
  query.unsubscribe();
});
