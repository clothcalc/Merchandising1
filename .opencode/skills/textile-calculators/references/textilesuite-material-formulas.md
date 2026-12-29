# TextileSuite material, fabric and yarn formulas

Source basis: TextileSuite (textilesuite.com/textile-formulas, checked against worked
examples 17 Oct 2026). Planning arithmetic; confirm against measured samples/lab reports.

## Unit conversions

| Quantity | Formula |
| --- | --- |
| Length | metres = yards × 0.9144 |
| Width | cm = inches × 2.54 |
| Weight | lb = kg × 2.20462 |
| Fabric weight | oz/yd² = GSM × 0.029494 (≈ GSM ÷ 33.906) |
| Linear fabric weight | GLM (g per linear metre) = GSM × width (m) |
| Yarn Ne ↔ Tex | Tex = 590.5 ÷ Ne |
| Yarn Ne ↔ Nm | Nm = Ne × 1.6934 |
| Yarn Tex ↔ Denier | Denier = Tex × 9 |

## GSM and fabric weight

- `Sample area (m²) = Length (m) × Width (m)`
- `GSM = Sample weight (g) ÷ Sample area (m²)`
- `GSM = weight of 100 cm² cutter disc (g) × 100`
- `oz/yd² = GSM × 0.029494`
- `Area = Width (m) × Length (m)`; `Weight (kg) = Area × GSM ÷ 1000`
- `Total weight = Weight per piece × Pieces`; `Pounds = kg × 2.20462`

## GSM ↔ GLM

- `GLM = GSM × Width (m)`
- `KG per metre = GLM ÷ 1000`
- `KG per 100 m = KG per metre × 100`
- `Total weight = KG per metre × Length (m)`
- `GSM = GLM ÷ Width (m)`
- `Metres per kg = 1000 ÷ GLM`

## Fabric width

- `cm = inches × 2.54`
- `inches = cm ÷ 2.54`
- `Cuttable width = full width − selvedge (both sides)`

## Fabric cost (mill kg price → per metre/yard)

- `GLM (g/m) = GSM × Width (m)`
- `Cost per kg = (Price + Processing + Dyeing + Finishing + Other) × (1 + Margin%)`
- `Wastage-adjusted/kg = Cost per kg × (1 + Wastage%)`
- `Cost per metre = Wastage-adjusted/kg × GLM ÷ 1000`
- `Cost per yard = Cost per metre × 0.9144`

## Fabric consumption (marker method)

- `Base = marker length ÷ garments per marker`
- `With wastage = Base × (1 + wastage% ÷ 100)`
- `Final = With wastage × (1 + allowance% ÷ 100)`
- `Total fabric = Final × order quantity`
- `Yards = metres ÷ 0.9144`
- `Weight (kg) = total m × width(m) × GSM ÷ 1000`

(For pattern-level CAD consumption by garment category, see the `garment-costing` skill.)

## Fabric wastage / requirement / rolls

- `Fabric used = garments × consumption`; `Wastage = fabric issued − fabric used`;
  `Wastage% = wastage ÷ fabric issued × 100`; `Wastage cost = wastage × price/metre`.
- `Garments to cut = order qty × (1 + excess%)`; `Net fabric = garments to cut × consumption`;
  `Fabric to book = net × (1 + wastage%) × (1 + shrinkage%)`.
- `Rolls = ceil(fabric required ÷ roll length)`;
  `Roll weight = roll length × width(m) × GSM ÷ 1000`.

(Full requirement/roll detail is also in the `garment-production-planning` skill.)

## Yarn count conversions

- `Tex = 590.5 ÷ Ne = 1000 ÷ Nm = Denier ÷ 9`
- `Ne = 590.5 ÷ Tex = Nm × 0.5905`
- `Nm = 1000 ÷ Tex = Ne × 1.6934`
- `Denier = Tex × 9 = 5315 ÷ Ne`
- `dtex = Tex × 10`; `ktex = Tex ÷ 1000`
- `DPF (denier per filament) = Denier ÷ Filaments`

Direct counts (Tex, dtex, Denier) rise with yarn thickness; indirect counts (Ne, Nm) fall.

## Yarn consumption

Losses are shares of input, so divide by `(1 − loss%)`, not multiply by `(1 + loss%)`:

- `Finished fabric = Qty × Weight × (1 + Cutting%)`
- `Greige fabric = Finished ÷ (1 − Process loss%)`
- `Yarn = Greige ÷ (1 − Knitting loss%)`

## Yarn cost

- `Purchase cost = Price × kg + Freight × kg + Tax% × Yarn value`
- `Landed / kg = Purchase cost ÷ kg`
- `Effective / kg = Purchase cost ÷ (kg × (1 − Wastage%))`
