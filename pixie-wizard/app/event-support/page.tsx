import { notFound } from "next/navigation";
import { actor } from "@/lib/event-support/auth";
import { query } from "@/lib/event-support/db";
import { fixtureMode } from "@/lib/event-support/slack";
import { eventSupportEnabled, previewFixtures } from "@/lib/event-support/config";
import { chatReady } from "@/lib/event-support/chat";
import { logout } from "./actions";
import { ActionForm } from "./form";
import { DashboardFrame, DashboardWordmark, Eyebrow, PageHeader } from "../_components/DashboardShell";
import { EventSupportNav, type EventSection } from "../_components/SidebarNav";
import { ThemeToggle } from "../_components/ThemeToggle";
import { IconExit } from "../_components/icons";
import { Button, Checkbox, Empty, Select, Status, Surface, TextField } from "@/components/querencia/Primitives";
import "@/components/querencia/tokens.css";
import "./event-support.css";

export const dynamic = "force-dynamic";

type EventRow = { event: string; name: string; channel: string; active: boolean; review_days: number };
type InboxJob = {
  name: string;
  event: string;
  event_id: string;
  state: "sent" | "handoff" | "uncertain";
  thread: string;
  outcome: string | null;
  revision: string | null;
  passage: string | null;
  channel: string;
  label: string | null;
  source_status: string | null;
};
type DecisionStats = { outcome: string; total: number; p50: number | null; p95: number | null };

const hidden = (name: string, value: string) => <input type="hidden" name={name} value={value} />;
const field = (name: string, label: string, value?: string, type = "text") =>
  <TextField label={label} name={name} type={type} defaultValue={value} autoComplete={type === "password" ? "new-password" : "off"} required />;
const check = (name: string, label: string, value = false) =>
  <Checkbox label={label} name={name} value="yes" defaultChecked={value} />;

const roles = { owner: "Organizer", helper: "Helper", contributor: "Contributor" };
const outcomes: Record<string, string> = {
  quote: "Source quote",
  cache_quote: "Cached source quote",
  no_match: "No verified match",
  unsupported: "No relevant passage",
  stale: "Source changed",
  changed_before_send: "Policy changed before send",
  privacy_unverified: "Provider unavailable",
};
const outcomeLabel = (outcome: string) => outcomes[outcome] ?? outcome.replaceAll("_", " ");

