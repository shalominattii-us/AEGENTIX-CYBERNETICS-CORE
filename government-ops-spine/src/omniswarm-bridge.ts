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

const ACCEPT_PATH = '/api/v1/swarm/jobs/accept';

export function isSwarmJobBegunPayload(value: unknown): value is SwarmJobBegunPayload {
  if (!value || typeof value !== 'object') return false;
  const job = value as Partial<SwarmJobBegunPayload>;
  return typeof job.jobId === 'string' && job.jobId.trim().length > 0
    && typeof job.teamId === 'string' && job.teamId.trim().length > 0
    && typeof job.title === 'string' && job.title.trim().length > 0;
}

export function normalizeGatewayUrl(url: string): string {
  return url.trim().replace(/\/+$/, '');
}

export async function dispatchBegunJob(
  job: SwarmJobBegunPayload,
  options: OmniSwarmBridgeOptions
): Promise<OmniSwarmBridgeResult> {
  const gatewayUrl = normalizeGatewayUrl(options.gatewayUrl);
  const gatewayPath = `${gatewayUrl}${ACCEPT_PATH}`;
  const base: OmniSwarmBridgeResult = {
    status: 'dry-run',
    dryRun: Boolean(options.dryRun),
    jobId: job.jobId,
    teamId: job.teamId,
    gatewayPath
  };

  if (job.externalActionsBlocked === false) {
    return { ...base, status: 'blocked', error: 'externalActionsBlocked must remain true' };
  }

  const body = {
    jobId: job.jobId,
    teamId: job.teamId,
    title: job.title,
    taskId: job.taskId,
    zone: job.zone,
    opportunityEventId: job.opportunityEventId,
    kind: job.kind,
    specialists: job.specialists,
    externalActionsBlocked: true
  };

  if (options.dryRun) {
    return { ...base, status: 'dry-run', response: { wouldPost: body } };
  }

  const fetchImpl = options.fetchImpl ?? fetch;
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (options.token?.trim()) headers.authorization = `Bearer ${options.token.trim()}`;

  try {
    const response = await fetchImpl(gatewayPath, {
      method: 'POST',
      headers,
      body: JSON.stringify(body)
    });
    const text = await response.text();
    let parsed: unknown = text;
    try { parsed = text ? JSON.parse(text) : {}; }
    catch { /* keep text */ }
    const gatewayStatus = extractGatewayStatus(parsed);
    if (!response.ok || gatewayStatus === 'paused') {
      return {
        ...base,
        dryRun: false,
        status: gatewayStatus === 'paused' ? 'paused' : 'error',
        error: `gateway ${response.status}: ${typeof parsed === 'string' ? parsed.slice(0, 240) : JSON.stringify(parsed).slice(0, 240)}`,
        response: parsed
      };
    }
    if (gatewayStatus && gatewayStatus !== 'picked_up') {
      return {
        ...base,
        dryRun: false,
        status: 'error',
        error: `unexpected gateway status: ${gatewayStatus}`,
        response: parsed
      };
    }
    return { ...base, dryRun: false, status: 'picked_up', response: parsed };
  } catch (error) {
    return {
      ...base,
      dryRun: false,
      status: 'error',
      error: error instanceof Error ? error.message : String(error)
    };
  }
}

export async function bridgeOutboxPayload(
  eventType: string,
  payloadJson: string,
  options: OmniSwarmBridgeOptions
): Promise<OmniSwarmBridgeResult | { status: 'ignored'; eventType: string }> {
  if (eventType === 'opportunity.assessed') {
    return { status: 'ignored', eventType };
  }
  if (eventType !== 'swarm.job.begun') {
    return { status: 'ignored', eventType };
  }
  let parsed: unknown;
  try { parsed = JSON.parse(payloadJson); }
  catch {
    return { status: 'error', dryRun: Boolean(options.dryRun), jobId: '', teamId: '', gatewayPath: '', error: 'invalid swarm.job.begun JSON' };
  }
  if (!isSwarmJobBegunPayload(parsed)) {
    return { status: 'error', dryRun: Boolean(options.dryRun), jobId: '', teamId: '', gatewayPath: '', error: 'swarm.job.begun payload missing jobId/teamId/title' };
  }
  return dispatchBegunJob(parsed, options);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

/** Prefer top-level status; also unwrap FastAPI `{ detail: { status } }` shapes. */
export function extractGatewayStatus(parsed: unknown): string {
  if (!isRecord(parsed)) return '';
  if (typeof parsed.status === 'string' && parsed.status.trim()) return parsed.status.trim();
  if (isRecord(parsed.detail) && typeof parsed.detail.status === 'string') {
    return parsed.detail.status.trim();
  }
  return '';
}

export async function revokeBlockedJob(
  job: SwarmJobBegunPayload,
  options: OmniSwarmBridgeOptions
): Promise<OmniSwarmBridgeResult> {
  const gatewayUrl = normalizeGatewayUrl(options.gatewayUrl);
  const gatewayPath = `${gatewayUrl}/api/v1/swarm/jobs/block`;
  const base: OmniSwarmBridgeResult = {
    status: 'dry-run',
    dryRun: Boolean(options.dryRun),
    jobId: job.jobId,
    teamId: job.teamId,
    gatewayPath
  };
  const body = {
    jobId: job.jobId,
    teamId: job.teamId,
    title: job.title,
    taskId: job.taskId,
    zone: job.zone,
    opportunityEventId: job.opportunityEventId,
    kind: job.kind,
    specialists: job.specialists,
    externalActionsBlocked: true
  };
  if (options.dryRun) return { ...base, status: 'dry-run', response: { wouldPost: body } };
  const fetchImpl = options.fetchImpl ?? fetch;
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (options.token?.trim()) headers.authorization = `Bearer ${options.token.trim()}`;
  try {
    const response = await fetchImpl(gatewayPath, { method: 'POST', headers, body: JSON.stringify(body) });
    const text = await response.text();
    let parsed: unknown = text;
    try { parsed = text ? JSON.parse(text) : {}; }
    catch { /* keep text */ }
    if (!response.ok) {
      return {
        ...base,
        dryRun: false,
        status: 'error',
        error: `gateway ${response.status}: ${typeof parsed === 'string' ? parsed.slice(0, 240) : JSON.stringify(parsed).slice(0, 240)}`,
        response: parsed
      };
    }
    return { ...base, dryRun: false, status: 'blocked', response: parsed };
  } catch (error) {
    return {
      ...base,
      dryRun: false,
      status: 'error',
      error: error instanceof Error ? error.message : String(error)
    };
  }
}
