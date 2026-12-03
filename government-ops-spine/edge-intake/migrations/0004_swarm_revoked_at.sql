-- Track OmniSwarm revocation when a bridged job later flips to blocked_review.
ALTER TABLE swarm_job_assignments ADD COLUMN revoked_at TEXT;

CREATE INDEX IF NOT EXISTS idx_swarm_jobs_revoke
  ON swarm_job_assignments (status, bridged_at, revoked_at)
  WHERE status = 'blocked_review' AND bridged_at IS NOT NULL AND revoked_at IS NULL;
