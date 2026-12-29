# Garment AQL chart reference

Single sampling, normal inspection tables (ISO 2859-1 / ANSI/ASQ Z1.4 widely reproduced
values). Verify the edition and values in the buyer's manual; tightened/reduced and
double/multiple sampling plans are not covered.

## Table I — sample size code letters

| Lot size | S-1 | S-2 | S-3 | S-4 | I | II | III |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 2–8 | A | A | A | A | A | A | B |
| 9–15 | A | A | A | A | A | B | C |
| 16–25 | A | A | B | B | B | C | D |
| 26–50 | A | B | B | C | C | D | E |
| 51–90 | B | B | C | C | C | E | F |
| 91–150 | B | B | C | D | D | F | G |
| 151–280 | B | C | D | E | E | G | H |
| 281–500 | B | C | D | E | F | H | J |
| 501–1,200 | C | C | E | F | G | J | K |
| 1,201–3,200 | C | D | E | G | H | K | L |
| 3,201–10,000 | C | D | F | G | J | L | M |
| 10,001–35,000 | C | D | F | H | K | M | N |
| 35,001–150,000 | D | E | G | J | L | N | P |
| 150,001–500,000 | D | E | G | J | M | P | Q |
| 500,001 and over | D | E | H | K | N | Q | R |

## Table II-A — sample size and Ac/Re by AQL

Values shown as `Ac/Re`. `↓` = use first plan below the arrow; `↑` = use first plan above it
(and that row's sample size).

| Letter | Sample | 0.65 | 1.0 | 1.5 | 2.5 | 4.0 | 6.5 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| A | 2 | ↓ | ↓ | ↓ | ↓ | ↓ | 0/1 |
| B | 3 | ↓ | ↓ | ↓ | ↓ | 0/1 | ↑ |
| C | 5 | ↓ | ↓ | ↓ | 0/1 | ↑ | ↓ |
| D | 8 | ↓ | ↓ | 0/1 | ↑ | ↓ | 1/2 |
| E | 13 | ↓ | 0/1 | ↑ | ↓ | 1/2 | 2/3 |
| F | 20 | 0/1 | ↑ | ↓ | 1/2 | 2/3 | 3/4 |
| G | 32 | ↑ | ↓ | 1/2 | 2/3 | 3/4 | 5/6 |
| H | 50 | ↓ | 1/2 | 2/3 | 3/4 | 5/6 | 7/8 |
| J | 80 | 1/2 | 2/3 | 3/4 | 5/6 | 7/8 | 10/11 |
| K | 125 | 2/3 | 3/4 | 5/6 | 7/8 | 10/11 | 14/15 |
| L | 200 | 3/4 | 5/6 | 7/8 | 10/11 | 14/15 | 21/22 |
| M | 315 | 5/6 | 7/8 | 10/11 | 14/15 | 21/22 | ↑ |
| N | 500 | 7/8 | 10/11 | 14/15 | 21/22 | ↑ | ↑ |
| P | 800 | 10/11 | 14/15 | 21/22 | ↑ | ↑ | ↑ |
| Q | 1,250 | 14/15 | 21/22 | ↑ | ↑ | ↑ | ↑ |
| R | 2,000 | 21/22 | ↑ | ↑ | ↑ | ↑ | ↑ |

Critical defect AQL 0 (not allowed): inspect the sample, accept only 0 critical defects
(Ac 0, Re 1) regardless of the table column.

## Worked examples

| Lot (pieces) | Level · AQL | Letter | Sample | Accept / reject |
| --- | --- | --- | --- | --- |
| 300 | II · major 2.5, minor 4.0 | H | 50 | major 3/4, minor 5/6 |
| 1,200 | II · major 2.5, minor 4.0 | J | 80 | major 5/6, minor 7/8 |
| 3,000 | II · major 1.5, minor 2.5 | K | 125 | major 5/6, minor 7/8 |
| 20,000 | II · major 2.5, minor 6.5 | M | 315 | major 14/15; minor uses ↑ L plan: 200, 21/22 |

Notes:
- 60 pcs at level II = E (13), AQL 2.5 is ↓ → F: 20 pcs, 1/2.
- 30 pcs at level II = D (8), AQL 2.5 is ↑ → C: 5 pcs, 0/1.
- 4 pcs at level II = C (5), sample > lot → inspect all 4, accept 0 defects (for that class).
- When classes need different sample sizes, pull the larger sample and judge each class
  against its own plan.
- General level II is usual for final garment inspection; level I smaller, level III larger;
  S-1 to S-4 are small samples for slow/destructive checks.
- Cartons to open: √number of cartons rounded up is common practice, not part of the standard.
