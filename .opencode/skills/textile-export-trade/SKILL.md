---
name: Textile Export Trade
description: Calculate garment export pricing and landed costs — commission gross-up, EXW/FOB/CFR/CIF/landed terms, freight CBM and chargeable weight, export margin, duty and surcharge, currency conversion and export order P&L. Use for export invoices, shipment costing, buyer price sheets or GMMS shipments/invoices/payments work.
---

# Textile Export Trade

Export pricing, incoterms and shipment cost formulas for apparel/textile merchandising
(collected from TextileSuite, textilesuite.com/textile-formulas). Always state the assumed
incoterm, currency, exchange rate, duty/tax rates and whether commission is included in or
added on top of price.

## Incoterm price ladder

Given product cost, profit, inland freight, docs/pc, commission, freight, insurance rate,
duty/tax and destination charges:

- `FOB = (Product cost × (1 + profit%) + Inland + Docs/pc) ÷ (1 − commission%)`
- `EXW = FOB − Inland − Docs/pc`
- `CFR = FOB + Freight`
- `Insurance = CFR × (1 + uplift%) × insurance rate`
- `CIF = CFR + Insurance`
- `Landed = CIF + CIF × duty% + destination charges`
- `Buyer currency = price ÷ exchange rate`

## Commission

- Commission included in buyer price: `commission = price × rate%`.
- Added on top / grossed up so you receive full net: `gross price = net ÷ (1 − rate%)`.
- Same gross-up pattern applies to FOB when commission is a % of FOB.

## Freight cost (sea and air)

- `CBM = L × W × H (cm) ÷ 1,000,000 × cartons` (sea freight charged on volume/CBM × rate;
  also compare with per-container or LCL minimums per quote).
- `Volumetric kg = L × W × H ÷ divisor × cartons` (air divisor per carrier, e.g. 6000 cm³/kg
  for air freight; 5000 for express — confirm with forwarder).
- `Air freight = max(actual kg, volumetric kg) × rate`.
- Spread freight per piece: `freight/pc = freight ÷ quantity`.

## Export margin / realisation

- `Realisation = export price × exchange rate`
- `Net = realisation + incentive − bank charges`
- `Margin = net − cost`
- `Break-even price = cost ÷ (1 + incentive% − bank%) ÷ exchange rate`
- `Currency converted = amount × rate`; `Net = converted × (1 − charges%)`.

## Duty and landed cost

- `Basic duty = assessable value × BCD%`
- `Surcharge = basic duty × surcharge%`
- `Tax = (assessable value + duty + surcharge) × tax%`
- Build-up: `CIF = FOB + freight + insurance`; `Duty = CIF × duty%`;
  `Tax = (CIF + duty) × tax%`; `Landed = CIF + duty + tax + local charges`.
  Use the importing country's own rates and valuation rules.

## Export order P&L

- `Revenue = qty × price × exchange rate`
- `Cost = direct cost × (1 + overhead%) + commission + bank charges + freight`
- `Profit = revenue + incentives − cost`
- Also track: commission on FOB, duty drawback/refund, GST refunds, buying-house commission,
  incentives, bank charges, freight, insurance and destination charges separately so they can
  be audited and reconciled.

## Worked sanity check

Product cost 100, profit 10 %, inland 2, docs 0.5, commission 5 %:
FOB = (100 × 1.10 + 2 + 0.5) ÷ 0.95 = 112.5 ÷ 0.95 ≈ 118.42 per piece (commission
≈ 5.92). With freight 4/pc: CFR ≈ 122.42; insurance 0.2 % on CFR with 10 % uplift
≈ 0.27 → CIF ≈ 122.69.

## GMMS context

- Shipments and commercial documents: `src/lib/workflow/shipments.ts`,
  `shipment-calc.ts` (`summarizeShipmentAllocations`, invoice/payment helpers),
  `commercial-documents.ts`, `payments.ts`; pages under `shipments/`, `invoices/`,
  `payments/`; reports/exports in `src/lib/reports/`.
- Keep currency amounts in the stored currency plus explicit exchange rate; never mix
  currencies silently. Gate with `module.shipment`/`module.payments` permissions, scope with
  `withTenant`; schema changes need both Prisma schemas and a D1/SQLite migration.

## References

- `references/export-trade-formulas.md` — full TextileSuite export formulas and notes.
