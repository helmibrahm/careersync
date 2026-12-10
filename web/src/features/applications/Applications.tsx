import * as Dropdown from "@radix-ui/react-dropdown-menu";
import {
  flexRender,
  getCoreRowModel,
  getSortedRowModel,
  useReactTable,
} from "@tanstack/react-table";
import type { ColumnDef } from "@tanstack/react-table";
import {
  Archive,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Check,
  Columns3,
  Ellipsis,
  Pencil,
  RotateCcw,
  Search,
} from "lucide-react";
import { useMemo, useRef } from "react";
import { salaryLabel, shortDate } from "../../common/format";
import { InlineAction, OpenRecordButton, StageBadge } from "../../common/ui";
import type { Commit, OpenRecord } from "../../common/ui";
import { nextTask, stages } from "../../repositories/model";
import type { Application } from "../../repositories/model";
import { optionalColumns } from "./use-applications";

import type { useApplications } from "./use-applications";

function RecordMenu({
  row,
  open,
  edit,
  commit,
}: {
  row: Application;
  open: OpenRecord;
  edit: OpenRecord;
  commit: Commit;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  function afterMenu(action: () => void) {
    requestAnimationFrame(() => {
      trigger.current?.focus();
      action();
    });
  }
  return (
    <Dropdown.Root modal={false}>
      <Dropdown.Trigger
        ref={trigger}
        className="icon-button"
        aria-label={`Actions for ${row.role}`}
      >
        <Ellipsis size={19} />
      </Dropdown.Trigger>
      <Dropdown.Portal>
        <Dropdown.Content className="dropdown" align="end" sideOffset={5}>
          <Dropdown.Item
            className="menu-item"
            onSelect={() => afterMenu(() => open(row.id))}
          >
            Open details
          </Dropdown.Item>
          {!row.archived && (
            <Dropdown.Item
              className="menu-item"
              onSelect={() => afterMenu(() => edit(row.id))}
            >
              <Pencil size={14} /> Edit application
            </Dropdown.Item>
          )}
          <Dropdown.Separator className="menu-rule" />
          <Dropdown.Item
            className="menu-item"
            onSelect={() =>
              afterMenu(() => {
                void commit(
                  { type: row.archived ? "restore" : "archive", id: row.id },
                  row.archived
                    ? "Application restored."
                    : "Application archived. Restore it from the Archived view.",
                ).then((ok) => {
                  if (ok)
                    document
                      .querySelector<HTMLButtonElement>(
                        row.archived
                          ? "#archived-applications"
                          : "#active-applications",
                      )
                      ?.focus();
                });
              })
            }
          >
            {row.archived ? <RotateCcw size={14} /> : <Archive size={14} />}
            {row.archived ? "Restore application" : "Archive application"}
          </Dropdown.Item>
        </Dropdown.Content>
      </Dropdown.Portal>
    </Dropdown.Root>
  );
}

export function Applications({
  tracker,
  open,
  edit,
  commit,
}: {
  tracker: ReturnType<typeof useApplications>;
  open: OpenRecord;
  edit: OpenRecord;
  commit: Commit;
}) {
  const { state, events } = tracker;
  const search = useRef<HTMLInputElement>(null);
  const columns = useMemo<ColumnDef<Application>[]>(
    () => [
      {
        id: "role",
        accessorFn: (row) => row.role,
        header: "Application",
        cell: ({ row: { original } }) => (
          <>
            <OpenRecordButton record={original} open={open} />
            <span className="subtext">{original.company}</span>
          </>
        ),
      },
      {
        accessorKey: "stage",
        header: "Stage",
        cell: ({ row }) => (
          <div className="stage-cell">
            <StageBadge stage={row.original.stage} />
            {row.original.held && <span className="subtext">On hold</span>}
          </div>
        ),
      },
      {
        id: "nextAction",
        accessorFn: (row) => nextTask(row)?.title ?? "",
        header: "Next action",
        cell: ({ row }) => (
          <InlineAction
            record={row.original}
            commit={commit}
            onTriggerRemoved={() => search.current?.focus()}
          />
        ),
      },
      {
        id: "due",
        accessorFn: (row) => nextTask(row)?.due || undefined,
        sortUndefined: "last",
        header: "Due",
        cell: ({ getValue }) => {
          const due = getValue<string | undefined>();
          return due ? shortDate(due) : "—";
        },
      },
      {
        accessorKey: "location",
        header: "Location",
        cell: ({ row }) => row.original.location || "—",
      },
      {
        id: "salary",
        accessorFn: (row) => (row.salary ? Number(row.salary) : undefined),
        header: "Salary",
        cell: ({ row }) => salaryLabel(row.original.salary),
      },
      {
        id: "updated",
        accessorFn: (row) => Date.parse(row.updated),
        header: "Updated",
        cell: ({ row }) => shortDate(row.original.updated),
      },
      {
        id: "menu",
        header: "Actions",
        enableSorting: false,
        cell: ({ row }) => (
          <RecordMenu
            row={row.original}
            open={open}
            edit={edit}
            commit={commit}
          />
        ),
      },
    ],
    [open, edit, commit],
  );
  const table = useReactTable({
    data: state.filtered,
    columns,
    getRowId: (row) => row.id,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    state: { sorting: state.sorting, columnVisibility: state.columns },
    onSortingChange: events.setSorting,
  });
  const rows = table.getRowModel().rows;
  return (
    <>
      <section className="panel table-panel" aria-label="Application tracker">
        <div className="application-modes" aria-label="Application view">
          <button
            type="button"
            id="active-applications"
            aria-pressed={!state.archived}
            onClick={() => events.setArchived(false)}
          >
            Active <span>{state.activeCount}</span>
          </button>
          <button
            type="button"
            id="archived-applications"
            aria-pressed={state.archived}
            onClick={() => events.setArchived(true)}
          >
            Archived <span>{state.archivedCount}</span>
          </button>
        </div>
        <div className="table-toolbar">
          <label className="field-search">
            <Search size={15} aria-hidden="true" />
            <span className="sr-only">Search applications</span>
            <input
              ref={search}
              type="search"
              placeholder="Search applications…"
              value={state.query}
              onChange={(event) => events.setQuery(event.target.value)}
            />
          </label>
          <label className="filter">
            <span>Stage</span>
            <select
              aria-label="Filter by stage"
              value={state.stage}
              onChange={(event) => events.setStage(event.target.value)}
            >
              <option value="All">All stages</option>
              {stages.map((stage) => (
                <option key={stage}>{stage}</option>
              ))}
            </select>
          </label>
          <label className="filter sort-filter">
            <span>Sort</span>
            <select
              aria-label="Sort applications"
              value={
                state.sorting[0]
                  ? `${state.sorting[0].id}:${state.sorting[0].desc}`
                  : ""
              }
              onChange={(event) => {
                const [id, desc] = event.target.value.split(":");
                events.setSorting(id ? [{ id, desc: desc === "true" }] : []);
              }}
            >
              <option value="">Default</option>
              <option value="updated:true">Updated ↓</option>
              <option value="updated:false">Updated ↑</option>
              <option value="role:false">Role A–Z</option>
              <option value="role:true">Role Z–A</option>
              <option value="due:false">Due ↑</option>
              <option value="due:true">Due ↓</option>
              {state.sorting[0] &&
                !["updated", "role", "due"].includes(state.sorting[0].id) && (
                  <option
                    value={`${state.sorting[0].id}:${state.sorting[0].desc}`}
                  >
                    Column sort
                  </option>
                )}
            </select>
          </label>
          <Dropdown.Root modal={false}>
            <Dropdown.Trigger className="button secondary columns-menu">
              <Columns3 size={16} aria-hidden="true" /> Columns
            </Dropdown.Trigger>
            <Dropdown.Portal>
              <Dropdown.Content className="dropdown" sideOffset={6} align="end">
                <Dropdown.Label className="menu-label">
                  Optional columns
                </Dropdown.Label>
                {optionalColumns.map(([id, label]) => (
                  <Dropdown.CheckboxItem
                    className="menu-item"
                    key={id}
                    checked={state.columns[id]}
                    onSelect={(event) => event.preventDefault()}
                    onCheckedChange={(value) =>
                      events.setColumns({ ...state.columns, [id]: value })
                    }
                  >
                    <span className="menu-check">
                      <Dropdown.ItemIndicator>
                        <Check size={13} />
                      </Dropdown.ItemIndicator>
                    </span>
                    {label}
                  </Dropdown.CheckboxItem>
                ))}
              </Dropdown.Content>
            </Dropdown.Portal>
          </Dropdown.Root>
        </div>
        {rows.length ? (
          <div
            className="table-scroll"
            role="region"
            aria-label="Applications table scroll area"
            tabIndex={0}
          >
            <table aria-label="Applications table">
              <thead>
                {table.getHeaderGroups().map((group) => (
                  <tr key={group.id}>
                    {group.headers.map((header) => {
                      const direction = header.column.getIsSorted();
                      const Icon =
                        direction === "asc"
                          ? ArrowUp
                          : direction === "desc"
                            ? ArrowDown
                            : ArrowUpDown;
                      return (
                        <th
                          key={header.id}
                          className={`cell-${header.column.id}`}
                          scope="col"
                          aria-sort={
                            direction
                              ? direction === "asc"
                                ? "ascending"
                                : "descending"
                              : undefined
                          }
                        >
                          {header.column.getCanSort() ? (
                            <button
                              type="button"
                              onClick={() => {
                                header.column.toggleSorting(
                                  direction === "asc",
                                  false,
                                );
                              }}
                            >
                              {flexRender(
                                header.column.columnDef.header,
                                header.getContext(),
                              )}
                              <Icon size={12} aria-hidden="true" />
                            </button>
                          ) : (
                            <span className="sr-only">Actions</span>
                          )}
                        </th>
                      );
                    })}
                  </tr>
                ))}
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id}>
                    {row.getVisibleCells().map((cell) => (
                      <td key={cell.id} className={`cell-${cell.column.id}`}>
                        {flexRender(
                          cell.column.columnDef.cell,
                          cell.getContext(),
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="empty">
            <strong>No matching applications.</strong>
            <p>
              {state.query || state.stage !== "All"
                ? "Try adjusting your search or stage filter."
                : state.archived
                  ? "Archived applications will appear here."
                  : "Add an application to get started."}
            </p>
            {(state.query || state.stage !== "All") && (
              <button
                type="button"
                className="button secondary"
                onClick={events.reset}
              >
                Clear filters
              </button>
            )}
          </div>
        )}
        <div className="panel-foot table-foot">
          <span>
            {rows.length} of{" "}
            {state.archived ? state.archivedCount : state.activeCount}{" "}
            applications
          </span>
          <span>Changes last for this session only.</span>
        </div>
      </section>
    </>
  );
}
