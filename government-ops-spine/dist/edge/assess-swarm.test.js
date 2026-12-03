import test from 'node:test';
import assert from 'node:assert/strict';
import { assertExternalActionAuthorized } from '../pipeline.js';
import { assessAndAssignSwarm } from './assess-swarm.js';
import { listSwarmTeams, resolveSwarmTeam } from './swarm-teams.js';
const fixture = {
    schemaVersion: '1.0.0',
    eventId: 'sam:NOTICE-SWARM-001',
    externalId: 'NOTICE-SWARM-001',
    title: 'Cybersecurity agent automation',
    issuer: 'Public Authority',
    jurisdiction: 'United States',
    opportunityType: 'RFP',
    deadline: '2099-09-30T17:00:00Z',
    eligibility: ['Small businesses'],
    requiredRegistrations: ['SAM.gov'],
    summary: 'Provide cybersecurity agent API automation to improve mission outcomes.',
    rawText: [
        'The system shall provide cybersecurity agent API automation.',
        'Vendors must demonstrate NIST compliance.',
        'The prototype must be validated against an authority-approved test plan.',
        'Deliverables include architecture documentation and a working prototype.'
    ].join(' '),
    provenance: [{
            system: 'SAM.gov',
            authority: 'official',
            url: 'https://sam.gov/opp/NOTICE-SWARM-001/view',
            retrievedAt: '2026-12-02T12:00:00Z'
        }]
};
test('swarm teams resolve for known execution zones', () => {
    assert.equal(resolveSwarmTeam('AI').teamId, 'swarm-ai');
    assert.equal(resolveSwarmTeam('GOVERNMENT_OPS').role, 'documentation-and-review');
    assert.ok(listSwarmTeams().length >= 8);
});
test('assessAndAssignSwarm begins internal jobs and never authorizes external action', () => {
    const kickoff = assessAndAssignSwarm(fixture, { assessedAt: '2026-12-03T04:00:00Z' });
    assert.equal(kickoff.externalActionsBlocked, true);
    assert.equal(kickoff.reviewRequired, false);
    assert.ok(kickoff.analysis.requirements.length >= 2);
    assert.ok(kickoff.plan.tasks.length >= 5);
    assert.equal(kickoff.assignments.length, kickoff.plan.tasks.length);
    assert.equal(kickoff.begunCount, kickoff.assignments.length);
    assert.equal(kickoff.blockedCount, 0);
    assert.ok(kickoff.teams.every((team) => team.teamId.startsWith('swarm-')));
    assert.throws(() => assertExternalActionAuthorized('submit_offer'));
});
test('review-required opportunities keep swarm jobs blocked', () => {
    const reviewFixture = {
        ...fixture,
        eventId: 'agg:NOTICE-REVIEW',
        externalId: 'NOTICE-REVIEW',
        rawText: 'Short notice without mandatory language.',
        provenance: [{
                system: 'partner-feed',
                authority: 'aggregator',
                url: 'https://example.com/opp/NOTICE-REVIEW',
                retrievedAt: '2026-12-02T12:00:00Z'
            }]
    };
    const kickoff = assessAndAssignSwarm(reviewFixture);
    assert.equal(kickoff.reviewRequired, true);
    assert.equal(kickoff.begunCount, 0);
    assert.equal(kickoff.blockedCount, kickoff.assignments.length);
    assert.ok(kickoff.assignments.every((job) => job.status === 'blocked_review'));
});
