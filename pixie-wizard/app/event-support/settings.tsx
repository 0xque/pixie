import { chatReady } from "@/lib/event-support/chat";
import { Select, Status, Surface } from "@/components/querencia/Primitives";
import { type SupportEvent, type EventViewData } from "./data";
import { ActionForm, Disclosure } from "./form";
import { Consent, Field, hidden, NoEvent } from "./ui";

export function Keys({ events, contribution, owner, fixture }: {
  events: SupportEvent[]; contribution: EventViewData["key"]; owner: boolean; fixture: boolean;
}) {
  if (!events.length) return <NoEvent owner={owner} title="No events available for contributions" description="An organizer must create an event before it can receive an event-scoped key." />;
  const event = events.find((item) => item.event === contribution?.event);

  return <section id="keys" className="event-stack" aria-label="Key controls">
    <Surface heading="h2" title={contribution ? "Your OpenRouter key" : "Contribute an OpenRouter key"} actions={
      <Status kind={contribution ? "success" : "info"}>{contribution ? "Key saved" : "Optional"}</Status>
    }>
      <p>{fixture ? "Source selection uses a fixture transport in this workspace." : "Live selection is paused pending verification of provider privacy controls."}</p>
      {contribution && <dl className="event-details event-key-scope">
        <div><dt>Event</dt><dd>{event?.name ?? contribution.event}</dd></div>
        <div><dt>Daily limit</dt><dd>{contribution.daily_budget} requests per UTC day</dd></div>
        <div><dt>Fingerprint</dt><dd><code>{contribution.fingerprint}</code></dd></div>
      </dl>}
      <div className="event-disclosures">
        <Disclosure label={contribution ? "Manage key and scope" : "Add a key"} defaultOpen={!contribution}>
          <ActionForm action="key-save" label={contribution ? "Rotate OpenRouter key or update scope" : "Add OpenRouter key"} primary>
            <Field name="key" label="OpenRouter key" type="password" />
            <div className="event-field-grid">
              <Select name="event" label="Contribute to event" defaultValue={contribution?.event} options={events.map((item) => ({ value: item.event, label: item.name }))} />
              <Field name="budget" label="Maximum requests per UTC day" defaultValue={String(contribution?.daily_budget ?? 10)} type="number" />
            </div>
            <Consent name="consent" label="Allow this event to use my key for public source selection" />
          </ActionForm>
          {contribution && <ActionForm action="key-revoke" label="Revoke my key" />}
        </Disclosure>
      </div>
    </Surface>
  </section>;
}

export function Settings({ team, events, slack, chat, fixture }: Pick<EventViewData, "events" | "slack" | "chat"> & { team: string; fixture: boolean }) {
  const connected = Boolean(slack?.slack_fingerprint);
  const available = chatReady();
  return <div id="settings" className="event-split event-settings-grid">
    <div className="event-stack">
      <Surface heading="h2" title="Slack connection" description="Connect the Slack app that receives and replies to event questions." actions={
        <Status kind={connected ? "success" : "warning"}>{connected ? "Credentials saved" : "Setup required"}</Status>
      }>
        <dl className="event-details">
          <div><dt>Slack Events request path</dt><dd><code>/api/event-support/slack/{team}</code></dd></div>
        </dl>
        <div className="event-disclosures">
          <Disclosure label={connected ? "Manage Slack credentials" : "Enter Slack credentials"} defaultOpen={!connected}>
            {connected && <p>Bot <code>{slack?.slack_fingerprint}</code> · Signing <code>{slack?.signing_fingerprint}</code></p>}
            <ActionForm action="slack-save" label={connected ? "Rotate Slack credentials" : "Connect Slack"} primary>
              <Field name="app" label="Slack app ID" defaultValue={slack?.app_id ?? ""} />
              <div className="event-field-grid">
                <Field name="token" label="Slack bot token" type="password" />
                <Field name="secret" label="Slack signing secret" type="password" />
              </div>
            </ActionForm>
            {connected && <div className="event-record-actions">
              <ActionForm action="slack-test" label="Test Slack bot token" />
              <ActionForm action="slack-remove" label="Remove Slack credentials" />
            </div>}
          </Disclosure>
        </div>
      </Surface>

      <Surface heading="h2" title="Events" description={connected ? "Set the support channel, availability, and review retention for each event." : "Connect your Slack app before creating an event."}>
        <div className="event-disclosures">
          {events.map((event) => <details key={event.event}>
            <summary className="event-record">
              <span>{event.name}<small>{event.channel}</small></span>
              <Status kind={event.active ? "success" : "warning"}>{event.active ? "Active" : "Paused"}</Status>
            </summary>
            <EventForm event={event} />
          </details>)}
          <Disclosure label="Add event" defaultOpen={connected && events.length === 0}><EventForm /></Disclosure>
        </div>
      </Surface>
    </div>

    <Surface heading="h2" title="Chat with Pixie" description="Optional casual chat runs in a separate public Slack channel." actions={
      <Status kind={chat?.enabled && available ? "success" : "info"}>{chat?.enabled && available ? "Enabled" : "Off"}</Status>
    }>
      {chat?.enabled && available && <p>Enabled in <code>{chat.channel}</code> · <code>{chat.fingerprint}</code></p>}
      {available ? <div className="event-disclosures">
        <details>
          <summary>{chat ? "Manage casual chat" : "Set up casual chat"}</summary>
          <p>In that channel, try <code>@Pixie chat: tell me a joke about penguins</code>.</p>
          <ActionForm action="chat-save" label={fixture ? "Enable fixture chat" : "Enable Chat with Pixie"}>
            <Field name="channel" label="Public casual channel ID" />
            <Field name="key" label={fixture ? "Separate fixture chat key" : "Separate OpenRouter chat key"} type="password" />
            <Consent name="consent" label="Authorize this channel and separate chat provider" />
          </ActionForm>
          {chat && <ActionForm action="chat-remove" label="Disable chat" />}
        </details>
      </div> : <p>Casual chat is unavailable in the current runtime configuration.</p>}
      {!available && chat && <ActionForm action="chat-remove" label="Disable chat" />}
    </Surface>
  </div>;
}

function EventForm({ event }: { event?: SupportEvent }) {
  return <ActionForm action="event-save" label={event ? "Save event settings" : "Create event"} primary>
    {event ? hidden("event", event.event) : <Field name="event" label="Event slug" />}
    <div className="event-field-grid">
      <Field name="name" label="Event name" defaultValue={event?.name} />
      <Field name="channel" label="Public support channel ID" defaultValue={event?.channel} />
    </div>
    <Field name="reviewDays" label="Redacted review retention in days (0 disables)" defaultValue={String(event?.review_days ?? 0)} type="number" />
    <Consent name="active" label="Enable support in this public channel" defaultChecked={event?.active} />
  </ActionForm>;
}
