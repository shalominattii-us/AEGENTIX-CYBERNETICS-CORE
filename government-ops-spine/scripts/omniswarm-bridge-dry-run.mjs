#!/usr/bin/env node
/**
 * Fixture dry-run: assess → begin swarm jobs → bridge into OmniSwarm accept contract.
 * Default is dry-run (no gateway call). Set OMNISWARM_BRIDGE_DRY_RUN=false and
 * OMNISWARM_GATEWAY_URL to post to a live local gateway.
 */
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

async function main() {
  const { assessAndAssignSwarm } = await import(path.join(root, 'dist/edge/assess-swarm.js'));
  const { dispatchBegunJob } = await import(path.join(root, 'dist/omniswarm-bridge.js'));

  const fixture = {
    schemaVersion: '1.0.0',
    eventId: 'sam:NOTICE-OMNI-BRIDGE-001',
    externalId: 'NOTICE-OMNI-BRIDGE-001',
    title: 'Resilient cybersecurity automation',
    issuer: 'Public Authority',
    jurisdiction: 'United States',
    opportunityType: 'RFP',
    deadline: '2099-12-31T17:00:00Z',
    eligibility: ['Small businesses'],
    requiredRegistrations: ['SAM.gov'],
    summary: 'Provide cybersecurity agent API automation to improve mission outcomes.',
    rawText: [
      'The system shall provide cybersecurity agent API automation.',
      'Vendors must demonstrate NIST compliance.',
      'The prototype must be validated against an authority-approved test plan.'
    ].join(' '),
    provenance: [{
      system: 'SAM.gov',
      authority: 'official',
      url: 'https://sam.gov/opp/NOTICE-OMNI-BRIDGE-001/view',
      retrievedAt: '2026-12-03T05:00:00Z'
    }]
  };

  const dryRun = (process.env.OMNISWARM_BRIDGE_DRY_RUN ?? 'true').toLowerCase() !== 'false';
  const gatewayUrl = process.env.OMNISWARM_GATEWAY_URL ?? 'http://127.0.0.1:8000';
  const token = process.env.OMNISWARM_BRIDGE_TOKEN ?? process.env.AEGENTIX_API_TOKEN;

  const kickoff = assessAndAssignSwarm(fixture, { assessedAt: new Date().toISOString() });
  const begun = kickoff.assignments.filter((job) => job.status === 'begun');
  const bridgeResults = [];
  for (const job of begun) {
    bridgeResults.push(await dispatchBegunJob({
      jobId: job.jobId,
      teamId: job.teamId,
      taskId: job.taskId,
      zone: job.zone,
      title: job.title,
      kind: job.kind,
      specialists: job.specialists,
      opportunityEventId: kickoff.eventId,
      externalActionsBlocked: true
    }, { gatewayUrl, token, dryRun }));
  }

  const summary = {
    mode: dryRun ? 'dry-run' : 'live-gateway',
    liveCloudflare: false,
    liveD1: false,
    assessmentId: kickoff.assessmentId,
    begunJobs: begun.length,
    bridged: bridgeResults.filter((r) => r.status === 'picked_up' || r.status === 'dry-run').length,
    failures: bridgeResults.filter((r) => r.status === 'error' || r.status === 'blocked').length,
    gatewayUrl,
    acceptPath: '/api/v1/swarm/jobs/accept',
    jobs: bridgeResults.map((r) => ({
      jobId: r.jobId,
      teamId: r.teamId,
      status: r.status,
      error: r.error
    }))
  };

  console.log(JSON.stringify(summary, null, 2));
  if (begun.length < 1 || summary.failures > 0) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
