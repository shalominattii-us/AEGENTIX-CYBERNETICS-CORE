"""Native American law scholars council for SOV.AE starship law core."""

from __future__ import annotations

from pathlib import Path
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

SOVEREIGN_ROOT = Path(__file__).resolve().parents[2]
BRIEFS_DIR = SOVEREIGN_ROOT / "content" / "legal_proctor_briefs"
PROFILES_DIR = SOVEREIGN_ROOT / "starship_law_core" / "scholars" / "profiles"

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
        "profile": "tribal_sovereignty_scholar.md",
        "keywords": ("sovereign", "jurisdiction", "montana", "wheeler", "worcester"),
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
        "profile": "trust_responsibility_scholar.md",
        "keywords": ("trust", "treaty", "bia", "ihs", "trust land"),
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
        "profile": "tribal_consultation_scholar.md",
        "keywords": ("consult", "13175", "tribal implications", "government-to-government"),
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
        "profile": "self_determination_scholar.md",
        "keywords": ("isdeaa", "compact", "self-determination", "25 cfr", "900"),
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
        "profile": "tribal_data_governance_scholar.md",
        "keywords": ("data", "dua", "residency", "pii", "secondary use"),
    },
    {
        "name": "cultural_property_scholar",
        "title": "Cultural Property Scholar",
        "desk": "cultural_property",
        "focus": (
            "NAGPRA / NHPA / ARPA interfaces when cultural heritage data, "
            "funerary information, or sacred sites arise."
        ),
        "briefs": ("brief_cultural_property.md",),
        "profile": "cultural_property_scholar.md",
        "keywords": ("nagpra", "nhpa", "arpa", "sacred", "funerary", "heritage"),
    },
)


def _read_text(path: Path, limit: int = 4000) -> str | None:
    if not path.is_file():
        return None
    text = path.read_text(encoding="utf-8")
    if len(text) <= limit:
        return text
    return text[:limit] + "\n…[truncated]"


def _excerpt_sections(markdown: str, max_bullets: int = 8) -> list[str]:
    bullets: list[str] = []
    for line in markdown.splitlines():
        stripped = line.strip()
        if stripped.startswith("* ") or stripped.startswith("- "):
            bullets.append(stripped[2:].strip())
        elif stripped.startswith("### "):
            bullets.append(stripped[4:].strip())
        if len(bullets) >= max_bullets:
            break
    return bullets


def _recommended_gates(query: str, desk: str) -> list[str]:
    q = query.lower()
    gates = ["proceed_internal_only"]
    if any(
        token in q
        for token in (
            "external",
            "publish",
            "submit",
            "file",
            "mou",
            "bid",
            "public",
            "claim",
        )
    ):
        gates = ["block_external_claim", "tribal_counsel"]
    if desk in {"tribal_consultation", "cultural_property", "trust_responsibility"}:
        if "consult" not in gates:
            gates.insert(0, "consult")
    if desk == "cultural_property":
        if "tribal_counsel" not in gates:
            gates.append("tribal_counsel")
    # Preserve stable unique order.
    ordered: list[str] = []
    for gate in RISK_GATES:
        if gate in gates and gate not in ordered:
            ordered.append(gate)
    for gate in gates:
        if gate not in ordered:
            ordered.append(gate)
    return ordered


def synthesize_briefing(spec: dict[str, Any], query: str) -> dict[str, Any]:
    """Load profile + proctor briefs and return a structured research packet."""
    profile_name = str(spec.get("profile", ""))
    profile_path = PROFILES_DIR / profile_name if profile_name else None
    profile_text = _read_text(profile_path) if profile_path else None

    brief_packets: list[dict[str, Any]] = []
    for brief_name in spec.get("briefs", ()):
        path = BRIEFS_DIR / brief_name
        text = _read_text(path)
        brief_packets.append(
            {
                "file": brief_name,
                "path": str(path.relative_to(SOVEREIGN_ROOT)) if path.is_file() else None,
                "present": text is not None,
                "excerpts": _excerpt_sections(text) if text else [],
            }
        )

    missing = [b["file"] for b in brief_packets if not b["present"]]
    return {
        "synthesis_status": "ready" if not missing else "briefs_missing",
        "missing_briefs": missing,
        "profile": {
            "file": profile_name or None,
            "present": profile_text is not None,
            "excerpts": _excerpt_sections(profile_text) if profile_text else [],
        },
        "briefs": brief_packets,
        "recommended_risk_gates": _recommended_gates(query, str(spec["desk"])),
        "analysis_notes": [
            f"Desk `{spec['desk']}` focus: {spec['focus']}",
            "Platform sovereign branding remains a technical metaphor only.",
            DISCLAIMER,
        ],
    }


def _run_scholar(spec: dict[str, Any], input: Any) -> dict[str, Any]:
    payload = input if isinstance(input, dict) else {"query": input}
    query = str(payload.get("query", "")).strip()
    briefing = synthesize_briefing(spec, query)
    return {
        "agent": spec["name"],
        "title": spec["title"],
        "domain": "native_american_law",
        "desk": spec["desk"],
        "focus": spec["focus"],
        "briefs": list(spec["briefs"]),
        "result": "completed" if briefing["synthesis_status"] == "ready" else "incomplete",
        "input": payload,
        "query": query,
        "briefing": briefing,
        "hard_gates": list(HARD_GATES),
        "risk_gates": briefing["recommended_risk_gates"],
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
                "profile": spec.get("profile"),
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


class AgentSkill(ScholarsCouncil):
    """Council entrypoint: roster or route to a named scholar."""

    name = "native_american_law_scholars_council"
