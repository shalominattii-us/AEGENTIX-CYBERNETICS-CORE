import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Pool } from 'pg';
import { PostgresOpportunityRepository } from './postgres.js';
import { GovernmentOpsRuntime } from './runtime.js';
import { runtimeSink, type OpportunitySink } from './foundry-bridge.js';
import type { IntakeEnvelope } from './intake.js';
import { bridgeOutboxPayload, type OmniSwarmBridgeOptions } from './omniswarm-bridge.js';

const D1_QUERY = 'https://api.cloudflare.com/client/v4/accounts';

export interface EdgePullOptions {
  accountId: string;
  databaseId: string;
  apiToken: string;
  sink: OpportunitySink;
  fetchImpl?: typeof fetch;
  limit?: number;
  now?: () => Date;
  omniSwarm?: OmniSwarmBridgeOptions & { enabled?: boolean };
}

export interface EdgePullSummary {
  claimed: number;
  published: number;
  bridged: number;
  ignored: number;
  results: Array<{ id: number; externalId?: string; disposition?: string; eventType?: string; bridgeStatus?: string }>;
  errors: Array<{ id?: number; message: string }>;
}

interface OutboxRow {
  id: number;
  event_type: string;
  aggregate_id: string;
  payload_json: string;
}

export async function pullEdgeOutbox(options: EdgePullOptions): Promise<EdgePullSummary> {
  const accountId = options.accountId.trim();
  const databaseId = options.databaseId.trim();
  const apiToken = options.apiToken.trim();
  if (!/^[a-f0-9]{32}$/i.test(accountId)) throw new Error('CLOUDFLARE_ACCOUNT_ID must be a 32 character account id');
  if (!/^[a-f0-9-]{36}$/i.test(databaseId)) throw new Error('D1_DATABASE_ID must be a database UUID');
  if (!apiToken) throw new Error('CLOUDFLARE_API_TOKEN is required');
  const fetchImpl = options.fetchImpl ?? fetch;
  const limit = options.limit ?? 50;
  const publishedAt = (options.now ?? (() => new Date()))().toISOString();
  const rows = await d1Query<OutboxRow>(fetchImpl, accountId, databaseId, apiToken,
    `select id, event_type, aggregate_id, payload_json from intake_outbox where published_at is null order by id limit ?`,
    [limit]
  );
  const summary: EdgePullSummary = { claimed: rows.length, published: 0, bridged: 0, ignored: 0, results: [], errors: [] };
  const omniEnabled = options.omniSwarm?.enabled !== false && Boolean(options.omniSwarm?.gatewayUrl);

  for (const row of rows) {
    try {
      if (row.event_type.startsWith('opportunity.') && row.event_type !== 'opportunity.assessed') {
        const envelope = parseEnvelope(row.payload_json);
        if (!envelope) {
          summary.errors.push({ id: row.id, message: 'Outbox payload is not an intake envelope' });
          continue;
        }
        const receipt = await options.sink.ingest(envelope);
        await markPublished(fetchImpl, accountId, databaseId, apiToken, publishedAt, row.id);
        summary.published += 1;
        summary.results.push({
          id: row.id,
          externalId: envelope.opportunity?.externalId,
          disposition: receipt.result.disposition,
          eventType: row.event_type
        });
        continue;
      }

      if (row.event_type === 'swarm.job.begun' || row.event_type === 'opportunity.assessed') {
        if (row.event_type === 'swarm.job.begun' && omniEnabled && options.omniSwarm) {
          const bridge = await bridgeOutboxPayload(row.event_type, row.payload_json, {
            gatewayUrl: options.omniSwarm.gatewayUrl,
            token: options.omniSwarm.token,
            dryRun: options.omniSwarm.dryRun,
            fetchImpl: options.omniSwarm.fetchImpl ?? fetchImpl
          });
          if ('eventType' in bridge && bridge.status === 'ignored') {
            summary.ignored += 1;
          } else if (bridge.status === 'error' || bridge.status === 'blocked') {
            summary.errors.push({ id: row.id, message: bridge.error ?? bridge.status });
            continue;
          } else {
            summary.bridged += 1;
            summary.results.push({
              id: row.id,
              eventType: row.event_type,
              bridgeStatus: bridge.status,
              externalId: 'jobId' in bridge ? bridge.jobId : undefined
            });
          }
        } else {
          summary.ignored += 1;
          summary.results.push({ id: row.id, eventType: row.event_type, bridgeStatus: 'ignored' });
        }
        await markPublished(fetchImpl, accountId, databaseId, apiToken, publishedAt, row.id);
        summary.published += 1;
        continue;
      }

      summary.errors.push({ id: row.id, message: `Unsupported outbox event_type: ${row.event_type}` });
    } catch (error) {
      summary.errors.push({ id: row.id, message: redactToken(error instanceof Error ? error.message : String(error), apiToken) });
    }
  }
  return summary;
}

