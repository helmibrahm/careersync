import { describe, expect, it } from "vitest";
import { nextTask } from "./model";
import { makeStore, workspaceApi } from "./workspace";

describe("fictional workspace repository", () => {
  it("lists nine stages in pipeline order", async () => {
    const { stages } = await import("./model");
    expect(stages).toEqual([
      "Interested",
      "Applied",
      "Screening",
      "Interviewing",
      "Assessment",
      "Offered",
      "Accepted",
      "Rejected",
      "Withdrawn",
    ]);
  });

  it("chooses the next incomplete task by priority, date, then ID", async () => {
    const tasks = [
      { id: "a", priority: "high", due: "2026-12-09", completed: true },
      { id: "b", priority: "normal", due: "2026-12-09", completed: false },
      { id: "c", priority: "high", due: "", completed: false },
      { id: "d", priority: "high", due: "2026-12-11", completed: false },
      { id: "z", priority: "high", due: "2026-12-10", completed: false },
      { id: "e", priority: "high", due: "2026-12-10", completed: false },
      { id: "f", priority: "low", due: "2026-12-08", completed: false },
    ] as const;
    expect(
      nextTask({ tasks: tasks.map((task) => ({ ...task, title: task.id })) })
        ?.id,
    ).toBe("e");
  });

  it("retains all tasks and the last stage through hold, move and archive", async () => {
    const store = makeStore();
    const query = store.dispatch(workspaceApi.endpoints.workspace.initiate());
    const before = (await query.unwrap()).records[0];
    const get = () =>
      workspaceApi.endpoints.workspace.select()(store.getState()).data!
        .records[0];
    const change = (
      input: Parameters<typeof workspaceApi.endpoints.change.initiate>[0],
    ) => store.dispatch(workspaceApi.endpoints.change.initiate(input)).unwrap();
    expect(before.tasks?.length).toBeGreaterThan(1);
    await change({ type: "hold", id: before.id, held: true });
    expect(get()).toMatchObject({
      held: true,
      stage: before.stage,
      tasks: before.tasks,
    });
    await change({ type: "stage", id: before.id, stage: "Accepted" });
    await change({ type: "archive", id: before.id });
    expect(get()).toMatchObject({
      held: true,
      archived: true,
      stage: "Accepted",
      tasks: before.tasks,
    });
    await change({ type: "restore", id: before.id });
    await change({ type: "hold", id: before.id, held: false });
    expect(get()).toMatchObject({
      held: false,
      archived: false,
      stage: "Accepted",
      tasks: before.tasks,
    });
    query.unsubscribe();
  });
  it("changes stage without changing next action and records the move", async () => {
    const store = makeStore();
    const query = store.dispatch(workspaceApi.endpoints.workspace.initiate());
    const before = (await query.unwrap()).records.find(
      (row) => row.id === "r1",
    )!;
    await store
      .dispatch(
        workspaceApi.endpoints.change.initiate({
          type: "stage",
          id: before.id,
          stage: "Offered",
        }),
      )
      .unwrap();
    const after = workspaceApi.endpoints.workspace
      .select()(store.getState())
      .data!.records.find((row) => row.id === before.id)!;
    expect(after.stage).toBe("Offered");
    expect(nextTask(after)).toEqual(nextTask(before));
    expect(after.activity[0].text).toContain("Offered");
    expect(
      workspaceApi.endpoints.workspace
        .select()(store.getState())
        .data?.records.find((row) => row.id === "r1")?.stage,
    ).toBe("Offered");
    query.unsubscribe();
  });
  it("rejects a link to an archived application without changing inbox state", async () => {
    const store = makeStore();
    const query = store.dispatch(workspaceApi.endpoints.workspace.initiate());
    const before = await query.unwrap();
    await store
      .dispatch(
        workspaceApi.endpoints.change.initiate({ type: "archive", id: "r1" }),
      )
      .unwrap();
    await expect(
      store
        .dispatch(
          workspaceApi.endpoints.change.initiate({
            type: "inbox",
            id: before.inbox[0].id,
            status: "Linked",
            recordId: "r1",
          }),
        )
        .unwrap(),
    ).rejects.toMatchObject({ message: "Choose an active application." });
    expect(
      workspaceApi.endpoints.workspace.select()(store.getState()).data?.inbox[0]
        .status,
    ).toBe("Pending");
    query.unsubscribe();
  });
});
