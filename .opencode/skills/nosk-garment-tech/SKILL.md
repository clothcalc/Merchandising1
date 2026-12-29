---
name: NOSK Garment Tech
description: Evidence-based garment quality management (AQL lot disposition, factory QA control plans, RCA/CAPA, denim wash trial validation) and the NOSK.life/NOSK calculator toolkit (118 formulas covering costing, fabric, IE/lean, washing/denim, sewing, cutting, quality, merchandising, logistics, finance, pattern, lab tests, sustainability). Use for garment quality systems, factory audits, lean metrics or NOSK calculator formulas.
---

# NOSK Garment Tech

Practical garment-technology knowledge collected from NOSK.life / garmenteched.com
(quality guides and the 118-calculator hub, fetched 29 Dec 2026).

Core stance from NOSK guides: **buyer manuals, licensed standards and authorised factory
methods control**; calculators/worksheets are planning and recording aids, not compliance
certifications. Do not invent tolerances, chemical recipes, sampling tables or savings claims.

## Quality management guides

- **Factory QA control plan** (`references/factory-qa-plan.md`): turn requirements into
  controllable checks with target, tolerance, method, reference, frequency/sampling, owner,
  record and hold/escalation/release authority; prevent in pre-production (tech pack, sample,
  size set, tests, PP meeting, first-piece/pilot); place controls at incoming, cutting, sewing,
  washing/finishing, packing; keep measurements/defect records comparable (counting basis and
  method matter); make release/hold escalation explicit; final AQL is one input, not the whole
  plan.
- **AQL sample selection & lot disposition** (`references/aql-lot-disposition.md`): agree
  plan/edition/severity before selecting; define/freeze the lot; select a traceable random
  sample (no convenience bias, no redraw until pass); separate defect classification from
  counting nonconforming units vs nonconformities; apply Ac/Re exactly by class; retain
  failed reports, segregate suspect stock, link reinspection; commercial concession must be
  documented and cannot override safety/legal requirements.
- **RCA & CAPA** (`references/root-cause-capa.md`): contain and define problem precisely;
  collect evidence before choosing a cause; fishbone/5 Whys are hypothesis tools only;
  distinguish occurrence, escape and system causes; close CAPA on effectiveness with agreed
  measure, baseline, comparable observation and review — not on training attendance/activity.
- **Denim wash trial validation** (`references/denim-wash-trial.md`): define approved finish +
  acceptance checks; record reproducible control run (machine, load, recipe revision,
  chemicals, dosing, bath/rinse stages, times, utilities, control garment); change one defined
  variable or compare complete routes; approve appearance and performance separately under
  agreed lighting/lab methods; review chemistry, safety and wastewater; preserve failed
  trials; confirm on repeat lots before scale-up; no universal chemical recipes/savings.

## Calculator toolkit

`references/calculator-formulas.md` (and machine-readable `references/nosk-calculators.json`)
contains all 118 NOSK calculator formulas grouped by discipline:

- **Costing:** CM, cost per minute, SMV/SAM, fabric/thread/trim/print/embroidery/wash cost,
  total garment cost, profit margin/markup, FOB, landed cost, breakdown sheet.
- **Fabric:** GSM, shrinkage, relaxation, yield, roll length, open/tube width conversion,
  spreading loss, marker efficiency, cutting ratio (GCD/common ply), weight, consumption with
  shrinkage + wastage.
- **Industrial engineering / lean:** line/operator efficiency, machine productivity, manpower,
  capacity, target vs actual, SAM/SMV, pitch time, WIP, line balancing, DHU, RFT, CPH, OEE,
  takt time.
- **Washing & denim:** ΔE shade variation, wash recipe cost, chemical consumption, stone
  ratio, enzyme %, PP spray, whisker template, shrinkage after wash, backstain risk, denim
  weight loss.
- **Sewing:** thread consumption, SPI, needle recommendation, RPM vs SPI, seam strength, seam
  allowance, bundle size.
- **Cutting room:** marker efficiency, cutting ratio, lay height, cutting capacity, fabric
  loss, end bit, roll-mix planning.
- **Quality:** policy AQL workspace, DHU, RFT, DPMO, sigma level, defect %, inspection sample
  size, shade band evaluation, measurement tolerance, size-set/fit approval.
