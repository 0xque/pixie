CREATE TABLE IF NOT EXISTS event_workspaces (
  team text PRIMARY KEY,
  app_id text,
  bot_user text,
  slack_secret text,
  slack_token text,
  slack_fingerprint text,
  signing_fingerprint text,
  slack_version uuid,
  cooldown_until bigint NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS event_channels (
  team text NOT NULL REFERENCES event_workspaces(team),
  event text NOT NULL,
  channel text NOT NULL,
  name text NOT NULL,
  active boolean NOT NULL DEFAULT false,
  review_days integer NOT NULL DEFAULT 0 CHECK (review_days BETWEEN 0 AND 14),
  PRIMARY KEY (team, event),
  UNIQUE (team, channel)
);

CREATE TABLE IF NOT EXISTS event_sources (
  team text NOT NULL,
  event text NOT NULL,
  source text NOT NULL,
  revision uuid NOT NULL,
  title text NOT NULL,
  kind text NOT NULL,
  url text,
  content text NOT NULL,
  content_hash text NOT NULL,
  created_at bigint NOT NULL,
  status text NOT NULL CHECK (status IN ('draft','approved','retired')),
  PRIMARY KEY (team, event, revision),
  FOREIGN KEY (team, event) REFERENCES event_channels(team, event)
);
CREATE UNIQUE INDEX IF NOT EXISTS event_current_source
  ON event_sources(team, event, source) WHERE status = 'approved';

CREATE TABLE IF NOT EXISTS event_keys (
  team text NOT NULL,
  owner text NOT NULL,
  event text NOT NULL,
  secret text NOT NULL,
  digest text NOT NULL UNIQUE,
  fingerprint text NOT NULL,
  version uuid NOT NULL,
  daily_budget integer NOT NULL CHECK (daily_budget BETWEEN 1 AND 1000),
  PRIMARY KEY (team, owner),
  FOREIGN KEY (team, event) REFERENCES event_channels(team, event)
);
CREATE TABLE IF NOT EXISTS event_key_usage (
  team text NOT NULL,
  owner text NOT NULL,
  day date NOT NULL,
  requests integer NOT NULL,
  PRIMARY KEY (team, owner, day)
);

CREATE TABLE IF NOT EXISTS event_jobs (
  team text NOT NULL,
  event text NOT NULL,
  event_id text NOT NULL,
  thread text NOT NULL,
  slack_version uuid NOT NULL,
  question text,
  created_at bigint NOT NULL,
  lease_until bigint,
  state text NOT NULL DEFAULT 'queued' CHECK (state IN ('queued','processing','sending','sent','handoff','uncertain','discarded')),
  outcome text,
  revision uuid,
  passage text,
  latency_ms integer,
  slack_ts text,
  PRIMARY KEY (team, event_id),
  FOREIGN KEY (team, event) REFERENCES event_channels(team, event)
);
CREATE INDEX IF NOT EXISTS event_jobs_pending ON event_jobs(state, created_at);
CREATE INDEX IF NOT EXISTS event_jobs_review ON event_jobs(team, event, created_at DESC);
CREATE TABLE IF NOT EXISTS event_quote_cache (
  team text NOT NULL,
  event text NOT NULL,
  cache_key text NOT NULL,
  revision uuid NOT NULL,
  passage text NOT NULL,
  expires_at bigint NOT NULL,
  PRIMARY KEY (team, event, cache_key),
  FOREIGN KEY (team, event, revision) REFERENCES event_sources(team, event, revision) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS event_incidents (
  team text NOT NULL,
  event text NOT NULL,
  message text NOT NULL,
  PRIMARY KEY (team, event),
  FOREIGN KEY (team, event) REFERENCES event_channels(team, event)
);
CREATE TABLE IF NOT EXISTS event_reviews (
  team text NOT NULL,
  event_id text NOT NULL,
  label text NOT NULL,
  example text,
  expires_at bigint NOT NULL,
  PRIMARY KEY (team, event_id),
  FOREIGN KEY (team, event_id) REFERENCES event_jobs(team, event_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS event_chat_settings (
  team text PRIMARY KEY REFERENCES event_workspaces(team),
  channel text NOT NULL,
  enabled boolean NOT NULL DEFAULT false,
  secret text NOT NULL,
  fingerprint text NOT NULL,
  version uuid NOT NULL
);
ALTER TABLE event_jobs ADD COLUMN IF NOT EXISTS mode text NOT NULL DEFAULT 'support';
CREATE TABLE IF NOT EXISTS event_chat_jobs (
  team text NOT NULL REFERENCES event_workspaces(team),
  event_id text NOT NULL,
  thread text NOT NULL,
  slack_version uuid NOT NULL,
  config_version uuid NOT NULL,
  question text,
  created_at bigint NOT NULL,
  lease_until bigint,
  state text NOT NULL DEFAULT 'queued' CHECK (state IN ('queued','processing','sending','sent','handoff','uncertain','discarded')),
  outcome text,
  PRIMARY KEY (team, event_id)
);
CREATE INDEX IF NOT EXISTS event_chat_pending ON event_chat_jobs(state, created_at);
