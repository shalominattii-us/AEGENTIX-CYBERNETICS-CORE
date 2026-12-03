import { recordsFromFoundryDocument, parseDispositionList, parseNaicsList, selectFoundryRecords, opportunityFromFoundry, type LoadedFoundryRecord } from '../foundry-bridge.js';
import { formatSamDate, redactSecrets, searchSamGov } from '../sam-gov.js';
import type { PublicOpportunity } from '../types.js';
import { assessAndAssignSwarm, type OpportunityAssessmentKickoff } from './assess-swarm.js';
import { ingestAuthorized } from './auth.js';
import { SAM_PUBLIC_OPPORTUNITIES_CSV, pullSamPublicExtract } from './public-extract.js';
import {
  hasOpportunityAssessment,
  loadActiveOpportunities,
  loadOpportunityByEventId,
  loadOpportunityByExternalId,
  persistAssessment,
  persistOpportunity,
  type IntakeSql,
  type PersistReceipt
} from './store.js';

const MAX_BODY_BYTES = 1_048_576;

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
  skipped: Array<{ externalId?: string; title?: string; reason: string }>;
  results: PersistReceipt[];
  assessments: OpportunityAssessmentKickoff[];
  errors: Array<{ externalId?: string; message: string }>;
}

export interface AssessSwarmSummary {
  assessed: number;
  begunJobs: number;
  blockedJobs: number;
  queuedJobs: number;
  results: OpportunityAssessmentKickoff[];
  errors: Array<{ eventId?: string; message: string }>;
}

export default {
  fetch(request: Request, env: IntakeBindings): Promise<Response> {
    return handleIntakeRequest(request, env);
  },
  scheduled(_controller: { cron: string }, env: IntakeBindings): Promise<void> {
    return handleScheduledIntake(env).then(() => undefined);
  }
};

export async function handleIntakeRequest(request: Request, env: IntakeBindings): Promise<Response> {
  const url = new URL(request.url);
  if (request.method === 'GET' && url.pathname === '/health') {
    return json({
      ok: true,
      service: 'opportunity-intake',
      assessSwarm: true,
      externalActionsBlocked: true
    });
  }
  if (url.pathname === '/api/opportunities/assess-swarm') {
    if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
    if (!await ingestAuthorized(request, env.INGEST_TOKEN)) return json({ error: 'Unauthorized' }, 401);
    const body = await readLimitedBody(request);
    if (!body.ok) return json({ error: body.error }, body.status);
    let parsed: unknown = {};
    if (body.text.trim()) {
      try { parsed = JSON.parse(body.text); }
      catch { return json({ error: 'Invalid JSON body' }, 400); }
    }
    const summary = await handleAssessSwarm(env, parsed);
    return json(summary, summary.errors.length && !summary.results.length ? 400 : 200);
  }
  if (url.pathname !== '/api/opportunities/ingest') return json({ error: 'Not found' }, 404);
  if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  if (!await ingestAuthorized(request, env.INGEST_TOKEN)) return json({ error: 'Unauthorized' }, 401);
  const body = await readLimitedBody(request);
  if (!body.ok) return json({ error: body.error }, body.status);
  let parsed: unknown;
  try { parsed = JSON.parse(body.text); }
  catch { return json({ error: 'Invalid JSON body' }, 400); }
  const sourceRunId = request.headers.get('x-source-run-id')?.trim() || 'edge-ingest';
  const receivedAt = new Date().toISOString();
  const loaded = recordsFromFoundryDocument(parsed, { sourceRunId, receivedAt });
  const summary = await persistLoaded(env, loaded.records, loaded.errors.map((error) => ({ message: error.message })), {
    sourceRunId,
    receivedAt,
    secrets: []
  });
  return json(summary, summary.errors.length && !summary.results.length ? 400 : 200);
}

export async function handleAssessSwarm(env: IntakeBindings, body: unknown = {}): Promise<AssessSwarmSummary> {
  const opportunities = await resolveAssessTargets(env, body);
  const results: OpportunityAssessmentKickoff[] = [];
  const errors: Array<{ eventId?: string; message: string }> = [];
  const assessedAt = new Date().toISOString();
  const beginJobs = !(body && typeof body === 'object' && 'beginJobs' in body && (body as { beginJobs?: unknown }).beginJobs === false);
  for (const opportunity of opportunities) {
    try {
      const kickoff = assessAndAssignSwarm(opportunity, { assessedAt, beginJobs });
      await persistAssessment(env.DB, kickoff);
      results.push(kickoff);
    } catch (error) {
      errors.push({
        eventId: opportunity.eventId,
        message: error instanceof Error ? error.message : String(error)
      });
    }
  }
  return {
    assessed: results.length,
    begunJobs: results.reduce((sum, item) => sum + item.begunCount, 0),
    blockedJobs: results.reduce((sum, item) => sum + item.blockedCount, 0),
    queuedJobs: results.reduce((sum, item) => sum + item.queuedCount, 0),
    results,
    errors
  };
}

