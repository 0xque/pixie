import { readBounded, shareable } from "./engine";
import { fixtureMode, slackTransport, type SlackInstallation, type SlackEvent } from "./slack";
import { installation, query, transaction } from "./db";
import { protect, unprotect } from "./crypto";

export const CHAT_CLARIFICATION = "This is Chat with Pixie. For event support, mention Pixie in the event's designated support channel, where it can check approved sources or hand off to a helper.";
const eventWords = /\b(?:event|pocket arcade|support|ysws|team|submission|submit|deadline|register|registration|prize|eligib\w*|rule\w*|game jam|evidence|due date|qualif\w*|reward|finish|accep\w*|requirements?|organizer|proof|payment|end date|sign up|late)\b/i;

// The casual surface accepts explicit, bounded conversational prompts. Anything
// outside these prompts is treated as a possible event question.
export function casualPrompt(text: string) {
  const input = /^chat:\s*(.+)$/i.exec(text)?.[1]?.trim();
  if (!input || !shareable(input, 300) || eventWords.test(input)) return null;
  return /^(?:(?:tell|write) me a (?:clean )?(?:joke|haiku|poem) about [\p{L} -]{2,80}|hello|hi|how are you)[.!]?$/iu.test(input) ? input : null;
}

export async function respondCasually(text: string, generate: (prompt: string) => Promise<string | null>) {
  const prompt = casualPrompt(text);
  if (!prompt) return { outcome: "support_clarification", text: CHAT_CLARIFICATION };
  const answer = await generate(prompt);
  return answer && shareable(answer, 900) && !eventWords.test(answer)
    ? { outcome: "chat", text: "Chat with Pixie\n" + answer }
    : { outcome: "chat_unavailable", text: "Chat with Pixie is unavailable right now." };
}

export const CHAT_MODEL = "google/gemma-4-26b-a4b-it:free";
export const chatReady = () => fixtureMode() || process.env.PIXIE_EVENT_CHAT_LIVE === "1";

export async function generateCasual(prompt: string, key: string, request: typeof fetch = fetch) {
  if (fixtureMode()) return key.startsWith("chat-fixture-")
    ? "A tiny penguin walks into a library and asks for a book with a cool ending." : null;
  if (!chatReady() || !key.startsWith("sk-or-v1-")) return null;
  try {
    const response = await request("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(3500),
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + key },
      body: JSON.stringify({
        model: CHAT_MODEL, stream: false, max_tokens: 120,
        provider: { zdr: true, data_collection: "deny", allow_fallbacks: false },
        messages: [
          { role: "system", content: "Respond briefly to the casual prompt. Do not answer event support or use prior messages." },
          { role: "user", content: prompt }
        ],
      }),
    });
    if (!response.ok) return null;
    const body = JSON.parse((await readBounded(response.body, 16000)).toString("utf8"));
    const answer = body.choices?.[0]?.message?.content;
    return body.model === CHAT_MODEL && body.usage?.cost === 0 && typeof answer === "string" ? answer : null;
  } catch {
    return null;
  }
}

export async function enqueueChat(install: SlackInstallation, event: SlackEvent) {
  if (!chatReady()) return false;
  const result = await query(
    `WITH accepted AS (
       SELECT c.team,w.slack_version,c.version FROM event_chat_settings c JOIN event_workspaces w USING(team)
       WHERE c.team=$1 AND c.channel=$2 AND c.enabled AND w.slack_version=$7
       AND NOT EXISTS(SELECT 1 FROM event_channels e WHERE e.team=c.team AND e.channel=c.channel)
     ), receipt AS (
       INSERT INTO event_receipts(team,event_id,created_at) SELECT team,$3,$6 FROM accepted
       ON CONFLICT(team,event_id) DO NOTHING RETURNING team
     )
     INSERT INTO event_chat_jobs(team,event_id,thread,slack_version,config_version,question,created_at)
     SELECT a.team,$3,$4,a.slack_version,a.version,$5,$6 FROM accepted a JOIN receipt r USING(team)`,
    [install.team, event.channel, event.id, event.thread, protect(event.question, install.team + ":chat:" + event.id), Date.now(), install.slack_version],
  );
  return result.rowCount === 1;
}

