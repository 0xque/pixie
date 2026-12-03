import { previewFixtures } from "@/lib/event-support/config";
import { Empty, Select, Status, Surface } from "@/components/querencia/Primitives";
import { type EventViewData, type InboxJob, type Source, type SupportEvent } from "./data";
import { ActionForm } from "./form";
import { needsReview } from "./overview";
import { Consent, Field, hidden, NoEvent } from "./ui";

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
const sourceTypes = { text: "Text or Markdown", faq: "Curated FAQ", url: "Public HTTPS URL" };
const sourceStatus = { approved: "Approved", draft: "Draft", retired: "Retired" };
const reviewLabels = ["correct", "wrong", "unsupported", "conflict", "stale", "resolved"].map((label) => ({ value: label, label }));

export function Knowledge({ events, sources }: Pick<EventViewData, "events" | "sources">) {
  const hostedFixture = previewFixtures();
  if (!events.length) return <NoEvent owner title="No events yet" description="Create an event before adding the handbook or FAQ Pixie can cite." />;

  return <section id="sources" aria-label="Event source library" className="event-stack">
    {events.map((event) => {
      const eventSources = sources.filter((source) => source.event === event.event);
      return <Surface key={event.event} heading="h2" title={event.name} description={`Support channel ${event.channel}`} actions={
        <Status kind={event.active ? "success" : "warning"}>{event.active ? "Active" : "Paused"}</Status>
      }>
        {!eventSources.length && <Empty title="No source revisions yet" description="Start with a handbook or FAQ. A draft becomes available to Pixie after you approve it." />}
        <div className="event-disclosures">
          {eventSources.map((source) => <SourceRevision key={source.revision} source={source} />)}
          <details className="event-add">
            <summary>Add source revision</summary>
            <ActionForm action="source-add" label="Save draft source" primary>
              {hidden("event", event.event)}
              <div className="event-field-grid">
                <Field name="source" label="Source slug" description="Use the same slug when replacing an existing source." />
                <Field name="title" label="Source title" />
              </div>
              <Select name="kind" label="Source type" options={[
                { value: "text", label: sourceTypes.text },
                { value: "faq", label: sourceTypes.faq },
                ...(!hostedFixture ? [{ value: "url", label: sourceTypes.url }] : []),
              ]} />
              {!hostedFixture && <label className="event-field">Public source URL<input name="url" type="url" /></label>}
              <label className="event-field">Upload text or Markdown<input name="file" type="file" accept=".txt,.md,.markdown" /></label>
              <label className="event-field">Source text<textarea name="content" rows={5} aria-describedby={"faq-" + event.event} /></label>
              <p id={"faq-" + event.event}>For FAQ entries, use Q: and A: lines followed by a blank line.</p>
            </ActionForm>
          </details>
        </div>
      </Surface>;
    })}
  </section>;
}

function SourceRevision({ source }: { source: Source }) {
  const { event, revision, title, kind, url, content, status, content_hash, created_at } = source;
  const date = new Date(Number(created_at));
  return <details>
    <summary className="event-record">
      <span>{title}<small>{sourceTypes[kind as keyof typeof sourceTypes] ?? kind}</small></span>
      <Status kind={status === "approved" ? "success" : status === "draft" ? "warning" : "info"}>{sourceStatus[status]}</Status>
    </summary>
    <pre className="event-source-text">{content}</pre>
    <details className="event-extra">
      <summary>Revision details</summary>
      <dl className="event-details">
        <div><dt>Source slug</dt><dd><code>{source.source}</code></dd></div>
        <div><dt>Created</dt><dd><time dateTime={date.toISOString()}>{date.toISOString().slice(0, 10)} UTC</time></dd></div>
        {url && <div><dt>Source URL</dt><dd>{url}</dd></div>}
        <div><dt>SHA-256</dt><dd><code>{content_hash}</code></dd></div>
      </dl>
    </details>
    <div className="event-record-actions">
      {status === "draft" && <ActionForm action="source-approve" label="Approve public revision" primary>
        {hidden("event", event)}{hidden("revision", revision)}
        <Consent name="public" label="Publish this reviewed text as a cited source" />
      </ActionForm>}
      {status === "approved" && <ActionForm action="source-retire" label="Withdraw revision">{hidden("event", event)}{hidden("revision", revision)}</ActionForm>}
      <ActionForm action="source-delete" label="Delete revision">{hidden("event", event)}{hidden("revision", revision)}</ActionForm>
    </div>
  </details>;
}

