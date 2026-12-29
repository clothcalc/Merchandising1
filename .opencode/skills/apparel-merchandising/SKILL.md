---
name: Apparel Merchandising
description: Plan garment export orders with T&A (time and action) calendars, back-planning from ex-factory dates, PP meeting checklists, fabric-readiness gates and the inquiry-to-shipment merchandising workflow. Use for order planning, critical path, tech packs, PP meetings or GMMS T&A/samples/orders work.
---

# Apparel Merchandising

How a garment export order moves from inquiry to shipment, and the planning artefacts
merchandisers use to keep it on time: the T&A calendar, the pre-production meeting and the
fabric-readiness gate before cutting.

## T&A (time and action) calendar

- List every milestone with planned date, owner and critical flag; plan backwards from the
  confirmed ex-factory date: `planned date = ex-factory − lead days`.
- If a planned date lands on a non-working day (Sunday/holiday), move it to the previous
  working day — earlier is the safe direction when back-planning. When planning forwards
  from PO date, adjust to the next working day.
- Show days left, completion status and buffer between critical milestones (flag buffers
  under ~2 days). Check PO date against the earliest milestone and warn if time is short.
- Presets (starter values, **not standards**): knit export ~75 days PO→ex-factory, woven export
  ~90 days, repeat order ~45 days. Replace with actual buyer/mill lead times from history.
- Milestones a QC-aware T&A should include: PO received; lab dip submitted/approved; yarn or
  greige booked; fabric received; fabric inspected (4-point); shade bands done; fabric tests
  passed; relaxation done; PP sample approved and PP meeting held; cutting released; inline
  inspection; final AQL inspection passed; transaction certificate received (organic/recycled
  claims); ex-factory.
- When a milestone slips, revise the date with a reason and keep the original planned date
  visible; inform the buyer early when a critical step threatens ex-factory.
- T&A is not a production line-loading plan; use it to gate and track order milestones.

See `references/tna-calendar.md` for the formula, worked example and milestone table.

## PP (pre-production) meeting

- Held after PP sample approval and before cutting; at the line with the approved sample
  open. Attendees: merchandiser, QA/QC head, production manager, line supervisor, cutting
  master, finishing/packing; buyer QA when required.
- Cover six areas: documents, fabric & trims, measurements, construction, cutting, quality
  plan (22-point checklist in `references/pp-meeting-checklist.md`).
- Every issue gets an owner and due date; send minutes same day; do not release cutting while
  fabric or measurement issues are open unless the buyer agrees a deviation in writing.

## Fabric readiness before cutting (8 checks)

1. Bulk fabric inspected on the buyer's system and passed (or failed rolls replaced).
2. Shade bands done for every passed roll; no mixing shade bands in one garment/lay.
3. Fabric relaxed for the required time.
4. Shrinkage within buyer limit.
5. GSM within spec tolerance.
6. Required lab tests passed and in date.
7. Lab dip approved and bulk shade matched.
8. Transaction certificate in hand for certified organic/recycled claims.

Show "not recorded" as such, never as a failure; releases with failed checks need a reason
and owner/admin approval and produce a cutting slip with rolls by shade band.

## Order workflow basics

- Inquiry → costing (cost sheet/margin) → quotation → buyer PO/order → production orders
  and BOM → materials (fabric/trim bookings, lab dips, approvals) → samples → T&A →
  production plans/reports → quality → shipments/commercial invoice → payment receipts.
- Keep shade bands, size/colour breakdowns, ship windows and buyer quality manual attached
  to the order context.
- Read remaining technical pack/measurement/composition details from the buyer's approved
  documents; do not invent tolerances or compositions.

## GMMS context

- T&A helpers: `computeActivityView`, `computeTnaRisk`, `todayInTimeZone`,
  `addDaysToDateString`, `daysBetweenDateStrings` in `src/lib/workflow/tna-calc.ts`;
  services in `src/lib/workflow/tna.ts` and `src/lib/workflow/phase4-tna.ts`; pages under
  `src/app/app/[workspaceId]/tna/` and `templates/`.
- Materials/samples/approvals: `materials.ts`, `samples.ts`, `approvals.ts`;
  `src/lib/workflow/approvals.ts`; lab dips live under materials.
- Follow-ups: `followups.ts` (append-only corrections via superseding entries).
- Gates use features like `module.tna`, `module.samples`, `module.materials`, `module.orders`
  and matching `*.read/*.create/*.update` permissions; scope queries with `withTenant`;
  mirror schema changes in `prisma/schema.prisma` and `prisma/schema.sqlite.prisma` plus a
  migration under `prisma/sqlite-migrations/`.

For course outlines, competency frameworks, buyer-office career roadmaps and ISO 4915 stitch
classes see `apparel-merchandising-curriculum`; for sourcing/BOM audit and calculator
directories see `apparel-toolkits-and-sourcing`.

## References

- `references/tna-calendar.md` — back-planning rules and worked example.
- `references/pp-meeting-checklist.md` — 22-point PP checklist and fabric-readiness gate.
