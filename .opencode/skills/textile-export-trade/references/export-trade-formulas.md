# Export trade formulas reference

Source basis: TextileSuite (textilesuite.com/textile-formulas; checked against worked
examples 17 Oct 2026). Incoterms and duty rules are governed by the contract and importing
country; formulas are planning arithmetic.

## Commission

- Included in price: `Commission = Price × Rate%`
- Added on top (gross-up): `Gross price = Net ÷ (1 − Rate%)`

## FOB ladder

- `FOB = (Product cost × (1 + Profit%) + Inland + Docs/pc) ÷ (1 − Commission%)`
- `EXW = FOB − Inland − Docs/pc`
- `CFR = FOB + Freight`
- `Insurance = CFR × (1 + Uplift%) × Insurance rate`
- `CIF = CFR + Insurance`
- `Landed = CIF + CIF × Duty% + Destination charges`
- `Buyer currency = Price ÷ Exchange rate`

## FOB → CIF

- `CFR = FOB + Freight ÷ Quantity`
- `Insurance = CFR × (1 + Uplift%) × Rate`
- `CIF = CFR + Insurance`

## Freight cost

- `CBM = L × W × H (cm) ÷ 1,000,000 × Cartons`
- `Volumetric kg = L × W × H ÷ Divisor × Cartons`
- `Sea freight = CBM × Rate`
- `Air freight = max(Actual kg, Volumetric kg) × Rate`
- Note: air/express divisor differs by carrier (commonly 6000 cm³/kg air; 5000 express);
  confirm with forwarder and compare with minimum charges.

## Export margin

- `Realisation = Export price × Exchange rate`
- `Net = Realisation + Incentive − Bank charges`
- `Margin = Net − Cost`
- `Break-even price = Cost ÷ (1 + Incentive% − Bank%) ÷ Rate`

## Duty

- `Basic duty = Assessable value × BCD%`
- `Surcharge = Basic duty × Surcharge%`
- `Tax = (Assessable + Duty + Surcharge) × Tax%`

## Landed cost

- `CIF = FOB + Freight + Insurance`
- `Duty = CIF × Duty%`
- `Tax = (CIF + Duty) × Tax%`
- `Landed = CIF + Duty + Tax + Local charges`
- `Landed per piece = Landed ÷ Quantity`

## Currency conversion

- `Converted = Amount × Rate`
- `Net = Converted × (1 − Charges%)`

## Export order profit

- `Revenue = Qty × Price × Rate`
- `Cost = Direct × (1 + OH%) + Commission + Bank + Freight`
- `Profit = Revenue + Incentives − Cost`

## Worked check

Product cost 100, profit 10 %, inland 2, docs 0.5, commission 5 %:
`FOB = (100×1.10 + 2 + 0.5) ÷ 0.95 = 118.42`; commission = 5.92; with freight 4/pc
CFR = 122.42; insurance 0.2 % × 1.10 uplift ≈ 0.27; CIF ≈ 122.69.
