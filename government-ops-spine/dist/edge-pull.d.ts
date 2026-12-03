import { type OpportunitySink } from './foundry-bridge.js';
import { type OmniSwarmBridgeOptions } from './omniswarm-bridge.js';
export interface EdgePullOptions {
    accountId: string;
    databaseId: string;
    apiToken: string;
    sink: OpportunitySink;
    fetchImpl?: typeof fetch;
    limit?: number;
    now?: () => Date;
    omniSwarm?: OmniSwarmBridgeOptions & {
        enabled?: boolean;
    };
}
export interface EdgePullSummary {
    claimed: number;
    published: number;
    bridged: number;
    ignored: number;
    results: Array<{
        id: number;
        externalId?: string;
        disposition?: string;
        eventType?: string;
        bridgeStatus?: string;
    }>;
    errors: Array<{
        id?: number;
        message: string;
    }>;
}
export declare function pullEdgeOutbox(options: EdgePullOptions): Promise<EdgePullSummary>;
