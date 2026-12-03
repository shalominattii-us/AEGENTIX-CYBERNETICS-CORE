#!/usr/bin/env node
/**
 * Local/fixture dry-run for opportunity assessment + swarm team kickoff.
 * Does not call live Cloudflare, SAM.gov, or Postgres. Safe without secrets.
 */
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

async function main() {
  const { assessAndAssignSwarm } = await import(path.join(root, 'dist/edge/assess-swarm.js'));
  const { listSwarmTeams } = await import(path.join(root, 'dist/edge/swarm-teams.js'));

  const fixture = {
    schemaVersion: '1.0.0',
    eventId: 'sam:NOTICE-DRYRUN-001',
    externalId: 'NOTICE-DRYRUN-001',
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
      'The prototype must be validated against an authority-approved test plan.',
      'Deliverables include architecture documentation and a working prototype.'
    ].join(' '),
    provenance: [{
      system: 'SAM.gov',
      authority: 'official',
      url: 'https://sam.gov/opp/NOTICE-DRYRUN-001/view',
      retrievedAt: '2026-12-03T04:00:00Z'
    }]
  };

  const kickoff = assessAndAssignSwarm(fixture, { assessedAt: new Date().toISOString() });
  const summary = {
    mode: 'dry-run',
    liveCloudflare: false,
    liveD1: false,
    externalActionsBlocked: kickoff.externalActionsBlocked,
    assessmentId: kickoff.assessmentId,
    eventId: kickoff.eventId,
    confidence: kickoff.analysis.confidence,
    reviewRequired: kickoff.reviewRequired,
    requirementCount: kickoff.analysis.requirements.length,
    planId: kickoff.plan.planId,
    taskCount: kickoff.plan.tasks.length,
    begunCount: kickoff.begunCount,
    blockedCount: kickoff.blockedCount,
    teams: kickoff.teams.map((team) => ({ teamId: team.teamId, zone: team.zone, role: team.role })),
    jobs: kickoff.assignments.map((job) => ({
      jobId: job.jobId,
      teamId: job.teamId,
      zone: job.zone,
      title: job.title,
      status: job.status
    })),
    catalogTeamCount: listSwarmTeams().length
  };

  console.log(JSON.stringify(summary, null, 2));
  if (kickoff.begunCount < 1) {
    console.error('Dry-run did not begin any swarm jobs.');
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
