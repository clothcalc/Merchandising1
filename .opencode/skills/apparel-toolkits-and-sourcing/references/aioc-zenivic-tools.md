# AIOC (All In One Concepts / Zenivic) tools reference

Source: zenivic.com/tools → AIOC garment & textile professional resource hub (fetched 29 Dec
2026). 55 free client-side calculators in 6 domains; formulas/methods and caveats from each
tool page are captured in `aioc-tools.json`. Also offers HS code finder, 110-term glossary,
free downloads, academy tracks (garment merchandising masterclass, commercial management
A–Z, IE department).

## Domain counts

Fabric & Textile 7 · Production & IE 15 · Commercial & Shipping 14 · Order & Merchandising 7
· Costing & Business 10 · Quality & Inspection 2.

## Fabric & textile

- **GSM calculator:** `GSM = weight(g) × 10,000 ÷ area(cm²)`; 100 cm² cutter → weight × 100;
  compare against tech pack tolerance (typically ±3–5%).
- **Fabric consumption:** `area/pc(m²) = usable width(cm) × consumption length(pc)(cm) ÷
  10,000`; `weight/pc(g) = area × GSM`; total order weight from pieces; marker length ÷
  garments per marker; quote-stage body estimate differs from marker booking.
- **GSM ↔ oz/yd² & kg↔m:** `oz/yd² = GSM ÷ 33.906`; `GSM = oz/yd² × 33.906`;
  `g/yd² = GSM × 0.8361`; `GLM = GSM × width(m)`; `metres/kg = 1000 ÷ GLM`;
  `kg = metres × width(m) × GSM ÷ 1000`.
- **Yarn count:** `Nm = Ne × 1.693`; `Ne = Nm ÷ 1.693`; `Tex = 590.5 ÷ Ne`;
  `Ne = 590.5 ÷ Tex`; `Denier = 5315 ÷ Ne`; `Ne = 5315 ÷ Denier`.
- **Fabric shrinkage:** `shrinkage% = (before − after) ÷ before × 100`;
  `area shrinkage% = 100 × [1 − (1 − L%/100)(1 − W%/100)]`;
  `cut size = finished size ÷ (1 − shrinkage% / 100)`; negative = growth.
- **Fabric cost per garment:** `fabric cost/pc = consumption (kg/pc) × price ($/kg)`;
  `per dozen = per pc × 12` (fabric line only, not total garment cost).
- **Thread consumption:** `net thread/garment = Σ(seam metres × stitch-type ratio)`;
  `gross = net × (1 + wastage% / 100)`; `total = gross × order qty`; convert to cones by
  metres per cone. Example stitch ratios: single-needle lockstitch ≈2.5; 3-thread overlock
  ≈14; 5-thread safety ≈18; 4-thread mock safety 18.0 vs Coats 514 class nuance — confirm
  from seam spec (7 stitches/cm reference).

## Production & IE

- **Production target:** `hourly = [(manpower × 60) × efficiency%/100] ÷ SMV`;
  `daily = hourly × working hours`.
