"""Lead Native American law scholar — routes into the scholars council."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any


SOVEREIGN_ROOT = Path(__file__).resolve().parents[2]
REGISTRY_PATH = SOVEREIGN_ROOT / "starship_law_core" / "scholars" / "registry.json"
BRIEFS_DIR = SOVEREIGN_ROOT / "content" / "legal_proctor_briefs"
PROFILES_DIR = SOVEREIGN_ROOT / "starship_law_core" / "scholars" / "profiles"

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
        gates = ["consult", *gates]
    if desk == "cultural_property" and "tribal_counsel" not in gates:
        gates.append("tribal_counsel")
    ordered: list[str] = []
    for gate in list(RISK_GATES) + gates:
        if gate in gates and gate not in ordered:
            ordered.append(gate)
    return ordered


def _synthesize(selected: dict[str, Any], query: str) -> dict[str, Any]:
    profile_rel = str(selected.get("profile") or "")
    profile_path = (
        SOVEREIGN_ROOT / "starship_law_core" / "scholars" / profile_rel
        if profile_rel
        else None
    )
    # Profiles in registry are like "profiles/foo.md"
    if profile_path is None or not profile_path.is_file():
        name = str(selected.get("name") or "")
        profile_path = PROFILES_DIR / f"{name}.md"

    profile_text = _read_text(profile_path) if profile_path else None
    brief_packets: list[dict[str, Any]] = []
    for brief_name in selected.get("briefs", []):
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
    desk = str(selected.get("desk") or "")
    return {
        "synthesis_status": "ready" if not missing else "briefs_missing",
        "missing_briefs": missing,
        "profile": {
            "file": profile_rel or (profile_path.name if profile_path else None),
            "present": profile_text is not None,
            "excerpts": _excerpt_sections(profile_text) if profile_text else [],
        },
        "briefs": brief_packets,
        "recommended_risk_gates": _recommended_gates(query, desk),
        "analysis_notes": [
            f"Routed to `{selected.get('name')}` / desk `{desk}`.",
            "Platform sovereign branding remains a technical metaphor only.",
            DISCLAIMER,
        ],
    }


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

        briefing = _synthesize(selected, query)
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
