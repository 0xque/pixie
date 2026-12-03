import { cacheKey, authorizedKeys, installation, query, reserveKey, sources, transaction } from "./db";
import { unprotect } from "./crypto";
import { decide, MODEL, passages, retrieve, shareable, type Decision, type Passage } from "./engine";
import { fixtureMode, slackTransport } from "./slack";
import { website } from "./sources";

export const HANDOFF = "I couldn't verify an answer in the approved event sources. A helper can pick up this question.";
const HELP = "Ask me a question about this event by mentioning me here. A helper can take over when I cannot verify the answer.";
const LEASE = 25000;

function fixtureDecision(_url: string, init: RequestInit) {
  if (!String(new Headers(init.headers).get("Authorization")).startsWith("Bearer sk-or-fixture-")) {
    return Promise.resolve(new Response(null, { status: 403 }));
  }
  const { state, questions } = JSON.parse(String(init.body));
  if (/fixture rate limit/i.test(state.question)) return Promise.resolve(new Response(null, { status: 429 }));
  const question = String(state.question);
  const pattern = /prize|giveaway|reward/i.test(question) ? null :
    /close|deadline|due|registration/i.test(question) ? /registration closes/i :
    /evidence|proof|submit/i.test(question) ? /submission must include/i :
    /team|players/i.test(question) ? /teams may have/i :
    /input|game/i.test(question) ? /one input/i : null;
  const selected = pattern && state.passages.find((passage: { text: string }) => pattern.test(passage.text));
  const choice = selected?.id ?? "no_match";
  const probabilities = Object.fromEntries(Object.keys(questions.passage.criteria).map((id) => [id, id === choice ? 1 : 0]));
  return Promise.resolve(Response.json({
    model: MODEL, usage: { cost: 0 },
    answers: { passage: { type: "choice", choice, probabilities }, conflict: { type: "noul", noul: 0 } },
  }));
}

// Live inference stays closed until the exact Decisions route has verified ZDR-only and data-collection enforcement.
export const inferenceReady = fixtureMode;

type Result = Decision & { cache?: boolean; versions?: string[]; sourceRevisions?: string[] };
export async function select(team: string, event: string, question: string): Promise<Result> {
  if (!shareable(question, 700)) return { outcome: "unsafe_or_empty" };
  const revisions = await sources(team, event);
  const { conflict, candidates } = retrieve(question, revisions);
  if (conflict) return { outcome: "conflict" };
  if (!candidates.length) return { outcome: "unsupported" };
  if (!inferenceReady()) return { outcome: "privacy_unverified" };
  const versions = await authorizedKeys(team, event);
  if (!versions.length) return { outcome: "no_key" };
  const id = cacheKey(team, event, question, revisions, versions);
  const { rows: [hit] } = await query(
    "SELECT revision,passage FROM event_quote_cache WHERE team=$1 AND event=$2 AND cache_key=$3 AND expires_at>$4",
    [team, event, id, Date.now()],
  );
  const matched = hit && candidates.find((candidate) => candidate.id === hit.passage && candidate.revision === hit.revision);
  const sourceRevisions = revisions.map((revision) => revision.revision);
  if (matched) return { outcome: "quote", passage: matched, cache: true, versions, sourceRevisions };
  const key = await reserveKey(team, event);
  if (!key) return { outcome: "budget_or_cooldown" };
  if (!versions.includes(key.version)) return { outcome: "authorization_changed" };
  const decision = await decide(question, candidates, key.secret, fixtureDecision);
  if (decision.retryAfter) {
    await query("UPDATE event_workspaces SET cooldown_until=GREATEST(cooldown_until,$2) WHERE team=$1",
      [team, Math.min(Number.MAX_SAFE_INTEGER, Date.now() + decision.retryAfter * 1000)]);
  }
  if (!decision.passage) return decision;
  // Cache data is only an ID, and remains unusable after any revision or key policy change.
  await query(`INSERT INTO event_quote_cache(team,event,cache_key,revision,passage,expires_at)
      SELECT $1,$2,$3,revision,$5,$6 FROM event_sources WHERE team=$1 AND event=$2 AND revision=$4 AND status='approved'
      ON CONFLICT(team,event,cache_key) DO UPDATE SET expires_at=excluded.expires_at`,
    [team, event, id, decision.passage.revision, decision.passage.id, Date.now() + 3600000],
  );
  return { ...decision, versions, sourceRevisions };
}

export function citation(team: string, event: string, revision: string) {
  const base = website(process.env.PIXIE_EVENT_PUBLIC_URL || (fixtureMode() ? "https://pixie.example" : ""));
  return new URL("/api/event-support/source/" + [team, event, revision].join("/"), base.origin).href;
}

