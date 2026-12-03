"""Native American law scholar agent for SOV.AE starship law core."""

from __future__ import annotations

from typing import Any


DESKS = (
    "tribal_sovereignty",
    "trust_responsibility",
    "tribal_consultation",
    "self_determination",
    "tribal_data_governance",
    "cultural_property",
)

HARD_GATES = (
    "never_equate_platform_sovereign_label_with_tribal_status",
    "never_claim_tribal_affiliation_enrollment_or_treaty_rights",
    "require_tribal_counsel_before_external_tribal_commitments",
    "eo_13175_consultation_check_when_tribal_implications",
)


class AgentSkill:
    name = "native_american_law_scholar"
    domain = "native_american_law"
    library = "starship_law_core/library/native_american_law.md"

    def run(self, input: Any) -> dict[str, Any]:
        payload = input if isinstance(input, dict) else {"query": input}
        desk = str(payload.get("desk", "tribal_sovereignty")).strip()
        if desk not in DESKS:
            desk = "tribal_sovereignty"
        query = str(payload.get("query", "")).strip()

        return {
            "agent": self.name,
            "domain": self.domain,
            "desk": desk,
            "result": "completed",
            "input": payload,
            "query": query,
            "hard_gates": list(HARD_GATES),
            "available_desks": list(DESKS),
            "library": self.library,
            "risk_gates": [
                "consult",
                "tribal_counsel",
                "block_external_claim",
                "proceed_internal_only",
            ],
            "disclaimer": (
                "Internal research aid only. Not legal advice, not tribal counsel, "
                "and not a substitute for government-to-government consultation."
            ),
        }
