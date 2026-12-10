import { GripVertical, MoveRight } from "lucide-react";
import { useRef, useState } from "react";
import { shortDate } from "../../common/format";
import { OpenRecordButton, PageHeading, StageBadge } from "../../common/ui";
import type { Commit, OpenRecord } from "../../common/ui";
import { stages } from "../../repositories/model";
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
  const active = records.filter((record) => !record.archived);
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
      <PageHeading
        title="Pipeline"
        description="See where your applications stand and move them between stages."
      />
      <div className="section-banner">
        <MoveRight size={17} aria-hidden="true" />
        <span>
          Move a card by dragging its handle or using its stage picker.
        </span>
        <span className="numeric-tag">{active.length} active</span>
      </div>
      <div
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
                if (
                  !event.currentTarget.contains(
                    event.relatedTarget as Node | null,
                  )
                )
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
                <h2>
                  <StageBadge stage={stage} />
                </h2>
                <span className="numeric-tag">{inStage.length}</span>
              </header>
              <ul>
                {inStage.map((record) => (
                  <li key={record.id} className="pipeline-record">
                    <div className="pipeline-record-title">
                      <div>
                        <OpenRecordButton record={record} open={open} />
                        <span className="subtext">{record.company}</span>
                      </div>
                      <span
                        className="drag-handle"
                        draggable
                        aria-hidden="true"
                        onDragStart={(event) => {
                          drag.current = record.id;
                          event.dataTransfer.setData("text/plain", record.id);
                          event.dataTransfer.effectAllowed = "move";
                        }}
                        onDragEnd={() => {
                          drag.current = null;
                          setDropTarget(null);
                        }}
                      >
                        <GripVertical size={17} />
                      </span>
                    </div>
                    <div className="pipeline-action">
                      <small>NEXT ACTION</small>
                      <p>{record.nextAction || "No next action"}</p>
                      {record.due && (
                        <span className="subtext">
                          Due {shortDate(record.due)}
                        </span>
                      )}
                    </div>
                    <label className="pipeline-picker">
                      <span>Move to</span>
                      <select
                        id={`move-${record.id}`}
                        aria-label={`Move ${record.role} to stage`}
                        value={record.stage}
                        disabled={moving === record.id}
                        onChange={(event) => {
                          const next = stages.find(
                            (item) => item === event.target.value,
                          );
                          if (next) void move(record.id, next, true);
                        }}
                      >
                        {stages.map((item) => (
                          <option key={item}>{item}</option>
                        ))}
                      </select>
                    </label>
                  </li>
                ))}
              </ul>
              {!inStage.length && (
                <p className="lane-empty">No applications in this stage.</p>
              )}
            </section>
          );
        })}
      </div>
    </>
  );
}
