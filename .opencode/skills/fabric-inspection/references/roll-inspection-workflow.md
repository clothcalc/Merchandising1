# Fabric roll inspection workflow reference

## 1. Roll intake fields

- PO / order and fabric booking reference
- Mill / supplier and lot number
- Fabric quality/name, composition, construction, GSM
- Roll number, shade band and shade code
- Nominal length (ticket) and width (state open vs tubular; knits: open width = 2 × tube)
- Buyer standard / scoring system and limit
- Inspector, inspection date, inspection company/location
- Scale weight, tare (paper tube + polybag) and net weight for knit rolls bought by kg
- Optional: QR/barcode label ID

## 2. Defect capture fields

- Yard position from start of roll (and running length in yards for running defects)
- Defect type/code and description (slub, hole, stain, oil spot, broken pick/end, missing
  yarn, uneven dyeing, bow/skew marker, etc.)
- Defect length (and orientation: warp/length or weft/filling/width for 10-point)
- Points computed from the buyer's scoring system; allow manual point override only when the
  buyer rule requires it and record the reason
- Optional width/cross position and photos (up to ~6 per defect on floor tools)
- Offline capture: queue taps/photos locally, show pending sync state, sync in order

## 3. Checks separate from points

- **Bow and skew** (ASTM D3882; buyer method governs): on relaxed, flat, full-width fabric at
  start/middle/end. Bow % = largest gap between straight edge and weft/course line ÷ width ×
  100. Skew % = distance weft line sits off a squared line at opposite selvage ÷ width × 100.
  Skew angle = atan(skew distance ÷ width). Report worst and average; compare with buyer
  limits; never add to points.
- **Width:** measure at three points (start/middle/end) against target ± tolerance.
- **Length:** actual vs mill ticket; calculate shortage % and claim when beyond tolerance.
- **GSM:** cutter specimens across width (see textile-calculators skill) vs spec target ± %.
- **Shade:** shade band / ΔE vs buyer band.
- **Hand/visual:** surface appearance, colour evenness, finish, foreign matter, odour, moisture.

## 4. Roll verdict and lot summary

- Per roll: total points, points/100 sq yd (or points vs yards for 10-point), worst bow/skew,
  width/length deviations, PASS / FAIL / HOLD against buyer standard.
- Per lot/PO: rolls inspected, passed/failed, average points, failure reasons, shade bands,
  quantity accepted/rejected, replacement/re-inspection status.
- Failed rolls should trigger replacement or claim workflow; record disposition.

## 5. Roll map and cut plan

- Draw roll length on a linear axis with every defect plotted at its yard position, sized or
  coloured by points (1–4 or 1–10), with hover/detail for defect info and photos.
- Show cumulative/zone summary and yield before cutting.
- Optional cut plan: lay marker lengths between defect zones to maximise usable yield and
  avoid bad zones; output a cutting slip with rolls by shade band.

## 6. Buyer report and mill debit note

Buyer report contents:
- Header: buyer, PO, style, fabric, lot, mill, roll list, inspection date, inspector/company
- Scoring system and legend, buyer limit and result per roll
- Defect list, roll map, bow/skew/width/length/GSM checks, photos
- Lot summary and pass/fail verdict; remarks

Debit note / mill claim:
- Roll map, defect photos, points, short length/weight evidence, invoice/reference
- Claim quantity/value at rate per yard or kg from PO/mill agreement
- Separate quality and length/weight shortage claims when needed
- Send via email/WhatsApp/print and track claim status (draft, sent, accepted, disputed,
  settled)
