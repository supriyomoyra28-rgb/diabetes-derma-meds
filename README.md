# Diabetes & Dermatology Medicines (v18 Offline PWA)

Clinically curated Indian medicine reference covering **Diabetes, Hypertension, Dyslipidemia, Cardiology, and Dermatology**.

## What's New in v18
- **1,500 built-in Tier-1 brands** (736 hand-curated flagships + 764 top clinically pure active Tier-1 brands)
- **8,279 lazy-loaded Tier-1 brands** in `tier1_extended.json` (total **9,779 verified brands**), cached offline by `sw.js` on first tap
- **Verified Drug-Drug Interactions (`ddi`)** displayed inside the Medicine Detail Modal (119 core brands + dataset entries)
- **60-card smart pagination** for instant `<15ms` mobile rendering
- **Strict Clinical Purity**: Zero prices (`₹`/`MRP`/`% OFF`), zero discontinued drugs, zero MoHFW-banned FDCs, 100% `mg` dose-ceiling coverage, and 2-way **DiaGuide India** sync

## Files
- `index.html` / `meds.html` — Standalone offline PWA & DiaGuide-embeddable app
- `tier1_extended.json` — Extended active Tier-1 catalog (4130.8 KB)
- `manifest.json` & `sw.js` — Offline PWA manifest and Service Worker (`diabderma-meds-v18.0`)
- `icon-192.png`, `icon-512.png` — PWA icons
- `test_cardiomet.mjs` — Automated Node.js clinical safety & logic test suite

## Attribution
Dataset enrichment and verified drug-drug interactions sourced from [Junioralive/Indian-Medicine-Dataset](https://github.com/junioralive/Indian-Medicine-Dataset) (MIT License).
