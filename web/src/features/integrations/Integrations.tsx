import {
  CalendarDays,
  LockKeyhole,
  Mail,
  MessageSquare,
  Plug,
  SlidersHorizontal,
} from "lucide-react";
import { Badge, PageHeading } from "../../common/ui";
import { useGmailReviewQuery } from "../../repositories/workspace";

const providers = [
  {
    name: "Gmail",
    kind: "Email",
    Icon: Mail,
    state: "Not connected",
    description:
      "Smart Inbox uses fixed sample messages. Gmail is not read, searched or monitored.",
  },

  {
    name: "Google Calendar",
    kind: "Calendar",
    Icon: CalendarDays,
    state: "Not connected",
    description:
      "Calendar uses sample events. Nothing is imported or written back.",
  },
  {
    name: "Telegram",
    kind: "Bot",
    Icon: MessageSquare,
    state: "Disabled",
    description: "No bot account or notifications are enabled.",
  },
  {
    name: "AI assistance",
    kind: "Optional",
    Icon: SlidersHorizontal,
    state: "Disabled",
    description: "No model is configured. The workspace works without AI.",
  },
];
export function Integrations({
  database = false,
  fixtures = false,
}: { database?: boolean; fixtures?: boolean } = {}) {
  const { data, isError, isLoading } = useGmailReviewQuery(undefined, {
    skip: !database,
  });
  return (
    <>
      <PageHeading
        title="Integrations"
        description="See what is and isn’t connected in this workspace."
        action={<Badge>Preview only</Badge>}
      />
      <div className="section-banner">
        <LockKeyhole size={17} aria-hidden="true" />
        <span>
          {database
            ? "Sign-in does not grant mailbox access. Live integrations and background sync are disabled."
            : "No sign-in, credentials, background monitoring or live sync. The workspace only uses fictional demo fixtures."}
        </span>
      </div>
      <section className="panel providers" aria-labelledby="providers-heading">
        <div className="section-heading">
          <div className="section-kicker">
            <Plug size={14} aria-hidden="true" /> CONNECTIONS
          </div>
          <h2 id="providers-heading">Providers</h2>
          <p>Read-only settings preview. No provider can be connected here.</p>
        </div>
        <ul>
          {providers.map(({ name, kind, Icon, state, description }) => (
            <li key={name}>
              <span className="provider-icon">
                <Icon size={19} aria-hidden="true" />
              </span>
              <div>
                <h3>
                  {name} <span>{kind}</span>
                </h3>
                <p>
                  {database && name === "Gmail"
                    ? fixtures
                      ? "Smart Inbox can process fictional messages in the local database."
                      : "The private workspace has no mailbox connection."
                    : description}
                </p>
                {fixtures && name === "Gmail" && (
                  <p className="subtext">
                    {isLoading
                      ? "Checking fictional sync status…"
                      : isError
                        ? "Fictional sync status is unavailable."
                        : data?.last_sync_at
                          ? `Last fictional sync: ${new Date(data.last_sync_at).toLocaleString()}`
                          : "No fictional sync yet."}
                  </p>
                )}
              </div>
              <Badge>{state}</Badge>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
