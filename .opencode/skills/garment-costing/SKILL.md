---
name: Garment Costing
description: Calculate garment fabric consumption (CAD blueprint equations for 24 garment categories, shrinkage, marker efficiency, wastage, lining, size ratios) and build FOB/CMT costing (fabric, trims, embellishments, labour, commercial, export, overhead, buffers, profit, commissions, GST). Use for costing sheets, FOB prices, consumption checks or GMMS costing/order work.
---

# Garment Costing

Fabric consumption and cost build-up for garment orders, collected from GarmentCalc
(garmentcalc.ami-kr-sin.workers.dev). Formulas are merchandising estimates: confirm
consumption against the actual marker/pattern and rates against current quotes.

## Fabric consumption (CAD blueprint)

For each garment category the blueprint equation gives **net consumption with wastage = 0**:

- **Knit categories** (unit **kg/dozen**):
  `((front length + hem + SA) × (half width + ease + SA) × 2 × 12 × GSM) / 10,000,000`
  For sleeves add sleeve length to the length arm (see category formulas). The `× 12`
  converts per piece to per dozen; `/ 1e7` converts cm² × g/m² to kg.
- **Woven categories** (unit **yards/piece**):
  `((length panels total) × (half width + ease + SA) × 2) / (FabricWidth in × 36)`
  `× 36` converts yards to inches; the `× 2` is front + back.
- Category-specific patterns cover tees/tanks, shirts/blouses/dresses/jackets, jeans/trousers/
  shorts/skirts (often `× 4` for two legs), leggings/joggers, jumpsuits, suits, sweaters/
  hoodies, underwear (rise front + back), ethnic wear, swimwear — full 24-category formulas
  and default measurements/eases are in `references/garment-categories.json` and summarised
  in `references/fabric-consumption.md`.

### Allowance & loss cascade (apply in this order)

1. **Blueprint envelope** = category formula with `WA = 0` and finished measurements in cm,
   fabric width in inches, GSM g/m².
2. **Compounded shrinkage** = `(1 + lengthShrink% / 100) × (1 + widthShrink% / 100)`.
   (e.g. 3 % length, 2 % width → ×1.0506).
3. **Marker efficiency** = `100 / efficiency%` (e.g. 85 % → ×1.1765).
4. **Cutting wastage** = `× (1 + WA% / 100)` (e.g. 5 % → ×1.05).
5. **Unit consumption** = blueprint × shrinkage × efficiency factor × wastage factor.
6. **Order base need** = unit consumption × (orderQty / 12) for kg/dozen; × orderQty for
   yards/piece.
7. **Procurement quantity** = base need × 1.05 (+5 % buffer) — show buffer separately.
8. **Lining** (optional): lining unit = blueprint × liningScale% (e.g. 90 % of self);
   convert with same unit and add cutting wastage to lining purchase quantity.
9. **Size-wise allocation:** `pcs for size = round(orderQty × sizeRatio / sumRatios)`; each
   size's fabric = unit consumption × pcs/12 (knit) or × pcs (woven). Default ratio sets by
   garment group are in `references/garment-categories.json` (e.g. upper body
   XS:S:M:L:XL:XXL = 1:2:3:3:2:1).

### Worked example — T-Shirts (knit, kg/dozen)

Defaults: BL 70, CW 50, GSM 180; SA 1.5, HEM 2, EA_CW 5; WA 5 %; length shrink 3 %,
width shrink 2 %, marker efficiency 85 %, order 1,200 pcs:
`((70+2+1.5) × (50+5+1.5) × 2 × 12 × 180) / 1e7 = 1.794 kg/dozen` net blueprint;
× 1.0506 × 1.1765 × 1.05 = **2.328 kg/dozen**; base need 232.8 kg; +5 % buffer **244.46 kg**.
XS (1/12 of 1,200 = 100 pcs) = 19.4 kg.

## Quick calculators

- **DHU** = defects ÷ pieces checked × 100 (see `garment-quality-qc` skill).
- **Line efficiency** = produced minutes ÷ available minutes × 100 (bands in UI:
  <50 Poor, <65 Below average, <75 Average, <85 Good, ≥85 Excellent).
- **Fabric consumption (quick kg/pc)** =
  `L(cm) × W(cm) × GSM ÷ 1e7 ÷ (efficiency% / 100) × (1 + waste% / 100)`.
- **Capacity output** = `(machines × hours/day × 60 ÷ SMV) × efficiency% / 100` pieces/day;
  days to complete = `ceil(targetQty ÷ dailyOutput)`.
- **Break-even units** = `fixed cost ÷ (selling price − variable cost per pc)` (0 when
  contribution ≤ 0).
