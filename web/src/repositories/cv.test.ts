import { expect, test } from "vitest";
import { DemoCV } from "./cv";

test("demo reserves submission requests even when nothing is changed", () => {
  const library = new DemoCV();
  library.change({
    kind: "create",
    metadata: {
      name: "Fictional",
      label: "v1",
      category: "General",
      filename: "",
      notes: "",
    },
  });
  const [cv] = library.list({ search: "", status: "active" }, []);
  const at = "2026-12-10T00:00:00Z";
  const draft = {
    id: "original",
    cv_version_id: cv.id,
    cv_revision: cv.version,
    submitted_on: "2026-12-09",
  };
  expect(library.record("application", draft, at)).toBe(
    "CV submission recorded",
  );
  for (const duplicate of [
    { ...draft, id: "duplicate" },
    { ...draft, id: "correction", corrects_id: draft.id },
  ]) {
    expect(library.record("application", duplicate, at)).toBeUndefined();
    expect(library.record("application", duplicate, at)).toBeUndefined();
    expect(() =>
      library.record("application", { ...duplicate, cv_revision: 2 }, at),
    ).toThrow("already been used");
    expect(() =>
      library.record(
        "application",
        { ...duplicate, submitted_on: "2026-12-10" },
        at,
      ),
    ).toThrow("already been used");
  }
  expect(library.history("application", 1).items).toHaveLength(1);
});
