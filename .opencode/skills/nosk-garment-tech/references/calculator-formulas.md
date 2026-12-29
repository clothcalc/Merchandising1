# NOSK.life calculator formulas reference

Source: NOSK.life / garmenteched.com Calculator Hub (118 calculators, fetched 29 Dec 2026).
Formulas are planning aids and depend on user-entered data; follow the buyer manual/licensed standard
and verify against factory methods before operational use.

## Costing

### CM (Cost of Making) (`costing-cm`)
CM = SMV × cost per minute ÷ (efficiency ÷ 100), then × (1 + overhead%) × (1 + profit%). CM is not Cost per Minute.

### Cost Breakdown Sheet (`costing-cost-breakdown-sheet`)
Cost breakdown total = Σ entered line amounts; displayed total reconciles every row.

### Cost per Minute (`costing-cost-per-minute`)
Cost per minute = total operating cost ÷ total available production minutes.

### Embroidery Cost (`costing-embroidery-cost`)
Cost per garment = (stitches ÷ 1,000 × rate per thousand) × (1 + reject allowance % ÷ 100) + setup cost ÷ order quantity.

### Fabric Consumption (`costing-fabric-consumption`)
Consumption (kg) = (body length ÷ 100) × (chest width ÷ 100) × 2 × GSM × (1 + wastage%) ÷ 1000. Method: knit body-panel estimate only.

### FOB Price (`costing-fob-price`)
FOB = (CM + fabric + trims + overhead) × (1 + margin%).

### Landed Cost (`costing-landed-cost`)
Landed = FOB × (1 + duty%) + freight + clearing.

### Print Cost (`costing-print-cost`)
Per-piece print cost = [(setup + screens × screen rate) ÷ order quantity + run cost] × (1 + reject allowance % ÷ 100).

### Profit Margin (`costing-profit-margin`)
Gross margin % = (selling price − cost) ÷ selling price × 100; markup % = (selling price − cost) ÷ cost × 100.

### SMV / SAM (`costing-smv-sam`)
SMV = observed time × (rating ÷ 100) × (1 + allowance ÷ 100).

### Thread Consumption (Costing) (`costing-thread-consumption`)
Thread metres = Σ[seam length × user-entered thread factor × (1 + allowance % ÷ 100)].

### Total Garment Cost (`costing-total-garment-cost`)
Total garment cost = Σ entered component costs.

### Trim Cost (`costing-trim-cost`)
Trim total = Σ[quantity × unit cost × (1 + waste % ÷ 100)].

### Wash Cost (`costing-wash-cost`)
Wash cost per garment = Σ entered batch cost lines ÷ good output.

## Fabric

### Consumption with Shrinkage & Wastage (`fabric-consumption-shrinkage-wastage`)
Adjusted consumption = base consumption × (1 + shrinkage % ÷ 100) × (1 + wastage % ÷ 100).

### Cutting Ratio (Fabric) (`fabric-cutting-ratio`)
Allocated quantity = Σ[floor(size quantity ÷ common ply factor) × common ply factor]; balance remains visible.

### Fabric Weight (`fabric-fabric-weight`)
Fabric weight (kg) = length (m) × width (m) × GSM (g/m²) ÷ 1,000.

### Fabric Yield (`fabric-fabric-yield`)
Fabric yield % = usable output ÷ issued input × 100.

### GSM (`fabric-gsm`)
GSM (g/m²) = specimen mass converted to grams ÷ [length converted to metres × width converted to metres].

### Marker Efficiency (Fabric) (`fabric-marker-efficiency`)
Marker efficiency % = pattern area ÷ marker area × 100.

### Open / Tube Width Conversion (`fabric-width-conversion`)
Converted width = source width × user-entered authorized conversion factor.

### Relaxation (`fabric-relaxation`)
Signed relaxation change % = (after − before) ÷ before × 100; a negative value is shrinkage (contraction) and a positive value is growth (extension).