- **Daily production target:** `daily = [(operators × shift hours × 60) ÷ SMV] ×
  target efficiency%; target efficiency usually 70–80% for established lines.
- **Line efficiency:** `earned standard minutes = pieces × SMV`;
  `available minutes = manpower × working minutes`; `efficiency% = earned ÷ available × 100`.
- **Line capacity:** `capacity = (operators × shift hours × 60 ÷ SMV) × efficiency%/100`.
- **Factory production capacity:** per-line hourly as above; `daily total = per-line hourly ×
  working hours × number of lines` (assumes same SMV/efficiency/manpower; real lines vary).
- **Manpower:** `required = (target output × SMV) ÷ (working minutes × efficiency%/100)`,
  rounded up.
- **Machine capacity:** `machine capacity = (machines × shift hours × 60 × utilization%/100)
  ÷ operation SMV` (utilization often ~85%; use operation SMV, not garment SMV; compare all
  operations, lowest is bottleneck).
- **SMV:** observed time × rating% × (1 + allowance%); standard time includes personal,
  fatigue and small delay allowances; use consistent method/conditions.
- **SMV & SAH capacity:** `piece capacity = (available SAH × 60 × efficiency%/100) ÷ style
  SMV`; SAH = operators × working hours (labour capacity across styles).
- **Pitch/line balancing:** `pitch time = total garment SMV ÷ operators`;
  `balance efficiency% = total SMV ÷ (operators × bottleneck cycle time) × 100`; bottleneck
  caps output (e.g. 0.5 min → 120 pcs/hr max); RPW/COMSOAL/Yamazumi methods in guide.
- **Efficiency loss & downtime cost:** `efficiency loss% = max(0, target − actual)`;
  `available minutes = operators × shift hours × 60`;
  `lost standard minutes = available × loss%`; loss cost = lost minutes × cost/min (never
  negative; over-performance = zero loss).
- **Target vs actual:** `variance pcs = actual − target`; `variance% = variance ÷ target ×
  100`; `achievement% = actual ÷ target × 100`.
- **Production achievement%:** `actual ÷ target × 100`; built-in bands flag critical
  shortfall for supervisor response during shift.
- **Takt & cycle time:** `takt time = available seconds ÷ customer demand pieces`; any
  operation cycle > takt is a bottleneck by definition; split/staff/simplify.
- **WIP estimator:** `WIP holding days = WIP pieces ÷ daily output rate`;
  `WIP value = WIP pieces × FOB/piece`.
- **OEE:** `OEE% = availability% × performance% × quality%`.
- **Operator efficiency / RJT/DHU** covered in other categories; see NOSK skill for RFT/OEE
  details.

## Commercial & shipping

- **CBM:** `CBM/carton = L × W × H (cm) ÷ 1,000,000`; `total CBM = carton CBM × cartons`;
  `CFT = CBM × 35.3147`; volumetric weight by mode (air divisor 6000 cm³/kg;
  sea/express per carrier) and chargeable weight = max(actual, volumetric).
- **CFT:** `CFT/carton = L(in) × W(in) × H(in) ÷ 1728`; total = × cartons.
- **Carton volume:** single carton CBM/CFT.
- **Total shipment volume:** per-carton-size rows; `row CBM = carton CBM × count`;
  total CBM = sum rows; total CFT = total CBM × 35.3147 (do not average carton sizes).
- **Total cartons:** `ceil(order qty ÷ pieces per carton)`.
- **Container loading:** `cartons by volume = floor(usable CBM ÷ carton CBM)`;
  `cartons by weight = floor(max payload kg ÷ carton kg)`; use lower; enter authorised
  container capacity/utilization (typical usable 20ft ~33 CBM/25,000–28,000 kg; 40ft ~67 CBM;
  40HC ~76 CBM/26,500 kg; 45HC ~86 CBM/27,500 kg — verify with carrier).
- **Shipment date:** `ex-factory date = start date + total lead time days`.
- **Lead time & TNA:** `total lead time = lab dip days + max(fabric sourcing, trim sourcing)
  + bulk sewing days + finishing days + buffer days + transit days`;
  `sewing days = ceil(order qty ÷ (line daily output × lines))`; backwards planning to TNA
  milestones.
- **Working days:** calendar days inclusive minus weekend/non-working days per schedule
  (5-day/6-day week); plan capacity over working days.
- **Calendar days:** target date = base date ± N calendar days; shows weekday so weekend
  landings visible (move by hand; doesn't auto-adjust weekends).
- **Date difference:** `days = end date − start date` (add 1 if inclusive boundary count
  required); used to check milestone elapsed vs TNA plan.
- **Freight cost per piece:** `freight/pc = total freight ÷ total pieces`;
  `freight/carton = total freight ÷ total cartons` (simple allocation; not weighted by
  style/size/weight — limitation for mixed shipments).
- **Carton gross & volumetric weight:** `gross kg = (net g/pc × pcs/carton + tare g) ÷ 1000`;
  `volumetric kg (air) = L×W×H cm ÷ 6000`; `chargeable kg = max(gross, volumetric)`.
- **Duty & tariff estimator:** `CIF = FOB + freight + insurance`; `duty = CIF × duty rate`;
  `landed = CIF + duty`; rates entered by user (not legal advice; verify HS code).
- **HS code finder** available separately on AIOC.

## Order & merchandising

- **Planned cutting order quantity:** `cutting qty = order qty × (1 + cutting wastage%/100)`
  (typically 2–5% extra to cover rejects, print/embroidery defects, fabric flaws).
- **Size breakdown & ratio:** `size qty = total order qty × (size ratio ÷ sum of ratios)`.
- **Order shortage & excess:** `variance pcs = actual packed − PO target`;
  `variance% = variance ÷ PO target × 100`; compare against buyer tolerance and calculate
  revenue impact.
- **Cutting room fabric wastage:** `(issued fabric weight − net cut panel weight) ÷ issued
  fabric weight × 100`; cost loss from scrap value.
- **Garment rejection & rejection %:** `scrap% = scrap ÷ total inspected × 100`;
  `rework% = reworkable ÷ inspected × 100`; `total defect% = (scrap + reworkable) ÷
  inspected × 100`; `FPY% = 100 − total defect%`;
  `final yield% = (inspected − scrap) ÷ inspected × 100`;
  `cost per good piece = cost per piece started ÷ (1 − rejection%/100)`;
  `DHU = total defects ÷ inspected × 100`. All rates divide by total inspected (never
  accepted pieces; 50/1000 = 5.0%, not 50/950 = 5.26%).
- **Sample fabric consumption:** `total sample fabric kg = unit garment consumption kg ×
  number of samples × (1 + sample wastage%/100)`; sample wastage typically 10–15% vs 2–3%
  bulk (Proto, Fit, SMS, Size Set, PP samples).
- **Fabric booking:** `total booking = [(order qty ÷ 12) × consumption per dozen] ×
  (1 + process/dyeing wastage%/100)`.

## Costing & business

- **FOB costing:** `FOB = direct costs (fabric + trims + CM + printing/embroidery + wash) ×
  (1 + commercial%/100) × (1 + profit margin%/100)`.
- **Cost per minute (CPM):** `available minutes = operators × working days × shift minutes`;
  `earned minutes = available × line efficiency`;
  `CPM at 100% = total monthly factory cost ÷ available minutes`;
  `CPM at target efficiency = total cost ÷ earned minutes`;
  `CM/pc = garment SMV × CPM at target efficiency`; `CM/dozen = × 12`. Use one convention
  (CPM target = CPM100 ÷ efficiency, so CM = SMV × CPM100 ÷ efficiency; never both).
- **CM:** `CM/pc = daily sewing line running cost ÷ daily target output`;
  `CM/dozen = × 12` (line cost includes labour, depreciation, rent, overheads).
- **Garment costing sheet:** `total cost = shell fabric + lining + trims + packing + CM +
  wash/finish + testing`; `FOB = total cost × (1 + commission%/100) × (1 + net profit%/100)`.
- **CIF:** `CIF price = FOB unit price + ocean freight per piece + marine insurance per
  piece` (port-to-port, not landed cost; use CIP for air/multimodal).
- **C&F (CFR):** `C&F = FOB unit price + ocean/air freight per piece` (buyer arranges
  insurance).
- **Profit margin/markup:** `margin% = (FOB − total cost) ÷ FOB × 100`;
  `markup% = (FOB − total cost) ÷ total cost × 100`.
- **Commercial & bank charges:** `total commercial cost = order FOB × LC commission% +
  order FOB × bank interest% + freight forwarding/clearing fees`.
- **Break-even volume:** `break-even pcs = monthly fixed factory overhead ÷ (FOB price −
  variable material cost/pc)`; `break-even revenue = volume × FOB`.
- **Fabric cost share:** `fabric share% = fabric cost/pc ÷ FOB price × 100` (typical
  fabric 50–70% of garment cost).

## Quality & inspection

- **AQL sampling calculator:** ISO 2859-1/ANSI Z1.4 single-sampling normal inspection: code
  letter from lot size/level, sample size and Ac/Re by class; see `garment-quality-qc`
  skill for full tables.
- **Compliance audit checklist:** 48-point buyer audit checklist — documents, labour, fire
  safety, building safety and more; severity-weighted verdicts and printable report
  (self-audit only, not certification).