async function resolveAssessTargets(env: IntakeBindings, body: unknown): Promise<PublicOpportunity[]> {
  if (Array.isArray(body)) {
    return ensureStoredOpportunities(env, body.filter(isPublicOpportunity));
  }
  if (!body || typeof body !== 'object') {
    return loadActiveOpportunities(env.DB, 50);
  }
  const payload = body as {
    opportunities?: unknown;
    eventIds?: unknown;
    limit?: unknown;
  };
  if (Array.isArray(payload.opportunities)) {
    return ensureStoredOpportunities(env, payload.opportunities.filter(isPublicOpportunity));
  }
  if (Array.isArray(payload.eventIds)) {
    const loaded: PublicOpportunity[] = [];
    for (const eventId of payload.eventIds) {
      if (typeof eventId !== 'string' || !eventId.trim()) continue;
      const opportunity = await loadOpportunityByEventId(env.DB, eventId.trim());
      if (opportunity) loaded.push(opportunity);
    }
    return loaded;
  }
  const limit = typeof payload.limit === 'number' && payload.limit > 0 ? Math.min(Math.trunc(payload.limit), 100) : 50;
  return loadActiveOpportunities(env.DB, limit);
}

/**
 * Ensure inline assess targets exist in opportunity_records (FK for assessments).
 * Reuse the stored row when present — never amend via assess-swarm (that would
 * clobber opportunity_json / outbox when the caller eventId or payload differs).
 */
async function ensureStoredOpportunities(env: IntakeBindings, opportunities: PublicOpportunity[]): Promise<PublicOpportunity[]> {
  const receivedAt = new Date().toISOString();
  const stored: PublicOpportunity[] = [];
  for (const opportunity of opportunities) {
    const existing = await loadOpportunityByEventId(env.DB, opportunity.eventId)
      ?? await loadOpportunityByExternalId(env.DB, opportunity);
    if (existing) {
      stored.push(existing);
      continue;
    }
    const receipt = await persistOpportunity(env.DB, {
      sourceRunId: 'assess-swarm-inline',
      receivedAt,
      opportunity
    });
    const loaded = await loadOpportunityByEventId(env.DB, receipt.eventId);
    stored.push(loaded ?? { ...opportunity, eventId: receipt.eventId });
  }
  return stored;
}

function isPublicOpportunity(value: unknown): value is PublicOpportunity {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<PublicOpportunity>;
  return typeof candidate.eventId === 'string'
    && typeof candidate.externalId === 'string'
    && typeof candidate.title === 'string'
    && typeof candidate.summary === 'string'
    && Array.isArray(candidate.provenance);
}

export async function handleScheduledIntake(env: IntakeBindings, options: { fetchImpl?: typeof fetch; now?: Date; csvText?: string } = {}): Promise<IntakeSummary> {
  const apiKey = env.SAM_GOV_API_KEY?.trim() ?? '';
  const now = options.now ?? new Date();
  const receivedAt = now.toISOString();
  const lookback = positive(env.FOUNDRY_INGEST_LOOKBACK_DAYS, 1);
  const to = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const from = new Date(to);
  from.setUTCDate(from.getUTCDate() - lookback);
  const postedFrom = formatSamDate(from);
  const postedTo = formatSamDate(to);
  const naics = parseNaicsList(env.FOUNDRY_INGEST_NAICS);
  const dispositions = parseDispositionList(env.FOUNDRY_INGEST_DISPOSITIONS);
  const records: LoadedFoundryRecord[] = [];
  const errors: Array<{ message: string }> = [];
  const seen = new Set<string>();
  try {
    const extracted = await pullSamPublicExtract({
      naics,
      windowStartMs: from.getTime(),
      limit: positive(env.FOUNDRY_INGEST_LIMIT, 100),
      maxBytes: positive(env.PUBLIC_EXTRACT_MAX_BYTES, 8_000_000),
      retrievedAt: receivedAt,
      fetchImpl: options.fetchImpl,
      csvText: options.csvText,
      url: env.SAM_PUBLIC_CSV_URL || SAM_PUBLIC_OPPORTUNITIES_CSV
    });
    for (const record of extracted.records) {
      if (seen.has(record.externalId)) continue;
      seen.add(record.externalId);
      records.push(record);
    }
    console.log(JSON.stringify({ event: 'intake.public_extract', scannedRows: extracted.scannedRows, matched: extracted.matched, bytes: extracted.bytes, stopped: extracted.stopped }));
  } catch (error) {
    errors.push({ message: `SAM public extract: ${error instanceof Error ? error.message : String(error)}` });
  }
  if (!apiKey) {
    console.log(JSON.stringify({ event: 'intake.sam_api.skipped', reason: 'SAM_GOV_API_KEY is not set' }));
  } else {
  const pull = async (code?: string) => {
    try {
      const notices = await searchSamGov({
        apiKey,
        postedFrom,
        postedTo,
        limit: positive(env.FOUNDRY_INGEST_LIMIT, 100),
        maxPages: positive(env.SAM_GOV_MAX_PAGES, 5),
        naics: code,
        fetchImpl: options.fetchImpl
      });
      for (const notice of notices) {
        try {
          const loaded = opportunityFromFoundry(notice, { origin: 'sam-api', retrievedAt: receivedAt });
          if (seen.has(loaded.externalId)) continue;
          seen.add(loaded.externalId);
          records.push(loaded);
        } catch (error) {
          errors.push({ message: redactSecrets(error instanceof Error ? error.message : String(error), [apiKey]) });
        }
      }
    } catch (error) {
      errors.push({ message: redactSecrets(`SAM.gov NAICS ${code ?? 'all'}: ${error instanceof Error ? error.message : String(error)}`, [apiKey]) });
    }
  };
  if (!naics.length) await pull();
  else for (const code of naics) await pull(code);
  }
  const summary = await persistLoaded(env, records, errors, {
    sourceRunId: apiKey ? `sam-api:${postedFrom}_to_${postedTo}` : `sam-public:${postedFrom}_to_${postedTo}`,
    receivedAt,
    secrets: [apiKey],
    dispositions,
    naics
  });
  console.log(JSON.stringify({
    event: 'intake.cron.completed',
    sourceRunId: summary.sourceRunId,
    loaded: summary.loaded,
    selected: summary.selected,
    skipped: summary.skipped.length,
    results: summary.results.map((result) => ({ externalId: result.externalId, disposition: result.disposition })),
    errors: summary.errors.length
  }));
  return summary;
}

