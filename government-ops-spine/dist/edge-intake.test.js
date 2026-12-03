import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { hashOpportunity } from './intake.js';
import { assertExternalActionAuthorized } from './pipeline.js';
import { handleAssessSwarm, handleIntakeRequest, handleScheduledIntake } from './edge/index.js';
import { loadActiveOpportunities } from './edge/store.js';
import { pullEdgeOutbox } from './edge-pull.js';
const migrationsDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../edge-intake/migrations');
const migration = [
    readFileSync(path.join(migrationsDir, '0001_intake.sql'), 'utf8'),
    readFileSync(path.join(migrationsDir, '0002_assess_swarm.sql'), 'utf8'),
    readFileSync(path.join(migrationsDir, '0003_swarm_bridged_at.sql'), 'utf8'),
    readFileSync(path.join(migrationsDir, '0004_swarm_revoked_at.sql'), 'utf8')
].join('\n');
const token = 'ingest-token-for-tests';
const apiKey = 'unit-test-sam-key';
function database() {
    const raw = new DatabaseSync(':memory:');
    raw.exec('PRAGMA foreign_keys = ON');
    raw.exec(migration);
    const sql = {
        prepare(query) {
            return {
                bind(...values) {
                    return {
                        async first() {
                            const row = raw.prepare(query).get(...values);
                            return row ?? null;
                        },
                        async all() {
                            return raw.prepare(query).all(...values);
                        },
                        async run() {
                            raw.prepare(query).run(...values);
                            return { success: true };
                        }
                    };
                }
            };
        },
        async batch(statements) {
            raw.exec('begin');
            try {
                for (const statement of statements)
                    await statement.run();
                raw.exec('commit');
            }
            catch (error) {
                raw.exec('rollback');
                throw error;
            }
        }
    };
    return { sql, raw };
}
function env(sql, extra = {}) {
    return {
        DB: sql,
        INGEST_TOKEN: token,
        FOUNDRY_INGEST_NAICS: '541512,541715',
        FOUNDRY_INGEST_DISPOSITIONS: 'HUMAN_REVIEW',
        // Keep classic intake assertions stable; assess/swarm covered in dedicated tests.
        ASSESS_SWARM_ON_INGEST: 'false',
        ...extra
    };
}
const foundryRecord = {
    external_id: 'NOTICE-EDGE-541512',
    title: 'Edge software solicitation',
    source: 'SAM.gov',
    source_url: 'https://sam.gov/opp/NOTICE-EDGE-541512/view',
    issuer: 'GENERAL SERVICES ADMINISTRATION.FAS',
    jurisdiction: 'United States',
    type: 'Solicitation',
    naics: ['541512'],
    description: 'The contractor shall deliver software.',
    deadline: '2099-06-01T17:00:00Z',
    published_date: '2026-07-21',
    intelligence_output: { maturity: { stage: 'HUMAN_REVIEW', disposition: 'REQUIRES_HUMAN_DECISION' } }
};
const notice = {
    noticeId: 'NOTICE-EDGE-541512',
    title: 'Edge software solicitation',
    type: 'Solicitation',
    naicsCode: '541512',
    fullParentPathName: 'GENERAL SERVICES ADMINISTRATION.FAS',
    uiLink: 'https://sam.gov/opp/NOTICE-EDGE-541512/view',
    description: 'The contractor shall deliver software.',
    responseDeadLine: '2099-06-01T17:00:00Z',
    postedDate: '2026-07-21'
};
test('edge intake stays off the external-action path', () => {
    assert.throws(() => assertExternalActionAuthorized('submit_offer'), /blocked/);
    assert.throws(() => assertExternalActionAuthorized('external_representation'), /blocked/);
});
test('health is public and every other read is closed', async () => {
    const { sql } = database();
    const bindings = env(sql);
    const health = await handleIntakeRequest(new Request('https://intake.example/health'), bindings);
    assert.equal(health.status, 200);
    const healthBody = await health.json();
    assert.equal(healthBody.ok, true);
    assert.equal(healthBody.service, 'opportunity-intake');
    assert.equal(healthBody.assessSwarm, true);
    assert.equal(JSON.stringify(healthBody).includes('NOTICE-EDGE'), false);
    for (const pathName of ['/api/opportunities', '/api/opportunities/sam:NOTICE-EDGE-541512/state', '/admin', '/']) {
        const response = await handleIntakeRequest(new Request(`https://intake.example${pathName}`), bindings);
        assert.equal(response.status, 404, pathName);
    }
});
test('assess-swarm requires bearer auth and begins swarm jobs for active opportunities', async () => {
    const { sql, raw } = database();
    const bindings = env(sql, { ASSESS_SWARM_ON_INGEST: 'true' });
    const denied = await handleIntakeRequest(new Request('https://intake.example/api/opportunities/assess-swarm', {
        method: 'POST',
        body: '{}'
    }), bindings);
    assert.equal(denied.status, 401);
    const ingest = await handleIntakeRequest(authorized(JSON.stringify([{
            ...foundryRecord,
            description: 'The system shall provide cybersecurity agent API automation. Vendors must demonstrate NIST compliance. The prototype must be validated against an authority-approved test plan.'
        }])), bindings);
    assert.equal(ingest.status, 200);
    const ingested = await ingest.json();
    assert.equal(ingested.assessments.length, 1);
    assert.ok((ingested.assessments[0]?.begunCount ?? 0) >= 5);
    assert.equal(ingested.assessments[0]?.blockedCount, 0);
    assert.ok(countOf(raw, 'opportunity_assessments') >= 1);
    assert.ok(countOf(raw, 'swarm_job_assignments') >= 5);
    // Assess/swarm must not pollute intake_outbox (spine pull expects envelopes only).
    assert.equal(countOf(raw, 'intake_outbox'), 1);
    const beforeReassessJobs = countOf(raw, 'swarm_job_assignments');
    const reassess = await handleAssessSwarm(bindings, { eventIds: ['sam:NOTICE-EDGE-541512'] });
    assert.equal(reassess.assessed, 1);
    assert.ok(reassess.begunJobs >= 5);
    assert.equal(countOf(raw, 'swarm_job_assignments'), beforeReassessJobs);
    assert.equal(countOf(raw, 'intake_outbox'), 1);
});
test('loadActiveOpportunities accepts Workers D1 all() result shape', async () => {
    const opportunity = {
        schemaVersion: '1.0.0',
        eventId: 'sam:NOTICE-D1-SHAPE',
        externalId: 'NOTICE-D1-SHAPE',
        title: 'D1 shape fixture',
        issuer: 'Public Authority',
        jurisdiction: 'United States',
        opportunityType: 'RFP',
        eligibility: [],
        requiredRegistrations: ['SAM.gov'],
        summary: 'The system shall accept D1 result shapes.',
        provenance: [{ system: 'SAM.gov', authority: 'official', url: 'https://sam.gov/opp/NOTICE-D1-SHAPE/view', retrievedAt: '2026-12-03T04:00:00Z' }]
    };
    const sql = {
        prepare() {
            return {
                bind() {
                    return {
                        async first() { return null; },
                        async all() {
                            return { results: [{ opportunity_json: JSON.stringify(opportunity) }] };
                        },
                        async run() { return { success: true }; }
                    };
                }
            };
        },
        async batch() { return; }
    };
    const loaded = await loadActiveOpportunities(sql, 10);
    assert.equal(loaded.length, 1);
    assert.equal(loaded[0]?.externalId, 'NOTICE-D1-SHAPE');
});
test('assess-swarm backlog advances past already-assessed notices', async () => {
    const { sql, raw } = database();
    const bindings = env(sql);
    const older = publicOpportunity('NOTICE-OLD', '2026-12-01T00:00:00Z');
    const newer = publicOpportunity('NOTICE-NEW', '2026-12-02T00:00:00Z');
    insertOpportunity(raw, older, '2026-12-01T00:00:00Z');
    insertOpportunity(raw, newer, '2026-12-02T00:00:00Z');
    const first = await handleAssessSwarm(bindings, { limit: 1 });
    assert.equal(first.assessed, 1);
    assert.equal(first.results[0]?.externalId, 'NOTICE-NEW');
    const second = await handleAssessSwarm(bindings, { limit: 1 });
    assert.equal(second.assessed, 1);
    assert.equal(second.results[0]?.externalId, 'NOTICE-OLD');
    const third = await handleAssessSwarm(bindings, { limit: 1 });
    assert.equal(third.assessed, 0);
    assert.equal(countOf(raw, 'opportunity_assessments'), 2);
});
test('inline assess-swarm opportunities are stored before assessment FK writes', async () => {
    const { sql, raw } = database();
    const bindings = env(sql);
    const opportunity = publicOpportunity('NOTICE-INLINE', '2026-12-03T00:00:00Z');
    const summary = await handleAssessSwarm(bindings, { opportunities: [opportunity] });
    assert.equal(summary.assessed, 1);
    assert.equal(summary.errors.length, 0);
    assert.equal(countOf(raw, 'opportunity_records'), 1);
    assert.equal(countOf(raw, 'opportunity_assessments'), 1);
    assert.ok(countOf(raw, 'swarm_job_assignments') >= 1);
});
test('inline assess-swarm reuses stored notices instead of amending them', async () => {
    const { sql, raw } = database();
    const bindings = env(sql);
    const stored = publicOpportunity('NOTICE-KEEP', '2026-12-01T00:00:00Z');
    insertOpportunity(raw, stored, '2026-12-01T00:00:00Z');
    const beforeJson = raw.prepare('select opportunity_json from opportunity_records where event_id = ?').get(stored.eventId).opportunity_json;
    const beforeOutbox = countOf(raw, 'intake_outbox');
    const mismatched = {
        ...stored,
        eventId: 'sam:NOTICE-KEEP-WRONG-ID',
        title: 'Clobber attempt title',
        summary: 'Different summary that would change the canonical hash.'
    };
    const summary = await handleAssessSwarm(bindings, { opportunities: [mismatched] });
    assert.equal(summary.assessed, 1);
    assert.equal(summary.results[0]?.eventId, stored.eventId);
    assert.equal(summary.results[0]?.externalId, stored.externalId);
    const afterJson = raw.prepare('select opportunity_json from opportunity_records where event_id = ?').get(stored.eventId).opportunity_json;
    assert.equal(afterJson, beforeJson);
    assert.equal(countOf(raw, 'opportunity_records'), 1);
    assert.equal(countOf(raw, 'intake_outbox'), beforeOutbox);
});
test('ingest retries assessment when prior assess failed on an unchanged notice', async () => {
    const { sql, raw } = database();
    const payload = JSON.stringify([{
            ...foundryRecord,
            external_id: 'NOTICE-RETRY-ASSESS',
            title: 'Retry assessment solicitation',
            source_url: 'https://sam.gov/opp/NOTICE-RETRY-ASSESS/view',
            description: 'The system shall provide cybersecurity agent API automation. Vendors must demonstrate NIST compliance. The prototype must be validated against an authority-approved test plan.'
        }]);
    const storedOnly = await handleIntakeRequest(authorized(payload), env(sql, { ASSESS_SWARM_ON_INGEST: 'false' }));
    assert.equal(storedOnly.status, 200);
    assert.equal(countOf(raw, 'opportunity_records'), 1);
    assert.equal(countOf(raw, 'opportunity_assessments'), 0);
    const retried = await handleIntakeRequest(authorized(payload), env(sql, { ASSESS_SWARM_ON_INGEST: 'true' }));
    assert.equal(retried.status, 200);
    const body = await retried.json();
    assert.equal(body.results[0]?.disposition, 'unchanged');
    assert.equal(body.assessments.length, 1);
    assert.equal(countOf(raw, 'opportunity_assessments'), 1);
});
test('edge pull marks non-intake outbox rows published so they cannot stall handoff', async () => {
    const cloudToken = 'cloudflare-api-token-test';
    const published = [];
    const fetchImpl = async (_input, init) => {
        const body = JSON.parse(String(init?.body));
        if (body.sql.includes('from intake_outbox') && body.sql.startsWith('select')) {
            return Response.json({
                success: true,
                result: [{
                        success: true,
                        results: [{
                                id: 9,
                                event_type: 'swarm.job.begun',
                                aggregate_id: 'sam:NOTICE-EDGE-541512',
                                payload_json: JSON.stringify({ jobId: 'JOB-1', teamId: 'swarm-ai' })
                            }]
                    }]
            });
        }
        if (body.sql.startsWith('update intake_outbox')) {
            published.push(Number(body.params?.[1]));
        }
        return Response.json({ success: true, result: [{ success: true, results: [] }] });
    };
    const summary = await pullEdgeOutbox({
        accountId: 'a'.repeat(32),
        databaseId: '00000000-0000-4000-8000-000000000001',
        apiToken: cloudToken,
        fetchImpl,
        sink: {
            async ingest() {
                throw new Error('non-intake rows must not be ingested');
            }
        }
    });
    assert.equal(summary.published, 0);
    assert.equal(summary.ignored, 1);
    assert.deepEqual(published, [9]);
    assert.match(summary.errors[0]?.message ?? '', /Skipped non-intake/);
});
test('edge pull leaves malformed opportunity envelopes unpublished for retry', async () => {
    const cloudToken = 'cloudflare-api-token-test';
    const published = [];
    const fetchImpl = async (_input, init) => {
        const body = JSON.parse(String(init?.body));
        if (body.sql.includes('from intake_outbox') && body.sql.startsWith('select')) {
            return Response.json({
                success: true,
                result: [{
                        success: true,
                        results: [{
                                id: 11,
                                event_type: 'opportunity.created',
                                aggregate_id: 'sam:NOTICE-BAD',
                                payload_json: JSON.stringify({ sourceRunId: 'x', receivedAt: '2026-12-03T00:00:00Z', opportunity: { eventId: 'sam:NOTICE-BAD' } })
                            }]
                    }]
            });
        }
        if (body.sql.startsWith('update intake_outbox')) {
            published.push(Number(body.params?.[1]));
        }
        return Response.json({ success: true, result: [{ success: true, results: [] }] });
    };
    const summary = await pullEdgeOutbox({
        accountId: 'a'.repeat(32),
        databaseId: '00000000-0000-4000-8000-000000000001',
        apiToken: cloudToken,
        fetchImpl,
        sink: { async ingest() { throw new Error('must not ingest'); } }
    });
    assert.equal(summary.published, 0);
    assert.deepEqual(published, []);
    assert.match(summary.errors[0]?.message ?? '', /left unpublished/);
});
test('edge pull bridges unbridged begun swarm jobs from D1 assignments into OmniSwarm', async () => {
    const cloudToken = 'cloudflare-api-token-test';
    const bridged = [];
    const gatewayBodies = [];
    const fetchImpl = async (input, init) => {
        const url = String(input);
        if (url.includes('/api/v1/swarm/jobs/accept')) {
            gatewayBodies.push(String(init?.body));
            return Response.json({ status: 'picked_up', jobId: 'JOB-bridge-1', teamId: 'swarm-ai' });
        }
        const body = JSON.parse(String(init?.body));
        if (body.sql.includes('from intake_outbox') && body.sql.startsWith('select')) {
            return Response.json({ success: true, result: [{ success: true, results: [] }] });
        }
        if (body.sql.includes("status = 'begun'") && body.sql.includes('from swarm_job_assignments')) {
            return Response.json({
                success: true,
                result: [{
                        success: true,
                        results: [{
                                job_id: 'JOB-bridge-1',
                                event_id: 'sam:NOTICE-BRIDGE',
                                task_id: 'TASK-002',
                                team_id: 'swarm-ai',
                                zone: 'AI',
                                title: 'Produce architecture',
                                kind: 'design',
                                assignment_json: JSON.stringify({
                                    jobId: 'JOB-bridge-1',
                                    teamId: 'swarm-ai',
                                    title: 'Produce architecture',
                                    opportunityEventId: 'sam:NOTICE-BRIDGE',
                                    externalActionsBlocked: true
                                })
                            }]
                    }]
            });
        }
        if (body.sql.includes("status = 'blocked_review'") && body.sql.includes('from swarm_job_assignments')) {
            return Response.json({ success: true, result: [{ success: true, results: [] }] });
        }
        if (body.sql.startsWith('update swarm_job_assignments') && body.sql.includes('bridged_at')) {
            bridged.push(String(body.params?.[1]));
        }
        return Response.json({ success: true, result: [{ success: true, results: [] }] });
    };
    const summary = await pullEdgeOutbox({
        accountId: 'a'.repeat(32),
        databaseId: '00000000-0000-4000-8000-000000000001',
        apiToken: cloudToken,
        fetchImpl,
        sink: { async ingest() { throw new Error('no intake rows expected'); } },
        omniSwarm: { gatewayUrl: 'http://gateway.test', token: 'bridge-token', fetchImpl }
    });
    assert.equal(summary.bridged, 1);
    assert.deepEqual(bridged, ['JOB-bridge-1']);
    assert.ok(gatewayBodies[0]?.includes('JOB-bridge-1'));
});
test('edge pull revokes bridged jobs that flipped to blocked_review', async () => {
    const cloudToken = 'cloudflare-api-token-test';
    const revoked = [];
    const blockBodies = [];
    const fetchImpl = async (input, init) => {
        const url = String(input);
        if (url.includes('/api/v1/swarm/jobs/block')) {
            blockBodies.push(String(init?.body));
            return Response.json({ status: 'blocked', jobId: 'JOB-revoke-1' });
        }
        if (url.includes('/api/v1/swarm/jobs/accept')) {
            throw new Error('accept must not run during revoke');
        }
        const body = JSON.parse(String(init?.body));
        if (body.sql.includes('from intake_outbox') && body.sql.startsWith('select')) {
            return Response.json({ success: true, result: [{ success: true, results: [] }] });
        }
        if (body.sql.includes("status = 'begun'") && body.sql.includes('from swarm_job_assignments')) {
            return Response.json({ success: true, result: [{ success: true, results: [] }] });
        }
        if (body.sql.includes("status = 'blocked_review'") && body.sql.includes('from swarm_job_assignments')) {
            return Response.json({
                success: true,
                result: [{
                        success: true,
                        results: [{
                                job_id: 'JOB-revoke-1',
                                event_id: 'sam:NOTICE-REVOKE',
                                task_id: 'TASK-001',
                                team_id: 'swarm-kernel',
                                zone: 'KERNEL',
                                title: 'Research requirements',
                                kind: 'research',
                                assignment_json: JSON.stringify({
                                    jobId: 'JOB-revoke-1',
                                    teamId: 'swarm-kernel',
                                    title: 'Research requirements',
                                    opportunityEventId: 'sam:NOTICE-REVOKE',
                                    externalActionsBlocked: true
                                })
                            }]
                    }]
            });
        }
        if (body.sql.startsWith('update swarm_job_assignments') && body.sql.includes('revoked_at')) {
            revoked.push(String(body.params?.[1]));
        }
        return Response.json({ success: true, result: [{ success: true, results: [] }] });
    };
    const summary = await pullEdgeOutbox({
        accountId: 'a'.repeat(32),
        databaseId: '00000000-0000-4000-8000-000000000001',
        apiToken: cloudToken,
        fetchImpl,
        sink: { async ingest() { throw new Error('no intake rows expected'); } },
        omniSwarm: { gatewayUrl: 'http://gateway.test', token: 'bridge-token', fetchImpl }
    });
    assert.equal(summary.bridged, 0);
    assert.deepEqual(revoked, ['JOB-revoke-1']);
    assert.ok(blockBodies[0]?.includes('JOB-revoke-1'));
    assert.equal(summary.results.some((row) => row.eventType === 'swarm.job.blocked' && row.bridgeStatus === 'blocked'), true);
});
test('ingest requires the bearer token, maps SAM.gov as official, and dedupes by notice id', async () => {
    const { sql, raw } = database();
    const bindings = env(sql);
    const denied = await handleIntakeRequest(new Request('https://intake.example/api/opportunities/ingest', {
        method: 'POST',
        body: JSON.stringify([notice])
    }), bindings);
    assert.equal(denied.status, 401);
    const first = await handleIntakeRequest(authorized(JSON.stringify([foundryRecord])), bindings);
    assert.equal(first.status, 200);
    const created = await first.json();
    const createdResult = created.results[0];
    assert.ok(createdResult);
    assert.equal(createdResult.disposition, 'created');
    assert.equal(createdResult.eventId, 'sam:NOTICE-EDGE-541512');
    const stored = raw.prepare('select canonical_hash, opportunity_json, revision from opportunity_records').get();
    const opportunity = JSON.parse(stored.opportunity_json);
    assert.equal(stored.canonical_hash, hashOpportunity(opportunity));
    assert.equal(stored.canonical_hash, createdResult.canonicalHash);
    assert.equal(opportunity.provenance[0]?.authority, 'official');
    assert.equal(opportunity.provenance[0]?.system, 'SAM.gov');
    assert.equal(opportunity.provenance[0]?.url, 'https://sam.gov/opp/NOTICE-EDGE-541512/view');
    assert.equal(countOf(raw, 'intake_outbox'), 1);
    const second = await handleIntakeRequest(authorized(JSON.stringify([foundryRecord])), bindings);
    const unchanged = await second.json();
    const unchangedResult = unchanged.results[0];
    assert.ok(unchangedResult);
    assert.equal(unchangedResult.disposition, 'unchanged');
    assert.equal(unchangedResult.revision, 1);
    assert.equal(unchangedResult.canonicalHash, createdResult.canonicalHash);
    assert.equal(countOf(raw, 'intake_outbox'), 1);
    assert.equal(countOf(raw, 'opportunity_revisions'), 1);
    const amendedBody = JSON.stringify([{ ...foundryRecord, deadline: '2099-07-01T17:00:00Z' }]);
    const third = await handleIntakeRequest(authorized(amendedBody), bindings);
    const amended = await third.json();
    const amendedResult = amended.results[0];
    assert.ok(amendedResult);
    assert.equal(amendedResult.disposition, 'amended');
    assert.equal(amendedResult.revision, 2);
    assert.equal(countOf(raw, 'intake_outbox'), 2);
    assert.equal(JSON.stringify(created).includes(token), false);
    const uploaded = await handleIntakeRequest(authorized(JSON.stringify({ opportunitiesData: [notice] })), env(database().sql));
    const uploadedBody = await uploaded.json();
    assert.equal(uploadedBody.results.length, 0);
    assert.equal(uploadedBody.skipped[0]?.reason, 'disposition_missing');
});
test('keyless public extract ingests official SAM.gov notices and skips the API', async () => {
    const { sql, raw } = database();
    const csv = readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../fixtures/sam/contract-opportunities-sample.csv'), 'utf8');
    const summary = await handleScheduledIntake(env(sql, { SAM_GOV_API_KEY: '', FOUNDRY_INGEST_LOOKBACK_DAYS: '2', FOUNDRY_INGEST_NAICS: '541512,541715' }), {
        now: new Date('2026-11-17T12:00:00.000Z'),
        csvText: csv
    });
    assert.equal(summary.errors.length, 0);
    assert.equal(summary.results.length, 1);
    assert.equal(summary.results[0]?.externalId, 'aaa111');
    assert.equal(summary.results[0]?.disposition, 'created');
    const stored = raw.prepare('select opportunity_json from opportunity_records').get();
    const opportunity = JSON.parse(stored.opportunity_json);
    assert.equal(opportunity.provenance[0]?.system, 'SAM.gov');
    assert.equal(opportunity.provenance[0]?.authority, 'official');
    assert.equal(opportunity.provenance[0]?.url, 'https://sam.gov/workspace/contract/opp/aaa111/view');
    assert.equal(opportunity.title, 'Software, prototype');
    const repeat = await handleScheduledIntake(env(sql, { SAM_GOV_API_KEY: '', FOUNDRY_INGEST_LOOKBACK_DAYS: '2' }), { now: new Date('2026-11-17T18:00:00.000Z'), csvText: csv });
    assert.equal(repeat.results[0]?.disposition, 'unchanged');
});
test('scheduled pull calls only api.sam.gov and does not log the key', async () => {
    const { sql, raw } = database();
    const urls = [];
    const summary = await handleScheduledIntake(env(sql, { SAM_GOV_API_KEY: apiKey, FOUNDRY_INGEST_NAICS: '541512' }), {
        now: new Date('2026-07-22T15:00:00.000Z'),
        fetchImpl: async (input) => {
            const url = String(input);
            urls.push(url);
            if (url.includes('unit-test-sam-key-should-not-echo'))
                throw new Error(url);
            return Response.json({ totalRecords: 1, opportunitiesData: [notice] });
        }
    });
    const cronResult = summary.results[0];
    assert.ok(cronResult);
    assert.equal(cronResult.disposition, 'created');
    assert.ok(urls.some((url) => new URL(url).hostname === 'api.sam.gov'));
    assert.ok(urls.every((url) => ['api.sam.gov', 'sam.gov'].includes(new URL(url).hostname)));
    assert.equal(JSON.stringify(summary).includes(apiKey), false);
    assert.equal(countOf(raw, 'opportunity_records'), 1);
    const repeat = await handleScheduledIntake(env(sql, { SAM_GOV_API_KEY: apiKey, FOUNDRY_INGEST_NAICS: '541512' }), {
        now: new Date('2026-08-01T00:00:00.000Z'),
        fetchImpl: async () => Response.json({ totalRecords: 1, opportunitiesData: [notice] })
    });
    const repeatResult = repeat.results[0];
    assert.ok(repeatResult);
    assert.equal(repeatResult.disposition, 'unchanged');
});
test('the spine pulls the edge outbox from the Cloudflare API and does not open a listener', async () => {
    const calls = [];
    const cloudToken = 'cloudflare-api-token-test';
    const opportunity = {
        schemaVersion: '1.0.0',
        eventId: 'sam:NOTICE-EDGE-541512',
        externalId: 'NOTICE-EDGE-541512',
        title: 'Edge software solicitation',
        issuer: 'GENERAL SERVICES ADMINISTRATION.FAS',
        jurisdiction: 'United States',
        opportunityType: 'RFP',
        deadline: '2099-06-01T17:00:00Z',
        eligibility: [],
        requiredRegistrations: ['SAM.gov'],
        summary: 'The contractor shall deliver software.',
        provenance: [{ system: 'SAM.gov', authority: 'official', url: 'https://sam.gov/opp/NOTICE-EDGE-541512/view', retrievedAt: '2026-07-22T15:00:00.000Z' }]
    };
    const fetchImpl = async (input, init) => {
        const url = new URL(String(input));
        calls.push(url.hostname);
        assert.equal(url.hostname, 'api.cloudflare.com');
        const body = JSON.parse(String(init?.body));
        if (body.sql.startsWith('select')) {
            return Response.json({ success: true, result: [{ success: true, results: [{ id: 7, event_type: 'opportunity.created', aggregate_id: opportunity.eventId, payload_json: JSON.stringify({ sourceRunId: 'sam-api', receivedAt: '2026-07-22T15:00:00.000Z', opportunity }) }] }] });
        }
        return Response.json({ success: true, result: [{ success: true, results: [] }] });
    };
    const summary = await pullEdgeOutbox({
        accountId: 'a'.repeat(32),
        databaseId: '00000000-0000-4000-8000-000000000001',
        apiToken: cloudToken,
        fetchImpl,
        sink: {
            async ingest(envelope) {
                assert.equal(envelope.opportunity.externalId, 'NOTICE-EDGE-541512');
                return { sourceRunId: envelope.sourceRunId, eventId: envelope.opportunity.eventId, canonicalHash: 'abc', result: { disposition: 'created', stored: { opportunity: envelope.opportunity, canonicalHash: 'abc', revision: 1, status: 'active' }, changedFields: [] } };
            }
        }
    });
    assert.equal(summary.published, 1);
    assert.deepEqual(calls, ['api.cloudflare.com', 'api.cloudflare.com']);
    assert.equal(JSON.stringify(summary).includes(cloudToken), false);
    await assert.rejects(() => pullEdgeOutbox({ accountId: 'not-an-account', databaseId: '00000000-0000-4000-8000-000000000001', apiToken: cloudToken, sink: { async ingest() { throw new Error('should not ingest'); } } }), /CLOUDFLARE_ACCOUNT_ID/);
});
function authorized(body) {
    return new Request('https://intake.example/api/opportunities/ingest', {
        method: 'POST',
        headers: { authorization: `Bearer ${token}` },
        body
    });
}
function countOf(raw, table) {
    const row = raw.prepare(`select count(*) as count from ${table}`).get();
    return Number(row?.count ?? 0);
}
function publicOpportunity(externalId, retrievedAt) {
    return {
        schemaVersion: '1.0.0',
        eventId: `sam:${externalId}`,
        externalId,
        title: `${externalId} solicitation`,
        issuer: 'Public Authority',
        jurisdiction: 'United States',
        opportunityType: 'RFP',
        eligibility: [],
        requiredRegistrations: ['SAM.gov'],
        summary: 'The system shall provide cybersecurity agent API automation with NIST compliance and an authority-approved test plan.',
        provenance: [{
                system: 'SAM.gov',
                authority: 'official',
                url: `https://sam.gov/opp/${externalId}/view`,
                retrievedAt
            }]
    };
}
function insertOpportunity(raw, opportunity, lastSeenAt) {
    raw.prepare(`insert into opportunity_records (
       event_id, external_id, source_system, canonical_hash, revision, status, opportunity_json, first_seen_at, last_seen_at
     ) values (?, ?, ?, ?, 1, 'active', ?, ?, ?)`).run(opportunity.eventId, opportunity.externalId, 'SAM.gov', `hash-${opportunity.externalId}`, JSON.stringify(opportunity), lastSeenAt, lastSeenAt);
}
