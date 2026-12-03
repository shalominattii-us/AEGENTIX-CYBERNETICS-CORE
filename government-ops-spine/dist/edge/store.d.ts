import type { PublicOpportunity } from '../types.js';
import type { IngestDisposition } from '../repository.js';
import type { OpportunityAssessmentKickoff } from './assess-swarm.js';
export interface BoundStatement {
    first<T = Record<string, unknown>>(): Promise<T | null>;
    /** Workers D1 returns `{ results: T[] }`; the local sqlite test shim returns `T[]`. */
    all?<T = Record<string, unknown>>(): Promise<T[] | {
        results: T[];
    }>;
    run(): Promise<unknown>;
}
export interface IntakeSql {
    prepare(query: string): {
        bind(...values: unknown[]): BoundStatement;
    };
    batch(statements: BoundStatement[]): Promise<unknown>;
}
export interface PersistReceipt {
    eventId: string;
    externalId: string;
    disposition: IngestDisposition;
    canonicalHash: string;
    revision: number;
}
export declare function persistOpportunity(db: IntakeSql, input: {
    sourceRunId: string;
    receivedAt: string;
    opportunity: PublicOpportunity;
}): Promise<PersistReceipt>;
export declare function persistAssessment(db: IntakeSql, kickoff: OpportunityAssessmentKickoff): Promise<void>;
export declare function loadActiveOpportunities(db: IntakeSql, limit?: number): Promise<PublicOpportunity[]>;
export declare function hasOpportunityAssessment(db: IntakeSql, eventId: string): Promise<boolean>;
export declare function loadOpportunityByEventId(db: IntakeSql, eventId: string): Promise<PublicOpportunity | null>;
export declare function loadOpportunityByExternalId(db: IntakeSql, input: {
    externalId: string;
    provenance?: Array<{
        system?: string;
    }>;
}): Promise<PublicOpportunity | null>;
