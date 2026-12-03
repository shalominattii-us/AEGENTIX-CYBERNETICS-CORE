# Starship Law Scholars

Specialized research agents attached to `starship_law_core`.

## Native American Law Scholars Council

| Scholar | Agent id | Desk | Status |
|---------|----------|------|--------|
| Lead / Router | `native_american_law_scholar` | routes all desks | ACTIVE |
| Tribal Sovereignty Scholar | `tribal_sovereignty_scholar` | `tribal_sovereignty` | ACTIVE |
| Trust Responsibility Scholar | `trust_responsibility_scholar` | `trust_responsibility` | ACTIVE |
| Tribal Consultation Scholar | `tribal_consultation_scholar` | `tribal_consultation` | ACTIVE |
| Self-Determination Scholar | `self_determination_scholar` | `self_determination` | ACTIVE |
| Tribal Data Governance Scholar | `tribal_data_governance_scholar` | `tribal_data_governance` | ACTIVE |
| Cultural Property Scholar | `cultural_property_scholar` | `cultural_property` | ACTIVE |

## Registry
`scholars/registry.json` is the source of truth for council membership.

## Profiles
Per-scholar mandates live under `scholars/profiles/`.

## Entrypoints
- Lead router: `starship_factory/skills/native_american_law_scholar.py`
- Full council module: `starship_factory/skills/native_american_law_scholars.py`
- Skill: `skills/native-american-law-scholar/SKILL.md`

## Related proctor briefs
- `content/legal_proctor_briefs/brief_tribal_sovereignty_trust.md`
- `content/legal_proctor_briefs/brief_eo_13175_tribal_consultation.md`
- `content/legal_proctor_briefs/brief_isdeaa_self_determination.md`
- `content/legal_proctor_briefs/brief_tribal_data_sovereignty.md`
- `content/legal_proctor_briefs/brief_cultural_property.md`

## Hard boundary
Platform “sovereign” labels are technical metaphors only. They do not create Tribal Nation status, treaty rights, enrollment, or Indian Country jurisdiction.
