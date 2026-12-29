# Fabric scoring systems reference

Source basis: Fabric Inspection Software (fabricinspectionsoftware.com) scoring-systems page.
Standards cited for reference; always follow the buyer's own manual and specified edition.

## 4-point system (ASTM D5430)

Point value per visible defect by its longest dimension:

| Defect length | Points |
| --- | --- |
| ≤ 3 in | 1 |
| > 3 to 6 in | 2 |
| > 6 to 9 in | 3 |
| > 9 in | 4 |

- Max 4 points per single defect.
- Max 4 points per linear yard (cap the sum of points in any one yard at 4).
- Running defects: 4 points for every yard they continue.
- Holes/openings: commonly ≤1 in = 2 points, >1 in = 4 points (buyer rule decides).
- Score: `points per 100 sq yd = total points × 3600 ÷ (length yd × width in)`.
- Pass limit: buyer's limit, often 40 points per 100 sq yd for a roll (some buyers use 20 or
  another figure). Do not invent a limit if the buyer standard has none.

## 10-point system

Points by defect length and direction (warp vs weft/filling):

| Length | Warp points | Weft points |
| --- | --- | --- |
| ≤ 1 in | 1 | 1 |
| > 1 to 5 in | 3 | 3 |
| > 5 to 10 in | 5 | 5 |
| > 10 to 36 in | 10 | — |
| > 5 in up to half width | — | 5 |
| Over half width | — | 10 |

- Max 10 points per defect and 10 points per linear yard.
- Running defects earn points for every yard they continue, capped at 10 per yard.
- Roll verdict: total points compared with yards inspected at 1 point per yard
  (`total points ≤ yards inspected` = first quality); many buyers use 0.5 point per yard for
  finished goods. Use the buyer's rate.
- Points per 100 linear yards is sometimes reported as `total points ÷ yards × 100`.

## Graniteville 78

- Points by defect length in 9-inch steps: ≤9 in = 1; >9 to 18 in = 2; >18 to 27 in = 3;
  >27 to 36 in = 4.
- Max 4 points per defect.
- Per linear yard cap = `ceil(width in ÷ 9)` (48 in → 6; 58–63 in → 7).
- Running defects count for each yard they continue within the per-yard cap.
- Normalise to points per 100 sq yd with the same formula as 4-point
  (`points × 3600 ÷ (yards × width in)`) and judge against the buyer's limit, or follow the
  buyer's stated method; published descriptions differ.

## Worked example — same roll under three systems

Roll: 100 yd × 58 in. Defects:

| Defect | 4-point | 10-point | Graniteville 78 |
| --- | --- | --- | --- |
| 2 in, warp, yd 10 | 1 | 3 | 1 |
| 5 in, weft, yd 25 | 2 | 3 | 1 |
| 8 in, warp, yd 43 | 3 | 5 | 1 |
| 1 in, warp, yd 61 | 1 | 1 | 1 |
| 20 in, weft, yd 75 | 4 | 5 | 3 |
| 4 in, warp, yd 86–88 (running 3 yd) | 2 × 3 = 6 | 3 × 3 = 9 | 1 × 3 = 3 |
| 12 in, warp, yd 99 | 4 | 10 | 2 |
| **Total points** | **21** | **36** | **12** |
| **Result** | 21 × 3600 ÷ (100 × 58) = 13.0 / 100 sq yd · PASS at 40 | 36 ≤ 100 yd × 1 pt = PASS (36 per 100 linear yd) | 12 × 3600 ÷ 5800 = 7.4 / 100 sq yd · PASS at 40 |

Key insight: the same roll can pass one buyer and fail another depending on the buyer's
system; the system belongs on the buyer standard, not the inspector's memory.

## Edge rules

- Per-yard cap applies to the sum of points in that yard, across defects.
- Running defects are distributed across each yard they occupy before applying the cap.
- If a defect crosses a length band boundary, use the buyer's rounding convention (usually
  the measured length rounded up to the next band) — document it on the standard.
- Keep original defect lengths and positions so any roll's score is reproducible.
