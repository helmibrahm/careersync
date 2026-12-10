import { Columns3, Table2 } from "lucide-react";
import { PageHeading } from "../../common/ui";
import type { Commit, OpenRecord } from "../../common/ui";
import type { Application } from "../../repositories/model";
import { Applications } from "./Applications";
import { Pipeline } from "./Pipeline";
import { useApplications } from "./use-applications";

const views = [
  { id: "applications", title: "Table", Icon: Table2 },
  { id: "pipeline", title: "Pipeline", Icon: Columns3 },
] as const;
export type ApplicationView = (typeof views)[number]["id"];

export function ApplicationsWorkspace({
  view,
  show,
  records,
  open,
  edit,
  commit,
}: {
  view: ApplicationView;
  show: (view: ApplicationView) => void;
  records: Application[];
  open: OpenRecord;
  edit: OpenRecord;
  commit: Commit;
}) {
  const tracker = useApplications(records);
  return (
    <>
      <PageHeading
        title="Applications"
        description="Track your roles, stages, and follow-ups."
        action={
          <nav className="application-views" aria-label="Application views">
            {views.map(({ id, title, Icon }) => (
              <a
                key={id}
                href={`#${id}`}
                aria-current={view === id ? "page" : undefined}
                onClick={(event) => {
                  if (
                    event.button !== 0 ||
                    event.metaKey ||
                    event.ctrlKey ||
                    event.shiftKey ||
                    event.altKey
                  )
                    return;
                  event.preventDefault();
                  show(id);
                }}
              >
                <Icon size={15} aria-hidden="true" /> {title}
              </a>
            ))}
          </nav>
        }
      />
      {view === "applications" ? (
        <Applications
          tracker={tracker}
          open={open}
          edit={edit}
          commit={commit}
        />
      ) : (
        <Pipeline records={records} open={open} commit={commit} />
      )}
    </>
  );
}
