import test from 'node:test';
import assert from 'node:assert/strict';
import { assessAndAssignSwarm } from './edge/assess-swarm.js';
import { bridgeOutboxPayload, dispatchBegunJob, revokeBlockedJob } from './omniswarm-bridge.js';
const fixture = {
    schemaVersion: '1.0.0',
    eventId: 'sam:NOTICE-BRIDGE-001',
    externalId: 'NOTICE-BRIDGE-001',
    title: 'Cybersecurity agent automation',
    issuer: 'Public Authority',
    jurisdiction: 'United States',
    opportunityType: 'RFP',
    deadline: '2099-09-30T17:00:00Z',
    eligibility: [],
    requiredRegistrations: ['SAM.gov'],
    summary: 'Provide cybersecurity agent API automation.',
    rawText: 'The system shall provide cybersecurity agent API automation. Vendors must demonstrate NIST compliance.',
    provenance: [{
            system: 'SAM.gov',
            authority: 'official',
            url: 'https://sam.gov/opp/NOTICE-BRIDGE-001/view',
            retrievedAt: '2026-12-03T05:00:00Z'
        }]
};
test('dispatchBegunJob dry-run posts nothing and keeps external actions blocked', async () => {
    let called = false;
    const kickoff = assessAndAssignSwarm(fixture);
    const job = kickoff.assignments[0];
    assert.ok(job);
    const result = await dispatchBegunJob({
        jobId: job.jobId,
        teamId: job.teamId,
        title: job.title,
        taskId: job.taskId,
        zone: job.zone,
        externalActionsBlocked: true
    }, {
        gatewayUrl: 'http://127.0.0.1:8000/',
        dryRun: true,
        fetchImpl: async () => {
            called = true;
            return new Response('should not run');
        }
    });
    assert.equal(called, false);
    assert.equal(result.status, 'dry-run');
    assert.equal(result.gatewayPath, 'http://127.0.0.1:8000/api/v1/swarm/jobs/accept');
});
test('bridgeOutboxPayload dispatches swarm.job.begun to the gateway accept route', async () => {
    const bodies = [];
    const result = await bridgeOutboxPayload('swarm.job.begun', JSON.stringify({
        jobId: 'JOB-1',
        teamId: 'swarm-ai',
        taskId: 'TASK-002',
        zone: 'AI',
        title: 'Produce architecture',
        externalActionsBlocked: true
    }), {
        gatewayUrl: 'http://gateway.test',
        token: 'bridge-token',
        fetchImpl: async (_input, init) => {
            bodies.push(String(init?.body));
            assert.equal((init?.headers).authorization, 'Bearer bridge-token');
            return Response.json({ status: 'picked_up', jobId: 'JOB-1', teamId: 'swarm-ai' });
        }
    });
    assert.equal(result.status, 'picked_up');
    assert.ok(bodies[0]?.includes('JOB-1'));
});
test('opportunity.assessed is ignored by the OmniSwarm bridge', async () => {
    const result = await bridgeOutboxPayload('opportunity.assessed', '{}', {
        gatewayUrl: 'http://gateway.test',
        dryRun: true
    });
    assert.equal(result.status, 'ignored');
});
test('dispatchBegunJob treats paused gateway responses as retryable, not picked_up', async () => {
    const result = await dispatchBegunJob({
        jobId: 'JOB-paused',
        teamId: 'swarm-ai',
        title: 'Produce architecture',
        opportunityEventId: 'sam:NOTICE-1',
        externalActionsBlocked: true
    }, {
        gatewayUrl: 'http://gateway.test',
        fetchImpl: async () => Response.json({ status: 'paused', reason: 'swarm_paused' }, { status: 503 })
    });
    assert.equal(result.status, 'paused');
});
test('dispatchBegunJob unwraps FastAPI detail.status for paused responses', async () => {
    const result = await dispatchBegunJob({
        jobId: 'JOB-paused-detail',
        teamId: 'swarm-ai',
        title: 'Produce architecture',
        opportunityEventId: 'sam:NOTICE-1',
        externalActionsBlocked: true
    }, {
        gatewayUrl: 'http://gateway.test',
        fetchImpl: async () => Response.json({ detail: { status: 'paused', reason: 'swarm_paused' } }, { status: 503 })
    });
    assert.equal(result.status, 'paused');
});
test('revokeBlockedJob posts to the gateway block route', async () => {
    const paths = [];
    const result = await revokeBlockedJob({
        jobId: 'JOB-block-1',
        teamId: 'swarm-ai',
        title: 'Produce architecture',
        opportunityEventId: 'sam:NOTICE-1',
        externalActionsBlocked: true
    }, {
        gatewayUrl: 'http://gateway.test',
        fetchImpl: async (input) => {
            paths.push(String(input));
            return Response.json({ status: 'blocked', jobId: 'JOB-block-1' });
        }
    });
    assert.equal(result.status, 'blocked');
    assert.equal(paths[0], 'http://gateway.test/api/v1/swarm/jobs/block');
});
