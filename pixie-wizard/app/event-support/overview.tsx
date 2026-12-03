import type { Role } from "@/lib/event-support/auth";
import { Empty, Status, Surface } from "@/components/querencia/Primitives";
import { Eyebrow } from "../_components/DashboardShell";
import { IconChat, IconCheck, IconDoc, IconKey, IconSiren, IconUsers } from "../_components/icons";
import { type EventViewData, type InboxJob } from "./data";
import { type EventSection } from "./sections";
import { ViewLink } from "./ui";

export function needsReview(job: InboxJob) {
  return job.state !== "sent" && job.label !== "resolved";
}

type NextAction = { title: string; description: string; link?: { label: string; to: EventSection } };

function nextAction(role: Role, data: EventViewData, hasHandoff: boolean): NextAction {
  if (role === "contributor") {
    if (!data.events.length) return { title: "Waiting for an event", description: "An organizer needs to create an event before you can share a key." };
    if (data.key) return {
      title: "Your contribution is saved",
      description: `Your key is scoped to ${data.events.find((event) => event.event === data.key?.event)?.name ?? data.key.event}, with a cap of ${data.key.daily_budget} requests per UTC day.`,
      link: { label: "Manage your key", to: "keys" },
    };
    return { title: "Contribute a free key", description: "Choose one event and set a daily cap for verified source selection.", link: { label: "Go to Keys", to: "keys" } };
  }
  if (role === "owner") {
    if (!data.slack?.slack_fingerprint) return { title: "Connect your Slack app", description: "Verify your bot credentials before setting up a public support channel.", link: { label: "Connect Slack", to: "settings" } };
    if (!data.events.length) return { title: "Create your first event", description: "Choose the public Slack channel where Pixie will answer event questions.", link: { label: "Create an event", to: "settings" } };
    const activeEvents = data.events.filter((event) => event.active);
    if (!activeEvents.length) return { title: "Resume event support", description: "All events are paused. Review the event settings when you’re ready to accept questions.", link: { label: "Open Settings", to: "settings" } };
    if (!activeEvents.some((event) => data.revisions.some((source) => source.event === event.event))) return {
      title: "Approve a source for your event",
      description: "Add an event handbook or FAQ, then review the exact text Pixie can cite.",
      link: { label: "Open Knowledge", to: "sources" },
    };
  }
  if (!data.events.length) return { title: "Waiting for an event", description: "An organizer needs to set up an event before you can preview answers or review handoffs." };
  if (hasHandoff) return { title: "Review the latest handoffs", description: "Open the helper inbox to pick up questions Pixie couldn’t answer or check an uncertain delivery.", link: { label: "Open Helper inbox", to: "inbox" } };
  if (data.incidents.length) return { title: "Check active notices", description: "Review the notices Pixie can quote when people ask about an incident.", link: { label: "Open Incidents", to: "incidents" } };
  return { title: "Try an event question", description: "Check the quote and citation Pixie would use, or see when a question would go to a helper.", link: { label: "Run a preview", to: "preview" } };
}

export function Overview({ role, data }: { role: Role; data: EventViewData }) {
  const waiting = data.jobs.filter(needsReview);
  const next = nextAction(role, data, waiting.length > 0);
  const connected = Boolean(data.slack?.slack_fingerprint);
  const active = data.events.filter((event) => event.active).length;
  const sourcesApproved = data.revisions.reduce((total, event) => total + event.revisions.split(",").length, 0);
  const setup = [
    { label: "Slack app", detail: connected ? "Bot credentials verified" : "Add your bot token and signing secret", ready: connected, blocked: null, to: "settings", Icon: IconChat },
    { label: "Support events", detail: data.events.length ? `${active} active of ${data.events.length}` : "Choose a public support channel", ready: active > 0, blocked: connected ? null : "After Slack setup", to: "settings", Icon: IconUsers },
    { label: "Approved knowledge", detail: sourcesApproved ? `${sourcesApproved} approved ${sourcesApproved === 1 ? "revision" : "revisions"}` : "Review the public text Pixie can cite", ready: sourcesApproved > 0, blocked: data.events.length ? null : "After event setup", to: "sources", Icon: IconDoc },
  ] as const;

  return <div className="event-stack">
    <section className="event-next" aria-labelledby="event-next-title">
      <Eyebrow>Next step</Eyebrow>
      <h2 id="event-next-title">{next.title}</h2>
      <p>{next.description}</p>
      {next.link && <ViewLink primary to={next.link.to}>{next.link.label}</ViewLink>}
    </section>
    {role !== "contributor" && <div className={role === "owner" ? "event-split" : "event-stack"}>
      {role === "owner" && <Surface heading="h2" title="Workspace readiness">
        <ul className="event-ledger">
          {setup.map(({ label, detail, ready, blocked, to, Icon }) => <li key={label}>
            <span className="event-ledger-icon" data-ready={ready}><Icon size={18} /></span>
            <div><b>{label}</b><small>{detail}</small></div>
            {ready ? <span className="event-ledger-done"><IconCheck size={16} /><span className="sr-only">Ready</span></span>
              : blocked ? <small>{blocked}</small>
              : <ViewLink to={to}>{label === "Approved knowledge" ? "Review" : "Set up"}<span className="sr-only"> {label}</span></ViewLink>}
          </li>)}
        </ul>
      </Surface>}
      <Surface heading="h2" title="Support activity">
        {data.events.length ? <ul className="event-ledger">
          <li>
            <span className="event-ledger-icon"><IconUsers size={18} /></span>
            <div><b>Recent handoffs</b><small>{waiting.length ? `${waiting.length} awaiting review` : "No handoffs waiting"}</small></div>
            <ViewLink to="inbox">Inbox</ViewLink>
          </li>
          <li>
            <span className="event-ledger-icon"><IconSiren size={18} /></span>
            <div><b>Incident notices</b><small>{data.incidents.length ? `${data.incidents.length} active` : "No active notices"}</small></div>
            <ViewLink to="incidents">Incidents</ViewLink>
          </li>
        </ul> : <Empty title="No event activity yet" description="Handoffs and notices appear here once an event is set up." />}
      </Surface>
    </div>}
    {role === "contributor" && data.events.length > 0 && <Surface heading="h2" title="Your key contribution" actions={
      <Status kind={data.key ? "success" : "warning"}>{data.key ? "Saved" : "Optional"}</Status>
    }>
      <p>{data.key ? "You can rotate, change the scope, or revoke your key from Keys." : "You decide which event can use your key and how many requests it can make per UTC day."}</p>
      <div className="event-inline-icon"><IconKey size={16} /><ViewLink to="keys">Open Keys</ViewLink></div>
    </Surface>}
  </div>;
}