async function persistLoaded(env: IntakeBindings, records: LoadedFoundryRecord[], preloadErrors: Array<{ externalId?: string; message: string }>, options: { sourceRunId: string; receivedAt: string; secrets: string[]; dispositions?: string[]; naics?: string[] }): Promise<IntakeSummary> {
  const dispositions = options.dispositions ?? parseDispositionList(env.FOUNDRY_INGEST_DISPOSITIONS);
  const naics = options.naics ?? parseNaicsList(env.FOUNDRY_INGEST_NAICS);
  const { selected, skipped } = selectFoundryRecords(records, { dispositions, naics });
  const results: PersistReceipt[] = [];
  const assessments: OpportunityAssessmentKickoff[] = [];
  const errors = [...preloadErrors];
  const autoAssess = env.ASSESS_SWARM_ON_INGEST?.trim().toLowerCase() !== 'false';
  for (const record of selected) {
    try {
      const receipt = await persistOpportunity(env.DB, { sourceRunId: options.sourceRunId, receivedAt: options.receivedAt, opportunity: record.opportunity });
      results.push(receipt);
      // Retry assess when ingest previously stored the notice but assessment failed:
      // unchanged pulls still need a first assessment.
      const needsAssess = autoAssess && (
        receipt.disposition === 'created'
        || receipt.disposition === 'amended'
        || !(await hasOpportunityAssessment(env.DB, receipt.eventId))
      );
      if (needsAssess) {
        const opportunity = { ...record.opportunity, eventId: receipt.eventId };
        try {
          const kickoff = assessAndAssignSwarm(opportunity, { assessedAt: options.receivedAt });
          await persistAssessment(env.DB, kickoff);
          assessments.push(kickoff);
        } catch (error) {
          errors.push({
            externalId: record.externalId,
            message: redactSecrets(error instanceof Error ? error.message : String(error), options.secrets)
          });
        }
      }
    } catch (error) {
      errors.push({ externalId: record.externalId, message: redactSecrets(error instanceof Error ? error.message : String(error), options.secrets) });
    }
  }
  return { sourceRunId: options.sourceRunId, loaded: records.length, selected: selected.length, skipped, results, assessments, errors };
}

async function readLimitedBody(request: Request): Promise<{ ok: true; text: string } | { ok: false; status: number; error: string }> {
  if (!request.body) return { ok: false, status: 400, error: 'Missing body' };
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const next = await reader.read();
    if (next.done) break;
    total += next.value.byteLength;
    if (total > MAX_BODY_BYTES) return { ok: false, status: 413, error: 'Payload too large' };
    chunks.push(next.value);
  }
  return { ok: true, text: new TextDecoder().decode(concatBytes(chunks)) };
}

function concatBytes(chunks: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(chunks.reduce((sum, chunk) => sum + chunk.byteLength, 0));
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

function positive(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? Math.trunc(parsed) : fallback;
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8' } });
}