### Roll Length (`fabric-roll-length`)
Roll length (m) = roll mass converted to grams ÷ [GSM (g/m²) × width converted to metres].

### Shrinkage (`fabric-shrinkage`)
Shrinkage (%) = (original length − after-wash length) ÷ original length × 100. Negative values indicate growth.

### Spreading Loss (`fabric-spreading-loss`)
Spreading loss % = Σ entered loss lengths ÷ issued length × 100.

## Industrial Engineering

### Capacity Study (`ie-capacity-study`)
Capacity = operators × working minutes × target efficiency ÷ garment SMV.

### CPH (`industrial-engineering-cph`)
Cycles per operator hour = completed cycles ÷ operator hours.

### DHU (End-of-Line) (`ie-dhu`)
DHU = defects ÷ units inspected × 100.

### Line Balancing (`ie-line-balancing`)
Balance efficiency (%) = total SMV ÷ (operations × bottleneck SMV) × 100.

### Line Efficiency (`ie-line-efficiency`)
Line efficiency (%) = earned minutes ÷ available minutes × 100.

### Machine Productivity (`ie-machine-productivity`)
Productivity = output units ÷ machine-hours.

### Manpower Requirement (`ie-manpower-requirement`)
Operators = target output × SAM ÷ (available minutes × efficiency ÷ 100).

### OEE (Overall Equipment Effectiveness) (`industrial-engineering-oee`)
OEE (%) = availability × performance × quality (each expressed as a percentage).

### Operator Efficiency (`industrial-engineering-operator-efficiency`)
Operator efficiency % = output × SAM ÷ attended minutes × 100.

### Pitch Time (`industrial-engineering-pitch-time`)
Pitch time (min/piece) = available line minutes ÷ required output.

### RFT (Right First Time) (`ie-rft`)
First-pass yield (%) = first-pass units ÷ inspected units × 100.

### SAM / SMV (`industrial-engineering-sam-smv`)
SAM = observed time × rating % ÷ 100 × (1 + allowance % ÷ 100); this uses an additive allowance convention.

### Takt Time (`industrial-engineering-takt-time`)
Takt time = available production minutes ÷ customer demand units.

### Target vs Actual (`industrial-engineering-target-vs-actual`)
Cumulative actual = Σ actual; variance = Σ actual − Σ target; attainment % = Σ actual ÷ Σ target × 100.

### WIP (`industrial-engineering-wip`)
Closing WIP = opening WIP + input − output.

## Washing & Denim

### Backstain Risk (`washing-denim-backstain-risk`)
Score = user-entered observation score × user-authorized weight; compare with user-authorized threshold.

### Chemical Consumption (`washing-denim-chemical-consumption`)
Chemical consumption (kg) = entered dose % ÷ 100 × entered batch mass basis (kg).

### Denim Weight Loss (`washing-denim-denim-weight-loss`)
Dry weight loss % = (before dry mass − after dry mass) ÷ before dry mass × 100.

### Enzyme % (`washing-denim-enzyme-pct`)
Enzyme % on dry mass = enzyme mass ÷ garment dry mass × 100.

### PP Spray (`washing-denim-pp-spray`)
Active used per piece = used volume × entered concentration % ÷ 100 ÷ pieces; loss = prepared − used.

### Shade Variation / Delta E (`washing-denim-shade-delta-e`)
CIE76 ΔE = √(ΔL² + Δa² + Δb²); weighted mode uses user-entered coordinate weights.

### Shrinkage After Wash (`washing-denim-shrinkage-after-wash`)
Signed change % = (after − before) ÷ before × 100; a negative value is shrinkage and a positive value is growth. The legacy knowledge-centre shrinkage calculator reports the opposite sign convention (shrinkage positive); read the label on each result.

### Stone Ratio (`washing-denim-stone-ratio`)
Stone ratio = stone mass ÷ garment dry mass.

