import { hashOpportunity, normalizeOpportunity } from '../intake.js';
export async function persistOpportunity(db, input) {
    const opportunity = normalizeOpportunity(input.opportunity);
    const canonicalHash = hashOpportunity(opportunity);
    const sourceSystem = opportunity.provenance[0]?.system ?? 'unknown';
    const existing = await db.prepare(`select event_id, canonical_hash, revision, status, opportunity_json from opportunity_records where source_system = ? and external_id = ?`).bind(sourceSystem, opportunity.externalId).first();
    if (existing?.canonical_hash === canonicalHash) {
        await db.prepare(`update opportunity_records set last_seen_at = ? where event_id = ?`).bind(input.receivedAt, existing.event_id).run();
        return { eventId: existing.event_id, externalId: opportunity.externalId, disposition: 'unchanged', canonicalHash, revision: existing.revision };
    }
    const eventId = existing?.event_id ?? opportunity.eventId;
    const revision = (existing?.revision ?? 0) + 1;
    const status = inferStatus(opportunity);
    const disposition = status === 'cancelled' ? 'cancelled' : status === 'awarded' ? 'awarded' : existing ? 'amended' : 'created';
    const changedFields = existing ? diffStored(existing, opportunity) : [];
    const storedOpportunity = { ...opportunity, eventId };
    const opportunityJson = JSON.stringify(storedOpportunity);
    const payload = JSON.stringify({ sourceRunId: input.sourceRunId, receivedAt: input.receivedAt, opportunity: storedOpportunity });
    await db.batch([
        db.prepare(`insert into opportunity_records (event_id, external_id, source_system, canonical_hash, revision, status, opportunity_json, first_seen_at, last_seen_at)
       values (?, ?, ?, ?, ?, ?, ?, ?, ?)
       on conflict(source_system, external_id) do update set
         canonical_hash = excluded.canonical_hash,
         revision = excluded.revision,
         status = excluded.status,
         opportunity_json = excluded.opportunity_json,
         last_seen_at = excluded.last_seen_at`).bind(eventId, opportunity.externalId, sourceSystem, canonicalHash, revision, status, opportunityJson, input.receivedAt, input.receivedAt),
        db.prepare(`insert into opportunity_revisions (event_id, revision, canonical_hash, change_type, changed_fields, opportunity_json, observed_at)
       values (?, ?, ?, ?, ?, ?, ?)`).bind(eventId, revision, canonicalHash, disposition, JSON.stringify(changedFields), opportunityJson, input.receivedAt),
        db.prepare(`insert into intake_outbox (event_type, aggregate_id, payload_json, occurred_at) values (?, ?, ?, ?)`).bind(`opportunity.${disposition}`, eventId, payload, input.receivedAt)
    ]);
    return { eventId, externalId: opportunity.externalId, disposition, canonicalHash, revision };
}
export async function persistAssessment(db, kickoff) {
    const statements = [
        db.prepare(`insert into opportunity_assessments (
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
         assessed_at = excluded.assessed_at`).bind(kickoff.assessmentId, kickoff.eventId, kickoff.externalId, kickoff.plan.planId, kickoff.analysis.confidence, kickoff.reviewRequired ? 1 : 0, kickoff.begunCount, kickoff.queuedCount, kickoff.blockedCount, JSON.stringify(kickoff), kickoff.assessedAt),
        db.prepare(`insert into intake_outbox (event_type, aggregate_id, payload_json, occurred_at) values (?, ?, ?, ?)`).bind('opportunity.assessed', kickoff.eventId, JSON.stringify({
            assessmentId: kickoff.assessmentId,
            begunCount: kickoff.begunCount,
            queuedCount: kickoff.queuedCount,
            blockedCount: kickoff.blockedCount,
            reviewRequired: kickoff.reviewRequired,
            planId: kickoff.plan.planId,
            teams: kickoff.teams.map((team) => team.teamId)
        }), kickoff.assessedAt)
    ];
    for (const assignment of kickoff.assignments) {
        statements.push(db.prepare(`insert into swarm_job_assignments (
           job_id, assessment_id, event_id, task_id, team_id, zone, title, kind, status, begun_at, assignment_json
         ) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         on conflict(job_id) do update set
           status = excluded.status,
           begun_at = excluded.begun_at,
           assignment_json = excluded.assignment_json`).bind(assignment.jobId, kickoff.assessmentId, assignment.opportunityEventId, assignment.taskId, assignment.teamId, assignment.zone, assignment.title, assignment.kind, assignment.status, assignment.begunAt ?? null, JSON.stringify(assignment)));
        if (assignment.status === 'begun') {
            statements.push(db.prepare(`insert into intake_outbox (event_type, aggregate_id, payload_json, occurred_at) values (?, ?, ?, ?)`).bind('swarm.job.begun', kickoff.eventId, JSON.stringify({
                jobId: assignment.jobId,
                teamId: assignment.teamId,
                taskId: assignment.taskId,
                zone: assignment.zone,
                title: assignment.title,
                externalActionsBlocked: true
            }), kickoff.assessedAt));
        }
    }
    await db.batch(statements);
}
export async function loadActiveOpportunities(db, limit = 50) {
    const binder = db.prepare(`select opportunity_json from opportunity_records where status = 'active' order by last_seen_at desc limit ?`).bind(limit);
    if (typeof binder.all !== 'function') {
        throw new Error('D1 binding must expose all() to list active opportunities for assess/swarm');
    }
    const rows = await binder.all();
    return rows.map((row) => JSON.parse(row.opportunity_json));
}
export async function loadOpportunityByEventId(db, eventId) {
    const row = await db.prepare(`select opportunity_json from opportunity_records where event_id = ?`).bind(eventId).first();
    return row ? JSON.parse(row.opportunity_json) : null;
}
function inferStatus(opportunity) {
    const text = `${opportunity.title} ${opportunity.summary}`.toLowerCase();
    if (text.includes('cancelled') || text.includes('canceled'))
        return 'cancelled';
    if (text.includes('award notice') || text.includes('awarded'))
        return 'awarded';
    if (opportunity.deadline && Date.parse(opportunity.deadline) < Date.now())
        return 'closed';
    return 'active';
}
function diffStored(before, after) {
    let previous;
    try {
        previous = JSON.parse(before.opportunity_json);
    }
    catch {
        return ['opportunity_json'];
    }
    return Object.keys(after).filter((key) => JSON.stringify(previous[key]) !== JSON.stringify(after[key])).map(String);
}
