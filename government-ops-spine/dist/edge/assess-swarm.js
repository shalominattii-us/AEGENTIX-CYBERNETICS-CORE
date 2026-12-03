import { createBrainPlan, generateBuildSpecification, parseOpportunity } from '../pipeline.js';
import { resolveSwarmTeam } from './swarm-teams.js';
function slug(value) {
    return value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '').slice(0, 48);
}
/**
 * Deterministic opportunity assessment + swarm team job kickoff.
 * Begins internal jobs only; never authorizes external submissions.
 */
export function assessAndAssignSwarm(opportunity, options = {}) {
    const assessedAt = options.assessedAt ?? new Date().toISOString();
    const beginJobs = options.beginJobs !== false;
    const analysis = parseOpportunity(opportunity);
    const specification = generateBuildSpecification(analysis);
    const plan = createBrainPlan(specification);
    const assessmentId = `ASSESS-${slug(opportunity.eventId)}-${slug(plan.planId).slice(0, 24)}`;
    const teamMap = new Map();
    const assignments = plan.tasks.map((task) => {
        const team = resolveSwarmTeam(task.executionZone);
        teamMap.set(team.teamId, team);
        const blocked = analysis.reviewRequired;
        const status = blocked
            ? 'blocked_review'
            : beginJobs
                ? 'begun'
                : 'queued';
        return {
            jobId: `JOB-${slug(opportunity.eventId)}-${slug(task.id)}`,
            opportunityEventId: opportunity.eventId,
            opportunityExternalId: opportunity.externalId,
            taskId: task.id,
            teamId: team.teamId,
            zone: team.zone,
            teamRole: team.role,
            specialists: [...team.specialists],
            title: task.title,
            kind: task.kind,
            status,
            begunAt: status === 'begun' ? assessedAt : undefined,
            externalActionsBlocked: true
        };
    });
    return {
        assessmentId,
        eventId: opportunity.eventId,
        externalId: opportunity.externalId,
        analysis,
        specification,
        plan,
        teams: [...teamMap.values()],
        assignments,
        begunCount: assignments.filter((a) => a.status === 'begun').length,
        queuedCount: assignments.filter((a) => a.status === 'queued').length,
        blockedCount: assignments.filter((a) => a.status === 'blocked_review').length,
        reviewRequired: analysis.reviewRequired,
        assessedAt,
        externalActionsBlocked: true
    };
}
