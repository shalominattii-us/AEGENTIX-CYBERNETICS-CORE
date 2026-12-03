import { createBrainPlan, generateBuildSpecification, parseOpportunity } from '../pipeline.js';
import type { BrainPlan, BuildSpecification, PublicOpportunity, TreasuryAnalysis } from '../types.js';
import { resolveSwarmTeam, type SwarmTeam } from './swarm-teams.js';

export type SwarmJobStatus = 'queued' | 'begun' | 'blocked_review';

export interface SwarmJobAssignment {
  jobId: string;
  opportunityEventId: string;
  opportunityExternalId: string;
  taskId: string;
  teamId: string;
  zone: string;
  teamRole: string;
  specialists: string[];
  title: string;
  kind: string;
  status: SwarmJobStatus;
  begunAt?: string;
  externalActionsBlocked: true;
}

export interface OpportunityAssessmentKickoff {
  assessmentId: string;
  eventId: string;
  externalId: string;
  analysis: TreasuryAnalysis;
  specification: BuildSpecification;
  plan: BrainPlan;
  teams: SwarmTeam[];
  assignments: SwarmJobAssignment[];
  begunCount: number;
  queuedCount: number;
  blockedCount: number;
  reviewRequired: boolean;
  assessedAt: string;
  externalActionsBlocked: true;
}

function slug(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '').slice(0, 48);
}

/**
 * Deterministic opportunity assessment + swarm team job kickoff.
 * Begins internal jobs only; never authorizes external submissions.
 */
export function assessAndAssignSwarm(
  opportunity: PublicOpportunity,
  options: { assessedAt?: string; beginJobs?: boolean } = {}
): OpportunityAssessmentKickoff {
  const assessedAt = options.assessedAt ?? new Date().toISOString();
  const beginJobs = options.beginJobs !== false;
  const analysis = parseOpportunity(opportunity);
  const specification = generateBuildSpecification(analysis);
  const plan = createBrainPlan(specification);
  const assessmentId = `ASSESS-${slug(opportunity.eventId)}-${slug(plan.planId).slice(0, 24)}`;
  const teamMap = new Map<string, SwarmTeam>();
  const assignments: SwarmJobAssignment[] = plan.tasks.map((task) => {
    const team = resolveSwarmTeam(task.executionZone);
    teamMap.set(team.teamId, team);
    const blocked = analysis.reviewRequired;
    const status: SwarmJobStatus = blocked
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
