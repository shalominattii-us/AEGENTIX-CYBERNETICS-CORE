import { type OpportunityAssessmentKickoff } from './assess-swarm.js';
import { type IntakeSql, type PersistReceipt } from './store.js';
export interface IntakeBindings {
    DB: IntakeSql;
    SAM_GOV_API_KEY?: string;
    INGEST_TOKEN?: string;
    FOUNDRY_INGEST_NAICS?: string;
    FOUNDRY_INGEST_DISPOSITIONS?: string;
    FOUNDRY_INGEST_LOOKBACK_DAYS?: string;
    FOUNDRY_INGEST_LIMIT?: string;
    SAM_GOV_MAX_PAGES?: string;
    PUBLIC_EXTRACT_MAX_BYTES?: string;
    SAM_PUBLIC_CSV_URL?: string;
    /** When "false", skip automatic assess/swarm after created/amended ingest. Default: enabled. */
    ASSESS_SWARM_ON_INGEST?: string;
}
export interface IntakeSummary {
    sourceRunId: string;
    loaded: number;
    selected: number;
    skipped: Array<{
        externalId?: string;
        title?: string;
        reason: string;
    }>;
    results: PersistReceipt[];
    assessments: OpportunityAssessmentKickoff[];
    errors: Array<{
        externalId?: string;
        message: string;
    }>;
}
export interface AssessSwarmSummary {
    assessed: number;
    begunJobs: number;
    blockedJobs: number;
    queuedJobs: number;
    results: OpportunityAssessmentKickoff[];
    errors: Array<{
        eventId?: string;
        message: string;
    }>;
}
declare const _default: {
    fetch(request: Request, env: IntakeBindings): Promise<Response>;
    scheduled(_controller: {
        cron: string;
    }, env: IntakeBindings): Promise<void>;
};
export default _default;
export declare function handleIntakeRequest(request: Request, env: IntakeBindings): Promise<Response>;
export declare function handleAssessSwarm(env: IntakeBindings, body?: unknown): Promise<AssessSwarmSummary>;
export declare function handleScheduledIntake(env: IntakeBindings, options?: {
    fetchImpl?: typeof fetch;
    now?: Date;
    csvText?: string;
}): Promise<IntakeSummary>;
