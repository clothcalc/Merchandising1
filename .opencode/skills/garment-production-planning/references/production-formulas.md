# Production and IE formulas reference

Source basis: TextileSuite (textilesuite.com/textile-formulas, checked against worked
examples 17 Oct 2026). Planning estimates; confirm SMV/efficiency from floor data.

## Marker efficiency

- `Marker area = marker length × marker width`
- `Marker efficiency % = pattern area ÷ marker area × 100`
- `Waste % = 100 − efficiency`
- `Consumption = marker length ÷ garments per marker`

## Fabric consumption (marker method)

- `Base consumption = marker length ÷ garments per marker`
- `With wastage = Base × (1 + wastage% ÷ 100)`
- `Final consumption = With wastage × (1 + allowance% ÷ 100)`
- `Total fabric = Final consumption × order quantity`
- `Yards = metres ÷ 0.9144`
- `Weight (kg) = total m × width(m) × GSM ÷ 1000`

## Fabric requirement / booking

- `Garments to cut = order qty × (1 + excess% ÷ 100)`
- `Net fabric = garments to cut × consumption`
- `Fabric to book = net × (1 + wastage% ÷ 100) × (1 + shrinkage% ÷ 100)`
- `Weight (kg) = metres × width(m) × GSM ÷ 1000`
- `Rolls = ceil(fabric required ÷ roll length)`
- `Roll weight = roll length × width(m) × GSM ÷ 1000`

## Cutting wastage reconciliation

- `Fabric in markers = lay length × plies`
- `End loss = end loss per ply × plies`
- `Cutting wastage % = (issued − fabric in markers) ÷ issued × 100`
- `Actual consumption = issued ÷ garments cut`

Also fabric wastage vs costed:
`Fabric used = garments × consumption`; `Wastage = issued − used`;
`Wastage% = wastage ÷ issued × 100`; `Wastage cost = wastage × price per metre`.

## SMV

- `Basic time = observed time × rating% ÷ 100`
- `SMV = basic time × (1 + allowance% ÷ 100)`
- `Output per hour = 60 ÷ SMV × efficiency% ÷ 100`

## CMT (cut, make, trim)

- `CPM = operator cost per hour ÷ 60`
- `Effective CPM = CPM ÷ (efficiency% ÷ 100)`
- `Labour / piece = SMV × effective CPM`
- `CMT = labour × (1 + overhead% ÷ 100) × (1 + margin% ÷ 100)`
- `Required operators = target × SMV ÷ (hours × 60 × efficiency% ÷ 100)`

## Line efficiency

- `Produced minutes = output × SMV`
- `Available minutes = operators × hours × 60`
- `Efficiency% = produced ÷ available × 100`

## Production capacity

- `Hourly capacity = operators × 60 × efficiency% ÷ SMV`
- `Daily = hourly × working hours`
- `Weekly = daily × days/week`
- `Monthly = daily × days/month`

## Daily production

- `Hourly per line = operators × 60 × efficiency% ÷ SMV`
- `Daily per line = hourly × hours`
- `Days = order qty ÷ (daily per line × number of lines)`

## Manpower

- `Operators = target × SMV ÷ (hours × 60 × efficiency% ÷ 100)`
- `With absenteeism = operators ÷ (1 − absenteeism% ÷ 100)`
- `Helpers = operators × helper ratio`

## Machine requirement

- `Hourly target = daily target ÷ hours`
- `Machines (type) = hourly target × SMV(type) ÷ (60 × efficiency% ÷ 100)`
- `Spare = working machines × spare% ÷ 100`

## Worked sanity checks

- Observed 1.0 min, rating 100 %, allowance 20 % → SMV 1.2 min; output 50 pcs/hr at 100 %.
- 20 operators, 60 min/hr, 70 % efficiency, SMV 12 → 70 pcs/hr → 560 pcs/8 h day.
- Target 560 pcs/day, 8 h, 70 %, SMV 12 → operators = 560×12 ÷ (8×60×0.7) = 20.
- Pattern area 18.7 m², marker 20 m² → 93.5 % efficiency, 6.5 % waste.
- Fabric to book: 1,000 pcs × 1.02 excess = 1,020; × 1.5 m = 1,530 m;
  ×1.05 wastage ×1.03 shrinkage ≈ 1,655 m.
