CREATE TABLE IF NOT EXISTS event_receipts (
  team text NOT NULL REFERENCES event_workspaces(team),
  event_id text NOT NULL,
  created_at bigint NOT NULL,
  PRIMARY KEY (team,event_id)
);
CREATE INDEX IF NOT EXISTS event_receipt_age ON event_receipts(created_at);
INSERT INTO event_receipts(team,event_id,created_at)
SELECT team,event_id,created_at FROM event_jobs
UNION
SELECT team,event_id,created_at FROM event_chat_jobs
ON CONFLICT(team,event_id) DO NOTHING;

ALTER TABLE event_chat_settings ADD COLUMN IF NOT EXISTS key_digest text;
ALTER TABLE event_jobs ADD COLUMN IF NOT EXISTS delivery_ms integer;
ALTER TABLE event_jobs ADD COLUMN IF NOT EXISTS channel text;
UPDATE event_jobs j SET channel=c.channel FROM event_channels c WHERE j.team=c.team AND j.event=c.event AND j.channel IS NULL;
