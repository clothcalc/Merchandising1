---
name: Garment Quality QC
description: Plan and judge garment inspections with AQL sampling (ISO 2859-1 / ANSI Z1.4 single sampling, normal inspection), critical/major/minor defect classes, DHU, defective % and first pass yield. Use for inline/final garment QC, inspection plans, QC reports or GMMS quality-module work.
---

# Garment Quality QC

How finished-garment and inline quality checks are planned and judged. Fabric rolls are
graded by points (see `fabric-inspection` skill); garments are judged by sampling plans and
defect counts, with DHU tracked alongside.

> Buyer quality manual and the named standard edition always win. The AQL tables here are
> the widely used single-sampling normal-inspection tables; check critical/major/minor
> classes and AQL values in the buyer's manual.

## Workflow

1. **Choose inspection type:** inline (on sewing line, per line/operator), end-of-line,
   final, or re-inspection linked to the failed lot after rework.
2. **Set the AQL plan from the buyer standard:** inspection level (usually general level II)
   and AQL per class (common example: critical 0 / not allowed, major 2.5, minor 4.0 — never
   assume these as industry defaults).
3. **Look up the plan:** lot size + level → code letter; code letter + AQL → sample size and
   Ac/Re per class. Pull samples at random from as many cartons as the buyer requires
   (cartons to open commonly ≈ √cartons rounded up, but that is practice, not the standard).
4. **Inspect and classify every defect:** critical / major / minor; count defects by class
   separately (one garment can add one major + one minor). Use a measurement sheet (points of
   measure with tolerances) where required.
5. **Decide:** per class, accept if defects ≤ Ac, reject if ≥ Re. If different classes need
   different sample sizes, pull the larger sample and judge each class on its own plan.
6. **Report and follow up:** pass/fail per class, DHU and defective %, defect list/photos,
   measurement results, corrective actions/CAPA and re-inspection linkage. Failed lots block
   shipment until rework and re-inspection pass.

### Arrow rule

In Table II-A, `↓` means use the first plan **below** the arrow (with that row's sample
size); `↑` means use the first plan **above** the arrow. Example: lot 60 at level II is letter
E (13 pcs); AQL 2.5 is ↓ → move down to F: inspect 20, Ac 1 / Re 2. Lot 30 at level II is D;
AQL 2.5 is ↑ → move up to C: inspect 5, Ac 0 / Re 1.

### Edge cases

- If sample size exceeds lot size, inspect every piece and accept zero defects of that class
  unless the buyer says otherwise.
- AQL is the quality level the plan is built around, **not** the % of defective pieces
  accepted in the shipment. Sampling has risk both ways; it supports, not replaces, QC head
  and buyer QA judgement.
- Standard tables here cover single sampling, normal inspection only; tightened/reduced,
  double/multiple plans are not covered.

## DHU and related metrics

- `DHU = total defects found ÷ pieces checked × 100` (counts every defect; can exceed 100).
- `Defective % = pieces with ≥1 defect ÷ pieces checked × 100` (stops at 100).
- `First pass yield = pieces passed first time ÷ pieces checked × 100`.
- `Defects per defective piece = total defects ÷ defective pieces`.
- Daily DHU per line = sum of defects ÷ sum of pieces checked across the day (not the average
  of hourly DHUs). Record the operation responsible for inline defects.
- DHU target is factory/buyer-specific: start from recent history and review monthly; there
  is no universal "good DHU" number.

## Defect classification examples

| Critical (usually AQL 0) | Major | Minor |
| --- | --- | --- |
| Broken needle/metal, sharp point/edge, mould, wrong size label | Open/skipped/broken seam, puckering, uneven hem, visible stain/hole, wrong label placement, missing button, measurement out of tolerance | Loose/uncut thread, slight puckering, small stain inside, uneven topstitch, crooked label, missing hangtag, carton marking error |

Critical = could harm wearer or break law; major = likely to fail in use or be returned;
minor = workmanship fault that does not materially reduce usability.

## GMMS context

- `QualityInspection` already holds `type` (`FABRIC/TRIMS/INLINE/MIDLINE/FINAL/OTHER`),
  `status` (`SCHEDULED/PASS/FAIL/PENDING_REINSPECTION/CANCELLED`), `lotQuantity`,
  `inspectionQuantity`, `sampleSize`, `aqlStandard`, `scheduledDate`, `inspectionDate`,
  `result`, `remarks`; `QualityDefect` holds `severity` (`MINOR/MAJOR/CRITICAL`), `quantity`,
  `rootCause`, `correctiveAction`, `dueDate`, `status`.
- Code: `src/lib/workflow/quality.ts` (CRUD, permissions `quality_inspection.*`,
  `defect.*`, feature `module.quality`), `computeInspectionPassRate` and
  `computeDefectOverdueState` in `src/lib/workflow/production-calc.ts`; pages under
  `src/app/app/[workspaceId]/quality/`; reports/analytics in `src/lib/reports/`.
- If adding AQL/DHU calculations, keep pure helpers in `*-calc.ts`, add unit tests, keep
  workspace scoping via `withTenant`, and mirror any schema change in both Prisma schemas
  plus a D1/SQLite migration.

For evidence-based QA control plans, AQL lot disposition, RCA/CAPA and denim wash trial
validation see `nosk-garment-tech`; for rejection/rework/FPY/good-piece cost formulas and
compliance checklists see `apparel-toolkits-and-sourcing`.

## References

- `references/aql-chart.md` — full code-letter and Ac/Re tables, worked examples.
- `references/dhu-and-defect-classes.md` — formulas, worked numbers, defect lists, limits.