export default async function EventSupportPage() {
  if (!eventSupportEnabled()) notFound();
  const fixture = fixtureMode();
  const operator = await actor();
  if (!operator) return <main className="event-support q-theme event-sign-in">
    <h1>Pixie Event Support</h1>
    <Surface title="Operator sign-in"><ActionForm label="Sign in">
      {field("team", "Slack workspace ID")}{field("operator", "Operator name")}{field("token", "Operator access token", undefined, "password")}
    </ActionForm></Surface>
  </main>;

  const { team, role, id } = operator;
  const owner = role === "owner";
  const canReview = role !== "contributor";
  const [workspace, events, contributed, chat, docs, revisions, jobs, incidents, statistics] = await Promise.all([
    owner ? query("SELECT app_id,slack_fingerprint,signing_fingerprint FROM event_workspaces WHERE team=$1", [team]) : null,
    query<EventRow>("SELECT event,name,channel,active,review_days FROM event_channels WHERE team=$1 ORDER BY event", [team]),
    query("SELECT event,fingerprint,daily_budget FROM event_keys WHERE team=$1 AND owner=$2", [team, id]),
    owner ? query("SELECT channel,enabled,fingerprint FROM event_chat_settings WHERE team=$1", [team]) : null,
    owner ? query(`SELECT s.* FROM event_channels c CROSS JOIN LATERAL (
      SELECT event,source,revision,title,kind,url,content,status,content_hash,created_at FROM event_sources
      WHERE team=c.team AND event=c.event ORDER BY (status='approved') DESC, created_at DESC LIMIT 40
    ) s WHERE c.team=$1`, [team]) : null,
    canReview ? query<{ event: string; revisions: string }>(
      "SELECT event, string_agg(revision::text, ',' ORDER BY revision) AS revisions FROM event_sources WHERE team=$1 AND status='approved' GROUP BY event", [team],
    ) : null,
    canReview ? query<InboxJob>(`SELECT c.name,j.event,j.event_id,j.state,j.thread,j.outcome,j.revision,j.passage,j.channel,r.label,
      s.status AS source_status FROM event_jobs j JOIN event_channels c USING(team,event)
      LEFT JOIN event_reviews r ON r.team=j.team AND r.event_id=j.event_id AND r.expires_at>$2
      LEFT JOIN event_sources s ON s.team=j.team AND s.event=j.event AND s.revision=j.revision
      WHERE j.team=$1 AND j.state IN ('sent','handoff','uncertain') ORDER BY j.created_at DESC LIMIT 30`, [team, Date.now()]) : null,
    canReview ? query("SELECT event,message FROM event_incidents WHERE team=$1", [team]) : null,
    canReview ? query<DecisionStats>(`SELECT outcome,count(*)::int AS total, percentile_disc(0.5) WITHIN GROUP(ORDER BY latency_ms) AS p50,
      percentile_disc(0.95) WITHIN GROUP(ORDER BY latency_ms) AS p95 FROM event_jobs WHERE team=$1 AND outcome IS NOT NULL GROUP BY outcome ORDER BY outcome`, [team]) : null,
  ]);
  const slack = workspace?.rows[0];
  const key = contributed.rows[0];
  const hasIncidentsSection = canReview && events.rows.length > 0;
  const context = events.rows.length === 1 ? events.rows[0].name : team;
  const sections: EventSection[] = [
    ...(owner ? ["sources" as const] : []),
    ...(canReview ? ["inbox", "preview"] as const : []),
    ...(hasIncidentsSection ? ["incidents" as const] : []),
    "keys",
    ...(owner ? ["settings" as const] : []),
  ];
  return <DashboardFrame
    className="event-shell"
    headerClassName="event-shell-header"
    mainClassName="event-support q-theme"
    mainId="event-content"
    sidebar={<>
      <DashboardWordmark href="/event-support" />
      <div className="mt-8 flex items-center gap-2 pl-1 text-[13px]">
        <span className="grid size-5 shrink-0 place-items-center rounded-[2px] bg-lime/15 font-display text-[10px] leading-none text-lime" aria-hidden="true">
          {context.slice(0, 2).toUpperCase()}
        </span>
        <span className="truncate text-text">{context}</span>
      </div>
      <Eyebrow className="mt-5">Event support</Eyebrow>
      <EventSupportNav sections={sections} />
    </>}
    sidebarFooter={<form action={logout} className="event-session mt-4 shrink-0 border-t border-line pt-4">
      <Button type="submit" variant="ghost" aria-label="Sign out" className="w-full">
        <span className="grid size-7 shrink-0 place-items-center rounded-[2px] bg-lime text-[13px] font-semibold text-lime-ink" aria-hidden="true">{id.slice(0, 1).toUpperCase()}</span>
        <span className="min-w-0 flex-1 text-left"><span className="block truncate text-[13px]">{id}</span>
          <span className="block truncate text-[12px] text-text-muted">{team}</span></span>
        <IconExit size={16} className="shrink-0 text-text-muted" />
      </Button>
    </form>}
    header={<>
      <div className="flex min-w-0 items-center gap-2 text-[12px]">
        <a href="/event-support" className="text-text transition-colors hover:text-brand">pixie</a>
        <span className="text-line-strong" aria-hidden="true">/</span>
        <span className="truncate text-text-muted">{context}</span>
      </div>
      <div className="ml-auto flex shrink-0 items-center gap-2">
        <ThemeToggle />
        <form action={logout} className="event-session lg:hidden">
          <Button type="submit" variant="ghost" aria-label="Sign out" title="Sign out"><IconExit size={16} /></Button>
        </form>
      </div>
      <EventSupportNav sections={sections} mobile />
    </>}
  >
    <PageHeader title="Event Support" actions={<div className="event-identity">
      <Status>{roles[role]}</Status>{fixture && <Status kind="warning">Fixture mode</Status>}
    </div>} />

    {canReview && <div className="event-workbench">
      <div className="event-column">
        {owner && <section id="sources" aria-labelledby="sources-title" tabIndex={-1}>
          <h2 id="sources-title">Knowledge</h2>
          {!events.rows.length && <Empty title="No events yet" description="Connect your Slack app and create an event in Settings." />}
          <div className="event-grid">
            {events.rows.map((event) => <Surface key={event.event} title={event.name} description={event.channel} actions={<Status kind={event.active ? "success" : "warning"}>{event.active ? "Active" : "Paused"}</Status>}>
              <div className="event-disclosures">
                {docs?.rows.filter((row) => row.event === event.event).map((row) => <details key={row.revision}>
                  <summary><span>{row.title}</span><Status kind={row.status === "approved" ? "success" : "info"}>{row.status}</Status></summary>
                  <p>{row.source} · {row.kind} · {new Date(Number(row.created_at)).toISOString()}</p>
                  {row.url && <p>{row.url}</p>}<p>SHA-256 <code>{row.content_hash}</code></p><pre>{row.content}</pre>
                  {row.status === "draft" && <ActionForm action="source-approve" label="Approve public revision">{hidden("event", event.event)}{hidden("revision", row.revision)}{check("public", "Publish this reviewed text as a cited source")}</ActionForm>}
                  {row.status === "approved" && <ActionForm action="source-retire" label="Withdraw revision">{hidden("event", event.event)}{hidden("revision", row.revision)}</ActionForm>}
                  <ActionForm action="source-delete" label="Delete revision">{hidden("event", event.event)}{hidden("revision", row.revision)}</ActionForm>
                </details>)}
                <details><summary>Add source revision</summary>
                  <ActionForm action="source-add" label="Save draft source">
                    {hidden("event", event.event)}{field("source", "Source slug")}{field("title", "Source title")}
                    <Select name="kind" label="Source type" options={[
                      { value: "text", label: "Text or Markdown" },
                      { value: "faq", label: "Curated FAQ" },
                      ...(!previewFixtures() ? [{ value: "url", label: "Public HTTPS URL" }] : []),
                    ]} />
                    {!previewFixtures() && <label className="event-field">Public source URL<input name="url" type="url" /></label>}
                    <label className="event-field">Upload text or Markdown<input name="file" type="file" accept=".txt,.md,.markdown" /></label>
                    <label className="event-field">Source text<textarea name="content" rows={6} aria-describedby={"faq-" + event.event} /></label>
                    <p id={"faq-" + event.event}>For FAQ entries, use Q: and A: lines followed by a blank line.</p>
                  </ActionForm>
                </details>
              </div>
            </Surface>)}
          </div>
        </section>}
        <HelperInbox jobs={jobs?.rows ?? []} team={team} fixture={fixture} />
      </div>
      <div className="event-column">
        <section id="preview" aria-labelledby="preview-title" tabIndex={-1}>
          <h2 id="preview-title">Preview</h2>
          {!events.rows.length && <Empty title="No events to preview" description="Preview becomes available after an organizer creates an event." />}
          <div className="event-grid">
            {events.rows.map((event) => <Surface key={event.event} title={event.name} description="See the exact quote or handoff for a question.">
              <ActionForm key={revisions?.rows.find((row) => row.event === event.event)?.revisions} action="preview" label="Check question">{hidden("event", event.event)}{field("question", "Event support question")}</ActionForm>
            </Surface>)}
          </div>
        </section>
        <section id="decision-latency" aria-label="Decision latency">
          <Surface title="Decision latency">
            {statistics?.rows.length ? <table className="event-latency" aria-label="Decision latency by outcome">
              <thead><tr><th scope="col">Outcome</th><th scope="col">Count</th><th scope="col">p50</th><th scope="col">p95</th></tr></thead>
              <tbody>{statistics.rows.map((row) => <tr key={row.outcome}>
                <th scope="row">{outcomeLabel(row.outcome)}</th>
                <td>{row.total}</td>
                <td>{row.p50 == null ? "—" : `${row.p50} ms`}</td>
                <td>{row.p95 == null ? "—" : `${row.p95} ms`}</td>
              </tr>)}</tbody>
            </table> : <Empty title="No decisions recorded yet" description="Timing appears after Pixie records its first decision." />}
          </Surface>
        </section>
      </div>
    </div>}

    {hasIncidentsSection && <section id="incidents" aria-labelledby="incidents-title" tabIndex={-1}>
      <h2 id="incidents-title">Incidents</h2>
      <div className="event-grid">{events.rows.map((event) => <Surface key={event.event} title={event.name}>
        <p>{incidents?.rows.find((row) => row.event === event.event)?.message || "No active incident"}</p>
        <ActionForm action="incident-save" label="Set incident notice">{hidden("event", event.event)}{field("message", "Public incident notice")}</ActionForm>
        <ActionForm action="incident-clear" label="Clear incident">{hidden("event", event.event)}</ActionForm>
      </Surface>)}</div>
    </section>}

    <section id="keys" aria-labelledby="keys-title" tabIndex={-1}>
      <h2 id="keys-title">Keys</h2>
      <div className="event-grid">
        <Surface title="OpenRouter contribution" description={fixture ? "The selector is using the fixture transport." : "Live selection is paused pending verification of provider privacy controls."}>
          {key && <p>{key.fingerprint} · {key.event} · {key.daily_budget} requests per UTC day</p>}
          {events.rows.length ? <ActionForm action="key-save" label={key ? "Rotate OpenRouter key or update scope" : "Add OpenRouter key"}>
            {field("key", "OpenRouter key", undefined, "password")}
            <Select name="event" label="Contribute to event" defaultValue={key?.event} options={events.rows.map((event) => ({ value: event.event, label: event.name }))} />
            {field("budget", "Maximum requests per UTC day", String(key?.daily_budget ?? 10), "number")}
            {check("consent", "Allow this event to use my key for public source selection")}
          </ActionForm> : <Empty title="No events available for contributions" />}
          {key && <ActionForm action="key-revoke" label="Revoke my key" />}
        </Surface>
      </div>
    </section>

    {owner && <section id="settings" aria-labelledby="settings-title" tabIndex={-1}>
      <h2 id="settings-title">Settings</h2>
      <div className="event-grid">
        <Surface title="Slack connection">
          <p>Slack Events request path <code>/api/event-support/slack/{team}</code></p>
          {slack?.slack_fingerprint && <p>Bot {slack.slack_fingerprint} · Signing {slack.signing_fingerprint}</p>}
          <ActionForm action="slack-save" label={slack?.slack_fingerprint ? "Rotate Slack credentials" : "Connect Slack"}>
            {field("app", "Slack app ID", slack?.app_id ?? "")}{field("token", "Slack bot token", undefined, "password")}
            {field("secret", "Slack signing secret", undefined, "password")}
          </ActionForm>
          {slack?.slack_fingerprint && <><ActionForm action="slack-test" label="Test Slack bot token" /><ActionForm action="slack-remove" label="Remove Slack credentials" /></>}
        </Surface>
        <Surface title="Chat with Pixie">
          <p>{chat?.rows[0] && chatReady() ? "Enabled in " + chat.rows[0].channel + " · " + chat.rows[0].fingerprint : "Off"}</p>
          <p>Use <code>@Pixie chat: tell me a joke about penguins</code> in the dedicated casual channel.</p>
          {chatReady() && <ActionForm action="chat-save" label={fixture ? "Enable fixture chat" : "Enable Chat with Pixie"}>
            {field("channel", "Public casual channel ID")}{field("key", fixture ? "Separate fixture chat key" : "Separate OpenRouter chat key", undefined, "password")}{check("consent", "Authorize this channel and separate chat provider")}
          </ActionForm>}
          {chat?.rows[0] && <ActionForm action="chat-remove" label="Disable chat" />}
        </Surface>
        <Surface title="Events">
          <div className="event-disclosures">
            {events.rows.map((event) => <details key={event.event}><summary>{event.name} settings</summary><EventForm event={event} /></details>)}
            <details open={events.rows.length === 0}><summary>Add event</summary><EventForm /></details>
          </div>
        </Surface>
      </div>
    </section>}
    <footer><a href="https://github.com/0xque/pixie/tree/feat/verified-source-revival-dec02">Pixie Wizard source code</a> · <a href="https://github.com/0xque/design/tree/2b348bcc8d2e4ac0ae4100c46f3defffdb64e1ef">Querencia components and license</a></footer>
  </DashboardFrame>;
}