export async function preview(team: string, event: string, question: string) {
  const started = performance.now();
  const result = await select(team, event, question);
  let current: Passage | undefined;
  if (result.passage) {
    const [revisions, versions] = await Promise.all([sources(team, event), authorizedKeys(team, event)]);
    if (JSON.stringify(revisions.map((row) => row.revision)) === JSON.stringify(result.sourceRevisions) &&
      JSON.stringify(versions) === JSON.stringify(result.versions)) {
      current = revisions.flatMap(passages).find(
        (row) => row.id === result.passage?.id && row.revision === result.passage?.revision && row.text === result.passage?.text,
      );
    }
  }
  return {
    outcome: current ? result.outcome : result.passage ? "stale" : result.outcome,
    cache: Boolean(current && result.cache), latencyMs: Math.round(performance.now() - started),
    ...(current ? { text: current.text, citation: citation(team, event, current.revision) } : {}),
  };
}

type Job = { team: string; event: string; event_id: string; thread: string; question: string; slack_version: string; created_at: string; channel: string };
async function claim(team: string | null, eventId: string | null) {
  const now = Date.now();
  return (await query<Job>(
    `WITH pending AS (SELECT team,event_id FROM event_jobs
       WHERE state='queued' AND ($1::text IS NULL OR team=$1) AND ($3::text IS NULL OR event_id=$3) ORDER BY created_at LIMIT 1 FOR UPDATE SKIP LOCKED)
     UPDATE event_jobs j SET state='processing',lease_until=$2 FROM pending
     WHERE j.team=pending.team AND j.event_id=pending.event_id RETURNING j.*`, [team, now + LEASE, eventId],
  )).rows[0];
}

async function handle(job: Job) {
  const { team, event, event_id, thread } = job;
  const started = performance.now();
  const transport = slackTransport();
  const install = await installation(team);
  const { rows: [channel] } = await query("SELECT channel,active FROM event_channels WHERE team=$1 AND event=$2", [team, event]);
  const { rows: [incident] } = await query("SELECT message FROM event_incidents WHERE team=$1 AND event=$2", [team, event]);
  if (!install || install.slack_version !== job.slack_version || !channel?.active || channel.channel !== job.channel ||
    !(await transport.isPublic(install.slack_token, channel.channel))) {
    await query("UPDATE event_jobs SET state='discarded',question=NULL,outcome='surface_unavailable' WHERE team=$1 AND event_id=$2 AND state='processing'", [team, event_id]);
    return;
  }

  const question = unprotect(job.question, team + ":question:" + event_id);
  let result: Result = { outcome: incident ? "incident" : /^(?:help|\/help|status|\/status)$/i.test(question) ? "command" : "handoff" };
  if (result.outcome === "handoff") result = await select(team, event, question);
  let text = result.outcome === "command" ? HELP : incident?.message ?? HANDOFF;
  let selected: Passage | undefined;
  let sending = false;
  try {
    await transaction(async (client) => {
      const { rows: [active] } = await client.query(
        `SELECT w.slack_version,c.active,c.channel FROM event_workspaces w JOIN event_channels c USING(team)
         WHERE w.team=$1 AND c.event=$2 FOR UPDATE OF w`, [team, event],
      );
      const { rows: [incidentNow] } = await client.query(
        "SELECT message FROM event_incidents WHERE team=$1 AND event=$2", [team, event],
      );
      if (!active?.active || active.slack_version !== job.slack_version || active.channel !== channel.channel) return;
      if (incidentNow) {
        result = { outcome: "incident" };
        text = incidentNow.message;
      } else if (incident) {
        result = { outcome: "incident_changed" };
        text = HANDOFF;
      } else if (result.passage) {
        const { rows: current } = await client.query(
          "SELECT revision,title,content,content_hash,kind FROM event_sources WHERE team=$1 AND event=$2 AND status='approved' ORDER BY revision",
          [team, event],
        );
        const { rows: versions } = await client.query(
          "SELECT version FROM event_keys JOIN event_workspaces w USING(team) WHERE team=$1 AND event=$2 AND w.cooldown_until<=$3 ORDER BY version",
          [team, event, Date.now()],
        );
        const stillCurrent = JSON.stringify(current.map((row) => row.revision)) === JSON.stringify(result.sourceRevisions) &&
          JSON.stringify(versions.map((row) => row.version)) === JSON.stringify(result.versions);
        selected = stillCurrent ? current.flatMap((row) => passages(row as Parameters<typeof passages>[0])).find(
          (row) => row.id === result.passage?.id && row.revision === result.passage?.revision && row.text === result.passage?.text,
        ) : undefined;
        if (selected) text = selected.text;
        else result = { outcome: "stale" };
      }
      const updated = await client.query(
        `UPDATE event_jobs SET state='sending',question=NULL,outcome=$3,revision=$4,passage=$5,latency_ms=$6,lease_until=$7
         WHERE team=$1 AND event_id=$2 AND state='processing' AND lease_until>$8`,
        [team, event_id, result.cache ? "cache_quote" : result.outcome, selected?.revision ?? null, selected?.id ?? null,
          Math.round(performance.now() - started), Date.now() + LEASE, Date.now()],
      );
      sending = updated.rowCount === 1;
    });
    if (!sending) {
      await query("UPDATE event_jobs SET state='discarded',question=NULL,outcome='paused_or_rotated' WHERE team=$1 AND event_id=$2 AND state='processing'", [team, event_id]);
      return;
    }
    // Persist the send intent before making the request. Never resend an ambiguous delivery.
    await transaction(async (client) => {
      const { rows: [active] } = await client.query(
        `SELECT w.slack_version,c.active,c.channel FROM event_workspaces w JOIN event_channels c USING(team)
         WHERE w.team=$1 AND c.event=$2 FOR UPDATE OF w`, [team, event],
      );
      let allowed = active?.active && active.slack_version === job.slack_version && active.channel === job.channel;
      if (selected && allowed) {
        const { rows: current } = await client.query(
          "SELECT revision FROM event_sources WHERE team=$1 AND event=$2 AND status='approved' ORDER BY revision", [team, event],
        );
        const { rows: keys } = await client.query(
          "SELECT version FROM event_keys JOIN event_workspaces w USING(team) WHERE team=$1 AND event=$2 AND w.cooldown_until<=$3 ORDER BY version",
          [team, event, Date.now()],
        );
        allowed = JSON.stringify(current.map((row) => row.revision)) === JSON.stringify(result.sourceRevisions) &&
          JSON.stringify(keys.map((row) => row.version)) === JSON.stringify(result.versions);
      }
      const { rows: [currentJob] } = await client.query(
        "SELECT state FROM event_jobs WHERE team=$1 AND event_id=$2 AND lease_until>$3 FOR UPDATE", [team, event_id, Date.now()],
      );
      if (currentJob?.state !== "sending") return;
      if (!allowed) {
        await client.query("UPDATE event_jobs SET state='handoff',outcome='changed_before_send' WHERE team=$1 AND event_id=$2", [team, event_id]);
        return;
      }
      const deliveryStarted = performance.now();
      const ts = await transport.send(install.slack_token, channel.channel, thread, text,
        selected ? citation(team, event, selected.revision) : undefined);
      const state = text === HANDOFF ? "handoff" : "sent";
      await client.query("UPDATE event_jobs SET state=$3,slack_ts=$4,delivery_ms=$5 WHERE team=$1 AND event_id=$2",
        [team, event_id, state, ts, Math.round(performance.now() - deliveryStarted)]);
    });
  } catch {
    await query("UPDATE event_jobs SET state='uncertain',question=NULL,outcome='delivery_unknown' WHERE team=$1 AND event_id=$2 AND state='sending'", [team, event_id]);
  }
}