export function Preview({ events, revisions, latency, owner }: Pick<EventViewData, "events" | "revisions" | "latency"> & { owner: boolean }) {
  if (!events.length) return <NoEvent owner={owner} title="No events to preview" description="An organizer must create an event before you can check a question." />;

  return <div className="event-split event-preview-grid">
    <section id="preview" className="event-stack" aria-label="Preview forms">
      {events.map((event) => <Surface key={event.event} heading="h2" title={event.name} description="See the quote, citation, or handoff Pixie would return. Preview sends nothing to Slack.">
        <ActionForm key={revisions.find((row) => row.event === event.event)?.revisions} action="preview" label="Check question" primary>
          {hidden("event", event.event)}
          <Field name="question" label="Event support question" />
        </ActionForm>
      </Surface>)}
    </section>
    <section id="decision-latency" aria-label="Decision latency">
      <Surface heading="h2" title="Decision latency" description="Timing from recorded support decisions in this workspace.">
        {latency.length ? <table className="event-latency" aria-label="Decision latency by outcome">
          <thead><tr><th scope="col">Outcome</th><th scope="col">Count</th><th scope="col">p50</th><th scope="col">p95</th></tr></thead>
          <tbody>{latency.map((row) => <tr key={row.outcome}>
            <th scope="row">{outcomeLabel(row.outcome)}</th>
            <td>{row.total}</td><td>{row.p50 == null ? "—" : `${row.p50} ms`}</td><td>{row.p95 == null ? "—" : `${row.p95} ms`}</td>
          </tr>)}</tbody>
        </table> : <Empty title="No decisions recorded yet" description="Timing appears here after a support decision is recorded." />}
      </Surface>
    </section>
  </div>;
}

export function HelperInbox({ jobs, team, fixture }: { jobs: InboxJob[]; team: string; fixture: boolean }) {
  const waiting = jobs.filter(needsReview);
  const history = jobs.filter((job) => !needsReview(job));
  return <section id="inbox" className="event-stack" aria-label="Helper inbox">
    <Surface heading="h2" title="Waiting for review" description="Open a handoff to review it or take over its Slack thread.">
      {waiting.length ? <div className="event-disclosures">
        {waiting.map((job) => <InboxJobRow key={job.event_id} job={job} team={team} fixture={fixture} />)}
      </div> : <Empty title="No handoffs waiting" description="Questions Pixie can’t verify and uncertain deliveries appear here." />}
    </Surface>
    <Surface heading="h2" title="Recent activity">
      {history.length ? <details className="event-history">
        <summary>Sent and resolved <small>({history.length})</small></summary>
        <div className="event-disclosures">
          {history.map((job) => <InboxJobRow key={job.event_id} job={job} team={team} fixture={fixture} />)}
        </div>
      </details> : <p>No sent or resolved decisions in the recent activity window.</p>}
    </Surface>
  </section>;
}

function InboxJobRow({ job, team, fixture }: { job: InboxJob; team: string; fixture: boolean }) {
  const resolved = job.label === "resolved";
  const status = resolved ? "Resolved" : job.state === "handoff" ? "Needs a helper" : job.state === "uncertain" ? "Delivery uncertain" : "Sent";
  return <details className="event-inbox-row">
    <summary className="event-record">
      <span>{job.name}<small>{outcomeLabel(job.outcome ?? job.state)}</small></span>
      <Status kind={resolved || job.state === "sent" ? "success" : "warning"}>{status}</Status>
    </summary>
    <div className="event-review-content">
      {fixture ? <p>Fixture Slack thread <code>{job.channel} · {job.thread}</code></p> :
        <a href={"https://app.slack.com/archives/" + job.channel + "/p" + job.thread.replace(".", "")}>Open Slack thread</a>}
      {job.revision && <p>{job.source_status === "approved" && <><a href={`/api/event-support/source/${team}/${job.event}/${job.revision}`}>Source snapshot</a> · </>}Revision <code>{job.revision}</code> · Passage <code>{job.passage}</code></p>}
      <ActionForm action="review-save" label="Save review" primary>
        {hidden("event", job.event)}{hidden("job", job.event_id)}
        <Select label="Review label" name="label" defaultValue={job.label ?? "correct"} options={reviewLabels} />
        <details className="event-extra">
          <summary>Add redacted example</summary>
          <label className="event-field">Optional redacted example<textarea name="example" rows={3} /></label>
          <Consent name="consent" label="Save this redacted example under the event retention policy" />
        </details>
      </ActionForm>
      {job.label && <ActionForm action="review-delete" label="Delete review">{hidden("event", job.event)}{hidden("job", job.event_id)}</ActionForm>}
    </div>
  </details>;
}

export function Incidents({ events, incidents, owner }: Pick<EventViewData, "events" | "incidents"> & { owner: boolean }) {
  if (!events.length) return <NoEvent owner={owner} title="No events for incident notices" description="Notices are scoped to a single event and become available after setup." />;
  return <section id="incidents" aria-label="Event notices" className="event-stack">
    {events.map((event) => <EventNotice key={event.event} event={event} message={incidents.find((row) => row.event === event.event)?.message} />)}
  </section>;
}

function EventNotice({ event, message }: { event: SupportEvent; message?: string }) {
  return <Surface heading="h2" title={event.name} description={`Support channel ${event.channel}`} actions={
    <Status kind={message ? "warning" : "success"}>{message ? "Notice active" : "No active incident"}</Status>
  }>
    {message ? <blockquote>{message}</blockquote> : <p>Publish a short public update when this event has an issue attendees should know about.</p>}
    <div className="event-disclosures">
      <details>
        <summary>{message ? "Edit active notice" : "Write a notice"}</summary>
        <ActionForm action="incident-save" label="Set incident notice" primary>
          {hidden("event", event.event)}
          <label className="event-field">Public incident notice<textarea name="message" rows={3} defaultValue={message} maxLength={700} required /></label>
        </ActionForm>
      </details>
    </div>
    {message && <ActionForm action="incident-clear" label="Clear incident">{hidden("event", event.event)}</ActionForm>}
  </Surface>;
}
