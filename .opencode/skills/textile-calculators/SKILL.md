---
name: Textile Calculators
description: Calculate fabric GSM (cutter sample, woven construction, knit stitch length), kg-to-meter for knit rolls, price per kg to per meter, oz/yd², yarn count conversions, bow/skew %, CIEDE2000 ΔE shade differences and tolerance checks. Use for fabric costing, material specs, lab dip/shade decisions or GMMS materials/reports work.
---

# Textile Calculators

Practical formulas for fabric weight, length, cost and shade tolerances. Treat calculated
GSM/length as estimates; measured values and the buyer's method win.

For garment (pattern-level) fabric consumption and FOB costing build-up, use the
`garment-costing` skill; for roll grading and bow/skew limits use `fabric-inspection`;
for SMV/CMT/capacity/manpower see `garment-production-planning`; for export/incoterms see
`textile-export-trade`.

## Additional formulas (TextileSuite)

- **Unit conversions:** `m = yd × 0.9144`; `cm = in × 2.54`; `lb = kg × 2.20462`;
  `oz/yd² = GSM × 0.029494`; `GLM = GSM × width (m)`;
  `Tex = 590.5 ÷ Ne = 1000 ÷ Nm = Denier ÷ 9`; `Nm = Ne × 1.6934`; `Denier = Tex × 9`.
- **GSM from swatch:** `GSM = sample g ÷ (length m × width m)`; 100 cm² cutter disc × 100.
- **Fabric weight:** `kg = width(m) × length(m) × GSM ÷ 1000`;
  `GLM = GSM × width(m)`; `GSM = GLM ÷ width(m)`; `metres/kg = 1000 ÷ GLM`.
- **Fabric cost from kg price:** `cost/kg = (price + processing + dyeing + finishing + other)
  × (1 + margin%) × (1 + wastage%)`;
  `cost/m = wastage-adjusted/kg × GLM ÷ 1000`; `cost/yd = cost/m × 0.9144`.
- **Fabric consumption from marker:** `base = marker length ÷ garments in marker`;
  `final = base × (1 + wastage%) × (1 + allowance%)`;
  `total = final × order qty`; `kg = total m × width(m) × GSM ÷ 1000`.
- **Fabric requirement:** `garments to cut = order qty × (1 + excess%)`;
  `net = garments to cut × consumption`;
  `to book = net × (1 + wastage%) × (1 + shrinkage%)`.
  Rolls = `ceil(required ÷ roll length)`; roll weight = `roll length × width(m) × GSM ÷ 1000`.
- **Fabric width:** cuttable = full width − both selvedges.
- **Yarn counts:** `Ne = 590.5 ÷ Tex = Nm × 0.5905`; `Tex = 590.5 ÷ Ne`;
  `dtex = Tex × 10`; `ktex = Tex ÷ 1000`; `Denier = Tex × 9 = 5315 ÷ Ne`;
  `DPF = Denier ÷ filaments`.
- **Yarn consumption:** `finished = qty × weight × (1 + cutting%)`;
  `greige = finished ÷ (1 − process loss%)`; `yarn = greige ÷ (1 − knitting loss%)`
  (divide by `1 − loss`, never multiply by `1 + loss`).
- **Yarn cost:** `purchase = price×kg + freight×kg + tax%×yarn value`;
  `landed/kg = purchase ÷ kg`; `effective/kg = purchase ÷ (kg × (1 − wastage%))`.

## Fabric GSM

**Cutter sample (measured, ASTM D3776 / ISO 3801 method per buyer):**
- `GSM = specimen grams × 10,000 ÷ specimen area cm²`; with a 100 cm² cutter: `grams × 100`.
- Condition per ISO 139 (20 °C, 65 % RH) as specified; cut 3–5 specimens across the width
  away from selvedge; report mean, min/max/range and CV (sample stdev n−1 ÷ mean × 100).
- Compare mean against buyer target ± % (e.g. 180 ±5 % = 171–189), not one reading.

**Woven estimate from construction:**
- `warp g/m² = EPI × 39.37 × (1 + warp crimp % ÷ 100) × warp tex ÷ 1000`
- `weft g/m² = PPI × 39.37 × (1 + weft crimp % ÷ 100) × weft tex ÷ 1000`
- `GSM = warp + weft`. Example 133×72 poplin, 40s×40s Ne, 8 %/5 % crimp ≈ 127.4 GSM.
- Greige estimate only: sizing, finishing, washing and shrinkage change final GSM.

**Knit estimate from stitch length:**
- `GSM = courses/cm × wales/cm × stitch length (mm) × tex ÷ 100`
- Per inch: `GSM = CPI × WPI × stitch length (mm) × tex ÷ 645.16`
- Measure stitch length by unravelling loops; measure courses/wales on relaxed fabric.

**Yarn count conversions:** `tex = 590.5 ÷ Ne` (English cotton), `denier = tex × 9`,
`Nm = 1000 ÷ tex`. Ne is indirect (higher = finer); tex/denier direct (higher = heavier).

## Weight ↔ length (knit rolls)

- `Length (m) = net weight (kg) × 1000 ÷ GSM ÷ open width (m)`
- `Net weight = scale weight − tare` (paper tube + polybag); tubular fabric: open width =
  2 × tube width. State open vs tubular on reports.
- `Yards = metres ÷ 0.9144`; `metres per kg = 1000 ÷ (GSM × width m)`.
- `Implied GSM = net grams ÷ (counter length m × width m)` when comparing to ticket GSM.
- `Price per metre = price per kg ÷ metres per kg`; per yard = per metre × 0.9144.
- Estimate only: GSM drift, moisture regain, width variation and tension change result;
  use a length counter when available.

## Unit conversions

- `oz/yd² = GSM ÷ 33.906`
- `grams per linear metre = GSM × width (cm) ÷ 100`; per linear yard × 0.9144
- `in → m × 0.0254`; `cm → m ÷ 100`

## Bow and skew (ASTM D3882, buyer method governs)

- Measure on relaxed full-width fabric at start/middle/end.
- `bow % = largest gap to weft/course line ÷ width × 100`
- `skew % = skew distance at opposite selvage ÷ width × 100`
- `skew angle° = atan(skew distance ÷ width) × 180/π`
- Report worst and average; compare to buyer limits; never add to fabric penalty points.
  See `fabric-inspection` skill.

## Colour difference ΔE

- ΔE compares two CIELAB readings; CIEDE2000 (ΔE00) is the modern formula (accounting for
  lightness/chroma/hue weighting). Lower = closer; acceptable limit is buyer-specific (shade
  band). Record illuminant/observer and instrument/spectro settings; hand-computing CIEDE2000
  is error-prone — use a vetted library implementation and test known reference pairs.
- Approve lab dip rounds against the buyer's shade standard, not only against the previous
  round; keep rounds and buyer decision together.

## GMMS context

- Fabric bookings: `src/lib/workflow/materials.ts`, `materials-calc.ts`
  (`computeDeliveryReconciliation`, `computeMaterialBookingStatus`, quantity rounding helpers).
- Lab dips and rounds live in the same workflow module (`LabDip`, `LabDipRound`,
  `ApprovalRequest`); approvals use `approvalDeadlineHint`.
- Prefer pure helper functions in a `*-calc.ts` module with unit tests when adding a
  calculator; keep inputs/outputs explicit (units, rounding) and mirror schema changes in
  both Prisma schemas plus a D1/SQLite migration.

## References

- `references/calculators.md` — worked examples, conversion tables, tolerance notes.
- `references/textilesuite-material-formulas.md` — TextileSuite fabric/yarn formulas.
