import { randomUUID } from "node:crypto";
import type { Actor, Role } from "./auth";
import { digest, fingerprint, protect, sha } from "./crypto";
import { installation, query, transaction } from "./db";
import { passages, shareable } from "./engine";
import { HANDOFF, preview } from "./runtime";
import { fixtureMode, slackTransport } from "./slack";
import { importSource } from "./sources";
import { chatReady } from "./chat";
import { previewFixtures } from "./config";

function requireRole(actor: Actor, ...allowed: Role[]) {
  if (!allowed.includes(actor.role)) throw new Error("This action requires a different role");
}

function checked(value: string, pattern: RegExp, error: string) {
  if (!pattern.test(value)) throw new Error(error);
  return value;
}
const eventId = (value: string) => checked(value, /^[a-z0-9][a-z0-9-]{0,49}$/, "Enter an event slug");
const channelId = (value: string) => checked(value, /^C[A-Z0-9]{2,31}$/, "Enter a public Slack channel ID");
const revisionId = (value: string) => checked(value, /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/, "Invalid revision");

export async function administer(actor: Actor, form: FormData) {
  const { team, id } = actor;
  const field = (name: string) => String(form.get(name) ?? "").trim();
  const action = field("action");
  if (action === "slack-save") {
    requireRole(actor, "owner");
    const app = checked(field("app"), /^A[A-Z0-9]{2,31}$/, "Enter the Slack app ID");
    const token = checked(field("token"), /^xoxb-[\w-]{8,200}$/, "Enter a Slack bot token");
    const secret = checked(field("secret"), /^[a-zA-Z0-9_-]{16,160}$/, "Enter the Slack signing secret");
    const bot = await slackTransport().authenticate(token, team);
    await query(`INSERT INTO event_workspaces(team,app_id,bot_user,slack_token,slack_secret,slack_fingerprint,signing_fingerprint,slack_version)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT(team) DO UPDATE SET app_id=excluded.app_id,bot_user=excluded.bot_user,
      slack_token=excluded.slack_token,slack_secret=excluded.slack_secret,slack_fingerprint=excluded.slack_fingerprint,
      signing_fingerprint=excluded.signing_fingerprint,slack_version=excluded.slack_version`,
      [team, app, bot, protect(token, team + ":bot"), protect(secret, team + ":signing"), fingerprint(token), fingerprint(secret), randomUUID()]);
    return { message: "Slack bot token verified for this workspace. Test the signing secret with Slack's URL challenge." };
  }
  if (action === "slack-remove") {
    requireRole(actor, "owner");
    await query("UPDATE event_workspaces SET app_id=NULL,bot_user=NULL,slack_token=NULL,slack_secret=NULL,slack_fingerprint=NULL,signing_fingerprint=NULL,slack_version=NULL WHERE team=$1", [team]);
    return { message: "Slack credentials removed." };
  }
  if (action === "slack-test") {
    requireRole(actor, "owner");
    const install = await installation(team);
    if (!install) throw new Error("Connect Slack first");
    if (await slackTransport().authenticate(install.slack_token, team) !== install.bot_user) throw new Error("Slack bot identity changed");
    return { message: "Slack bot token verified for this workspace." };
  }
  if (action === "key-revoke") {
    requireRole(actor, "owner", "helper", "contributor");
    await transaction(async (client) => {
      await client.query("SELECT team FROM event_workspaces WHERE team=$1 FOR UPDATE", [team]);
      await client.query("DELETE FROM event_keys WHERE team=$1 AND owner=$2", [team, id]);
    });
    return { message: "Your contributed key was revoked." };
  }
  if (action === "chat-save" || action === "chat-remove") {
    requireRole(actor, "owner");
    await transaction(async (client) => {
      await client.query("SELECT team FROM event_workspaces WHERE team=$1 FOR UPDATE", [team]);
      if (action === "chat-remove") {
        await client.query("DELETE FROM event_chat_settings WHERE team=$1", [team]);
        return;
      }
      if (!chatReady() || field("consent") !== "yes") throw new Error("Explicitly authorize the casual chat route");
      const install = await installation(team);
      const channel = channelId(field("channel"));
      const { rows } = await client.query("SELECT 1 FROM event_channels WHERE team=$1 AND channel=$2", [team, channel]);
      if (rows.length || !install || !(await slackTransport().isPublic(install.slack_token, channel))) throw new Error("Use a separate public casual channel");
      const key = checked(field("key"), fixtureMode() ? /^chat-fixture-[a-z0-9-]{8,100}$/ : /^sk-or-v1-[a-zA-Z0-9-]{8,180}$/, "Enter a separate chat key");
      const keyDigest = digest("key-unique", key);
      const duplicate = await client.query("SELECT 1 FROM event_keys WHERE team=$1 AND digest=$2", [team, keyDigest]);
      if (duplicate.rowCount) throw new Error("Chat needs its own dedicated key");
      await client.query(`INSERT INTO event_chat_settings(team,channel,enabled,secret,fingerprint,version,key_digest) VALUES($1,$2,true,$3,$4,$5,$6)
        ON CONFLICT(team) DO UPDATE SET channel=excluded.channel,enabled=true,secret=excluded.secret,fingerprint=excluded.fingerprint,version=excluded.version,key_digest=excluded.key_digest`,
        [team, channel, protect(key, team + ":chat-provider"), fingerprint(key), randomUUID(), keyDigest]);
    });
    return { message: action === "chat-save" ? "Chat with Pixie enabled for the selected casual channel." : "Chat with Pixie disabled." };
  }

  const event = eventId(field("event"));
  if (action === "event-save") {
    requireRole(actor, "owner");
    const channel = channelId(field("channel"));
    const name = checked(field("name"), /^[^\x00-\x1f]{2,90}$/, "Enter an event name");
    const reviews = Number(field("reviewDays"));
    if (!Number.isInteger(reviews) || reviews < 0 || reviews > 14) throw new Error("Review retention must be between 0 and 14 days");
    const install = await installation(team);
    if (!install || !(await slackTransport().isPublic(install.slack_token, channel))) throw new Error("Use a public, non-shared channel in the connected workspace");
    await transaction(async (client) => {
      const { rows: [current] } = await client.query("SELECT slack_version FROM event_workspaces WHERE team=$1 FOR UPDATE", [team]);
      if (current.slack_version !== install.slack_version) throw new Error("Slack connection changed. Try again.");
      const { rows } = await client.query("SELECT 1 FROM event_chat_settings WHERE team=$1 AND channel=$2", [team, channel]);
      if (rows.length) throw new Error("Choose a channel separate from Chat with Pixie");
      await client.query(`INSERT INTO event_channels(team,event,channel,name,active,review_days) VALUES($1,$2,$3,$4,$5,$6)
        ON CONFLICT(team,event) DO UPDATE SET name=excluded.name,channel=excluded.channel,active=excluded.active,review_days=excluded.review_days`,
        [team, event, channel, name, field("active") === "yes", reviews]);
      await client.query(`DELETE FROM event_reviews r USING event_jobs j WHERE r.team=j.team AND r.event_id=j.event_id AND r.team=$1 AND j.event=$2
        AND ($3::integer=0 OR r.expires_at>$4)`, [team, event, reviews, Date.now() + reviews * 86400000]);
      await client.query("UPDATE event_jobs SET state='discarded',question=NULL,outcome='event_updated' WHERE team=$1 AND event=$2 AND state IN ('queued','processing')", [team, event]);
    });
    return { message: "Event settings saved." };
  }
  if (action === "key-save") {
    const budget = Number(field("budget"));
    if (!Number.isInteger(budget) || budget < 1 || budget > 1000 || field("consent") !== "yes") throw new Error("Set a daily budget and authorize the chosen event");
    const key = checked(field("key"), /^sk-or-(?:v1|fixture)-[a-zA-Z0-9-]{8,180}$/, "Enter a valid OpenRouter key");
    if (fixtureMode() !== key.startsWith("sk-or-fixture-")) throw new Error("Use a key for the current transport mode");
    await transaction(async (client) => {
      await client.query("SELECT team FROM event_workspaces WHERE team=$1 FOR UPDATE", [team]);
      const keyDigest = digest("key-unique", key);
      const duplicate = await client.query("SELECT 1 FROM event_chat_settings WHERE team=$1 AND key_digest=$2", [team, keyDigest]);
      if (duplicate.rowCount) throw new Error("The selector needs its own dedicated key");
      await client.query(`INSERT INTO event_keys(team,owner,event,secret,digest,fingerprint,version,daily_budget) VALUES($1,$2,$3,$4,$5,$6,$7,$8)
        ON CONFLICT(team,owner) DO UPDATE SET event=excluded.event,secret=excluded.secret,digest=excluded.digest,
          fingerprint=excluded.fingerprint,version=excluded.version,daily_budget=excluded.daily_budget`,
        [team, id, event, protect(key, team + ":key:" + id), keyDigest, fingerprint(key), randomUUID(), budget]);
    });
    return { message: "Your key and scope were saved." };
  }
  if (action === "preview") {
    requireRole(actor, "owner", "helper");
    const question = field("question");
    const result = await preview(team, event, question);
    return {
      message: result.text ? "Verified source quote" : "Would hand off",
      preview: {
        ...result, question: shareable(question, 700) ? question : undefined,
        handoff: result.text ? undefined : HANDOFF,
      },
    };
  }
  if (action === "source-add") {
    requireRole(actor, "owner");
    const source = eventId(field("source"));
    const title = checked(field("title"), /^[^\x00-\x1f]{2,90}$/, "Enter a source title");
    const kind = checked(field("kind"), /^(?:url|text|faq)$/, "Choose URL, text, or FAQ");
    if (kind === "url" && previewFixtures()) throw new Error("Use fictional text, Markdown, or FAQ in this preview");
    const file = form.get("file");
    if (file instanceof File && file.size > 96 * 1024) throw new Error("Sources must be at most 96 KiB");
    if (file instanceof File && file.size && !/\.(?:txt|md|markdown)$/i.test(file.name)) throw new Error("Upload Markdown or plain text");
    const imported = kind === "url"
      ? await importSource(field("url"), (process.env.PIXIE_EVENT_SOURCE_HOSTS || "").split(",").map((v) => v.trim().toLowerCase()).filter(Boolean))
      : { url: null, content: (file instanceof File && file.size ? await file.text() : field("content")).replace(/\r\n/g, "\n").trim() };
    if (!imported.content || Buffer.byteLength(imported.content) > 96 * 1024) throw new Error("Sources must contain at most 96 KiB of text");
    const revision = randomUUID();
    const hash = sha(imported.content);
    if (!passages({ revision, title, content: imported.content, content_hash: hash, kind }).length) throw new Error("No eligible section was found. Use complete public paragraphs.");
    await query(`INSERT INTO event_sources(team,event,source,revision,title,kind,url,content,content_hash,created_at,status)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'draft')`, [team, event, source, revision, title, kind, imported.url, imported.content, hash, Date.now()]);
    return { message: "Review the draft before approving it." };
  }
  if (["source-approve", "source-retire", "source-delete"].includes(action)) {
    requireRole(actor, "owner");
    const revision = revisionId(field("revision"));
    await transaction(async (client) => {
      await client.query("SELECT team FROM event_workspaces WHERE team=$1 FOR UPDATE", [team]);
      const { rows: [row] } = await client.query("SELECT source,status FROM event_sources WHERE team=$1 AND event=$2 AND revision=$3", [team, event, revision]);
      if (!row) throw new Error("Source revision was not found");
      if (action === "source-approve") {
        if (row.status !== "draft" || field("public") !== "yes") throw new Error("Review the draft and confirm the snapshot is public");
        const { rows: [count] } = await client.query("SELECT count(*)::int AS total FROM event_sources WHERE team=$1 AND event=$2 AND status='approved' AND source<>$3", [team, event, row.source]);
        if (count.total >= 20) throw new Error("An event can use up to 20 approved sources");
        await client.query("UPDATE event_sources SET status='retired' WHERE team=$1 AND event=$2 AND source=$3 AND status='approved'", [team, event, row.source]);
        await client.query("UPDATE event_sources SET status='approved' WHERE team=$1 AND event=$2 AND revision=$3", [team, event, revision]);
      } else if (action === "source-retire") {
        await client.query("UPDATE event_sources SET status='retired' WHERE team=$1 AND event=$2 AND revision=$3", [team, event, revision]);
      } else {
        await client.query("DELETE FROM event_sources WHERE team=$1 AND event=$2 AND revision=$3", [team, event, revision]);
      }
      await client.query("DELETE FROM event_quote_cache WHERE team=$1 AND event=$2", [team, event]);
    });
    return { message: "Source status updated." };
  }
  if (action === "incident-save" || action === "incident-clear") {
    requireRole(actor, "owner", "helper");
    await transaction(async (client) => {
      await client.query("SELECT team FROM event_workspaces WHERE team=$1 FOR UPDATE", [team]);
      if (action === "incident-clear") await client.query("DELETE FROM event_incidents WHERE team=$1 AND event=$2", [team, event]);
      else {
        const text = field("message");
        if (!shareable(text, 700)) throw new Error("Enter a public incident notice");
        await client.query(`INSERT INTO event_incidents(team,event,message) VALUES($1,$2,$3)
          ON CONFLICT(team,event) DO UPDATE SET message=excluded.message`, [team, event, text]);
      }
    });
    return { message: "Incident updated." };
  }
  if (action === "review-save" || action === "review-delete") {
    requireRole(actor, "owner", "helper");
    const job = checked(field("job"), /^Ev[A-Za-z0-9]{3,80}$/, "Invalid job");
    await transaction(async (client) => {
      const { rows: [row] } = await client.query(`SELECT c.review_days FROM event_jobs j JOIN event_channels c USING(team,event)
        WHERE j.team=$1 AND j.event=$2 AND j.event_id=$3 FOR UPDATE OF c`, [team, event, job]);
      if (!row) throw new Error("Job not found");
      if (action === "review-delete") {
        await client.query("DELETE FROM event_reviews WHERE team=$1 AND event_id=$2", [team, job]);
        return;
      }
      const label = checked(field("label"), /^(?:correct|wrong|unsupported|conflict|stale|resolved)$/, "Choose a review label");
      const sample = field("example");
      if (sample && (!row.review_days || field("consent") !== "yes" || !shareable(sample, 700))) throw new Error("Enable retention and submit only a manually redacted example");
      await client.query(`INSERT INTO event_reviews(team,event_id,label,example,expires_at) VALUES($1,$2,$3,$4,$5)
        ON CONFLICT(team,event_id) DO UPDATE SET label=excluded.label,example=excluded.example,expires_at=excluded.expires_at`,
        [team, job, label, sample ? protect(sample, team + ":review:" + job) : null, Date.now() + (row.review_days || 1) * 86400000]);
    });
    return { message: "Review updated." };
  }
  throw new Error("Unknown action");
}
