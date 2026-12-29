# SourceTrue tools & sourcing methods reference

Source: sourcetrue.in/tools and tool metadata (fetched 29 Dec 2026). SourceTrue is an apparel
sourcing consultancy (Tirupur, Surat, Ludhiana) offering 25 free manufacturing tools and
160+ technical guides; tool metadata scraped in `sourcetrue-tools.json`.

## Proprietary knit consumption formula

- **Grams per piece = `((Body Length + Sleeve Length + 4) × (Chest Width + 2) × GSM) ÷ 788`**
  (body/sleeve/chest in inches, GSM g/m²; outputs g/pc, kg/pc, kg/dozen, total bulk order
  fabric). The engine applies standard knitwear seam/hem allowances without injecting
  arbitrary wastage buffers — enter actual planned cutting quantity separately.
- Assumptions: circular knitwear silhouettes (T-shirts, polos, sweatshirts, hoodies,
  trackpants); construction measurements in inches; does not fit complex engineered panels,
  raglan cuts or all-over placement prints; always verify against sample markers before
  bulk yarn procurement.

## Tool directory (25 tools)

- Core manufacturing: Fabric Consumption (proprietary knit engine); Fabric GSM & Yield
  (weight + dimensions, target vs actual GSM % deviation); Garment Costing & FOB Price
  (fabric, trims, processing/CMT, commercial overhead, net FOB margin); Garment Quality
  Inspection Checklist & Audit Generator (9-stage: fabric, cutting, sewing, inline, endline,
  finishing, measurements, final AQL); Garment Tech Pack & Specification Builder (design
  details, POM charts XS–5XL, BOM, stitch specs).
- Fabric & textile: Fabric Shrinkage & Dimensional Stability (length/warp, width/weft vs
  buyer tolerance); Fabric Wastage & Cutting Allowance (end-bits, splicing, sample trials,
  defective yardage, roll remnants); Fabric Width & Cuttable Width (open vs tubular knit,
  selvedge/pin-wheel margins); GSM to GLM (grams/linear metre, metres/yards per kg); Yarn
  Count Converter (Ne, Denier, Tex, Nm, dtex, worsted count).
- Costing & merchandising: Garment Trims & Packaging Cost (buttons, zippers, labels, care
  tags, hangtags, polybags, cartons, hang accessories); Sewing Thread Consumption by seam
  operation and stitch type (301 lockstitch, 401 chainstitch, 504 overlock, 607 flatlock)
  with SPI.
- Production & IE: Production Capacity (lines, operators, shift hours, SMV → daily/monthly/
  annual); Line Efficiency (good pieces, SMV, manpower, working minutes).
- Also referenced in Article/preview metadata: size ratio calculator, garment costing &
  consumption master guide, fabric wastage & marker efficiency analysis.

## Sourcing / open-book BOM audit method

Article "The Open-Book Garment Sourcing Formula: How to Audit Your Bill of Materials (BOM)"
describes a forensic BOM audit to avoid opaque broker markups (30–40% hidden in lump-sum
quotes). **Six core components of every garment cost sheet:**

1. **Raw yarn & fibre cost** — weight of yarn/fibre e.g. 200 g combed 30s cotton per
   T-shirt plus spinning cost.
2. **Knitting & weaving charges** — circular machine gauge hourly depreciation + operator
   charges per kg.
3. **Dyeing/processing** — dyeing recipe, utilities and finishing charges.
4. **Cut-make-trim (CMT)** — cutting, sewing, finishing labour, line overheads, efficiency.
5. **Trims & packaging** — labels, buttons, zippers, polybags, cartons, hangtags.
6. **Overhead/compliance/margin** — factory overhead, compliance/testing costs, commission
   and target margin.

Open-book checks: convert everything to per-piece/per-kg bases; compare yarn price + knitting
+ dyeing separately from CMT; validate consumption against a marker/dimensions; compare
factory direct quote with landed/agent quote; document assumptions and rates. The site's
preview mentions the proprietary knit formula verified over 50,000 production cycles and
tubular/open-width marker efficiency logic, rib collar/cuff add-ons and knitting GSM
prediction from yarn count/loop length.

## 9-stage quality inspection & sourcing workflow

- 9-stage checklist covers fabric inspection, cutting, sewing, inline, endline, finishing,
  measurements and final AQL audit; AQL 2.5 sampler uses ISO 2859-1/ANSI Z1.4 with critical/
  major/minor classification, measurement tolerance and carton checks.
- Sourcing workflow: tech pack + target qty → itemised open-book BOM quote → sample sign-off
  → autonomous factory production → final AQL 2.5 inspection → warehouse delivery; dedicated
  sourcing partner model embeds floor engineers handling yarn booking, marker cutting,
  inline audits, needle detection and logistics across Tirupur/Surat/Ludhiana mills.
- Brand/startup resources: MOQ guidance, clothing-brand startup roadmap/financial model,
  vendor shortlisting/onboarding, tech-pack templates, factory audit checklists.