### Wash Recipe Cost (`washing-denim-wash-recipe-cost`)
Wash recipe cost per garment = Σ entered cost lines ÷ good output.

### Whisker Template Size (`washing-denim-whisker-template`)
Template-to-waist ratio % = template width ÷ garment waist × 100.

## Sewing

### Bundle Size (`sewing-bundle-size`)
Whole bundle size = floor(WIP limit ÷ handling intervals).

### Machine RPM vs SPI (`sewing-rpm-vs-spi`)
Ideal seam feed (in/min) = machine RPM ÷ target stitches per inch.

### Needle Recommendation (`sewing-needle-recommendation`)
Compatibility = candidate needle is between the user-entered authorized minimum and maximum.

### Seam Allowance (`sewing-seam-allowance`)
Pass when |actual allowance − user-entered authorized specification| ≤ entered tolerance.

### Seam Strength (`sewing-seam-strength`)
Seam strength index = measured maximum seam force (N) ÷ seam length (mm), reported in N/mm; disposition compares that index with the user-entered minimum for the same index.

### SPI (`sewing-spi`)
SPI = stitch count ÷ measured seam length converted to inches.

### Thread Consumption (`sewing-thread-consumption`)
Thread metres = (seam length cm × consumption factor ÷ 100) × (1 + wastage%). Estimate — verify with a spool test.

## Cutting Room

### Cutting Capacity (`cutting-room-cutting-capacity`)
Cutting capacity = lays × plies per lay × pieces per ply.

### Cutting Ratio (`cutting-room-cutting-ratio`)
Plies = GCD(qtyS, qtyM, qtyL, qtyXL). Per-ply ratio = each size ÷ plies.

### End Bit (`cutting-room-end-bit`)
Usable end-bit total = Σ remainder length where entered classification is usable.

### Fabric Loss (`cutting-room-fabric-loss`)
Fabric loss % = [issued − cut − returned − usable remnant] ÷ issued × 100.

### Lay Height (`cutting-room-lay-height`)
Maximum plies = floor[min(authorized safe height ÷ compressed thickness, authorized maximum plies)].

### Marker Efficiency (`cutting-room-marker-efficiency`)
Marker efficiency (%) = total pattern area ÷ marker area × 100.

### Roll Mix Planning (`cutting-room-roll-mix-planning`)
Allocated length = min(Σ selected roll lengths, user-entered authorized demand); shortage = demand − allocated.

## Quality

### Advanced AQL Inspection (`quality-aql`)
Decision from buyer-authorised policy: pass a class when observed defects ≤ Ac; reject when observed defects ≥ Re (no official sampling table is embedded; values come from the licensed standard/buyer manual).

### Defect % (`quality-defect-pct`)
Defects per hundred units (DHU-basis) % = total defects ÷ inspected units × 100, and may exceed 100%; defective units % = defective units ÷ inspected units × 100, and cannot exceed 100%.

### DHU (Inspection) (`quality-dhu`)
DHU = defects ÷ units inspected × 100.

### DPMO (`quality-dpmo`)
DPMO = defects ÷ (units × opportunities per unit) × 1,000,000.

### Fit Approval (`quality-fit-approval`)
Pass only when every applicable recorded fit checkpoint passes.

### Inspection Sample Size (`quality-inspection-sample-size`)
Policy record = user-entered authorized sample size, Ac, and Re; no official standard table is calculated.

### Measurement Tolerance (Quality) (`quality-measurement-tolerance`)
Deviation = actual − spec; Pass when deviation ≤ plus tolerance and deviation ≥ −minus tolerance.

### RFT (Quality) (`quality-rft`)
First-pass yield (%) = first-pass units ÷ inspected units × 100.

### Shade Band Evaluation (`quality-shade-band`)
Average reading = Σ recorded readings ÷ reading count; grouping limits remain user-authorized.