- **Profit margin %** = `((FOB price − total cost) ÷ FOB price) × 100`.

## FOB costing build-up

Full step-by-step chain (fabric, trims, embellishments, CM/finishing, commercial, export,
overhead, buffers, sample amortisation, target profit, buying commission, duty drawback, GST)
is in `references/fob-costing.md`. Key points:

- Fabric cost per piece = consumption × price × (1 + wastage%) × (1 + shrinkage%) (use the
  auto CAD consumption when mode = auto).
- Trims = qty × rate; embroidery = stitches/1000 × rate; screen print = qty × rate.
- Manufacturing = cutting + stitching + finishing(thread cutting + QC + washing if required +
  pressing) + packing.
- Overhead applies to fabric + trims + manufacturing; currency buffer and rework allowance
  apply to cost + commercial + export.
- Target FOB solves for buying commission and duty drawback on FOB:
  `FOB = costWithAdj × (1 + profit%) ÷ (1 − commission% × (1 + profit%) + drawback% × (1 + profit%))`,
  then add GST if applicable.

## TextileSuite cost-sheet and component formulas

Alternative, simpler convention (see `references/textilesuite-costing-formulas.md`):

- **Cost sheet to FOB:** `Fabric/pc = fabric cost × consumption × (1 + wastage%)`;
  `Direct = fabric + trims + processing + manufacturing + packaging + testing + inspection +
  transport`; `Overhead = Direct × OH%`; `Total = Direct + Overhead`;
  `Profit = Total × profit%`; `FOB = (Total + Profit) ÷ (1 − commission%)`;
  `Commission = FOB × commission%`; `Order value = FOB × qty`.
- **Quick FOB:** `Cost = (fabric + trims + CM + other) × (1 + OH%)`;
  `FOB = Cost × (1 + profit%) ÷ (1 − commission%)`.
- **CMT:** `CPM = operator cost/hr ÷ 60`; `Effective CPM = CPM ÷ efficiency%`;
  `Labour/pc = SMV × effective CPM`;
  `CMT = Labour × (1 + OH%) × (1 + margin%)`.
- **Trims:** item = qty/pc × rate; thread = thread m ÷ cone length × cone price;
  trims/pc = Σ items × (1 + wastage%).
- **Margin/markup:** `selling price = cost ÷ (1 − margin%)`; `margin% = profit ÷ price × 100`;
  `markup% = profit ÷ cost × 100`.
- **Packaging:** `carton/pc = (carton + tape) ÷ pcs/carton`;
  summary per piece + `cartons = ceil(qty ÷ pcs/carton)`.
- **Print:** `printing/pc = colours × rate × positions`;
  `screens/pc = colours × positions × screen charge ÷ qty`;
  `print/pc = (printing + screens) × (1 + reject%)`.
- **Embroidery:** `stitching = stitches ÷ 1000 × rate × positions`;
  `per piece = stitching + applique + digitizing ÷ qty`.
- **Washing:** `wash/pc = garment weight kg × (rate + chemicals)`;
  `total/pc = (wash + special process) × (1 + reject%)`.

For SMV/CMT capacity and workforce formulas use `garment-production-planning`; for
export/incoterm pricing use `textile-export-trade`. For SourceTrue's proprietary knit
consumption formula (`((Body + Sleeve + 4) × (Chest + 2) × GSM) ÷ 788`) and open-book BOM
audit method see `apparel-toolkits-and-sourcing`.

## GMMS context

- Costing: `src/lib/workflow/costing.ts` (`CostingSheet`, revisions/templates/lines),
  orders/quotations (`orders.ts`, `quotations.ts`), reports exports in `src/lib/reports/`
  and `src/app/api/workspaces/[workspaceId]/exports/costings`.
- Materials/quotes live in `materials.ts`; consumption helpers currently in
  `materials-calc.ts` (`computeDeliveryReconciliation`, quantity rounding). Keep new pure
  calculation helpers in a `*-calc.ts` file with unit tests.
- Schema changes belong in both `prisma/schema.prisma` and `prisma/schema.sqlite.prisma` plus
  a migration folder under `prisma/sqlite-migrations/`; scope queries with `withTenant` and
  audit important changes.

## References

- `references/fabric-consumption.md` — all 24 category formulas, defaults, cascade and
  allocation rules.
- `references/garment-categories.json` — machine-readable category definitions.
- `references/fob-costing.md` — complete FOB/CMT costing equations and breakdown.
- `references/textilesuite-costing-formulas.md` — TextileSuite cost sheet, CMT, trims,
  packaging, print, embroidery, washing and margin formulas.
- `scripts/consumption-calculator.mjs` — cascade calculator with the T-shirt worked example.
