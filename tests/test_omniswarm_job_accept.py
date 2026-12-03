from core.orchestrator.omni import OmniSwarm


def test_accept_job_picks_up_begun_swarm_assignment():
    swarm = OmniSwarm(event_path="data/test_omni_swarm_events.jsonl")
    result = swarm.accept_job(
        {
            "jobId": "JOB-sam-notice-1-task-001",
            "teamId": "swarm-kernel",
            "taskId": "TASK-001",
            "zone": "KERNEL",
            "title": "Research authoritative requirements and attachments",
            "externalActionsBlocked": True,
            "opportunityEventId": "sam:NOTICE-1",
        }
    )
    assert result["status"] == "picked_up"
    assert result["teamId"] == "swarm-kernel"
    assert result["externalActionsBlocked"] is True
    assert "JOB-sam-notice-1-task-001" in result["dispatch"]["objective"]
    status = swarm.get_status()
    assert status["active_jobs"] == 1
    assert "swarm-kernel" in status["teams"]


def test_accept_job_rejects_unblocked_external_actions():
    swarm = OmniSwarm(event_path="data/test_omni_swarm_events.jsonl")
    result = swarm.accept_job(
        {
            "jobId": "JOB-bad",
            "teamId": "swarm-ai",
            "title": "Should not run",
            "externalActionsBlocked": False,
        }
    )
    assert result["status"] == "blocked"


def test_accept_job_paused_does_not_record_pickup():
    swarm = OmniSwarm(event_path="data/test_omni_swarm_events.jsonl")
    swarm.pause()
    result = swarm.accept_job(
        {
            "jobId": "JOB-paused",
            "teamId": "swarm-kernel",
            "title": "Research requirements",
            "externalActionsBlocked": True,
            "opportunityEventId": "sam:NOTICE-1",
        }
    )
    assert result["status"] == "paused"
    assert swarm.get_status()["active_jobs"] == 0


def test_block_job_drops_active_pickup():
    swarm = OmniSwarm(event_path="data/test_omni_swarm_events.jsonl")
    swarm.accept_job(
        {
            "jobId": "JOB-to-block",
            "teamId": "swarm-ai",
            "title": "Produce architecture",
            "externalActionsBlocked": True,
            "opportunityEventId": "sam:NOTICE-1",
        }
    )
    assert swarm.get_status()["active_jobs"] == 1
    blocked = swarm.block_job({"jobId": "JOB-to-block", "teamId": "swarm-ai", "reason": "blocked_review"})
    assert blocked["status"] == "blocked"
    assert swarm.get_status()["active_jobs"] == 0
