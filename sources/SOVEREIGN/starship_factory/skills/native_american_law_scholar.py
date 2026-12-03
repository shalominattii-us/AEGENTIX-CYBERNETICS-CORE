"""Lead Native American law scholar — routes into the scholars council."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any


REGISTRY_PATH = (
    Path(__file__).resolve().parents[2]
    / "starship_law_core"
    / "scholars"
    / "registry.json"
)

HARD_GATES = (
    "never_equate_platform_sovereign_label_with_tribal_status",
    "never_claim_tribal_affiliation_enrollment_or_treaty_rights",
    "require_tribal_counsel_before_external_tribal_commitments",
    "eo_13175_consultation_check_when_tribal_implications",
)

RISK_GATES = (
    "consult",
    "tribal_counsel",
    "block_external_claim",
    "proceed_internal_only",
)

DISCLAIMER = (
    "Internal research aid only. Not legal advice, not tribal counsel, "
    "and not a substitute for government-to-government consultation."
)


class AgentSkill:
    name = "native_american_law_scholar"
    domain = "native_american_law"
    library = "starship_law_core/library/native_american_law.md"
    council = "starship_law_core/scholars/registry.json"

    def _registry(self) -> dict[str, Any]:
        return json.loads(REGISTRY_PATH.read_text(encoding="utf-8"))

    def list_scholars(self) -> list[dict[str, Any]]:
        return list(self._registry().get("scholars", []))

    def run(self, input: Any) -> dict[str, Any]:
        payload = input if isinstance(input, dict) else {"query": input}
        query = str(payload.get("query", "")).strip()
        registry = self._registry()
        scholars = list(registry.get("scholars", []))

        requested = str(
            payload.get("scholar")
            or payload.get("agent")
            or payload.get("desk")
            or "tribal_sovereignty"
        ).strip()

        selected = None
        for scholar in scholars:
            if requested in {
                scholar.get("name"),
                scholar.get("desk"),
                scholar.get("title"),
            }:
                selected = scholar
                break

        if selected is None:
            return {
                "agent": self.name,
                "domain": self.domain,
                "result": "council_roster",
                "input": payload,
                "query": query,
                "scholars": scholars,
                "hard_gates": list(HARD_GATES),
                "risk_gates": list(RISK_GATES),
                "library": self.library,
                "council": self.council,
                "disclaimer": DISCLAIMER,
            }

        return {
            "agent": self.name,
            "lead_scholar": self.name,
            "routed_scholar": selected.get("name"),
            "title": selected.get("title"),
            "domain": self.domain,
            "desk": selected.get("desk"),
            "briefs": list(selected.get("briefs", [])),
            "profile": selected.get("profile"),
            "result": "completed",
            "input": payload,
            "query": query,
            "council_size": len(scholars),
            "hard_gates": list(registry.get("hard_gates", HARD_GATES)),
            "risk_gates": list(RISK_GATES),
            "library": self.library,
            "council": self.council,
            "disclaimer": DISCLAIMER,
        }
