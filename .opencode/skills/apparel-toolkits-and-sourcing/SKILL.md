---
name: Apparel Toolkits and Sourcing
description: Garment calculator formulas, sourcing and BOM audit methods, quality/inspection checklists and tool directories collected from Apparel Diary, AIOC/Zenivic, RMG Professionals and SourceTrue. Use for factory calculations, compliance audit prep, open-book BOM costing, tool selection or sourcing SOPs.
---

# Apparel Toolkits and Sourcing

Catalog of free garment-industry calculator toolkits and sourcing methods collected from
Apparel Diary, AIOC / Zenivic, RMG Professionals and SourceTrue (fetched 29 Dec 2026).
Use the specialist skills for deep formulas; this skill captures the unique formulas,
tool directories and sourcing/inspection workflows from these sources.

## Unique formulas & methods from these sources

- **SourceTrue proprietary knit consumption (grams/piece):**
  `((Body Length + Sleeve Length + 4) × (Chest Width + 2) × GSM) ÷ 788`
  where lengths/width are in inches and GSM in g/m²; input order cutting quantity without
  hidden buffers. Validate against the actual marker before buying bulk yarn (proprietary
  planning formula; excludes complex panels/raglan/placement prints).
- **Apparel Diary fabric consumption (marker method, shrinkage-safe):**
  `net = marker length ÷ garments in marker`;
  `with shrinkage = net ÷ (1 − shrinkage fraction)` (only when marker does not allow for
  shrinkage — enter 3% as 0.03; leave 0 if pattern already includes it);
  `total = with shrinkage × (1 + wastage fraction)`;
  `grams/piece = total metres × width(m) × GSM`.
  Example: 6.0 m marker / 4 garments = 1.5 m; 3% wastage → 1.545 m; with 3% shrinkage
  → 1.5 ÷ 0.97 × 1.03 = 1.593 m/pc.
- **Apparel Diary woven GSM approximation:** `GSM ≈ (EPI ÷ warp Ne + PPI ÷ weft Ne) × 25.6`
  (shop-floor grey-woven approximation; measured cutter GSM wins).
- **Folded yarn count:** plying adds linear density — resultant tex = singles tex × plies;
  indirect count falls (2/40s Ne = 20s Ne). Route all conversions through tex:
  `tex = 590.5 ÷ Ne = 1000 ÷ Nm = dtex ÷ 10 = denier ÷ 9`.
- **Apparel Diary pattern allowance / shrinkage:** tested per ISO 3759 / ISO 5077 / AATCC
  135; cut size = finished size ÷ (1 − shrinkage fraction); area shrinkage accounts for
  compounded length/width changes.
- **AIOC/Apparel Diary five quality rates:** all rates divide by **total pieces inspected**,
  never accepted pieces: rejection(scrap)%, rework%, total defect% = (scrap+reworkable)/
  inspected, FPY% = 100 − total defect%, final yield% = (inspected − scrap)/inspected × 100;
  DHU = total defects ÷ inspected × 100; cost per good piece = cost per piece started ÷
  (1 − rejection%/100).
- **AIOC line balance / pitch:** `Pitch time = total garment SMV ÷ operators`;
  `Line balance efficiency% = total SMV ÷ (operators × bottleneck cycle time) × 100`;
  bottleneck caps output; `Takt time = available seconds ÷ customer demand`.
- **AIOC efficiency loss:** `Efficiency loss% = max(0, target − actual)`;
  lost standard minutes = available minutes × loss%; cost = lost minutes × cost/minute.
- **AIOC WIP:** `WIP holding days = WIP pieces ÷ daily output`; `WIP value = WIP pieces ×
  FOB/piece`.
- **AIOC capacity by SAH:** `piece capacity = available SAH × 60 × efficiency% ÷ style SMV`.
- **AIOC container loading:** `carton CBM = L×W×H cm ÷ 1,000,000`;
  `cartons by volume = floor(usable CBM ÷ carton CBM)`;
  `cartons by weight = floor(max payload kg ÷ carton kg)`; choose the lower figure
  (allow packing losses; enter authorised container capacity).
