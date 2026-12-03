/** Maps Infinite Brain execution zones to named swarm teams for job kickoff. */
export interface SwarmTeam {
    teamId: string;
    zone: string;
    role: string;
    specialists: string[];
}
export declare function resolveSwarmTeam(zone: string): SwarmTeam;
export declare function listSwarmTeams(): SwarmTeam[];
