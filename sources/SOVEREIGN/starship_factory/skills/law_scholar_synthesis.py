"""Shared synthesis helpers for Native American law scholars."""

from __future__ import annotations

import re
from pathlib import Path
from typing import Any


SOVEREIGN_ROOT = Path(__file__).resolve().parents[2]
BRIEFS_DIR = SOVEREIGN_ROOT / "content" / "legal_proctor_briefs"
PROFILES_DIR = SOVEREIGN_ROOT / "starship_law_core" / "scholars" / "profiles"

RISK_GATES = (
    "consult",
    "tribal_counsel",
    "block_external_claim",
    "proceed_internal_only",
)

EXTERNAL_ACTION_TOKENS = (
    "external",
    "publish",
    "submit",
    "file",
    "mou",
    "bid",
    "public",
    "claim",
)

LEAD_ROUTER_NAMES = {
    "native_american_law_scholar",
    "native_american_law_scholars_council",
}

DISCLAIMER = (
    "Internal research aid only. Not legal advice, not tribal counsel, "
    "and not a substitute for government-to-government consultation."
)


def read_text(path: Path, limit: int = 4000) -> str | None:
    if not path.is_file():
        return None
    text = path.read_text(encoding="utf-8")
    if len(text) <= limit:
        return text
    return text[:limit] + "\n…[truncated]"


def excerpt_sections(markdown: str, max_bullets: int = 8) -> list[str]:
    bullets: list[str] = []
    for line in markdown.splitlines():
        stripped = line.strip()
        if stripped.startswith("#"):
            bullets.append(stripped.lstrip("#").strip())
        elif stripped.startswith("* ") or stripped.startswith("- "):
            bullets.append(stripped[2:].strip())
        if len(bullets) >= max_bullets:
            break
    return bullets


def recommended_gates(query: str, desk: str) -> list[str]:
    q = query.lower()
    selected = {"proceed_internal_only"}
    if any(
        re.search(rf"\b{re.escape(token)}\b", q) for token in EXTERNAL_ACTION_TOKENS
    ):
        selected.update({"block_external_claim", "tribal_counsel"})
    if desk in {"tribal_consultation", "cultural_property", "trust_responsibility"}:
        selected.add("consult")
    if desk == "cultural_property":
        selected.add("tribal_counsel")
    return [gate for gate in RISK_GATES if gate in selected]


def resolve_route_request(
    payload: dict[str, Any],
    *,
    names: set[str],
    desks: set[str],
    titles: set[str],
    default: str | None = None,
) -> str | None:
    """Pick scholar/desk only from values that actually match the council.

    Priority is scholar → desk → agent. Non-member values (including the lead
    router name) are skipped so they do not shadow a valid desk.
    """
    for key in ("scholar", "desk", "agent"):
        raw = payload.get(key)
        if raw is None:
            continue
        value = str(raw).strip()
        if not value:
            continue
        if key == "agent" and value in LEAD_ROUTER_NAMES:
            continue
        if value in names or value in desks or value in titles:
            return value
    return default


def synthesize_briefing(spec: dict[str, Any], query: str) -> dict[str, Any]:
    """Load profile + proctor briefs and return a structured research packet."""
    profile_rel = str(spec.get("profile") or "")
    profile_path: Path | None = None
    if profile_rel:
        candidate = SOVEREIGN_ROOT / "starship_law_core" / "scholars" / profile_rel
        if candidate.is_file():
            profile_path = candidate
        elif (PROFILES_DIR / Path(profile_rel).name).is_file():
            profile_path = PROFILES_DIR / Path(profile_rel).name
    if profile_path is None:
        name = str(spec.get("name") or "")
        if name:
            profile_path = PROFILES_DIR / f"{name}.md"

    profile_text = read_text(profile_path) if profile_path else None
    brief_packets: list[dict[str, Any]] = []
    for brief_name in spec.get("briefs", ()):
        path = BRIEFS_DIR / brief_name
        text = read_text(path)
        brief_packets.append(
            {
                "file": brief_name,
                "path": (
                    str(path.relative_to(SOVEREIGN_ROOT)) if path.is_file() else None
                ),
                "present": text is not None,
                "excerpts": excerpt_sections(text) if text else [],
            }
        )

    missing = [packet["file"] for packet in brief_packets if not packet["present"]]
    desk = str(spec.get("desk") or "")
    return {
        "synthesis_status": "ready" if not missing else "briefs_missing",
        "missing_briefs": missing,
        "profile": {
            "file": profile_rel or (profile_path.name if profile_path else None),
            "present": profile_text is not None,
            "excerpts": excerpt_sections(profile_text) if profile_text else [],
        },
        "briefs": brief_packets,
        "recommended_risk_gates": recommended_gates(query, desk),
        "analysis_notes": [
            f"Desk `{desk}` focus: {spec.get('focus', '')}".strip(),
            "Platform sovereign branding remains a technical metaphor only.",
            DISCLAIMER,
        ],
    }
