# Textile calculators reference

Source basis: Fabric Inspection Software calculator pages (fabric-gsm-calculator,
kg-to-meter-fabric-calculator, bow-and-skew-in-fabric). Results are estimates; measured
values/buyer methods govern.

## GSM worked examples

**Cutter sample:** 100 cm² specimens weigh 1.82 g, 1.79 g, 1.85 g → 182, 179, 185 GSM;
mean 182; sample standard deviation 3; CV 1.65 %.
`GSM = grams × 10,000 ÷ area cm²`.

**Woven construction:** 133 × 72 poplin, 40s × 40s Ne cotton, 8 % warp crimp, 5 % weft
crimp. `tex = 590.5 ÷ 40 = 14.7625`.
Warp = `133 × 39.37 × 1.08 × 14.7625 ÷ 1000 = 83.48 g/m²`.
Weft = `72 × 39.37 × 1.05 × 14.7625 ÷ 1000 = 43.94 g/m²`. GSM ≈ 127.4 (greige estimate).

**Knit:** single jersey 46 courses/in, 33 wales/in, 2.8 mm stitch length, 30s Ne
(tex = 590.5 ÷ 30 = 19.683). `46 × 33 × 2.8 × 19.683 ÷ 645.16 ≈ 129.7 GSM`.

**Yarn count conversions:**

| Count | Tex | Denier | Nm |
| --- | --- | --- | --- |
| 20s Ne | 29.53 | 265.7 | 33.9 |
| 30s Ne | 19.68 | 177.2 | 50.8 |
| 40s Ne | 14.76 | 132.9 | 67.7 |
| 35.4 Ne | 16.67 | 150 | 60 |

`tex = 590.5 ÷ Ne`; `denier = tex × 9`; `Nm = 1000 ÷ tex`.

## kg ↔ metres worked examples

- `Length (m) = net kg × 1000 ÷ GSM ÷ open width (m)`.
- Single jersey 180 GSM, 72 in open (1.829 m), 25.95 kg scale − 0.65 kg tare = 25.30 kg net:
  area 140.56 m²; length 76.86 m / 84.06 yd; ~3.04 m/kg.
- 1×1 rib 220 GSM, tubular 34 in → open 68 in (1.727 m), 20 kg net → 90.91 m² → 52.63 m
  (57.56 yd).
- Fleece 280 GSM, 66 in (1.676 m), 22 kg net → 78.57 m² → 46.87 m (51.26 yd).
- `metres per kg = 1000 ÷ (GSM × width m)`.
- `Implied GSM = net grams ÷ (counter length m × width m)`. Example 25.30 kg, 75.44 m,
  1.829 m → 183.4 GSM (~1.9 % above ticket 180).
- `price per metre = price per kg ÷ metres per kg`; e.g. ₹420/kg at 3.04 m/kg → ₹138.26/m,
  ₹126.42/yd.
- Round-trip check: 25 kg, 180 GSM, 72 in open → 75.95 m (83.06 yd).

## More conversions

- `oz/yd² = GSM ÷ 33.906`.
- `grams per linear metre = GSM × width cm ÷ 100`; per linear yard × 0.9144.
- `in × 0.0254 = m`; `cm ÷ 100 = m`; `yd × 0.9144 = m`.

## Bow/skew worked example

58 in woven, bow readings start/mid/end 0.6/0.8/0.5 in; skew 1.2/1.5/1.0 in.
Worst bow = 0.8 ÷ 58 × 100 = 1.38 %; average 1.09 %.
Worst skew = 1.5 ÷ 58 × 100 = 2.59 %; average 2.13 %.
Skew angle = atan(1.5 ÷ 58) = 1.48°. Pass/fail only against buyer limits.

## Tolerance practice

- Buyers specify target ± % (e.g. GSM 180 ±5 % → 171–189). Judge mean of multiple
  specimens against range.
- CV = sample standard deviation (n−1) ÷ mean × 100; report with mean/range. No universal CV
  threshold; compare with own history.
- Shrinkage changes GSM (shrunk fabric is heavier per m²).
- ΔE limits and shade bands come from the buyer standard; CIEDE2000 implementation should be
  library-backed and unit-tested.
