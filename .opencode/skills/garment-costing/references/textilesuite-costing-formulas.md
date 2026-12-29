# TextileSuite costing and component formulas

Source basis: TextileSuite (textilesuite.com/textile-formulas, checked against worked
examples 17 Oct 2026). A simpler cost-sheet convention than the GarmentCalc detailed chain;
choose one convention per costing sheet and keep it consistent.

## Garment cost sheet to FOB

- `Fabric / piece = Fabric cost × Consumption × (1 + Wastage%)`
- `Direct cost = Fabric + Trims + Processing + Manufacturing + Packaging + Testing + Inspection + Transport`
- `Overhead = Direct cost × Overhead%`
- `Total manufacturing cost = Direct cost + Overhead`
- `Profit = Total manufacturing cost × Profit%`
- `FOB price = (Total cost + Profit) ÷ (1 − Commission%)`
- `Commission = FOB × Commission%`
- `Order value = FOB × Order quantity`

## FOB quick price

- `Cost = (Fabric + Trims + CM + Other) × (1 + Overhead%)`
- `FOB = Cost × (1 + Profit%) ÷ (1 − Commission%)`

Commission is a percentage of the final FOB price, so the price is grossed up by dividing
by `(1 − commission%)`, not simply multiplied.

## CMT cost

- `CPM = Operator cost per hour ÷ 60`
- `Effective CPM = CPM ÷ Efficiency%`
- `Labour / piece = SMV × Effective CPM`
- `CMT = Labour × (1 + Overhead%) × (1 + Margin%)`
- `Required operators = Target × SMV ÷ (Hours × 60 × Efficiency%)`

(Production capacity/manpower/machine formulas: `garment-production-planning` skill.)

## Trims cost

- `Item cost = Quantity per garment × Rate`
- `Thread cost = Thread metres ÷ Cone length × Cone price`
- `Trims / piece = Σ item costs × (1 + Wastage%)`

## Margin, markup and profit

- `Selling price = Cost ÷ (1 − Margin%)` (not cost × (1 + margin))
- `Markup % = (Price − Cost) ÷ Cost × 100`
- `Profit = Selling price − Cost`
- `Margin % = Profit ÷ Selling price × 100`
- `Markup % = Profit ÷ Cost × 100`

## Packaging cost

- `Carton / piece = (Carton + Tape) ÷ Pieces per carton`
- `Packaging / piece = Polybag + Hanger + Tissue + Stickers + Carton share`
- `Cartons = ceil(Quantity ÷ Pieces per carton)`

## Print cost

- `Printing / piece = Colours × Rate × Positions`
- `Screens / piece = Colours × Positions × Screen charge ÷ Quantity`
- `Print / piece = (Printing + Screens) × (1 + Reject%)`

## Embroidery cost

- `Stitching = Stitches ÷ 1000 × Rate × Positions`
- `Per piece = Stitching + Applique + Digitizing ÷ Quantity`

## Washing cost

- `Wash / piece = Garment weight (kg) × (Rate + Chemicals)`
- `Total / piece = (Wash + Special process) × (1 + Reject%)`

## Fabric cost (kg quote to per metre)

- `GLM = GSM × width (m)`
- `Cost/kg = (Price + Processing + Dyeing + Finishing + Other) × (1 + Margin%) × (1 + Wastage%)`
- `Cost/m = Cost/kg × GLM ÷ 1000`; `Cost/yd = Cost/m × 0.9144`

## Relationship to the GarmentCalc chain

GarmentCalc models overhead on fabric+trims+manufacturing, adds currency/rework buffers and
sample amortisation, and solves FOB with buying commission and duty drawback in the
denominator. TextileSuite's cost sheet charges overhead on total direct cost and grosses up
for commission. Both are valid conventions; document which one a sheet uses.