export async function drain(team: string | null = null, eventId: string | null = null) {
  const now = Date.now();
  // A crash after reserving a provider call or marking a send leads to human review.
  await query(
    `UPDATE event_jobs SET state=CASE WHEN state='sending' THEN 'uncertain' ELSE 'handoff' END,
        question=NULL,outcome='worker_interrupted'
     WHERE state IN ('processing','sending') AND lease_until<$1 AND ($2::text IS NULL OR team=$2) AND ($3::text IS NULL OR event_id=$3)`,
    [now, team, eventId],
  );
  for (let i = 0; i < (eventId ? 1 : 2); i++) {
    const job = await claim(team, eventId);
    if (!job) break;
    try {
      if (now - Number(job.created_at) > 900000) {
        await query("UPDATE event_jobs SET state='handoff',question=NULL,outcome='queue_expired' WHERE team=$1 AND event_id=$2", [job.team, job.event_id]);
      } else {
        await handle(job);
      }
    } catch {
      await query("UPDATE event_jobs SET state='handoff',question=NULL,outcome='worker_failed' WHERE team=$1 AND event_id=$2 AND state='processing'", [job.team, job.event_id]);
    }
  }
}

export async function retention() {
  const now = Date.now();
  await query("UPDATE event_jobs SET question=NULL,state='handoff',outcome='queue_expired' WHERE state='queued' AND created_at<$1", [now - 900000]);
  await query("DELETE FROM event_reviews WHERE expires_at<$1", [now]);
  await query("DELETE FROM event_quote_cache WHERE expires_at<$1", [now]);
  await query("DELETE FROM event_jobs WHERE created_at<$1 AND state NOT IN ('queued','processing','sending')", [now - 30 * 86400000]);
  await query("DELETE FROM event_receipts WHERE created_at<$1", [now - 30 * 86400000]);
  await query("DELETE FROM event_key_usage WHERE day<$1", [new Date(now - 2 * 86400000).toISOString().slice(0, 10)]);
}