- **Merchandising / logistics / finance:** order qty, shipment ratio, carton measurement/CBM,
  freight, delivery lead time, PO breakdown, trim card consumption; container loading,
  packing ratio, polybag size, barcode quantity, export cost; LC cost, bank charge, duty/tax,
  import cost, exchange-rate impact, profit margin.
- **Pattern & fit / lab tests / sustainability:** ease allowance, pattern grading, shrinkage
  adjustment, measurement tolerance, fit balance; color fastness, pilling, tear/bursting
  strength, fibre composition record tools; carbon, water, chemical, energy, baseline
  comparisons.
- **AI-assist calculators:** shade-band ΔE grouping, defect Pareto, fit/measurement checker,
  GSM from swatch mass, wash dosing, thread by seam, SMV time study, marker utilisation.

Selected high-value formulas:
- `DPMO = defects ÷ (units × opportunities per unit) × 1,000,000`
- `Sigma = 0.8406 + √(29.37 − 2.221 × ln(DPMO))`; long-term Z = short-term Z − 1.5
- `OEE% = availability% × performance% × quality%`
- `Takt time = available production minutes ÷ customer demand units`
- `Line balance efficiency% = total SMV ÷ (operations × bottleneck SMV) × 100`
- `RFT% = first-pass units ÷ inspected units × 100`
- `Defect% = defectives ÷ inspected units × 100`
- `Shade ΔE*ab = √(ΔL*² + Δa*² + Δb*²)` per roll; join band when ≤ accepted tolerance
- `Cutting ratio: plies = GCD(size quantities); per-ply ratio = each size ÷ plies`
- `Thread metres = seam length (cm) × factor ÷ 100 × (1 + wastage%)`
- `SPI = stitch count ÷ measured seam length (inches)`
- `Wash recipe cost/garment = Σ recipe cost lines ÷ good output`
- `Chemical consumption = bath volume × dose(g/L) ÷ 1000`
- `Shrinkage after wash% = (before − after) ÷ before × 100`
- `Fabric relaxation = (relaxed length − compacted length) ÷ compacted length × 100` (see
  reference for exact tool basis)
- `Container cartons = floor(internal capacity m³ × utilisation% ÷ carton volume m³)`

(Use `references/calculator-formulas.md` for exact wording, units and limitations of each
tool; several are record/checklist tools with no arithmetic.)

## GMMS context

- Quality module: `src/lib/workflow/quality.ts` (`QualityInspection` with `lotQuantity`,
  `inspectionQuantity`, `sampleSize`, `aqlStandard`, `status`; `QualityDefect` with
  `severity`, `rootCause`, `correctiveAction`, `responsibleUserId`, `dueDate`,
  `reInspectionDate`, `status`); helpers `computeInspectionPassRate`,
  `computeDefectOverdueState` in `production-calc.ts`; pages under
  `src/app/app/[workspaceId]/quality/`.
- Production/IE: `production.ts`, `production-calc.ts`, TNA `tna-calc.ts`; costing:
  `costing.ts`; shipments/payments: `shipments.ts`, `payments.ts`, `shipment-calc.ts`.
- Audit/document evidence: `audit-log.ts`, `documents.ts`; workspace scoping via `withTenant`;
  schema changes in both `prisma/schema.prisma` and `prisma/schema.sqlite.prisma` plus a
  migration in `prisma/sqlite-migrations/`; tests in `tests/phase*.integration.test.ts`.
- When building QA/CAPA features, model occurrence vs escape vs system causes, containment
  vs correction, effectiveness verification and authorised release/hold distinct from simple
  defect counts.

## Cross-links

- `fabric-inspection` — fabric roll scoring/bow/skew/roll maps.
- `garment-quality-qc` — AQL tables, DHU, defect classes.
- `garment-production-planning` — SMV/CMT/capacity/manpower.
- `garment-costing` — CAD consumption and FOB cost chains.
- `textile-calculators` — GSM/kg-m/yarn/ΔE.
- `textile-export-trade` — incoterms, freight, duty, landed cost.
- `textile-compliance` — GOTS/OCS/GRS/Traceability.

## References

- `references/calculator-formulas.md` — all 118 NOSK calculator formulas by category.
- `references/nosk-calculators.json` — machine-readable formulas.
- `references/factory-qa-plan.md` — factory QA control plan guide.
- `references/aql-lot-disposition.md` — AQL sampling and lot disposition guide.
- `references/root-cause-capa.md` — RCA and CAPA guide.
- `references/denim-wash-trial.md` — denim wash trial validation guide.
