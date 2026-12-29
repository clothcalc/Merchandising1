# Apparel Diary tools & guides reference

Source: appareldiary.com (fetched 29 Dec 2026). Site hosts 358 published articles across six
verticals (Garments & Textile 230, Operations Research 42, Factory Analytics & ERP 28, Apparel
Supply Chain 21, Mill Utilities & Machinery 25, Compliance & Sustainability 12) and 11 free
factory calculators with formulas/worked examples, open-access Excel workbooks and tests
(CC BY 4.0 / MIT for workbooks; articles CC BY-NC 4.0). Raw scrape in
`apparel-diary-tools.json`.

## Calculators

### SMV / CM cost (`/tools/smv-cm-cost`)

- Time study: `SMV = observed time × (rating ÷ 100) × (1 + allowance ÷ 100)` (equivalently
  basic time = observed × rating%, add allowance). 45 s = 0.75 min at 100% rating + 15%
  allowance = 0.863 min.
- CM: `CM = SMV × cost per minute`; CPM from line cost ÷ earned minutes; monthly line cost
  includes wages, benefits, supervision and allocated overhead; uses operators, working days,
  shift hours, line efficiency. Same number for SAM and SMV (label convention differs).
- Related guides: SAH calculation, garment costing/CPM/CM, landed cost & CMT (FOB to LDP),
  quotation preparation.

### AQL 2.5 (`/tools/aql-sampling`)

- Uses ISO 2859-1 / ANSI/ASQ Z1.4 Table I (code letters) and Table II-A (single sampling,
  normal inspection, levels I–III, AQL 0.65–6.5); no automatic switching rules; includes
  OC risk (producer/consumer risk, binomial) in workbook (DHU, defective%, DPPM, DPMO
  comparison).
- Guides: AQL 2.5 inspection chart, garment sample types (what each approval proves), buyer
  audit preparation (AQL, traceability, CAPA).

### Line efficiency (`/tools/line-efficiency`)

- `earned standard minutes = good pieces × SMV`;
  `available minutes = operators × working minutes`;
  `efficiency% = earned standard minutes ÷ available minutes × 100`.
- Define "available" explicitly (operators incl. helpers counted in SMV; 8 h = 480 min).

### Production target (`/tools/production-target`)

- Daily/hourly line targets from manpower, hours, SMV and planned efficiency; formula family
  `hourly = operators × 60 × efficiency% ÷ SMV`; `daily = hourly × hours`.

### Required manpower (`/tools/manpower-requirement`)

- Reverses target: `operators = target output × SMV ÷ (hours × 60 × efficiency%)` (rounded
  up; helpers counted consistently with SMV).

### Fabric GSM (`/tools/fabric-gsm`)

- `GSM = sample weight (g) × 10,000 ÷ sample area (cm²)`; 100 cm² cutter → weight × 100;
  oz/yd² = GSM ÷ 33.906 (≈ GSM × 0.029494).
- Roll weight reconciliation guidance (usable width/length vs actual, sampling vs calibration
  discrepancies).

### Fabric length / weight (`/tools/fabric-length-weight`)

- `kg = length(m) × width(m) × GSM ÷ 1000`; reverse for metres from kg; yards = metres ÷
  0.9144.

### Fabric consumption (`/tools/fabric-consumption`)

- Marker method: `net = marker length ÷ garments in marker` (marker may contain all parts).
- Shrinkage when marker excludes it: `with shrinkage = net ÷ (1 − shrinkage fraction)`
  (enter 3% as 0.03; leave 0 if pattern already includes it).
- Wastage: `total = with shrinkage × (1 + wastage fraction)`.
- `grams/piece = total m × width(m) × GSM`.
- Example: 6.0 m marker / 4 garments = 1.5 m; +3% wastage = 1.545 m; with 3% shrinkage
  = 1.5 ÷ 0.97 × 1.03 = 1.593 m; dozen ×12 = 18.54 / 19.11 m.

### Fabric shrinkage (`/tools/fabric-shrinkage`)

- Per ISO 3759 / ISO 5077 / AATCC 135: length/width dimensional change after wash; negative
  = growth; area shrinkage and cut-size/pattern allowance; test specimens and conditioning.
- Related guide: fabric shrinkage testing and pattern allowance; cuttable vs nominal width.

### DHU / defective % (`/tools/dhu-defect-rate`)

- `DHU = total defects ÷ pieces inspected × 100`; `defective% = defective pieces ÷ pieces
  inspected × 100`; first-pass yield; DPPM/DPMO comparison; Pareto of defects & rework
  minutes; first-pass/rolled throughput yield.

### Yarn count converter (`/tools/yarn-count-converter`)

- All conversions via tex pivot: `tex = 590.5 ÷ Ne = 1000 ÷ Nm = dtex ÷ 10 = denier ÷ 9`;
  folded yarn: resultant tex = singles tex × plies; indirect count falls (2/40s Ne = 20s Ne).
- Woven GSM approximation: `GSM ≈ (EPI ÷ warp Ne + PPI ÷ weft Ne) × 25.6` (grey woven
  estimate; check with measured GSM).

## Guides / article topics

- Quality assurance: fabric GSM testing & roll weight, fabric roll acceptance, moisture regain.
- Apparel production: RMG cutting process stage-by-stage control, seamless underwear, stretch
  lace cutting/yield, bra pattern grading, petite/maternity/plus fit, rainwear condensation,
  cold-weather layering, kanban cutting-to-sewing handoff.
- Industrial engineering: SMV calculation, cost per minute/CM price, DHU economics, line
  balancing with linear programming, Johnson's rule sequencing.
- Operations research: LP, inventory/supply chain, queuing (lab tests, machine repair),
  scheduling, decision analysis, knapsack maintenance selection, facility location, max flow.
- Factory analytics/ERP: KPI dashboard design rules, lab turnaround dashboard, GS1 EPCIS
  traceability events, ERP integration idempotency, sample approval dashboards.
- Supply chain / packaging: HTS codes & chief weight duty rule, size availability/weeks of
  supply, brand/sourcing case studies.
- Mill utilities: compressed air/pumps, boiler capacity/steam demand, generator dispatch,
  power factor correction, spare-parts stocking, bra hardware testing.
- Compliance & sustainability: high-visibility clothing classes, access control/ERP security,
  backup/disaster recovery testing, sleepwear flammability, visitor management.
