import { ArrowRight, FileText, Search } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { Modal } from "../common/Modal";
import type { Application } from "../repositories/model";
import { visiblePages } from "./navigation";
import type { Page } from "./navigation";

type Result = {
  id: string;
  title: string;
  detail: string;
  keywords: string;
  type: "Page" | "Application";
  choose: () => void;
};
export function CommandSearch({
  records,
  close,
  navigate,
  openRecord,
}: {
  records: Application[];
  close: () => void;
  navigate: (page: Page) => void;
  openRecord: (id: string) => void;
}) {
  const id = useId();
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const needle = query.toLocaleLowerCase("en-MY").trim();
  const results: Result[] = [
    ...visiblePages().map((page): Result => ({
      id: page.id,
      title: page.id === "pipeline" ? "Applications · Pipeline" : page.name,
      detail: page.id === "pipeline" ? "View" : "Page",
      keywords: page.search,
      type: "Page",
      choose: () => navigate(page.id),
    })),
    ...records.map((record): Result => ({
      id: record.id,
      title: record.role,
      detail: `${record.company}${record.archived ? " · Archived" : ""}`,
      keywords: `${record.location} ${record.stage}`,
      type: "Application",
      choose: () => openRecord(record.id),
    })),
  ].filter((result) =>
    needle
      .split(/\s+/)
      .every((token) =>
        `${result.title} ${result.detail} ${result.keywords}`
          .toLocaleLowerCase("en-MY")
          .includes(token),
      ),
  );
  const position = Math.min(index, Math.max(0, results.length - 1));
  const active = results[position];
  useEffect(() => {
    if (active)
      document
        .getElementById(`${id}-${active.id}`)
        ?.scrollIntoView?.({ block: "nearest" });
  }, [active, id]);
  return (
    <Modal
      title="Command search"
      description="Jump to a page or open an application record."
      close={close}
      kind="command-modal"
      initialFocus="[role=combobox]"
      closeLabel="Close search"
    >
      <div className="command-body">
        <label className="field-search command-input">
          <Search size={17} aria-hidden="true" />
          <span className="sr-only">Search pages and records</span>
          <input
            type="text"
            role="combobox"
            autoComplete="off"
            placeholder="Search pages and records…"
            value={query}
            aria-autocomplete="list"
            aria-expanded={true}
            aria-controls={`${id}-results`}
            aria-activedescendant={active ? `${id}-${active.id}` : undefined}
            onChange={(event) => {
              setQuery(event.target.value);
              setIndex(0);
            }}
            onKeyDown={(event) => {
              if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                event.preventDefault();
                if (results.length)
                  setIndex(
                    (position +
                      (event.key === "ArrowDown" ? 1 : -1) +
                      results.length) %
                      results.length,
                  );
              }
              if (event.key === "Enter" && active) {
                event.preventDefault();
                active.choose();
              }
            }}
          />
        </label>
        <div
          className="command-results"
          id={`${id}-results`}
          role="listbox"
          aria-label="Search results"
        >
          {results.map((result, i) => (
            <div
              className="command-result"
              id={`${id}-${result.id}`}
              key={result.id}
              role="option"
              aria-selected={position === i}
              onMouseMove={() => setIndex(i)}
              onMouseDown={(event) => event.preventDefault()}
              onClick={result.choose}
            >
              {result.type === "Page" ? (
                <ArrowRight size={15} aria-hidden="true" />
              ) : (
                <FileText size={15} aria-hidden="true" />
              )}
              <span>
                <strong>{result.title}</strong>
                <small>{result.detail}</small>
              </span>
              <span className="result-type">{result.type}</span>
            </div>
          ))}
        </div>
        {!results.length && (
          <p className="empty" role="status">
            No matching pages or applications.
          </p>
        )}
      </div>
      <div className="command-keys">
        <span>
          <kbd>↑</kbd>
          <kbd>↓</kbd> Navigate
        </span>
        <span>
          <kbd>↵</kbd> Open
        </span>
        <span>
          <kbd>Esc</kbd> Close
        </span>
      </div>
    </Modal>
  );
}
