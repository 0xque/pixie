import { query } from "@/lib/event-support/db";
import type { Actor } from "@/lib/event-support/auth";
import type { EventSection } from "./sections";

export type SupportEvent = { event: string; name: string; channel: string; active: boolean; review_days: number };
type SlackSettings = { app_id: string | null; slack_fingerprint: string | null; signing_fingerprint: string | null };
type Contribution = { event: string; fingerprint: string; daily_budget: number };
type ChatSettings = { channel: string; enabled: boolean; fingerprint: string };
export type Source = {
  event: string;
  source: string;
  revision: string;
  title: string;
  kind: string;
  url: string | null;
  content: string;
  status: "approved" | "draft" | "retired";
  content_hash: string;
  created_at: string;
};
export type InboxJob = {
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
type Incident = { event: string; message: string };

export async function eventViewData({ team, id, role }: Actor, view: EventSection) {
  const owner = role === "owner";
  const loadsOverview = view === "overview";
  const canReview = role !== "contributor";
  const reviewOverview = loadsOverview && canReview;
  const [workspace, events, contributed, chat, docs, revisions, jobs, incidents, latency] = await Promise.all([
    owner && (loadsOverview || view === "settings")
      ? query<SlackSettings>("SELECT app_id,slack_fingerprint,signing_fingerprint FROM event_workspaces WHERE team=$1", [team]) : null,
    query<SupportEvent>("SELECT event,name,channel,active,review_days FROM event_channels WHERE team=$1 ORDER BY event", [team]),
    view === "keys" || (loadsOverview && role === "contributor")
      ? query<Contribution>("SELECT event,fingerprint,daily_budget FROM event_keys WHERE team=$1 AND owner=$2", [team, id]) : null,
    owner && view === "settings"
      ? query<ChatSettings>("SELECT channel,enabled,fingerprint FROM event_chat_settings WHERE team=$1", [team]) : null,
    owner && view === "sources" ? query<Source>(`SELECT s.* FROM event_channels c CROSS JOIN LATERAL (
      SELECT event,source,revision,title,kind,url,content,status,content_hash,created_at FROM event_sources
      WHERE team=c.team AND event=c.event ORDER BY (status='approved') DESC, created_at DESC LIMIT 40
    ) s WHERE c.team=$1`, [team]) : null,
    (canReview && view === "preview") || (loadsOverview && owner) ? query<{ event: string; revisions: string }>(
      "SELECT event, string_agg(revision::text, ',' ORDER BY revision) AS revisions FROM event_sources WHERE team=$1 AND status='approved' GROUP BY event", [team],
    ) : null,
    reviewOverview || (canReview && view === "inbox") ? query<InboxJob>(`SELECT c.name,j.event,j.event_id,j.state,j.thread,j.outcome,j.revision,j.passage,j.channel,r.label,
      s.status AS source_status FROM event_jobs j JOIN event_channels c USING(team,event)
      LEFT JOIN event_reviews r ON r.team=j.team AND r.event_id=j.event_id AND r.expires_at>$2
      LEFT JOIN event_sources s ON s.team=j.team AND s.event=j.event AND s.revision=j.revision
      WHERE j.team=$1 AND j.state IN ('sent','handoff','uncertain') ORDER BY j.created_at DESC LIMIT 30`, [team, Date.now()]) : null,
    reviewOverview || (canReview && view === "incidents")
      ? query<Incident>("SELECT event,message FROM event_incidents WHERE team=$1", [team]) : null,
    canReview && view === "preview" ? query<DecisionStats>(`SELECT outcome,count(*)::int AS total, percentile_disc(0.5) WITHIN GROUP(ORDER BY latency_ms) AS p50,
      percentile_disc(0.95) WITHIN GROUP(ORDER BY latency_ms) AS p95 FROM event_jobs WHERE team=$1 AND outcome IS NOT NULL GROUP BY outcome ORDER BY outcome`, [team]) : null,
  ]);

  return {
    slack: workspace?.rows[0],
    events: events.rows,
    key: contributed?.rows[0],
    chat: chat?.rows[0],
    sources: docs?.rows ?? [],
    revisions: revisions?.rows ?? [],
    jobs: jobs?.rows ?? [],
    incidents: incidents?.rows ?? [],
    latency: latency?.rows ?? [],
  };
}

export type EventViewData = Awaited<ReturnType<typeof eventViewData>>;
