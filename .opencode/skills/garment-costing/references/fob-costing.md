# FOB costing build-up reference

Source basis: GarmentCalc advanced costing workspace. Per-piece values unless noted;
work in one currency and convert at the order exchange rate for reporting (e.g. USD → INR).

## 1. Material costs

- **Fabric per fabric line** = consumption × price × (1 + wastage%/100) × (1 + shrinkage%/100).
  When `consumptionMode = "auto"`, use the auto CAD `calculatedConsumption`; else manual
  `consumption`. Sum lines → `fabricTotal`.
- **Trims** = `qty × rate` (default qty 1); sum → `trimsTotal`.
- **Embellishments:**
  - Embroidery = `qty / 1000 × rate` (qty = stitches, rate per 1,000)
  - Screen print = `qty × rate`
  - Other = `rate`
  Sum → `embellishmentTotal`.

## 2. Labour / manufacturing

`finishingTotal = threadCuttingRate + qcCheckingRate + (washingRequired ? washingRate : 0) + pressingRate`

`manufacturingTotal = cuttingCostPerPc + stitchingCostPerPc + finishingTotal + packingCostPerPc`

SMV fields are optional informational inputs on costing lines; per-piece rates drive the cost.

## 3. Commercial and export charges

Let `baseDirect = fabricTotal + trimsTotal + embellishmentTotal + manufacturingTotal`.

- `insuranceAmt = baseDirect × insurancePct/100`
- `bankChargesAmt = baseDirect × bankChargesPct/100`
- `customsDutyAmt = baseDirect × customsDutyPct/100`
- `agentCommissionAmt = baseDirect × agentCommissionPct/100`
- `gstRefundAmt = baseDirect × gstRefundPct/100`

`commercialPre = freightPerPc + inspectionPerPc + testingPerPc + insuranceAmt + bankChargesAmt`

`exportPre = documentationPerPc + customsDutyAmt + agentCommissionAmt - gstRefundAmt`

## 4. Overhead, buffers, sample amortisation

- `overheadAmt = (fabricTotal + trimsTotal + manufacturingTotal) × overheadPct/100`
- `withCharges = baseDirect + commercialPre + exportPre`
- `currencyBufferAmt = withCharges × currencyBufferPct/100`
- `reworkAmt = withCharges × reworkAllowancePct/100`
- `sampleCostPc = orderQty > 0 ? sampleCostTotal / orderQty : 0`
- `costWithAdj = withCharges + overheadAmt + currencyBufferAmt + reworkAmt + sampleCostPc`

## 5. Target FOB price (commission/drawback on FOB)

Let `b = buyingCommissionPct/100`, `d = dutyDrawbackPct/100`, `p = targetProfitPct/100`.

`denominator = 1 - b × (1 + p) + d × (1 + p)`

`targetFob = denominator !== 0 ? costWithAdj × (1 + p) / denominator : costWithAdj`

Then:
- `buyingCommissionAmt = targetFob × b`
- `drawbackAmt = targetFob × d`
- `profitAmt = targetFob × p`
- `totalCostExProfit = targetFob - profitAmt`
- `gstAmt = gstApplicable ? targetFob × gstPct/100 : 0`
- `fobPrice = targetFob + gstAmt`
- `totalFobValue = fobPrice × orderQty`

Reported totals:
- `commercialTotal = commercialPre + buyingCommissionAmt`
- `exportTotal = exportPre - drawbackAmt`
- `totalCostExProfit`, `fobPrice`, `totalFobValue`.
- Cost breakdown shares: Fabric; Trims; Embellishments; Manufacturing (incl. finishing);
  Commercial (incl. buying commission); Export Adjust. (net of drawback); Overhead & Adj.
  (overhead + currency buffer + rework + sample cost); Profit.
- Quotation view grouping: Fabric & Raw Material; Trims, CM & Finishing; Freight &
  Commercial; Service & Margin (overhead + buffer + rework + sample + profit).

## 6. Order-level fields used in quoting

Order type FOB / CMT / CM, order qty, size breakdown, colour, FOB price, total FOB value =
FOB × qty, currency, exchange rate to INR, ship date, shipment mode, port of loading,
destination country/port, factory details.

## 7. Costing quality checks

- Fabric consumption consistency: auto vs manual consumption and wastage/shrinkage applied.
- Flag margin below configured `minAcceptableMarginPct` (default 5 %) vs target profit.
- Sample cost amortised over order quantity; rework/currency buffers explicit.
- Keep GST separate from FOB unless applicable; duty drawback and buying commission deducted
  in the denominator so they are recovered on FOB.
