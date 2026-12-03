/**
 * Bridge edge assess/swarm begun jobs into gateway OmniSwarm.
 * Cloudflare stays outbound-only: spine/host pulls D1 outbox, then POSTs to local gateway.
 */
export interface SwarmJobBegunPayload {
    jobId: string;
    teamId: string;
    taskId?: string;
    zone?: string;
    title: string;
    kind?: string;
    specialists?: string[];
    opportunityEventId?: string;
    externalActionsBlocked?: boolean;
}
export interface OmniSwarmBridgeOptions {
    gatewayUrl: string;
    token?: string;
    dryRun?: boolean;
    fetchImpl?: typeof fetch;
}
export interface OmniSwarmBridgeResult {
    status: string;
    dryRun: boolean;
    jobId: string;
    teamId: string;
    gatewayPath: string;
    response?: unknown;
    error?: string;
}
export declare function isSwarmJobBegunPayload(value: unknown): value is SwarmJobBegunPayload;
export declare function normalizeGatewayUrl(url: string): string;
export declare function dispatchBegunJob(job: SwarmJobBegunPayload, options: OmniSwarmBridgeOptions): Promise<OmniSwarmBridgeResult>;
export declare function bridgeOutboxPayload(eventType: string, payloadJson: string, options: OmniSwarmBridgeOptions): Promise<OmniSwarmBridgeResult | {
    status: 'ignored';
    eventType: string;
}>;
/** Prefer top-level status; also unwrap FastAPI `{ detail: { status } }` shapes. */
export declare function extractGatewayStatus(parsed: unknown): string;
export declare function revokeBlockedJob(job: SwarmJobBegunPayload, options: OmniSwarmBridgeOptions): Promise<OmniSwarmBridgeResult>;