- **AIOC chargeable weight:** `gross kg = (net g/pc × pcs/carton + tare g) ÷ 1000`;
  `volumetric kg (air) = L×W×H cm ÷ 6000`; chargeable = higher of gross/volumetric.
- **AIOC lead time:** `total lead time = lab dip days + max(fabric sourcing, trim sourcing)
  + bulk sewing days + finishing days + buffer days + transit days`;
  `sewing days = ceil(order qty ÷ (line daily output × lines))` (see reference page for
  exact formulas).
- **AIOC order shortage/excess:** `variance pcs = actual packed − PO target`;
  `variance% = variance pcs ÷ PO target × 100`.
- **AIOC cutting wastage:** `(issued fabric weight − net cut panel weight) ÷ issued × 100`.
- **AIOC commercial cost:** `total commercial cost = order FOB × LC commission% +
  order FOB × bank interest% + freight forwarding/clearing fees`; break-even volume =
  monthly fixed overhead ÷ (FOB price − variable material cost/pc); CM/pc = daily line
  running cost ÷ daily target output.
- **AIOC C&F/CIF:** `C&F = FOB + ocean/air freight per piece`;
  `CIF = FOB + ocean freight per piece + marine insurance per piece`.
- **SourceTrue open-book BOM audit (6 cost components):** raw yarn/fibre cost; knitting/
  weaving charges; dyeing/processing; CMT; trims/packaging; overhead/compliance/margin.
  Audit by rebuilding costs from inputs instead of accepting lump-sum broker quotes.
- **SourceTrue 9-stage quality inspection:** fabric, cutting, sewing, inline, endline,
  finishing, measurements, final AQL audit (+ compliance/audit checks) — see reference.
- **RMG Professionals tool catalogue** includes unusual floor tools beyond standard
  calculators: OQL calculator (observed quality level), twisting calculator (yarn twist),
  button ligne converter, man-machine ratio, overtime calculator, lux meter, barcode scanner,
  4-point fabric inspection. See reference for scope.

## Tool directories (references)

- `references/apparel-diary-tools.md` + `apparel-diary-tools.json` — 11 calculator formulas
  (SMV/CM, AQL 2.5, line efficiency, production target, manpower, GSM, metre/kg, marker
  consumption, shrinkage, DHU/defect rate, yarn count) and guide topics (operations research,
  LP line balancing, ERP analytics, supply chain, mill utilities, compliance).
- `references/aioc-zenivic-tools.md` + `aioc-tools.json` — 55 AIOC/Zenivic tools by category
  (fabric 7, production/IE 15, commercial/shipping 14, merchandising 7, costing/business 10,
  quality 2) with formulas and caveats.
- `references/rmg-professionals-tools.md` — RMG Professionals 24 industry tools & learning
  guides; aligns with merchandising curriculum skill.
- `references/sourcetrue-tools.md` + `sourcetrue-tools.json` — SourceTrue 25 tools
  (fabric consumption/GSM/yield, costing/FOB, 9-stage quality checklist, tech-pack/BOM
  builder, AQL sampler, shrinkage, wastage, width converter, GSM↔GLM, yarn count, trims,
  thread consumption, capacity, line efficiency, etc.) and sourcing workflow/BOM audit.

## Cross-links

- `nosk-garment-tech` — NOSK quality guides + 118 calculator formulas.
- `garment-costing`, `garment-production-planning`, `textile-calculators`,
  `garment-quality-qc`, `textile-export-trade`, `textile-compliance`.
- `apparel-merchandising-curriculum` — SEIP/ASET/Textile Today/RMG career roadmaps.

## References

- `references/apparel-diary-tools.md`
- `references/aioc-zenivic-tools.md`
- `references/rmg-professionals-tools.md`
- `references/sourcetrue-tools.md`
- `references/apparel-diary-tools.json`, `references/aioc-tools.json`,
  `references/sourcetrue-tools.json`
