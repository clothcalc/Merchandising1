# T&A calendar reference

Source basis: Fabric Inspection Software time-and-action-calendar page. No standard body
governs T&A calendars; lead times shown are starter values for illustration.

## Back-planning rule

`planned date = ex-factory date − lead days`

- If planned date falls on a Sunday or holiday, move to the previous working day (safe
  direction for back-planning). For forward planning from PO date, move to next working day.
- With a PO-date basis, place the earliest milestone on the PO date and keep spacing.
- Buffer = days since previous critical milestone; flag buffers under 2 days.
- If the PO date leaves too little time before ex-factory, warn with the shortfall in days.

## Worked example

- Ex-factory: Saturday 20 Feb 2027.
- Lab dip approval: 63 days before → Saturday 19 Dec 2026 (working day, stays).
- Fabric inspection: 36 days before → Friday 15 Jan 2027.
- If PO signed 20 Dec 2026, PO-received milestone (75 days before ex-factory) is due
  7 Dec 2026 → order short by 13 days.

## Milestones typically included

| Milestone | Owner | Why it matters |
| --- | --- | --- |
| PO received | Merchandiser | Starts clock; confirms quantity, colours, buyer quality manual |
| Lab dip submitted / approved | Merchandiser / buyer | No bulk dyeing without approved shade |
| Yarn or greige booked | Merchandiser | Mill capacity booked ahead |
| Fabric received | Store | Inspection starts when rolls arrive with packing list |
| Fabric inspected (4-point) | QC | Failed rolls replaced before cutting |
| Shade bands done | QC | Lays must not mix shade bands |
| Fabric tests passed | QC | Shrinkage, colour fastness, GSM within limits |
| Relaxation done | Store | Knits/stretch fabrics shrink if cut before relaxing |
| PP sample approved + PP meeting | Buyer / production | Last chance to fix measurements, construction, quality plan |
| Cutting released | Production | Only passed fabric goes to cutting |
| Inline inspection | QC | Catch sewing issues while line can correct |
| Final inspection passed | QC | AQL final gates shipment |
| TC received (organic/recycled) | Merchandiser | Certified claims need transaction certificate before dispatch |
| Ex-factory | Production | Basis date everything is planned back from |

Starter presets: knit export 75 days, woven export 90 days, repeat order 45 days — replace
with real lead times per buyer/mill.

When a milestone slips: revise date immediately with reason, keep original planned date,
protect critical milestones by parallelising, tell buyer early if critical step threatens
ex-factory.