### Sigma Level (`quality-sigma-level`)
Sigma (short-term) = 0.8406 + √(29.37 − 2.221 × ln(DPMO)). Long-term Zlt = Zst − 1.5.

### Size Set Approval (`quality-size-set-approval`)
Pass only when every applicable entered criterion passes; fail overrides incomplete.

## Merchandising

### Carton Measurement (`merchandising-carton-measurement`)
Carton volume (m³) = length × width × height after each dimension is converted to metres.

### CBM (`merchandising-cbm`)
Shipment CBM = length × width × height after metre conversion × carton quantity.

### Delivery Lead Time (`merchandising-delivery-lead-time`)
Delivery lead time days = task duration + dependency duration + explicit buffer.

### Freight Cost (`merchandising-freight-cost`)
Freight cost = selected actual, volumetric, or chargeable basis × user-entered rate; chargeable uses the higher entered basis.

### Order Quantity (`merchandising-order-quantity`)
Order quantity = Σ[base quantity × (1 + overage % ÷ 100)].

### PO Breakdown (`merchandising-po-breakdown`)
Allocated total = Σ line allocations; imbalance = PO quantity − allocated total; completion % = allocated ÷ PO × 100.

### Shipment Ratio (`merchandising-shipment-ratio`)
Whole allocated units = floor(total units ÷ Σ ratio) × Σ ratio; remainder = total units − allocated.

### Trim Card Consumption (`merchandising-trim-card-consumption`)
Trim requirement = usage per garment × order quantity × (1 + wastage % ÷ 100).

## Logistics & Packing

### Barcode Quantity (`logistics-packing-barcode-quantity`)
Barcode quantity = units × labels per unit × (1 + allowance % ÷ 100).

### Carton CBM (`logistics-packing-carton-cbm`)
Carton CBM = length × width × height after converting each dimension to metres.

### Container Loading (`logistics-packing-container-loading`)
Cartons by volume = floor(user-entered internal capacity × entered utilization % ÷ carton volume).

### Export Cost (`logistics-packing-export-cost`)
Export cost total = Σ entered charges; export cost per unit = total ÷ shipment units.

### Packing Ratio (`logistics-packing-packing-ratio`)
Cartons needed = ceil(total units ÷ units per carton); last-carton units = total units mod units per carton.

### Polybag Size (`logistics-packing-polybag-size`)
Polybag length = folded length + user-entered length clearance; width = folded width + entered width clearance.

## Finance & Commercial

### Bank Charge (`finance-commercial-bank-charge`)
Bank charge = Σ[user-entered basis × entered rate % ÷ 100 + flat charge], then entered tax is applied.

### Duty & Tax (`finance-commercial-duty-tax`)
Duty = user-entered customs value × entered duty rate % ÷ 100; tax = (customs value + duty) × entered tax rate % ÷ 100; total = duty + tax.

### Exchange Rate Impact (`finance-commercial-exchange-rate`)
Settlement impact in quoted currency = foreign amount × (settlement rate − base rate); positive is a higher quoted-currency settlement.

### Import Cost (`finance-commercial-import-cost`)
Import landed total = Σ entered cost lines; landed unit cost = landed total ÷ units.

### LC Cost (`finance-commercial-lc-cost`)
LC cost = Σ[user-entered charge base × entered bank rate % ÷ 100 + flat charge] × (1 + entered tax % ÷ 100).

### Profit Margin (Commercial) (`finance-commercial-profit-margin`)
Gross profit = revenue − cost; margin % = gross profit ÷ revenue × 100; markup % = gross profit ÷ cost × 100.

## Pattern & Fit

### Ease Allowance (`pattern-fit-ease-allowance`)
Ease allowance = garment measurement − body measurement.

### Fit Balance (`pattern-fit-fit-balance`)
Disposition passes only when every applicable user-defined balance checkpoint passes.

