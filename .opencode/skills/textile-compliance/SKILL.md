---
name: Textile Compliance & Traceability
description: Track GOTS/OCS/GRS transaction certificates, fibre-to-fabric traceability chains, mass-balance evidence, UFLPA/forced-labour due diligence, audit trails and mill claims for textile/apparel supply chains. Use for compliance registers, traceability, certificate expiry or evidence/audit work in GMMS.
---

# Textile Compliance & Traceability

How certified and traceable textile claims are evidenced from fibre to finished garment, and
how compliance records connect to orders, materials and suppliers.

> Not legal advice. Always follow the certification body's current standard and the buyer's
> compliance manual; rules and scope labels differ between GOTS, OCS, GRS and other schemes.

## Certified claims (GOTS / OCS / GRS)

- **Transaction Certificate (TC):** issued for a specific shipment/order by the certified
  supplier; links seller and buyer, product, quantity, certification scope and standard.
  Maintain a TC register: TC number, standard/scope, issuer/certifying body, seller/buyer,
  product, quantity, unit, issue date, expiry/validity, linked PO/invoice, status and
  attached document.
- Check before dispatch: certificate valid for the claimed scope, seller's scope certificate
  valid, quantities within mass-balance/credit rules, product composition matches claim,
  buyer's name and delivery details match.
- **Scope certificate vs transaction certificate:** scope certificate names certified
  facilities and product categories; TC transfers a certified quantity for one transaction.
  A supplier having a scope certificate is not enough; each transaction needs its TC where
  the standard requires it.
- **Mass balance:** track certified input quantities (purchase/stock) against certified
  output sold; do not over-claim. Keep conversion/mixing losses documented.
- Only claim "organic" / "recycled" / "GOTS" etc. where records support it; unlabelled or
  unverified product must not carry the claim.

## Fibre-to-fabric traceability

- Chain: fibre/farm → ginner → spinner (yarn) → knitter/weaver (greige) → dyer/finisher
  (finished fabric) → garment factory → buyer. Record each tier's facility, certifying body
  and certificate, lot/batch numbers and quantities.
- Link lots across tiers so a garment PO can show source fibre and every processing step.
- Generate a traceability sheet/QR per lot or PO for buyer access; include composition,
  weight, certifications, origin and processing steps with dates.
- Keep evidence: documents, invoices, packing lists, certificates and photos linked to the
  lot/order; preserve history (append-only/audit trail) rather than overwriting.

## Forced-labour / origin due diligence (e.g. UFLPA)

- Map supply chain tiers and origins for cotton/polyester and other inputs; collect
  origin documents, mill/farm declarations, shipment records and traceability evidence.
- Flag gaps and high-risk origins; don't assert compliance without evidence. Keep
  declarations dated and linked to the relevant PO/lot.

## Supplier quality & claims

- Track mill/processor scorecards (inspection pass rate, points/100 sq yd, repeated defects,
  on-time delivery) and CAPA/root-cause actions.
- Debit notes/claims to mills should cite evidence: roll map, defect photos, points,
  short length/weight records, invoice/PO reference, claim qty/value and status trail.
- Separate quality and shortage claims when the standards/rates differ; record credit/settlement.

## GMMS context

- Documents/storage: `src/lib/workflow/documents.ts`, `storage.ts`; audit trail in
  `src/lib/audit-log.ts` and `AuditLog`; suppliers/factories in CRM (`src/lib/crm/shared.ts`).
- Orders/materials/shipments: `orders.ts`, `materials.ts`, `shipments.ts`,
  `commercial-documents.ts`, `payments.ts`; feature/permission gates on each module.
- If adding a TC register or traceability model: workspace-scoped via `withTenant`, add
  models to both Prisma schemas plus a D1/SQLite migration, attach evidence via existing
  document links, write audit events, and cover expiry/claim checks with tests.
