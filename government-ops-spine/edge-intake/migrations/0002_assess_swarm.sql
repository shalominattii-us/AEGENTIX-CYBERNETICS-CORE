CREATE TABLE IF NOT EXISTS opportunity_assessments (
  assessment_id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL REFERENCES opportunity_records(event_id),
  external_id TEXT NOT NULL,
  plan_id TEXT NOT NULL,
  confidence REAL NOT NULL,
  review_required INTEGER NOT NULL CHECK (review_required IN (0, 1)),
  begun_count INTEGER NOT NULL,
  queued_count INTEGER NOT NULL,
  blocked_count INTEGER NOT NULL,
  assessment_json TEXT NOT NULL,
  assessed_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS swarm_job_assignments (
  job_id TEXT PRIMARY KEY,
  assessment_id TEXT NOT NULL REFERENCES opportunity_assessments(assessment_id),
  event_id TEXT NOT NULL REFERENCES opportunity_records(event_id),
  task_id TEXT NOT NULL,
  team_id TEXT NOT NULL,
  zone TEXT NOT NULL,
  title TEXT NOT NULL,
  kind TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('queued', 'begun', 'blocked_review')),
  begun_at TEXT,
  assignment_json TEXT NOT NULL,
  UNIQUE (assessment_id, task_id)
);

CREATE INDEX IF NOT EXISTS idx_opportunity_assessments_event ON opportunity_assessments (event_id);
CREATE INDEX IF NOT EXISTS idx_swarm_jobs_status ON swarm_job_assignments (status);
CREATE INDEX IF NOT EXISTS idx_swarm_jobs_event ON swarm_job_assignments (event_id);
