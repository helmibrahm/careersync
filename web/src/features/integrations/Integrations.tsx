import {
  CalendarDays,
  LockKeyhole,
  Mail,
  MessageSquare,
  Plug,
  SlidersHorizontal,
} from "lucide-react";
import { Badge, PageHeading } from "../../common/ui";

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
export function Integrations() {
  return (
    <>
      <PageHeading
        title="Integrations"
        description="See what is and isn’t connected in the local prototype."
        action={<Badge>Preview only</Badge>}
      />
      <div className="section-banner">
        <LockKeyhole size={17} aria-hidden="true" />
        <span>
          No sign-in, credentials, background monitoring or live sync. The
          workspace only uses fictional demo fixtures.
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
                <p>{description}</p>
              </div>
              <Badge>{state}</Badge>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
