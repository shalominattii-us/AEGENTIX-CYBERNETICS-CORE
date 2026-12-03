/** Maps Infinite Brain execution zones to named swarm teams for job kickoff. */
const ZONE_TEAMS = {
    KERNEL: {
        teamId: 'swarm-kernel',
        role: 'systems-core',
        specialists: ['kernel-architect', 'runtime-ops']
    },
    TREASURY: {
        teamId: 'swarm-treasury',
        role: 'requirements-analysis',
        specialists: ['treasury-analyst', 'fit-scorer']
    },
    AI: {
        teamId: 'swarm-ai',
        role: 'design-and-modeling',
        specialists: ['architecture-agent', 'traceability-agent']
    },
    SECURITY: {
        teamId: 'swarm-security',
        role: 'verification-and-assurance',
        specialists: ['security-reviewer', 'compliance-agent']
    },
    XR: {
        teamId: 'swarm-xr',
        role: 'immersive-simulation',
        specialists: ['xr-sim-agent']
    },
    DATA: {
        teamId: 'swarm-data',
        role: 'data-and-evidence',
        specialists: ['data-steward', 'evidence-packer']
    },
    CLOUD: {
        teamId: 'swarm-cloud',
        role: 'edge-and-platform',
        specialists: ['cloudflare-edge', 'platform-ops']
    },
    GOVERNMENT_OPS: {
        teamId: 'swarm-gov-ops',
        role: 'documentation-and-review',
        specialists: ['gov-ops-writer', 'human-review-liaison']
    },
    PLATFORM: {
        teamId: 'swarm-platform',
        role: 'software-integration',
        specialists: ['integration-agent', 'api-builder']
    },
    MONITORING: {
        teamId: 'swarm-monitoring',
        role: 'telemetry-and-watchdog',
        specialists: ['watchdog-agent', 'status-reporter']
    }
};
export function resolveSwarmTeam(zone) {
    const known = ZONE_TEAMS[zone];
    if (known)
        return { zone, ...known };
    return {
        teamId: `swarm-${zone.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
        zone,
        role: 'generalist',
        specialists: ['general-agent']
    };
}
export function listSwarmTeams() {
    return Object.entries(ZONE_TEAMS).map(([zone, team]) => ({ zone, ...team }));
}
