"""OmniSwarm: local orchestration/status engine with policy + memory integration."""
from __future__ import annotations

import json
import time
import uuid
from pathlib import Path
from typing import Any, Dict, List, Optional


# Mirrors government-ops-spine/src/edge/swarm-teams.ts — keep in sync when adding zones.
SWARM_TEAM_CATALOG: Dict[str, Dict[str, Any]] = {
    "swarm-kernel": {"zone": "KERNEL", "role": "systems-core", "specialists": ["kernel-architect", "runtime-ops"]},
    "swarm-treasury": {"zone": "TREASURY", "role": "requirements-analysis", "specialists": ["treasury-analyst", "fit-scorer"]},
    "swarm-ai": {"zone": "AI", "role": "design-and-modeling", "specialists": ["architecture-agent", "traceability-agent"]},
    "swarm-security": {"zone": "SECURITY", "role": "verification-and-assurance", "specialists": ["security-reviewer", "compliance-agent"]},
    "swarm-xr": {"zone": "XR", "role": "immersive-simulation", "specialists": ["xr-sim-agent"]},
    "swarm-data": {"zone": "DATA", "role": "data-and-evidence", "specialists": ["data-steward", "evidence-packer"]},
    "swarm-cloud": {"zone": "CLOUD", "role": "edge-and-platform", "specialists": ["cloudflare-edge", "platform-ops"]},
    "swarm-gov-ops": {"zone": "GOVERNMENT_OPS", "role": "documentation-and-review", "specialists": ["gov-ops-writer", "human-review-liaison"]},
    "swarm-platform": {"zone": "PLATFORM", "role": "software-integration", "specialists": ["integration-agent", "api-builder"]},
    "swarm-monitoring": {"zone": "MONITORING", "role": "telemetry-and-watchdog", "specialists": ["watchdog-agent", "status-reporter"]},
}


class _TeamAgent:
    """Minimal roster entry so HUD / status can show zone teams."""

    def __init__(self, team_id: str, meta: Dict[str, Any]):
        self.agent_id = team_id
        self.capabilities = list(meta.get("specialists") or [meta.get("role", "generalist")])
        self.zone = meta.get("zone", "UNKNOWN")
        self.role = meta.get("role", "generalist")
        self.identity_manager = type("Id", (), {"envelope_type": "software_enclave"})()


