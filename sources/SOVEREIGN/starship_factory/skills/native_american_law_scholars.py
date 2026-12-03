"""Native American law scholars council for SOV.AE starship law core."""

from __future__ import annotations

from typing import Any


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

LIBRARY = "starship_law_core/library/native_american_law.md"
COUNCIL = "starship_law_core/scholars/registry.json"

SCHOLAR_SPECS: tuple[dict[str, Any], ...] = (
    {
        "name": "tribal_sovereignty_scholar",
        "title": "Tribal Sovereignty Scholar",
        "desk": "tribal_sovereignty",
        "focus": (
            "Inherent tribal sovereignty, domestic dependent nations doctrine, "
            "and federal/tribal/state jurisdiction maps."
        ),
        "briefs": ("brief_tribal_sovereignty_trust.md",),
    },
    {
        "name": "trust_responsibility_scholar",
        "title": "Trust Responsibility Scholar",
        "desk": "trust_responsibility",
        "focus": (
            "Federal trust responsibility when platform work touches trust "
            "assets, treaty rights, or BIA/IHS program surfaces."
        ),
        "briefs": ("brief_tribal_sovereignty_trust.md",),
    },
    {
        "name": "tribal_consultation_scholar",
        "title": "Tribal Consultation Scholar",
        "desk": "tribal_consultation",
        "focus": (
            "EO 13175 and Uniform Standards for Tribal Consultation; "
            "tribal-implications triggers and consultation gates."
        ),
        "briefs": ("brief_eo_13175_tribal_consultation.md",),
    },
    {
        "name": "self_determination_scholar",
        "title": "Self-Determination Scholar",
        "desk": "self_determination",
        "focus": (
            "ISDEAA contracts/compacts, 25 CFR part 900, and tribal program "
            "assumption interfaces."
        ),
        "briefs": ("brief_isdeaa_self_determination.md",),
    },
    {
        "name": "tribal_data_governance_scholar",
        "title": "Tribal Data Governance Scholar",
        "desk": "tribal_data_governance",
        "focus": (
            "Tribal data sovereignty, data-sharing agreements, residency, "
            "and secondary-use controls."
        ),
        "briefs": ("brief_tribal_data_sovereignty.md",),
    },
    {
        "name": "cultural_property_scholar",
        "title": "Cultural Property Scholar",
        "desk": "cultural_property",
        "focus": (
            "NAGPRA / NHPA / ARPA interfaces when cultural heritage data, "
            "funerary information, or sacred sites arise."
        ),
        "briefs": ("brief_tribal_data_sovereignty.md",),
    },
)


def _run_scholar(spec: dict[str, Any], input: Any) -> dict[str, Any]:
    payload = input if isinstance(input, dict) else {"query": input}
    query = str(payload.get("query", "")).strip()
    return {
        "agent": spec["name"],
        "title": spec["title"],
        "domain": "native_american_law",
        "desk": spec["desk"],
        "focus": spec["focus"],
        "briefs": list(spec["briefs"]),
        "result": "completed",
        "input": payload,
        "query": query,
        "hard_gates": list(HARD_GATES),
        "risk_gates": list(RISK_GATES),
        "library": LIBRARY,
        "council": COUNCIL,
        "disclaimer": DISCLAIMER,
    }


def _make_agent(spec: dict[str, Any]) -> type:
    class AgentSkill:
        name = spec["name"]
        title = spec["title"]
        desk = spec["desk"]
        domain = "native_american_law"
        focus = spec["focus"]
        briefs = spec["briefs"]
        library = LIBRARY
        council = COUNCIL

        def run(self, input: Any) -> dict[str, Any]:
            return _run_scholar(spec, input)

    AgentSkill.__name__ = "".join(part.title() for part in spec["name"].split("_"))
    return AgentSkill


SCHOLARS: dict[str, type] = {
    spec["name"]: _make_agent(spec) for spec in SCHOLAR_SPECS
}

DESK_TO_SCHOLAR: dict[str, str] = {
    spec["desk"]: spec["name"] for spec in SCHOLAR_SPECS
}


class ScholarsCouncil:
    """Router across the Native American law scholars council."""

    name = "native_american_law_scholars_council"
    domain = "native_american_law"
    library = LIBRARY
    council = COUNCIL

    def list_scholars(self) -> list[dict[str, Any]]:
        return [
            {
                "name": spec["name"],
                "title": spec["title"],
                "desk": spec["desk"],
                "focus": spec["focus"],
                "briefs": list(spec["briefs"]),
            }
            for spec in SCHOLAR_SPECS
        ]

    def route(self, input: Any) -> dict[str, Any]:
        payload = input if isinstance(input, dict) else {"query": input}
        requested = str(
            payload.get("scholar")
            or payload.get("agent")
            or payload.get("desk")
            or ""
        ).strip()

        scholar_name = None
        if requested in SCHOLARS:
            scholar_name = requested
        elif requested in DESK_TO_SCHOLAR:
            scholar_name = DESK_TO_SCHOLAR[requested]

        if scholar_name is None:
            return {
                "agent": self.name,
                "domain": self.domain,
                "result": "council_roster",
                "input": payload,
                "scholars": self.list_scholars(),
                "hard_gates": list(HARD_GATES),
                "risk_gates": list(RISK_GATES),
                "library": self.library,
                "council": self.council,
                "disclaimer": DISCLAIMER,
                "note": (
                    "No scholar/desk selected; returning full council roster. "
                    "Pass scholar= or desk= to route to one scholar."
                ),
            }

        result = SCHOLARS[scholar_name]().run(payload)
        result["routed_by"] = self.name
        result["council_size"] = len(SCHOLAR_SPECS)
        return result

    def run(self, input: Any) -> dict[str, Any]:
        return self.route(input)


# Default export matches other factory skills (single AgentSkill entrypoint).
class AgentSkill(ScholarsCouncil):
    """Council entrypoint: roster or route to a named scholar."""

    name = "native_american_law_scholars_council"
