import { hashOpportunity, normalizeOpportunity } from '../intake.js';
import type { PublicOpportunity } from '../types.js';
import type { IngestDisposition } from '../repository.js';
import type { OpportunityAssessmentKickoff } from './assess-swarm.js';

export interface BoundStatement {
  first<T = Record<string, unknown>>(): Promise<T | null>;
  /** Workers D1 returns `{ results: T[] }`; the local sqlite test shim returns `T[]`. */
  all?<T = Record<string, unknown>>(): Promise<T[] | { results: T[] }>;
  run(): Promise<unknown>;
}

export interface IntakeSql {
  prepare(query: string): { bind(...values: unknown[]): BoundStatement };
  batch(statements: BoundStatement[]): Promise<unknown>;
}

export interface PersistReceipt {
  eventId: string;
  externalId: string;
  disposition: IngestDisposition;
  canonicalHash: string;
  revision: number;
}

interface StoredRow {
  event_id: string;
  canonical_hash: string;
  revision: number;
  status: string;
  opportunity_json: string;
}

export async function persistOpportunity(db: IntakeSql, input: { sourceRunId: string; receivedAt: string; opportunity: PublicOpportunity }): Promise<PersistReceipt> {
  const opportunity = normalizeOpportunity(input.opportunity);
  const canonicalHash = hashOpportunity(opportunity);
  const sourceSystem = opportunity.provenance[0]?.system ?? 'unknown';
  const existing = await db.prepare(
    `select event_id, canonical_hash, revision, status, opportunity_json from opportunity_records where source_system = ? and external_id = ?`
  ).bind(sourceSystem, opportunity.externalId).first<StoredRow>();
  if (existing?.canonical_hash === canonicalHash) {
    await db.prepare(`update opportunity_records set last_seen_at = ? where event_id = ?`).bind(input.receivedAt, existing.event_id).run();
    return { eventId: existing.event_id, externalId: opportunity.externalId, disposition: 'unchanged', canonicalHash, revision: existing.revision };
  }
  const eventId = existing?.event_id ?? opportunity.eventId;
  const revision = (existing?.revision ?? 0) + 1;
  const status = inferStatus(opportunity);
  const disposition: IngestDisposition = status === 'cancelled' ? 'cancelled' : status === 'awarded' ? 'awarded' : existing ? 'amended' : 'created';
  const changedFields = existing ? diffStored(existing, opportunity) : [];
  const storedOpportunity = { ...opportunity, eventId };
  const opportunityJson = JSON.stringify(storedOpportunity);
  const payload = JSON.stringify({ sourceRunId: input.sourceRunId, receivedAt: input.receivedAt, opportunity: storedOpportunity });
  await db.batch([
    db.prepare(
      `insert into opportunity_records (event_id, external_id, source_system, canonical_hash, revision, status, opportunity_json, first_seen_at, last_seen_at)
       values (?, ?, ?, ?, ?, ?, ?, ?, ?)
       on conflict(source_system, external_id) do update set
         canonical_hash = excluded.canonical_hash,
         revision = excluded.revision,
         status = excluded.status,
         opportunity_json = excluded.opportunity_json,
         last_seen_at = excluded.last_seen_at`
    ).bind(eventId, opportunity.externalId, sourceSystem, canonicalHash, revision, status, opportunityJson, input.receivedAt, input.receivedAt),
    db.prepare(
      `insert into opportunity_revisions (event_id, revision, canonical_hash, change_type, changed_fields, opportunity_json, observed_at)
       values (?, ?, ?, ?, ?, ?, ?)`
    ).bind(eventId, revision, canonicalHash, disposition, JSON.stringify(changedFields), opportunityJson, input.receivedAt),
    db.prepare(
      `insert into intake_outbox (event_type, aggregate_id, payload_json, occurred_at) values (?, ?, ?, ?)`
    ).bind(`opportunity.${disposition}`, eventId, payload, input.receivedAt)
  ]);
  return { eventId, externalId: opportunity.externalId, disposition, canonicalHash, revision };
}

