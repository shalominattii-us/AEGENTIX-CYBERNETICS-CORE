import type { BrainPlan, BuildSpecification, PublicOpportunity, TreasuryAnalysis } from '../types.js';
import { type SwarmTeam } from './swarm-teams.js';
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
/**
 * Deterministic opportunity assessment + swarm team job kickoff.
 * Begins internal jobs only; never authorizes external submissions.
 */
export declare function assessAndAssignSwarm(opportunity: PublicOpportunity, options?: {
    assessedAt?: string;
    beginJobs?: boolean;
}): OpportunityAssessmentKickoff;
