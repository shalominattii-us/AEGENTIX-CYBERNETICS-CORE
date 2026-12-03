-- Track OmniSwarm bridge handoff without writing swarm jobs into intake_outbox.
ALTER TABLE swarm_job_assignments ADD COLUMN bridged_at TEXT;

CREATE INDEX IF NOT EXISTS idx_swarm_jobs_unbridged
  ON swarm_job_assignments (status, bridged_at)
  WHERE status = 'begun' AND bridged_at IS NULL;