export async function drainChat(team: string | null, eventId: string | null = null) {
  const now = Date.now();
  await query(
    `UPDATE event_chat_jobs SET state=CASE WHEN state='sending' THEN 'uncertain' ELSE 'handoff' END,
      question=NULL,outcome='worker_interrupted'
     WHERE state IN ('processing','sending') AND lease_until<$1 AND ($2::text IS NULL OR team=$2) AND ($3::text IS NULL OR event_id=$3)`,
    [now, team, eventId],
  );
  const { rows: [job] } = await query(
    `WITH pending AS (SELECT team,event_id FROM event_chat_jobs WHERE state='queued' AND ($1::text IS NULL OR team=$1)
       AND ($3::text IS NULL OR event_id=$3)
       ORDER BY created_at LIMIT 1 FOR UPDATE SKIP LOCKED)
     UPDATE event_chat_jobs j SET state='processing',lease_until=$2 FROM pending
     WHERE j.team=pending.team AND j.event_id=pending.event_id RETURNING j.*`, [team, now + 25000, eventId],
  );
  if (!job) return;
  const ids = [job.team, job.event_id];
  try {
    const install = await installation(job.team);
    const { rows: [settings] } = await query(
      "SELECT channel,secret FROM event_chat_settings WHERE team=$1 AND version=$2 AND enabled", [job.team, job.config_version],
    );
    const transport = slackTransport();
    if (!settings || !install || install.slack_version !== job.slack_version || now - Number(job.created_at) > 900000 ||
      !(await transport.isPublic(install.slack_token, settings.channel))) throw new Error("Chat surface unavailable");
    const response = await respondCasually(unprotect(job.question, job.team + ":chat:" + job.event_id),
      (prompt) => generateCasual(prompt, unprotect(settings.secret, job.team + ":chat-provider")));
    const intent = await query(
      "UPDATE event_chat_jobs SET state='sending',question=NULL,outcome=$3,lease_until=$4 WHERE team=$1 AND event_id=$2 AND state='processing' AND lease_until>$5",
      [...ids, response.outcome, Date.now() + 25000, Date.now()],
    );
    if (!intent.rowCount) return;
    await transaction(async (client) => {
      const { rows: [active] } = await client.query(
        `SELECT w.slack_version,c.enabled FROM event_workspaces w JOIN event_chat_settings c USING(team)
         WHERE w.team=$1 AND c.version=$2 FOR UPDATE OF w`, [job.team, job.config_version],
      );
      const { rows: [currentJob] } = await client.query(
        "SELECT state FROM event_chat_jobs WHERE team=$1 AND event_id=$2 AND lease_until>$3 FOR UPDATE", [...ids, Date.now()],
      );
      if (currentJob?.state !== "sending") return;
      if (!chatReady() || !active?.enabled || active.slack_version !== job.slack_version) {
        await client.query("UPDATE event_chat_jobs SET state='discarded',outcome='policy_changed' WHERE team=$1 AND event_id=$2", ids);
        return;
      }
      await transport.send(install.slack_token, settings.channel, job.thread, response.text);
      await client.query("UPDATE event_chat_jobs SET state='sent' WHERE team=$1 AND event_id=$2", ids);
    });
  } catch {
    await query(
      `UPDATE event_chat_jobs SET state=CASE WHEN state='sending' THEN 'uncertain' ELSE 'handoff' END,
        question=NULL,outcome='chat_unavailable' WHERE team=$1 AND event_id=$2 AND state IN ('processing','sending')`, ids,
    );
  }
}

export async function expireChat(now: number) {
  await query("UPDATE event_chat_jobs SET question=NULL,state='handoff',outcome='queue_expired' WHERE state='queued' AND created_at<$1", [now - 900000]);
  await query("DELETE FROM event_chat_jobs WHERE created_at<$1 AND state NOT IN ('queued','processing','sending')", [now - 30 * 86400000]);
}
