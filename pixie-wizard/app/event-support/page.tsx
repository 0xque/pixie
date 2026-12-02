import { notFound } from "next/navigation";
import { actor } from "@/lib/event-support/auth";
import { query } from "@/lib/event-support/db";
import { fixtureMode } from "@/lib/event-support/slack";
import { chatReady } from "@/lib/event-support/chat";
import { logout } from "./actions";
import { ActionForm } from "./form";
import { Button, Checkbox, Empty, Select, Stat, Status, Surface, TextField } from "@/components/querencia/Primitives";
import "@/components/querencia/tokens.css";
import "./event-support.css";

type EventRow = { event: string; name: string; channel: string; active: boolean; review_days: number };
const hidden = (name: string, value: string) => <input type="hidden" name={name} value={value} />;
const field = (name: string, label: string, value?: string, type = "text") =>
  <TextField label={label} name={name} type={type} defaultValue={value} autoComplete={type === "password" ? "new-password" : "off"} required />;
const check = (name: string, label: string, value = false) =>
  <Checkbox label={label} name={name} value="yes" defaultChecked={value} />;

export default async function EventSupportPage() {
  if (process.env.PIXIE_EVENT_ENABLED !== "1") notFound();
  const operator = await actor();
  if (!operator) return <main className="event-support">
    <h1>Pixie Event Support</h1>
    <Surface title="Operator sign-in"><ActionForm label="Sign in">
      {field("team", "Slack workspace ID")}{field("operator", "Operator name")}{field("token", "Operator access token", undefined, "password")}
    </ActionForm></Surface>
  </main>;

  const { team, role, id } = operator;
  const owner = role === "owner";
  const canReview = role !== "contributor";
  const [workspace, events, contributed, chat, docs, jobs, incidents, statistics] = await Promise.all([
    owner ? query("SELECT app_id,slack_fingerprint,signing_fingerprint FROM event_workspaces WHERE team=$1", [team]) : null,
    query<EventRow>("SELECT event,name,channel,active,review_days FROM event_channels WHERE team=$1 ORDER BY event", [team]),
    query("SELECT event,fingerprint,daily_budget FROM event_keys WHERE team=$1 AND owner=$2", [team, id]),
    owner ? query("SELECT channel,enabled,fingerprint FROM event_chat_settings WHERE team=$1", [team]) : null,
    owner ? query("SELECT event,source,revision,title,kind,url,content,status,content_hash,created_at FROM event_sources WHERE team=$1 ORDER BY created_at DESC LIMIT 40", [team]) : null,
    canReview ? query(`SELECT j.event,j.event_id,j.state,j.thread,j.outcome,j.latency_ms,j.revision,j.passage,j.channel,r.label FROM event_jobs j
      JOIN event_channels c USING(team,event) LEFT JOIN event_reviews r ON r.team=j.team AND r.event_id=j.event_id AND r.expires_at>$2
      WHERE j.team=$1 AND j.state IN ('sent','handoff','uncertain') ORDER BY j.created_at DESC LIMIT 30`, [team, Date.now()]) : null,
    canReview ? query("SELECT event,message FROM event_incidents WHERE team=$1", [team]) : null,
    canReview ? query(`SELECT outcome,count(*)::int AS total, percentile_disc(0.5) WITHIN GROUP(ORDER BY latency_ms) AS p50,
      percentile_disc(0.95) WITHIN GROUP(ORDER BY latency_ms) AS p95 FROM event_jobs WHERE team=$1 AND outcome IS NOT NULL GROUP BY outcome ORDER BY outcome`, [team]) : null,
  ]);
  const slack = workspace?.rows[0];
  const key = contributed.rows[0];
  return <main className="event-support">
    <header><div><p>Operator dashboard · {team} · <Status>{role}</Status>{fixtureMode() ? " · Fixture mode" : ""}</p><h1>Pixie Event Support</h1></div>
      <form action={logout}><Button type="submit">Sign out</Button></form></header>
    <div className="event-grid">
      {owner && <Surface title="Slack connection">
        <p>Install your own Slack app with HTTP Events API enabled.</p>
        <p>Request URL path <code>/api/event-support/slack/{team}</code></p>
        {slack?.slack_fingerprint && <p>Bot {slack.slack_fingerprint} · Signing {slack.signing_fingerprint}</p>}
        <ActionForm action="slack-save" label={slack?.slack_fingerprint ? "Rotate Slack credentials" : "Connect Slack"}>
          {field("app", "Slack app ID", slack?.app_id ?? "")}{field("token", "Slack bot token", undefined, "password")}
          {field("secret", "Slack signing secret", undefined, "password")}
        </ActionForm>
        {slack?.slack_fingerprint && <><ActionForm action="slack-test" label="Test Slack bot token" /><ActionForm action="slack-remove" label="Remove Slack credentials" /></>}
      </Surface>}
      <Surface title="OpenRouter selector">
        <p>{fixtureMode() ? "Fixture Decisions transport." : "Live selection is paused pending verification of route privacy controls."}</p>
        {key && <p>{key.fingerprint} · {key.event} · {key.daily_budget} requests per UTC day</p>}
        {events.rows.length > 0 && <ActionForm action="key-save" label={key ? "Rotate OpenRouter key or update scope" : "Add OpenRouter key"}>
          {field("key", "OpenRouter key", undefined, "password")}
          <Select name="event" label="Contribute to event" defaultValue={key?.event} options={events.rows.map((event) => ({ value: event.event, label: event.name }))} />
          {field("budget", "Maximum requests per UTC day", String(key?.daily_budget ?? 10), "number")}
          {check("consent", "Allow this event to use my key for public source selection")}
        </ActionForm>}
        {key && <ActionForm action="key-revoke" label="Revoke my key" />}
      </Surface>
      {owner && <Surface title="Chat with Pixie">
        <p>{chat?.rows[0] ? "Enabled in " + chat.rows[0].channel + " · " + chat.rows[0].fingerprint : "Off"}</p>
        <p>Use <code>@Pixie chat: tell me a joke about penguins</code> in a dedicated casual channel. Event questions are directed to event support.</p>
        {chatReady() && <ActionForm action="chat-save" label={fixtureMode() ? "Enable fixture chat" : "Enable Chat with Pixie"}>
          {field("channel", "Public casual channel ID")}{field("key", fixtureMode() ? "Separate fixture chat key" : "Separate OpenRouter chat key", undefined, "password")}{check("consent", "Authorize this channel and separate chat provider")}
        </ActionForm>}
        {chat?.rows[0] && <ActionForm action="chat-remove" label="Disable chat" />}
      </Surface>}
      {owner && <Surface title="Add event"><EventForm /></Surface>}
    </div>
    {events.rows.map((event) => <Surface key={event.event} title={event.name} description={"Event support · " + event.channel} actions={<Status kind={event.active ? "success" : "warning"}>{event.active ? "Active" : "Paused"}</Status>}>
      {owner && <details><summary>Event settings</summary><EventForm event={event} /></details>}
      {owner && <details><summary>Add source revision</summary>
        <ActionForm action="source-add" label="Save draft source">
          {hidden("event", event.event)}{field("source", "Source slug")}{field("title", "Source title")}
          <Select name="kind" label="Source type" options={[{ value: "text", label: "Text or Markdown" }, { value: "url", label: "Public HTTPS URL" }, { value: "faq", label: "Curated FAQ" }]} />
          <label>Public source URL<input name="url" type="url" /></label>
          <label>Upload text or Markdown<input name="file" type="file" accept=".txt,.md,.markdown" /></label>
          <label>Text or FAQ. Use Q: and A: lines with a blank line between entries.<textarea name="content" rows={6} /></label>
        </ActionForm>
      </details>}
      {docs?.rows.filter((row) => row.event === event.event).map((row) => <details key={row.revision}>
        <summary>{row.title} · {row.status}</summary>
        <p>{row.source} · {row.kind} · {new Date(Number(row.created_at)).toISOString()}</p>
        {row.url && <p>{row.url}</p>}<p>SHA-256 <code>{row.content_hash}</code></p><pre>{row.content}</pre>
        {row.status === "draft" && <ActionForm action="source-approve" label="Approve public revision">{hidden("event", event.event)}{hidden("revision", row.revision)}{check("public", "Publish this reviewed text as a cited source")}</ActionForm>}
        {row.status === "approved" && <ActionForm action="source-retire" label="Withdraw revision">{hidden("event", event.event)}{hidden("revision", row.revision)}</ActionForm>}
        <ActionForm action="source-delete" label="Delete revision">{hidden("event", event.event)}{hidden("revision", row.revision)}</ActionForm>
      </details>)}
      {canReview && <div className="event-grid">
        <Surface title="Answer preview"><ActionForm action="preview" label="Check question">{hidden("event", event.event)}{field("question", "Event support question")}</ActionForm></Surface>
        <Surface title="Active incident"><p>{incidents?.rows.find((row) => row.event === event.event)?.message || "None"}</p>
          <ActionForm action="incident-save" label="Set incident notice">{hidden("event", event.event)}{field("message", "Public incident notice")}</ActionForm>
          <ActionForm action="incident-clear" label="Clear incident">{hidden("event", event.event)}</ActionForm>
        </Surface>
      </div>}
    </Surface>)}
    {canReview && <Surface title="Helper inbox and quality review">
      <p>Open the original Slack thread to take over. Pixie keeps outcome data and source IDs. An optional redacted review example is stored only with event consent.</p>
      <p><a href="/api/event-support/reviews">Export workspace reviews</a></p>
      {jobs?.rows.map((job) => <details key={job.event_id}>
        <summary>{job.event} · <Status kind={job.state === "sent" ? "success" : "warning"}>{job.label === "resolved" ? "resolved" : job.state}</Status> · {job.outcome}</summary>
        <p><a href={"https://app.slack.com/archives/" + job.channel + "/p" + job.thread.replace(".", "")}>Open Slack thread</a></p>
        {job.revision && <p>Revision {job.revision} · Passage {job.passage}</p>}
        <ActionForm action="review-save" label="Save review">
          {hidden("event", job.event)}{hidden("job", job.event_id)}
          <Select label="Review label" name="label" defaultValue={job.label ?? "correct"} options={["correct", "wrong", "unsupported", "conflict", "stale", "resolved"].map((label) => ({ value: label, label }))} />
          <label>Optional redacted example<textarea name="example" /></label>
          {check("consent", "Save this redacted example under the event retention policy")}
        </ActionForm>
        {job.label && <ActionForm action="review-delete" label="Delete review">{hidden("event", job.event)}{hidden("job", job.event_id)}</ActionForm>}
      </details>)}
      <h3>Selection and decision latency</h3>
      {statistics?.rows.length ? <div className="event-grid">{statistics.rows.map((row) => <Stat key={row.outcome} label={row.outcome} value={String(row.total)} note={`p50 ${row.p50 ?? "—"} ms · p95 ${row.p95 ?? "—"} ms`} />)}</div> : <Empty title="No decisions recorded yet." />}
    </Surface>}
    <footer><a href="https://github.com/0xque/pixie/tree/feat/verified-source-revival-dec02">Pixie Wizard source code</a> · <a href="https://github.com/0xque/design/tree/2b348bcc8d2e4ac0ae4100c46f3defffdb64e1ef">Querencia components and license</a></footer>
  </main>;
}

function EventForm({ event }: { event?: EventRow }) {
  return <ActionForm action="event-save" label={event ? "Save event settings" : "Create event"}>
    {event ? hidden("event", event.event) : field("event", "Event slug")}
    {field("name", "Event name", event?.name)}{field("channel", "Public support channel ID", event?.channel)}
    {field("reviewDays", "Redacted review retention in days (0 disables)", String(event?.review_days ?? 0), "number")}
    {check("active", "Enable support in this public channel", event?.active)}
  </ActionForm>;
}
