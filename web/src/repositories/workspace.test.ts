import { describe, expect, it } from "vitest";
import { makeStore, workspaceApi } from "./workspace";

describe("fictional workspace repository", () => {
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
          stage: "Offer",
        }),
      )
      .unwrap();
    const after = workspaceApi.endpoints.workspace
      .select()(store.getState())
      .data!.records.find((row) => row.id === before.id)!;
    expect(after.stage).toBe("Offer");
    expect(after.nextAction).toBe(before.nextAction);
    expect(after.activity[0].text).toContain("Offer");
    expect(
      workspaceApi.endpoints.workspace
        .select()(store.getState())
        .data?.records.find((row) => row.id === "r1")?.stage,
    ).toBe("Offer");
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
