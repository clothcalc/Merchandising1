---
name: Garment Production Planning
description: Calculate SMV, CMT cost, line efficiency, hourly/daily/weekly/monthly production capacity, manpower, machine requirements, marker efficiency, cutting wastage and fabric requirement/rolls. Use for apparel IE, line loading, capacity planning, production targets or GMMS production/TNA work.
---

# Garment Production Planning

Industrial-engineering formulas for sewing lines and cutting rooms (collected from
TextileSuite, textilesuite.com/textile-formulas). Planning estimates only: confirm SMV with
time study, efficiency with floor history and fabric specs with lab tests.

## Core production formulas

- **SMV:** `Basic time = observed time × rating% / 100`;
  `SMV = Basic time × (1 + allowance% / 100)`.
  `Output/hour = 60 ÷ SMV × efficiency% / 100`.
- **Line efficiency:** `Produced minutes = Output × SMV`;
  `Available minutes = Operators × Hours × 60`;
  `Efficiency% = Produced ÷ Available × 100`.
- **CMT / labour:** `CPM = operator cost per hour ÷ 60`;
  `Effective CPM = CPM ÷ (efficiency% / 100)`; `Labour/piece = SMV × Effective CPM`;
  `CMT = Labour × (1 + overhead%) × (1 + margin%)`;
  `Operators required = Target × SMV ÷ (Hours × 60 × efficiency/100)`.
- **Production capacity:**
  `Hourly capacity = Operators × 60 × efficiency% ÷ SMV`;
  `Daily = Hourly × working hours`; `Weekly = Daily × days/week`;
  `Monthly = Daily × days/month`.
- **Daily production:** `Hourly/line = Operators × 60 × efficiency% ÷ SMV`;
  `Daily/line = Hourly × hours`; `Days = Order qty ÷ (Daily/line × lines)`.
- **Manpower:** `Operators = Target × SMV ÷ (Hours × 60 × efficiency%)`;
  with absenteeism `Operators ÷ (1 − absenteeism%)`; `Helpers = Operators × helper ratio`.
- **Machine requirement (per machine type):**
  `Hourly target = Daily target ÷ Hours`;
  `Machines = Hourly target × SMV(type) ÷ (60 × efficiency%)`;
  add `spare = working × spare%`.
- **Marker efficiency:** `Marker area = marker length × marker width`;
  `Efficiency% = pattern area ÷ marker area × 100`; `Waste% = 100 − efficiency`;
  `Consumption = marker length ÷ garments in marker`.
- **Fabric consumption from marker:**
  `Base = marker length ÷ garments/marker`;
  `With wastage = Base × (1 + wastage% / 100)`;
  `Final = With wastage × (1 + allowance% / 100)`;
  `Total fabric = Final × order qty`; `Weight (kg) = total m × width(m) × GSM ÷ 1000`.
- **Fabric requirement/booking:**
  `Garments to cut = order qty × (1 + excess%)`;
  `Net fabric = garments to cut × consumption`;
  `Fabric to book = Net × (1 + wastage%) × (1 + shrinkage%)`;
  `Rolls = ceil(fabric required ÷ roll length)`;
  `Roll weight = roll length × width(m) × GSM ÷ 1000`.
- **Cutting wastage reconciliation:** `Fabric in markers = lay length × plies`;
  `End loss = end loss per ply × plies`;
  `Cutting wastage% = (issued − fabric in markers) ÷ issued × 100`;
  `Actual consumption = issued ÷ garments cut`.
- Related: fabric wastage `(issued − garments × consumption) ÷ issued × 100`;
  cost of waste = waste quantity × price/metre. DHU/quality metrics live in
  `garment-quality-qc`; CMT/FOB pricing details in `garment-costing`.

## Worked sanity checks

- SMV: observed 1.0 min, rating 100 %, allowance 20 % → basic 1.0 min, SMV 1.2 min;
  60 ÷ 1.2 = 50 pcs/hr at 100 % efficiency.
- Capacity: 20 operators × 60 × 70 % ÷ 12 SMV = 70 pcs/hour; 8 h day = 560 pcs/day.
- Manpower: daily target 560, 8 h, 70 % eff, SMV 12 → 560 × 12 ÷ (8 × 60 × 0.7) = 20 operators.
- Marker: pattern area 18.7 m², marker area 20 m² → efficiency 93.5 %, waste 6.5 %.
- Fabric to book: 1,000 pcs × 1.02 excess = 1,020; × 1.5 m consumption = 1,530 m;
  × 1.05 wastage × 1.03 shrinkage ≈ 1,655 m.

## GMMS context

- Production plans/reports: `src/lib/workflow/production.ts`, `production-calc.ts`
  (`summarizeProductionReports`, `evaluateProductionRisk`, `computeEfficiencyPercent`,
  `computeInspectionPassRate`); pages under `src/app/app/[workspaceId]/production/` and
  `production-orders/`; T&A via `tna-calc.ts`/`tna.ts`.
- TNA milestones and follow-ups: `followups.ts`, `phase4-tna.ts`.
- Keep calculation helpers pure in `*-calc.ts` with unit tests; enforce permissions/features
  (`module.production`, `production_report.*`), scope queries with `withTenant`, and mirror
  any schema additions in both Prisma schemas plus a migration under `prisma/sqlite-migrations/`.

## References

- `references/production-formulas.md` — full TextileSuite production/IE formulas and notes.
