import { useMemo, useState } from "react";
import type { SortingState, VisibilityState } from "@tanstack/react-table";
import { usePreference } from "../../common/preferences";
import { nextTask, stages } from "../../repositories/model";
import type { Application, Stage } from "../../repositories/model";

export const optionalColumns = [
  ["nextAction", "Next action"],
  ["due", "Due"],
  ["location", "Location"],
  ["salary", "Salary (MYR)"],
  ["updated", "Updated"],
] as const;
const defaults: VisibilityState = {
  nextAction: true,
  due: true,
  location: false,
  salary: false,
  updated: true,
};
function cleanColumns(value: unknown): VisibilityState {
  if (typeof value !== "object" || value === null) return defaults;
  return Object.fromEntries(
    optionalColumns.map(([key]) => {
      const raw: unknown = Reflect.get(value, key);
      return [key, typeof raw === "boolean" ? raw : defaults[key]];
    }),
  );
}

export function useApplications(records: Application[]) {
  const [query, setQuery] = useState("");
  const [stage, setStage] = useState<Stage | "All">("All");
  const [archived, setArchived] = useState(false);
  const [sorting, setSorting] = useState<SortingState>([
    { id: "updated", desc: true },
  ]);
  const [columns, setColumns] = usePreference(
    "columns-v1",
    defaults,
    cleanColumns,
  );
  const filtered = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase("en-MY");
    return records.filter(
      (row) =>
        row.archived === archived &&
        (stage === "All" || row.stage === stage) &&
        [row.company, row.role, nextTask(row)?.title ?? "", row.location].some(
          (item) => item.toLocaleLowerCase("en-MY").includes(needle),
        ),
    );
  }, [records, query, stage, archived]);
  return {
    state: {
      query,
      stage,
      archived,
      sorting,
      columns,
      filtered,
      activeCount: records.filter((row) => !row.archived).length,
      archivedCount: records.filter((row) => row.archived).length,
    },
    events: {
      setQuery,
      setArchived,
      setSorting,
      setColumns,
      setStage: (value: string) =>
        setStage(stages.find((candidate) => candidate === value) ?? "All"),
      reset: () => {
        setQuery("");
        setStage("All");
      },
    },
  };
}
