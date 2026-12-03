# LEGAL PROCTOR BRIEF
## CULTURAL PROPERTY MATRIX: NAGPRA / NHPA / ARPA INTERFACES
**INTERNAL COUNSEL RESEARCH / NOT LEGAL ADVICE / NOT TRIBAL COUNSEL**

### 1. EXECUTIVE SUMMARY & JURISDICTIONAL MANDATE
Cultural heritage, funerary, sacred-site, and related sensitive materials trigger specialized federal and tribal protocols. Depending on facts, the Native American Graves Protection and Repatriation Act (NAGPRA), the National Historic Preservation Act (NHPA) consultation framework, the Archaeological Resources Protection Act (ARPA), and tribe-specific cultural protocols may apply. SOV.AE agents must **escalate and hold** — never auto-publish, train on, or externally disseminate such materials.

### 2. TECHNICAL COMPLIANCE MATRICES & CONTROL ANALYSIS
* **Classification:** Tag content as `cultural_heritage`, `funerary_sensitive`, `sacred_site_sensitive`, or `archaeological_resource` at ingest.
* **Default hold:** Block outbound sync, FOIA-style packaging, demo reuse, and model fine-tuning for tagged materials.
* **Consultation gate:** Set `risk_gate=consult` and engage the Cultural Property Scholar plus tribal protocols before any disclosure plan.
* **Provenance:** Preserve source, custody, and access logs in the law ledger with content hashes; do not strip tribal attribution.
* **No substitute consultation:** Automated packets may assist counsel; they do not satisfy NHPA Section 106 or tribal cultural consultation.

### 3. EXCULPATORY / RISK VECTORS
Failure modes include scraping burial or ceremonial descriptions into public briefs, mirroring museum/NAGPRA inventories into open repos, and treating “research” labels as permission to republish. Those acts can violate federal law, tribal law, and government-to-government trust.

### 4. OPERATIONAL REMEDIATION ROADMAP FOR COUNSEL
1. **Quarantine** suspected cultural-property materials immediately.
2. **Map** whether NAGPRA, NHPA, ARPA, and/or tribal code likely apply; verify current text before reliance.
3. **Require** tribal counsel / designated tribal cultural authorities before any external share.
4. **Record** the hold and clearance path in `starship_law_core/law_ledger.jsonl`.

### 5. DISCLAIMER
Internal research aid only. Tribe-specific protocols control. Verify current statutes, regulations, and tribal requirements before reliance.