async function markPublished(
  fetchImpl: typeof fetch,
  accountId: string,
  databaseId: string,
  apiToken: string,
  publishedAt: string,
  id: number
): Promise<void> {
  await d1Query(fetchImpl, accountId, databaseId, apiToken,
    `update intake_outbox set published_at = ? where id = ? and published_at is null`,
    [publishedAt, id]
  );
}

async function d1Query<T>(fetchImpl: typeof fetch, accountId: string, databaseId: string, apiToken: string, sql: string, params: unknown[]): Promise<T[]> {
  const url = `${D1_QUERY}/${accountId}/d1/database/${databaseId}/query`;
  let response: Response;
  try {
    response = await fetchImpl(url, {
      method: 'POST',
      headers: { authorization: `Bearer ${apiToken}`, 'content-type': 'application/json' },
      body: JSON.stringify({ sql, params })
    });
  } catch (error) {
    throw new Error(redactToken(`D1 query failed: ${error instanceof Error ? error.message : String(error)}`, apiToken));
  }
  const text = await response.text();
  if (!response.ok) throw new Error(redactToken(`D1 query failed (${response.status}): ${text.slice(0, 300)}`, apiToken));
  let body: unknown;
  try { body = JSON.parse(text); }
  catch { throw new Error('D1 query response was not JSON'); }
  if (!isRecord(body) || body.success !== true || !Array.isArray(body.result)) {
    throw new Error(redactToken('D1 query was rejected', apiToken));
  }
  const first = body.result[0];
  if (!isRecord(first) || !Array.isArray(first.results)) return [];
  return first.results as T[];
}

function redactToken(text: string, token: string): string {
  const trimmed = token.trim();
  const withoutToken = trimmed.length >= 8 ? text.split(trimmed).join('[redacted]') : text;
  return withoutToken.replace(/bearer\s+\S+/gi, 'Bearer [redacted]');
}

function parseEnvelope(payload: string): IntakeEnvelope | undefined {
  let parsed: unknown;
  try { parsed = JSON.parse(payload); }
  catch { return undefined; }
  if (!isRecord(parsed) || !isRecord(parsed.opportunity)) return undefined;
  const opportunity = parsed.opportunity;
  if (opportunity.schemaVersion !== '1.0.0') return undefined;
  if (typeof opportunity.eventId !== 'string' || !opportunity.eventId.trim()) return undefined;
  if (typeof opportunity.externalId !== 'string' || !opportunity.externalId.trim()) return undefined;
  if (!Array.isArray(opportunity.provenance) || opportunity.provenance.length === 0) return undefined;
  if (typeof parsed.sourceRunId !== 'string' || typeof parsed.receivedAt !== 'string') return undefined;
  return parsed as unknown as IntakeEnvelope;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

async function main(): Promise<number> {
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID ?? '';
  const databaseId = process.env.D1_DATABASE_ID ?? '';
  const apiToken = process.env.CLOUDFLARE_API_TOKEN ?? '';
  const databaseUrl = process.env.DATABASE_URL;
  const gatewayUrl = process.env.OMNISWARM_GATEWAY_URL ?? process.env.GATEWAY_URL ?? 'http://127.0.0.1:8000';
  const bridgeToken = process.env.OMNISWARM_BRIDGE_TOKEN ?? process.env.AEGENTIX_API_TOKEN ?? '';
  const bridgeDryRun = (process.env.OMNISWARM_BRIDGE_DRY_RUN ?? '').toLowerCase() === 'true';
  const bridgeEnabled = (process.env.OMNISWARM_BRIDGE_ENABLED ?? 'true').toLowerCase() !== 'false';
  if (!databaseUrl) {
    console.error(JSON.stringify({ event: 'edge_pull.error', error: 'DATABASE_URL is required' }));
    return 2;
  }
  const pool = new Pool({ connectionString: databaseUrl });
  try {
    const sink = runtimeSink(new GovernmentOpsRuntime(new PostgresOpportunityRepository(pool)));
    const summary = await pullEdgeOutbox({
      accountId,
      databaseId,
      apiToken,
      sink,
      omniSwarm: bridgeEnabled ? {
        enabled: true,
        gatewayUrl,
        token: bridgeToken || undefined,
        dryRun: bridgeDryRun
      } : { enabled: false, gatewayUrl }
    });
    console.log(JSON.stringify({
      event: 'edge_pull.completed',
      claimed: summary.claimed,
      published: summary.published,
      bridged: summary.bridged,
      ignored: summary.ignored,
      errors: summary.errors.length
    }));
    return summary.errors.length ? 1 : 0;
  } catch (error) {
    console.error(JSON.stringify({ event: 'edge_pull.error', error: redactToken(error instanceof Error ? error.message : String(error), apiToken) }));
    return 2;
  } finally {
    await pool.end();
  }
}

const pullPath = fileURLToPath(import.meta.url);
if (process.argv[1] && path.resolve(process.argv[1]) === pullPath) {
  main().then((code) => process.exit(code));
}
