"""Lead Native American law scholar — routes into the scholars council."""

from __future__ import annotations

import importlib.util
import json
from pathlib import Path
from typing import Any


_SYNTH_PATH = Path(__file__).resolve().parent / "law_scholar_synthesis.py"
_SPEC = importlib.util.spec_from_file_location("law_scholar_synthesis", _SYNTH_PATH)
if _SPEC is None or _SPEC.loader is None:
    raise ImportError(f"Unable to load {_SYNTH_PATH}")
_synth = importlib.util.module_from_spec(_SPEC)
_SPEC.loader.exec_module(_synth)

SOVEREIGN_ROOT = Path(__file__).resolve().parents[2]
REGISTRY_PATH = SOVEREIGN_ROOT / "starship_law_core" / "scholars" / "registry.json"

HARD_GATES = (
    "never_equate_platform_sovereign_label_with_tribal_status",
    "never_claim_tribal_affiliation_enrollment_or_treaty_rights",
    "require_tribal_counsel_before_external_tribal_commitments",
    "eo_13175_consultation_check_when_tribal_implications",
)

RISK_GATES = _synth.RISK_GATES
DISCLAIMER = _synth.DISCLAIMER


class AgentSkill:
    name = "native_american_law_scholar"
    domain = "native_american_law"
    library = "starship_law_core/library/native_american_law.md"
    council = "starship_law_core/scholars/registry.json"

    def _registry(self) -> dict[str, Any]:
        try:
            raw = REGISTRY_PATH.read_text(encoding="utf-8")
            data = json.loads(raw)
        except FileNotFoundError:
            return {"scholars": [], "error": f"missing registry: {REGISTRY_PATH}"}
        except json.JSONDecodeError as exc:
            return {"scholars": [], "error": f"invalid registry JSON: {exc}"}
        if not isinstance(data, dict):
            return {"scholars": [], "error": "registry root must be an object"}
        return data

    def list_scholars(self) -> list[dict[str, Any]]:
        return list(self._registry().get("scholars", []))

    def run(self, input: Any) -> dict[str, Any]:
        payload = input if isinstance(input, dict) else {"query": input}
        query = str(payload.get("query", "")).strip()
        registry = self._registry()
        scholars = list(registry.get("scholars", []))

        if registry.get("error"):
            return {
                "agent": self.name,
                "domain": self.domain,
                "result": "registry_error",
                "error": registry["error"],
                "input": payload,
                "query": query,
                "hard_gates": list(HARD_GATES),
                "risk_gates": list(RISK_GATES),
                "library": self.library,
                "council": self.council,
                "disclaimer": DISCLAIMER,
            }

        names = {str(s.get("name")) for s in scholars if s.get("name")}
        desks = {str(s.get("desk")) for s in scholars if s.get("desk")}
        titles = {str(s.get("title")) for s in scholars if s.get("title")}
        requested = _synth.resolve_route_request(
            payload,
            names=names,
            desks=desks,
            titles=titles,
            default="tribal_sovereignty",
        )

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

        briefing = _synth.synthesize_briefing(selected, query)
        return {
            "agent": self.name,
            "lead_scholar": self.name,
            "routed_scholar": selected.get("name"),
            "title": selected.get("title"),
            "domain": self.domain,
            "desk": selected.get("desk"),
            "briefs": list(selected.get("briefs", [])),
            "profile": selected.get("profile"),
            "result": (
                "completed" if briefing["synthesis_status"] == "ready" else "incomplete"
            ),
            "input": payload,
            "query": query,
            "briefing": briefing,
            "council_size": len(scholars),
            "hard_gates": list(registry.get("hard_gates", HARD_GATES)),
            "risk_gates": briefing["recommended_risk_gates"],
            "library": self.library,
            "council": self.council,
            "disclaimer": DISCLAIMER,
        }