### Measurement Tolerance (Pattern) (`pattern-fit-measurement-tolerance`)
Pass when actual − graded spec is between −minus tolerance and +plus tolerance.

### Pattern Grading (`pattern-fit-pattern-grading`)
Graded measurement per row = base measurement + grade steps × user-entered increment.

### Shrinkage Adjustment (`pattern-fit-shrinkage-adjustment`)
Required pre-process dimension = target finished dimension ÷ (1 − shrinkage % ÷ 100).

## Lab Tests

### Bursting Strength (`lab-tests-bursting-strength`)
Mean bursting strength = Σ replicate values ÷ replicate count; compare with user-entered requirement.

### Color Fastness (`lab-tests-color-fastness`)
Disposition uses recorded method and user-entered requirement; no official grade is calculated from instrument signals.

### Fiber Composition (`lab-tests-fiber-composition`)
Composition total % = Σ entered component percentages; imbalance = 100 − total.

### Pilling (`lab-tests-pilling`)
Disposition uses the recorded observed grade against the user-entered requirement; no grade is inferred.

### Tear Strength (`lab-tests-tear-strength`)
Mean tear strength = Σ replicate values ÷ replicate count; compare with user-entered requirement.

## Sustainability

### Baseline Comparison (`sustainability-baseline-comparison`)
Signed change % = (current − baseline) ÷ baseline × 100; interpretation follows the entered lower-is-better direction.

### Carbon Footprint (`sustainability-carbon-footprint`)
Carbon estimate = Σ[activity quantity × user-entered emission factor]; per output = total ÷ good output.

### Chemical Impact (`sustainability-chemical-impact`)
Impact score = Σ[quantity × user-authorized impact weight].

### Energy Consumption (`sustainability-energy-consumption`)
Converted energy = Σ[source energy × user-entered factor]; per output = total ÷ good output.

### Water Consumption (`sustainability-water-consumption`)
Consumption per output = (withdrawal − discharge) ÷ good output; withdrawal and reuse are reported separately.

## AI (Advanced)

### Defect Classification & Pareto (`ai-defect-recognition`)
DHU = Σ defects ÷ inspected units × 100; largest-code share % = highest single defect-code count ÷ Σ defects × 100 (ASQ defect terminology: one unit may carry several defects).

### Fit & Measurement Checker (`ai-fit-checker`)
Deviation = measured − spec; the point passes when −tolerance(−) ≤ deviation ≤ tolerance(+). The result counts points outside tolerance.

### GSM from Swatch Mass (`ai-gsm-predictor`)
GSM (g/m²) = total specimen mass (g) ÷ (specimen area (cm²) × number of specimens) × 10,000. Ounces per square yard = GSM ÷ 33.906.

### Marker Efficiency & Utilisation (`ai-marker-optimizer`)
Marker area (m²) = marker length × usable width; marker efficiency % = total pattern area ÷ marker area × 100; fabric per garment (m) = marker length ÷ garments in the marker.

### Shade Band Analyzer (`ai-shade-band-analyzer`)
ΔE*ab (CIE 1976) = √(ΔL*² + Δa*² + Δb*²) per roll; a roll joins the approved band when ΔE*ab ≤ the accepted tolerance, otherwise it is banded separately.

### SMV from Element Time Study (`ai-smv-from-video`)
Basic time (s) = Σ(observed element time × rating ÷ 100); SMV (min) = basic time × (1 + allowance% ÷ 100) ÷ 60.

### Thread Consumption by Seam (`ai-thread-predictor`)
Thread per garment (m) = Σ(seam length cm × stitch-type thread factor) ÷ 100 × (1 + wastage% ÷ 100).

### Wash Recipe Dosing (`ai-wash-recipe-optimizer`)
Bath volume (L) = dry load (kg) × liquor ratio (L/kg); chemical charge (kg) = bath volume × dose (g/L) ÷ 1,000; chemical cost per garment = charge × price ÷ garments in the load.