class OmniSwarm:
    def __init__(self, memory=None, router=None, policy_engine=None, ring_buffer=None, event_path: str = "data/omni_swarm_events.jsonl"):
        self.memory = memory
        self.router = router
        self.policy_engine = policy_engine
        self.ring_buffer = ring_buffer
        self.started_at = time.time()
        self.event_path = Path(event_path)
        self.event_path.parent.mkdir(parents=True, exist_ok=True)
        self._events: List[Dict[str, Any]] = []
        self._paused = False
        self._throttle_ms = 0
        self._active_jobs: Dict[str, Dict[str, Any]] = {}
        self.agents: Dict[str, _TeamAgent] = {
            team_id: _TeamAgent(team_id, meta) for team_id, meta in SWARM_TEAM_CATALOG.items()
        }

    def _record(self, event: Dict[str, Any]) -> None:
        self._events.append(event)
        self._events = self._events[-500:]
        try:
            with self.event_path.open("a", encoding="utf-8") as fh:
                fh.write(json.dumps(event, ensure_ascii=False, default=str) + "\n")
        except Exception:
            pass
        if self.memory and hasattr(self.memory, "store"):
            try:
                self.memory.store(f"OMNI_SWARM: {event.get('type')} {event.get('objective','')}", metadata=event, agent_id="OMNI-SWARM")
            except Exception:
                pass

    def execute_objective(self, objective: str, caller_agent_id: Optional[str] = None) -> Dict[str, Any]:
        if self._paused:
            ev = {"id": str(uuid.uuid4()), "ts": time.time(), "type": "objective_rejected", "objective": str(objective), "reason": "paused"}
            self._record(ev)
            return {"status": "paused", "objective": str(objective), "event": ev}
        decision = {"allowed": True, "reasons": []}
        if self.policy_engine and hasattr(self.policy_engine, "evaluate"):
            try:
                decision = self.policy_engine.evaluate(str(objective), {"source": "omni_swarm"})
            except Exception:
                pass
        ev = {
            "id": str(uuid.uuid4()),
            "ts": time.time(),
            "type": "objective",
            "objective": str(objective),
            "status": "accepted" if decision.get("allowed", True) else "blocked",
            "policy": decision,
            "throttle_ms": self._throttle_ms,
            "caller_agent_id": caller_agent_id,
        }
        self._record(ev)
        result = {"status": ev["status"], "objective": str(objective), "event": ev, "policy": decision}
        if caller_agent_id:
            result["caller_agent_id"] = caller_agent_id
        return result

    def accept_job(self, job: Dict[str, Any]) -> Dict[str, Any]:
        """Pick up a begun assess/swarm job (from edge outbox swarm.job.begun)."""
        if self._paused:
            return {"status": "paused", "reason": "swarm_paused", "jobId": job.get("jobId")}

        job_id = str(job.get("jobId") or "").strip()
        team_id = str(job.get("teamId") or "").strip()
        title = str(job.get("title") or "").strip()
        if not job_id or not team_id or not title:
            return {"status": "error", "reason": "jobId, teamId, and title are required", "job": job}

        if job.get("externalActionsBlocked") is False:
            return {
                "status": "blocked",
                "reason": "external_actions_must_remain_blocked",
                "jobId": job_id,
            }

        team = self.agents.get(team_id)
        if team is None:
            # Unknown team still picks up under a generalist slot so jobs are not dropped.
            team = _TeamAgent(team_id, {"zone": job.get("zone", "UNKNOWN"), "role": "generalist", "specialists": ["general-agent"]})
            self.agents[team_id] = team

        objective = (
            f"[gov-ops:{job_id}] team={team_id} zone={job.get('zone') or team.zone} "
            f"task={job.get('taskId') or 'TASK'} :: {title}"
        )
        dispatch = self.execute_objective(objective, caller_agent_id=team_id)
        pickup = {
            "id": str(uuid.uuid4()),
            "ts": time.time(),
            "type": "job_pickup",
            "jobId": job_id,
            "teamId": team_id,
            "zone": job.get("zone") or team.zone,
            "taskId": job.get("taskId"),
            "title": title,
            "opportunityEventId": job.get("opportunityEventId") or job.get("aggregateId"),
            "status": "picked_up" if dispatch.get("status") == "accepted" else dispatch.get("status"),
            "externalActionsBlocked": True,
            "dispatch": dispatch,
        }
        self._record(pickup)
        self._active_jobs[job_id] = pickup
        return {
            "status": pickup["status"],
            "jobId": job_id,
            "teamId": team_id,
            "zone": pickup["zone"],
            "specialists": list(team.capabilities),
            "externalActionsBlocked": True,
            "event": pickup,
            "dispatch": dispatch,
        }

    def block_job(self, job: Dict[str, Any]) -> Dict[str, Any]:
        """Drop an active job when edge reassessment flips it to blocked_review."""
        job_id = str(job.get("jobId") or "").strip()
        if not job_id:
            return {"status": "error", "reason": "jobId is required"}
        previous = self._active_jobs.pop(job_id, None)
        ev = {
            "id": str(uuid.uuid4()),
            "ts": time.time(),
            "type": "job_blocked",
            "jobId": job_id,
            "teamId": job.get("teamId"),
            "title": job.get("title"),
            "opportunityEventId": job.get("opportunityEventId"),
            "reason": job.get("reason") or "blocked_review",
            "hadActivePickup": bool(previous),
            "externalActionsBlocked": True,
        }
        self._record(ev)
        return {"status": "blocked", "jobId": job_id, "event": ev, "externalActionsBlocked": True}

    def get_status(self) -> Dict[str, Any]:
        last = self._events[-1] if self._events else None
        return {
            "status": "paused" if self._paused else "operational",
            "uptime_seconds": round(time.time() - self.started_at, 2),
            "events": len(self._events),
            "paused": self._paused,
            "throttle_ms": self._throttle_ms,
            "last_event": last,
            "active_jobs": len(self._active_jobs),
            "teams": {
                team_id: {"zone": ag.zone, "role": ag.role, "specialists": list(ag.capabilities)}
                for team_id, ag in self.agents.items()
            },
            "subsystems": {
                "memory": bool(self.memory),
                "router": bool(self.router),
                "policy_engine": bool(self.policy_engine),
                "ring_buffer": bool(self.ring_buffer),
            },
        }

    def pause(self): self._paused = True
    def resume(self): self._paused = False
    def set_throttle(self, ms: int): self._throttle_ms = max(0, int(ms or 0))
