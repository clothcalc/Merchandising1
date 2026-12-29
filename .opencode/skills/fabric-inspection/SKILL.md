---
name: Fabric Inspection
description: Grade fabric rolls with the 4-point (ASTM D5430), 10-point and Graniteville 78 systems, points per 100 sq yd, per-yard caps, bow/skew/width/length checks, roll maps and mill debit notes. Use for fabric QC, incoming roll inspection, buyer standards or GMMS quality/materials changes.
---

# Fabric Inspection

Apparel fabric quality assurance for greige and finished rolls: score defects, grade the
roll against the buyer's standard, record distortion checks and raise mill claims backed by
evidence.

> Buyer manuals always win. The systems below are reference rules for implementing and
> advising; store the scoring system, limits, caps and tolerances per buyer standard rather
> than hard-coding one default.

## When to use

- Designing or changing fabric roll inspection, fabric defect capture, roll maps, cut plans
  or buyer reports.
- Working on GMMS quality/materials code (see "GMMS context" below).
- Calculating points per 100 sq yd, points against yards, pass/fail, bow/skew %, width or
  length shortage claims.
- Advising on fabric debit notes, mill scorecards or CAPA.

## Scoring systems at a glance

| Rule | 4-point (ASTM D5430) | 10-point | Graniteville 78 |
| --- | --- | --- | --- |
| Defect length bands | ≤3 in = 1; 3–6 in = 2; 6–9 in = 3; >9 in = 4 | Warp: ≤1 in = 1; 1–5 in = 3; 5–10 in = 5; 10–36 in = 10. Weft: ≤1 in = 1; 1–5 in = 3; 5 in to half width = 5; over half width = 10 | ≤9 in = 1; 9–18 in = 2; 18–27 in = 3; 27–36 in = 4 |
| Max points / defect | 4 | 10 | 4 |
| Max points / linear yard | 4 | 10 | ceil(width in ÷ 9) (48 in → 6, 58–63 in → 7) |
| Holes / openings | Typical buyer rule: ≤1 in = 2; >1 in = 4 | By length and direction | By length |
| Running defect | 4 points for every yard it continues | Points for every yard, max 10 / yard | Points for every yard, within per-yard cap |
| Roll verdict | `points × 3600 ÷ (yards × width in)` vs buyer limit (often ≤40 pts/100 sq yd) | Total points ≤ yards inspected at 1 pt/yard (many buyers use 0.5/yard for finished goods) | Normally normalise to pts/100 sq yd (same formula as 4-point) against buyer limit; published descriptions vary |

- **4-point formula:** `points per 100 sq yd = total points × 3600 ÷ (length yd × width in)`.
  Also report `points per linear yd = total points ÷ length yd` when useful.
- **Worked example (100 yd × 58 in roll, 7 defects incl. a 4-in warp running 3 yd):**
  4-point = 21 pts (13.0 / 100 sq yd, PASS at 40); 10-point = 36 pts (≤100 yd, PASS at 1 pt/yd);
  Graniteville 78 = 12 pts (7.4 / 100 sq yd, PASS at 40). Full breakdown in
  `references/scoring-systems.md`; verify with `scripts/four-point-calculator.mjs`.
- **Bow/skew (ASTM D3882, buyer method governs):** measure on relaxed full-width fabric at
  start, middle and end. `bow % = max gap to weft line ÷ width × 100`;
  `skew % = skew distance at opposite selvage ÷ width × 100`; angle = `atan(skew ÷ width)`.
  Report worst and average against buyer limits. Bow/skew are separate checks, never
  converted into points.
- **Width and length:** measure width at three points; compare actual length to the mill
  ticket and raise a shortage claim when beyond the buyer/mill tolerance.
- **GSM is a separate test:** see the `textile-calculators` skill; never roll it into the
  points verdict.

## Inspection workflow

1. **Register the roll:** PO, lot, shade, mill/supplier, fabric quality, roll no, length,
   width, GSM, buyer standard. Assign a printed label/QR if labels are supported.
2. **Inspect:** unroll on a light table/frame; log each defect with yard position, defect
   type/description, length (and direction for 10-point), points, optional photo, optional
   running length. Respect per-yard caps and running-defect rules.
3. **Judge:** compute system score against the buyer's limit; run bow, skew, width and length
   checks; verdict PASS/FAIL per roll, then summarise by lot.
4. **Map and plan cuts:** plot defect positions along the roll coloured by points; the roll
   map goes into the buyer report and helps cutters lay markers between defect zones.
5. **Report and claim:** buyer report includes roll header, roll map, defect list, scoring
   system legend, qty/shortage notes and photos. Failed/short rolls draft a debit note to the
   mill with the same evidence.

Intentional offline capture matters on factory floors: keep defect taps, photos, undo and
finish-roll usable without network and sync in order later.

## Buyer standard fields

Store per buyer (and allow multiple standards): scoring system, pass limit (per 100 sq yd or
per yard), per-yard cap, hole rule, running-defect rule, bow %, skew %, width tolerance,
length/shortage tolerance, GSM target and tolerance, shade ΔE band, sampling plan
(e.g. inspect N rolls of each lot), report layout.

## GMMS context

- Existing quality module: `QualityInspection` (types `FABRIC/TRIMS/INLINE/MIDLINE/FINAL/OTHER`)
  and `QualityDefect` in `src/lib/workflow/quality.ts`; pages under
  `src/app/app/[workspaceId]/quality/`; gates use feature `module.quality` plus
  `quality_inspection.*` / `defect.*` permissions.
- Materials: fabric bookings and deliveries (`FabricBooking`, `FabricDelivery`) in
  `src/lib/workflow/materials.ts` and `src/lib/workflow/materials-calc.ts`
  (`computeDeliveryReconciliation`, `computeMaterialBookingStatus`); pages under
  `src/app/app/[workspaceId]/materials/`.
- If adding roll inspection: keep scoring/calculations pure in a `*-calc.ts` helper with
  unit tests; add both `prisma/schema.prisma` and `prisma/schema.sqlite.prisma` models plus a
  migration in `prisma/sqlite-migrations/`; scope every query by `workspaceId` via
  `withTenant`; write workflow/audit events with references; run `npx tsc --noEmit` and
  `npm test`.

## References

- `references/scoring-systems.md` — detailed bands, worked example, edge cases.
- `references/roll-inspection-workflow.md` — intake, defect fields, roll map, checks, claims.
- `scripts/four-point-calculator.mjs` — executable scorer for 4-point, 10-point and
  Graniteville 78 (worked example included).