export async function persistAssessment(db: IntakeSql, kickoff: OpportunityAssessmentKickoff): Promise<void> {
  // Assessments and swarm jobs live in dedicated tables only.
  // Do not write them into intake_outbox: pullEdgeOutbox expects intake envelopes and
  // unpublished non-envelope rows would starve opportunity.created/amended handoff.
  const statements: BoundStatement[] = [
    db.prepare(
      `insert into opportunity_assessments (
         assessment_id, event_id, external_id, plan_id, confidence, review_required,
         begun_count, queued_count, blocked_count, assessment_json, assessed_at
       ) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       on conflict(assessment_id) do update set
         confidence = excluded.confidence,
         review_required = excluded.review_required,
         begun_count = excluded.begun_count,
         queued_count = excluded.queued_count,
         blocked_count = excluded.blocked_count,
         assessment_json = excluded.assessment_json,
         assessed_at = excluded.assessed_at`
    ).bind(
      kickoff.assessmentId,
      kickoff.eventId,
      kickoff.externalId,
      kickoff.plan.planId,
      kickoff.analysis.confidence,
      kickoff.reviewRequired ? 1 : 0,
      kickoff.begunCount,
      kickoff.queuedCount,
      kickoff.blockedCount,
      JSON.stringify(kickoff),
      kickoff.assessedAt
    )
  ];

  for (const assignment of kickoff.assignments) {
    statements.push(
      db.prepare(
        `insert into swarm_job_assignments (
           job_id, assessment_id, event_id, task_id, team_id, zone, title, kind, status, begun_at, assignment_json
         ) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         on conflict(job_id) do update set
           status = excluded.status,
           begun_at = coalesce(swarm_job_assignments.begun_at, excluded.begun_at),
           assignment_json = excluded.assignment_json,
           bridged_at = case
             when excluded.status = 'begun' and swarm_job_assignments.status != 'begun' then null
             else swarm_job_assignments.bridged_at
           end,
           revoked_at = case
             when excluded.status = 'begun' then null
             else swarm_job_assignments.revoked_at
           end`
      ).bind(
        assignment.jobId,
        kickoff.assessmentId,
        assignment.opportunityEventId,
        assignment.taskId,
        assignment.teamId,
        assignment.zone,
        assignment.title,
        assignment.kind,
        assignment.status,
        assignment.begunAt ?? null,
        JSON.stringify(assignment)
      )
    );
  }

  await db.batch(statements);
}

export async function loadActiveOpportunities(db: IntakeSql, limit = 50): Promise<PublicOpportunity[]> {
  // Prefer active notices that still lack an assessment so repeated assess-swarm
  // calls advance through the backlog instead of reprocessing the newest head.
  const binder = db.prepare(
    `select opportunity_json
       from opportunity_records
      where status = 'active'
        and event_id not in (select event_id from opportunity_assessments)
      order by last_seen_at desc
      limit ?`
  ).bind(limit);
  if (typeof binder.all !== 'function') {
    throw new Error('D1 binding must expose all() to list active opportunities for assess/swarm');
  }
  const rows = normalizeD1Rows(await binder.all<{ opportunity_json: string }>());
  return rows.map((row) => JSON.parse(row.opportunity_json) as PublicOpportunity);
}

export async function hasOpportunityAssessment(db: IntakeSql, eventId: string): Promise<boolean> {
  const row = await db.prepare(
    `select 1 as present from opportunity_assessments where event_id = ? limit 1`
  ).bind(eventId).first<{ present: number }>();
  return Boolean(row);
}

function normalizeD1Rows<T>(value: T[] | { results: T[] } | null | undefined): T[] {
  if (Array.isArray(value)) return value;
  if (value && typeof value === 'object' && Array.isArray(value.results)) return value.results;
  return [];
}

export async function loadOpportunityByEventId(db: IntakeSql, eventId: string): Promise<PublicOpportunity | null> {
  const row = await db.prepare(
    `select opportunity_json from opportunity_records where event_id = ?`
  ).bind(eventId).first<{ opportunity_json: string }>();
  return row ? JSON.parse(row.opportunity_json) as PublicOpportunity : null;
}

export async function loadOpportunityByExternalId(
  db: IntakeSql,
  input: { externalId: string; provenance?: Array<{ system?: string }> }
): Promise<PublicOpportunity | null> {
  const sourceSystem = input.provenance?.[0]?.system ?? 'unknown';
  const row = await db.prepare(
    `select opportunity_json from opportunity_records where source_system = ? and external_id = ?`
  ).bind(sourceSystem, input.externalId).first<{ opportunity_json: string }>();
  return row ? JSON.parse(row.opportunity_json) as PublicOpportunity : null;
}

function inferStatus(opportunity: PublicOpportunity): 'active' | 'cancelled' | 'awarded' | 'closed' {
  const text = `${opportunity.title} ${opportunity.summary}`.toLowerCase();
  if (text.includes('cancelled') || text.includes('canceled')) return 'cancelled';
  if (text.includes('award notice') || text.includes('awarded')) return 'awarded';
  if (opportunity.deadline && Date.parse(opportunity.deadline) < Date.now()) return 'closed';
  return 'active';
}

function diffStored(before: StoredRow, after: PublicOpportunity): string[] {
  let previous: PublicOpportunity;
  try { previous = JSON.parse(before.opportunity_json) as PublicOpportunity; }
  catch { return ['opportunity_json']; }
  return (Object.keys(after) as Array<keyof PublicOpportunity>).filter((key) => JSON.stringify(previous[key]) !== JSON.stringify(after[key])).map(String);
}
