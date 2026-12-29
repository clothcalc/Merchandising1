# DHU, defective % and defect classes reference

## Formulas

- `DHU (defects per hundred units) = total defects found ÷ pieces checked × 100`
- `Defective % = pieces with ≥ 1 defect ÷ pieces checked × 100`
- `First pass yield = pieces passed first time ÷ pieces checked × 100`
- `Defects per defective piece = total defects ÷ defective pieces`

## Worked example

250 pieces checked, 35 defects found on 28 faulty pieces, 222 passed first time:

| Metric | Formula | Result |
| --- | --- | --- |
| DHU | 35 ÷ 250 × 100 | 14 |
| Defective % | 28 ÷ 250 × 100 | 11.2 % |
| First pass yield | 222 ÷ 250 × 100 | 88.8 % |
| Defects per defective piece | 35 ÷ 28 | 1.25 |

- DHU counts every defect, so one piece with three defects adds three; DHU can exceed 100.
- Defective % counts each faulty piece once and cannot exceed 100.
- DHU rising while defective % is flat → same pieces collecting more faults (look at one
  operation/machine/operator). Both rising → problem spreading across the line.
- Daily DHU = Σ defects ÷ Σ pieces checked over the day, not the average of hourly DHUs.
- Inline: per line/operator/operation per round (often hourly); record the responsible
  operation so DHU points to training or machine fixes. End-of-line: often 100 % checked.
  Final: sample from AQL plan, judge pass/fail by Ac/Re, report DHU alongside.
- Keep denominator honest: pieces actually checked, not pieces produced.
- No standard DHU benchmark: targets are factory/buyer-specific; set from recent history
  (e.g. slightly better than last four weeks' median) and review monthly.

## Defect classification

Count defects, not pieces; count classes separately (critical/major/minor). Buyer examples:

- **Critical (usually AQL 0):** broken needle or metal found, sharp point/edge, mould,
  visible stain/hole (where buyer classifies as critical risk), wrong size label.
- **Major:** open seam, skipped/broken stitch, puckering, uneven hem, visible stain/hole,
  shade variation within a garment, missing button, wrong label placement, measurement out
  of tolerance.
- **Minor:** loose or uncut thread, slight puckering/pleat, small stain inside, dirty mark,
  uneven topstitch, crooked label, missing hangtag, carton marking error.

Definitions:
- Critical: could harm the wearer or break a law.
- Major: likely to make the garment fail in use or be returned.
- Minor: workmanship fault that does not reduce usability much.

## Fabric vs garment scoring

- Fabric rolls: penalty points normalised per 100 sq yd (4-point or Graniteville) or points
  against yards (10-point) — see `fabric-inspection` skill.
- Garments: AQL sampling with accept/reject numbers by defect class, plus DHU/defective %
  metrics for process monitoring.

## Limits

- Results depend on counts entered; DHU alone does not decide lot pass/fail.
- Sampling supports, and does not replace, QC head and buyer QA judgement.