function HelperInbox({ jobs, team, fixture }: { jobs: InboxJob[]; team: string; fixture: boolean }) {
  const waiting = jobs.filter((job) => job.state !== "sent" && job.label !== "resolved");
  const history = jobs.filter((job) => job.state === "sent" || job.label === "resolved");

  return <section id="inbox" aria-labelledby="inbox-title" tabIndex={-1}>
    <h2 id="inbox-title">Helper inbox</h2>
    <Surface title="Handoffs" description="Open a handoff to review it or take over the Slack thread." actions={<a href="/api/event-support/reviews">Export reviews</a>}>
      {waiting.length ? <div className="event-disclosures">
        {waiting.map((job) => <InboxJobRow key={job.event_id} job={job} team={team} fixture={fixture} />)}
      </div> : <Empty title="No handoffs waiting" description="Questions that need a helper appear here." />}
      {history.length > 0 && <details className="event-history">
        <summary>Recent activity <small>{history.length}</small></summary>
        <div className="event-disclosures">
          {history.map((job) => <InboxJobRow key={job.event_id} job={job} team={team} fixture={fixture} />)}
        </div>
      </details>}
    </Surface>
  </section>;
}

function InboxJobRow({ job, team, fixture }: { job: InboxJob; team: string; fixture: boolean }) {
  const resolved = job.label === "resolved";
  const status = resolved ? "Resolved" : job.state === "handoff" ? "Needs a helper" : job.state === "uncertain" ? "Delivery uncertain" : "Sent";

  return <details className="event-inbox-row">
    <summary><span>{job.name} <small>{outcomeLabel(job.outcome ?? job.state)}</small></span><Status kind={resolved || job.state === "sent" ? "success" : "warning"}>{status}</Status></summary>
    {fixture ? <p>Fixture Slack thread <code>{job.channel} · {job.thread}</code></p> :
      <p><a href={"https://app.slack.com/archives/" + job.channel + "/p" + job.thread.replace(".", "")}>Open Slack thread</a></p>}
    {job.revision && <p>{job.source_status === "approved" && <><a href={`/api/event-support/source/${team}/${job.event}/${job.revision}`}>Source snapshot</a> · </>}Revision <code>{job.revision}</code> · Passage <code>{job.passage}</code></p>}
    <ActionForm action="review-save" label="Save review">
      {hidden("event", job.event)}{hidden("job", job.event_id)}
      <Select label="Review label" name="label" defaultValue={job.label ?? "correct"} options={["correct", "wrong", "unsupported", "conflict", "stale", "resolved"].map((label) => ({ value: label, label }))} />
      <details className="event-review-extra">
        <summary>Add redacted example</summary>
        <label className="event-field">Optional redacted example<textarea name="example" /></label>
        {check("consent", "Save this redacted example under the event retention policy")}
      </details>
    </ActionForm>
    {job.label && <ActionForm action="review-delete" label="Delete review">{hidden("event", job.event)}{hidden("job", job.event_id)}</ActionForm>}
  </details>;
}

function EventForm({ event }: { event?: EventRow }) {
  return <ActionForm action="event-save" label={event ? "Save event settings" : "Create event"}>
    {event ? hidden("event", event.event) : field("event", "Event slug")}
    {field("name", "Event name", event?.name)}{field("channel", "Public support channel ID", event?.channel)}
    {field("reviewDays", "Redacted review retention in days (0 disables)", String(event?.review_days ?? 0), "number")}
    {check("active", "Enable support in this public channel", event?.active)}
  </ActionForm>;
}
