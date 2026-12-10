import * as Dropdown from "@radix-ui/react-dropdown-menu";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Ellipsis,
  GripVertical,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { shortDate } from "../../common/format";
import { OpenRecordButton } from "../../common/ui";
import type { Commit, OpenRecord } from "../../common/ui";
import { nextTask, stages } from "../../repositories/model";
import type { Application, Stage } from "../../repositories/model";

export function Pipeline({
  records,
  open,
  commit,
}: {
  records: Application[];
  open: OpenRecord;
  commit: Commit;
}) {
  const [dropTarget, setDropTarget] = useState<Stage | null>(null);
  const [moving, setMoving] = useState<string | null>(null);
  const drag = useRef<string>(null);
  const board = useRef<HTMLDivElement>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);
  const active = records.filter((record) => !record.archived);

  useEffect(() => {
    const lanes = board.current;
    if (!lanes) return;
    const measure = () => {
      setCanScrollLeft(lanes.scrollLeft > 1);
      setCanScrollRight(
        lanes.scrollWidth - lanes.clientWidth - lanes.scrollLeft > 1,
      );
    };
    const observer =
      typeof ResizeObserver === "undefined"
        ? undefined
        : new ResizeObserver(measure);
    measure();
    if (observer) observer.observe(lanes);
    else window.addEventListener("resize", measure);
    lanes.addEventListener("scroll", measure);
    return () => {
      if (observer) observer.disconnect();
      else window.removeEventListener("resize", measure);
      lanes.removeEventListener("scroll", measure);
    };
  }, []);

  function scrollStages(direction: -1 | 1) {
    const lanes = board.current;
    if (!lanes) return;
    const laneWidth =
      lanes.firstElementChild?.getBoundingClientRect().width ?? 0;
    const step = Math.min(
      lanes.clientWidth,
      Math.max(laneWidth, lanes.clientWidth - laneWidth),
    );
    lanes.scrollBy({ left: direction * step, behavior: "instant" });
  }

  async function move(id: string, stage: Stage, restoreFocus: boolean) {
    const record = active.find((item) => item.id === id);
    if (!record || record.stage === stage || moving) return;
    setMoving(id);
    const changed = await commit(
      { type: "stage", id, stage },
      `${record.role} moved to ${stage}.`,
    );
    setMoving(null);
    if (changed && restoreFocus)
      requestAnimationFrame(() =>
        document.getElementById(`move-${id}`)?.focus(),
      );
  }
  return (
    <>
      <div className="board-guide">
        <p>
          Scroll for all {stages.length} stages. Drag a card or use its menu to
          move it.
        </p>
        <div className="board-controls">
          <span className="numeric-tag">{active.length} active</span>
          {(canScrollLeft || canScrollRight) && (
            <div
              className="board-scroll-controls"
              role="group"
              aria-label="Scroll Pipeline stages"
            >
              <button
                type="button"
                className="icon-button secondary"
                aria-label="Scroll stages left"
                aria-controls="pipeline-lanes"
                aria-disabled={!canScrollLeft}
                onClick={() => canScrollLeft && scrollStages(-1)}
              >
                <ChevronLeft size={17} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="icon-button secondary"
                aria-label="Scroll stages right"
                aria-controls="pipeline-lanes"
                aria-disabled={!canScrollRight}
                onClick={() => canScrollRight && scrollStages(1)}
              >
                <ChevronRight size={17} aria-hidden="true" />
              </button>
            </div>
          )}
        </div>
      </div>
      <div
        id="pipeline-lanes"
        ref={board}
        className="pipeline-scroll"
        role="region"
        aria-label="Pipeline lanes, scroll horizontally"
        tabIndex={0}
      >
        {stages.map((stage) => {
          const inStage = active.filter((record) => record.stage === stage);
          return (
            <section
              key={stage}
              aria-label={stage}
              className={`lane ${dropTarget === stage ? "drop-target" : ""}`}
              onDragOver={(event) => {
                if (!drag.current) return;
                event.preventDefault();
                event.dataTransfer.dropEffect = "move";
                setDropTarget(stage);
              }}
              onDragLeave={(event) => {
                if (!(
                  event.relatedTarget instanceof Node &&
                  event.currentTarget.contains(event.relatedTarget)
                ))
                  setDropTarget((value) => (value === stage ? null : value));
              }}
              onDrop={(event) => {
                if (!drag.current) return;
                event.preventDefault();
                const id = drag.current;
                drag.current = null;
                setDropTarget(null);
                void move(id, stage, false);
              }}
            >
              <header>
                <h2>{stage}</h2>
                <span className="numeric-tag">{inStage.length}</span>
              </header>
              <ul>
                {inStage.map((record) => {
                  const action = nextTask(record);
                  return (
                    <li key={record.id} className="pipeline-record">
                      <div className="pipeline-record-title">
                        <OpenRecordButton record={record} open={open} />
                        <div className="card-controls">
                          <span
                            className="drag-handle"
                            draggable
                            aria-hidden="true"
                            onDragStart={(event) => {
                              drag.current = record.id;
                              event.dataTransfer.setData(
                                "text/plain",
                                record.id,
                              );
                              event.dataTransfer.effectAllowed = "move";
                            }}
                            onDragEnd={() => {
                              drag.current = null;
                              setDropTarget(null);
                            }}
                          >
                            <GripVertical size={14} />
                          </span>
                          <Dropdown.Root modal={false}>
                            <Dropdown.Trigger
                              className="icon-button stage-menu-trigger"
                              id={`move-${record.id}`}
                              aria-label={`Move ${record.role} to stage`}
                              title="Move to stage"
                              disabled={moving === record.id}
                            >
                              <Ellipsis size={17} aria-hidden="true" />
                            </Dropdown.Trigger>
                            <Dropdown.Portal>
                              <Dropdown.Content
                                className="dropdown"
                                align="end"
                                sideOffset={5}
                              >
                                <Dropdown.Label className="menu-label">
                                  Move to stage
                                </Dropdown.Label>
                                <Dropdown.RadioGroup
                                  value={record.stage}
                                  onValueChange={(value) => {
                                    const next = stages.find(
                                      (stage) => stage === value,
                                    );
                                    if (next) void move(record.id, next, true);
                                  }}
                                >
                                  {stages.map((stage) => (
                                    <Dropdown.RadioItem
                                      value={stage}
                                      key={stage}
                                      className="menu-item"
                                    >
                                      {stage}
                                      <Dropdown.ItemIndicator>
                                        <Check size={14} aria-hidden="true" />
                                      </Dropdown.ItemIndicator>
                                    </Dropdown.RadioItem>
                                  ))}
                                </Dropdown.RadioGroup>
                              </Dropdown.Content>
                            </Dropdown.Portal>
                          </Dropdown.Root>
                        </div>
                        <span className="subtext">{record.company}</span>
                      </div>
                      <div className="pipeline-action">
                        <p>{action?.title || "No open tasks"}</p>
                        {(action?.due || record.held) && (
                          <div className="card-meta">
                            {action?.due && (
                              <time dateTime={action.due}>
                                Due {shortDate(action.due)}
                              </time>
                            )}
                            {record.held && <span>On hold</span>}
                          </div>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
              {!inStage.length && <p className="lane-empty">No applications</p>}
            </section>
          );
        })}
      </div>
    </>
  );
}
