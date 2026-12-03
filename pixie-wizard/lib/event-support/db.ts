import { Pool, type PoolClient, type QueryResultRow } from "pg";
import { digest, unprotect } from "./crypto";
import type { Revision } from "./engine";
import type { SlackEvent, SlackInstallation } from "./slack";
import { previewFixtures } from "./config";

let shared: Pool | undefined;
export function pool() {
  const connectionString = process.env.PIXIE_EVENT_DATABASE_URL || (!previewFixtures() && process.env.DATABASE_URL);
  if (!connectionString) throw new Error("Event support requires PostgreSQL");
  return shared ??= new Pool({
    connectionString, max: 4, connectionTimeoutMillis: 1200, idleTimeoutMillis: 10000, statement_timeout: 1400,
    ...(new URL(connectionString).hostname !== "localhost" && !["127.0.0.1", "postgres", "[::1]"].includes(new URL(connectionString).hostname)
      ? { ssl: { rejectUnauthorized: true } } : {}),
  });
}

export const query = <T extends QueryResultRow = QueryResultRow>(sql: string, params: unknown[] = []) => pool().query<T>(sql, params);

export async function transaction<T>(work: (client: PoolClient) => Promise<T>) {
  const client = await pool().connect();
  try {
    await client.query("BEGIN");
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

export async function installation(team: string, client: Pick<Pool, "query"> = pool()) {
  const { rows: [row] } = await client.query<SlackInstallation>(
    "SELECT team, app_id, bot_user, slack_version, slack_secret, slack_token FROM event_workspaces WHERE team=$1 AND slack_version IS NOT NULL",
    [team],
  );
  if (!row) return null;
  return { ...row, slack_secret: unprotect(row.slack_secret, team + ":signing"), slack_token: unprotect(row.slack_token, team + ":bot") };
}

export async function enqueue(install: SlackInstallation, event: SlackEvent, encrypted: string) {
  const result = await query(
    `WITH accepted AS (
       SELECT c.team,c.event,w.slack_version FROM event_channels c JOIN event_workspaces w USING(team)
       WHERE c.team=$1 AND c.channel=$2 AND c.active AND w.slack_version=$7
     ), receipt AS (
       INSERT INTO event_receipts(team,event_id,created_at) SELECT team,$3,$6 FROM accepted
       ON CONFLICT(team,event_id) DO NOTHING RETURNING team
     )
     INSERT INTO event_jobs(team,event,event_id,thread,slack_version,question,created_at,channel)
     SELECT a.team,a.event,$3,$4,a.slack_version,$5,$6,$2 FROM accepted a JOIN receipt r USING(team)`,
    [install.team, event.channel, event.id, event.thread, encrypted, Date.now(), install.slack_version],
  );
  return result.rowCount === 1;
}

export async function hasUnsignaledJob(team: string, eventId: string) {
  const result = await query(
    `SELECT 1 FROM event_receipts r WHERE r.team=$1 AND r.event_id=$2 AND r.wake_published_at IS NULL AND (
      EXISTS(SELECT 1 FROM event_jobs j WHERE j.team=r.team AND j.event_id=r.event_id AND j.state IN ('queued','processing','sending'))
      OR EXISTS(SELECT 1 FROM event_chat_jobs j WHERE j.team=r.team AND j.event_id=r.event_id AND j.state IN ('queued','processing','sending'))
    )`, [team, eventId],
  );
  return result.rowCount === 1;
}

export async function markWakePublished(team: string, eventId: string) {
  await query(
    "UPDATE event_receipts SET wake_published_at=$3 WHERE team=$1 AND event_id=$2 AND wake_published_at IS NULL",
    [team, eventId, Date.now()],
  );
}

export async function hasPendingJob(team: string, eventId: string) {
  const { rows: [row] } = await query<{ pending: boolean }>(
    `SELECT EXISTS(SELECT 1 FROM event_jobs WHERE team=$1 AND event_id=$2 AND state IN ('queued','processing','sending'))
      OR EXISTS(SELECT 1 FROM event_chat_jobs WHERE team=$1 AND event_id=$2 AND state IN ('queued','processing','sending')) AS pending`,
    [team, eventId],
  );
  return row.pending;
}

export async function sources(team: string, event: string) {
  return (await query<Revision>(
    "SELECT revision,title,content,content_hash,kind FROM event_sources WHERE team=$1 AND event=$2 AND status='approved' ORDER BY revision",
    [team, event],
  )).rows;
}

type Key = { owner: string; secret: string; version: string; daily_budget: number };
export async function reserveKey(team: string, event: string) {
  return transaction(async (client) => {
    const now = Date.now();
    const day = new Date(now).toISOString().slice(0, 10);
    const { rows: [workspace] } = await client.query(
      "SELECT cooldown_until FROM event_workspaces WHERE team=$1 FOR UPDATE", [team],
    );
    if (!workspace || Number(workspace.cooldown_until) > now) return null;
    // Pick a single eligible contribution before any request. Failed and timed-out calls count.
    const { rows: [key] } = await client.query<Key>(
      `SELECT k.owner,k.secret,k.version,k.daily_budget FROM event_keys k LEFT JOIN event_key_usage u
         ON u.team=k.team AND u.owner=k.owner AND u.day=$3
       WHERE k.team=$1 AND k.event=$2 AND COALESCE(u.requests,0)<k.daily_budget
       ORDER BY COALESCE(u.requests,0),k.owner LIMIT 1`, [team, event, day],
    );
    if (!key) return null;
    const secret = unprotect(key.secret, team + ":key:" + key.owner);
    await client.query(
      `INSERT INTO event_key_usage(team,owner,day,requests) VALUES($1,$2,$3,1)
       ON CONFLICT(team,owner,day) DO UPDATE SET requests=event_key_usage.requests+1`, [team, key.owner, day],
    );
    return { secret, version: key.version };
  });
}

export async function authorizedKeys(team: string, event: string) {
  const { rows } = await query<{ version: string }>(
    `SELECT version FROM event_keys k JOIN event_workspaces w USING(team)
     WHERE k.team=$1 AND k.event=$2 AND w.cooldown_until<=$3 ORDER BY version`, [team, event, Date.now()],
  );
  return rows.map(({ version }) => version);
}

export const cacheKey = (team: string, event: string, question: string, revisions: Revision[], versions: string[]) =>
  digest("cache", JSON.stringify({ team, event, question, revisions: revisions.map((row) => row.revision), versions }));
