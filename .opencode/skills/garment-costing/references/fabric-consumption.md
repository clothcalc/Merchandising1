# Fabric consumption formulas reference

Source basis: GarmentCalc (garmentcalc.ami-kr-sin.workers.dev/formulas), advanced CAD fabric
consumption workspace and quick calculators. Values are estimates; verify against the actual
pattern/marker.

## Variables

Measurements in cm unless noted; fabric width in inches; GSM g/m²; WA/eff/shrink in %.

Common allowances/defaults (category overrides in `garment-categories.json`):
- `SA` seam allowance 1–1.5, `HEM` bottom hem 2–4, `SLH` sleeve hem 1.5,
  `EA_CW` chest/bust ease 1–6, `EA_BCP` bicep ease 2–4, `EA_HW` hip ease 1–3; plus category
  specific `SL`, `SHW`, `BCP`, `NK`, `CFL`, `CFW`, `PLK`, `KALI`, `YOKE`, `DART`, `RISE_F`,
  `RISE_B`, `GUSSET`, `LEG`, etc.
- `FabWidth` fabric roll width (inches), `GSM`, `WA` cutting wastage %, length/width shrinkage
  %, marker efficiency %, order qty, size ratio breakdown.

## Formula patterns (24 categories)

**Knit — kg/dozen** (`/ 10,000,000`, includes `× 12 × GSM`):
- Body only: `((BL + HEM + SA) × (CW + EA_CW + SA) × 2 × 12 × GSM) / 1e7 × (1 + WA/100)`
  — T-Shirts, Tank Tops & Crop Tops, Activewear Performance Wear.
- Body + sleeves: `((BL + SL + SA) × (CW + EA_CW + SA) × 2 × 12 × GSM) / 1e7 × (1 + WA/100)`
  — Sweaters & Knitwear, Sweatshirts & Hoodies, Loungewear, Thermals, Sports Apparel.
- Lower body / leggings: `((PL + SA) × (HW + EA_HW + SA) × 4 × 12 × GSM) / 1e7 × (1 + WA/100)`.
- Underwear: `((RISE_F + RISE_B + SA) × (HW + EA_HW + SA) × 2 × 12 × GSM) / 1e7 × (1 + WA/100)`.
- Swimwear: `((BL + SA) × (CW + EA_CW + SA) × 2 × 12 × GSM) / 1e7 × (1 + WA/100)`.

**Woven — yards/piece** (`/ (FabWidth × 36) × (1 + WA/100)`):
- Sleeved body: `(((BL + HEM + SA) + (SL + SA)) × (CW + EA_CW + SA) × 2) / (FabWidth × 36)`
  — Shirts, Blouses & Tunics, Dresses, Jackets, Coats, Kurtas, Women's Ethnic.
- Jumpsuits & Rompers: `((((BL + LEG_L) + HEM + SA) + (SL + SA)) × (CW + EA_CW + SA) × 2) / (FabWidth × 36)`.
- Bottoms (jeans/trousers/shorts): `((PL + HEM + SA) × (HW + EA_HW + SA) × 4) / (FabWidth × 36)`.
- Skirts: `((SkirtL + HEM + SA) × (HW + EA_HW + SA) × 2) / (FabWidth × 36)`.
- Suits & Sets: `(((BL+HEM+SA)+(SL+SA))×(CW+EA_CW+SA)×2 + ((PL+HEM+SA)×(HW+EA_HW+SA)×4)) / (FabWidth × 36)`.

Exact per-category formulas, default measurements, allowances, GSM/width/wastage and valid
variable names are in `garment-categories.json` (24 categories across Upper Body Wear, Lower
Body Wear, Full-Body/1-Piece, Outerwear, Innerwear/Sleepwear, Activewear, Ethnic Wear,
Swimwear).

## Cascade math (advanced workspace)

Evaluate category formula with `WA = 0` → blueprint `oe` (net CAD envelope).
- shrinkage factor `Ee = (1 + L%/100) × (1 + W%/100)`
- efficiency factor `we = 100 / eff%`
- wastage `Le = WA%` (default from category if not explicitly set)

`unitConsumption = oe × Ee × we × (1 + Le/100)`

- Order totals: `orderBase = unitConsumption × (orderQty/12)` for kg/dozen, or
  `× orderQty` for yards/piece.
- Buffer: `allowed = orderBase × 1.05` (+5% buffer).
- Lining: `liningUnit = oe × (liningScale%/100)`; convert same way; add cutting wastage:
  `liningPurchase = liningTotal × (1 + Le/100)`.
- Size split: `sizePcs = round(orderQty × ratio / sumRatios)`; `sizeFabric = unitConsumption × sizePcs/12` (knit) or `× sizePcs` (woven).
- Default size ratios (in JSON): Upper Body XS:S:M:L:XL:XXL = 1:2:3:3:2:1; Lower Body
  28:30:32:34:36:38 = 1:2:3:3:2:1; Full-Body, Activewear, Swimwear XS:S:M:L:XL = 1:2:3:3:2;
  Outerwear, Ethnic S:M:L:XL:XXL = 2:3:3:2:1; Innerwear/Sleepwear S:M:L:XL = 2:3:3:2.
- Validation warnings: tiny/zero pattern length (<20 cm), narrow width (<15 cm), zero woven
  width, shrinkage >12%, marker efficiency <65%.

## Quick calculator formulas

- **Fabric consumption (kg/pc):**
  `L(cm) × W(cm) × GSM / 1e7 / (eff% / 100) × (1 + waste% / 100)`
  (eff default 100 if blank).
- **DHU** = defects / pieces checked × 100 (colours: <1 green, ≤3 amber, >3 red).
- **Line efficiency** = produced min / available min × 100 (bands: <50 Poor, <65 Below
  Average, <75 Average, <85 Good, ≥85 Excellent).
- **Capacity output** = `(machines × hours/day × 60 / SMV) × (efficiency% / 100)` pcs/day;
  `days = ceil(targetQty / dailyOutput)`.
- **Break-even units** = fixed cost / (selling price − variable cost/pc); 0 if price ≤ variable.
- **Profit margin %** = `((FOB price − total cost) / FOB price) × 100`.

## Worked example (T-Shirts)

| Step | Value |
| --- | --- |
| Blueprint `((70+2+1.5)×(50+5+1.5)×2×12×180)/1e7` | 1.794 kg/dozen |
| Shrinkage 3 % L, 2 % W → ×1.0506 | |
| Marker efficiency 85 % → ÷0.85 (×1.1765) | |
| Wastage 5 % → ×1.05 | 2.328 kg/dozen |
| Order 1,200 pcs = 100 dozen | 232.8 kg base |
| +5 % buffer | 244.46 kg |
| XS 100 pcs (ratio 1/12) | 19.4 kg |
