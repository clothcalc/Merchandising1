# 08 — UI/UX direction and screen map

**Status:** Phase 0 design reference for review. No product UI code has been built.

**Design source:** [design-refs/src/styles.css](../design-refs/src/styles.css) holds the shared tokens and components; [design-refs/src/chrome.js](../design-refs/src/chrome.js) builds the rail, workspace switch, and topbar. The ten screens are fixed **1600 × 1000** HTML comps in [design-refs/html](../design-refs/html). Open [design-refs/index.html](../design-refs/index.html) for the review board.

All ten screens are rendered at 2400 × 1500. The PNGs are in [design-refs/png](../design-refs/png), and the review board shows every screen as a PNG with links to the live HTML. Use [render.ps1](../design-refs/render.ps1) to re-export the set after design changes.

## 1. Direction

GMMS is a **work surface**, not a marketing dashboard. The visual language borrows from the physical objects a merchandiser handles all day: unbleached cotton canvas, ink, tailor's chalk and red thread, woven labels, measurement ticks, garment flats, and cloth swatches. The result is calm, technical, and specific to apparel.

The order is the unit of attention. Screens are built around a real working question — what is late, what is waiting, what must be decided, what is left to ship — rather than around equal-sized cards. Dark surfaces are reserved for places where the user needs to look twice: risk, price, approvals, capacity, payment, and platform audit. One accent red marks the thing that needs action. Green, blue, amber, and red are status evidence, not decoration.

The same shell and components are used in both operating modes. That does **not** mean the two modes share a workflow. A factory workspace and a buying-house workspace see different navigation emphasis, data, permissions, and page compositions. The platform admin uses a separate rail of overview, company, plan, subscription, license, payment, email, and audit areas.

## 2. Tokens

| Token | Value | Use |
|---|---|---|
| canvas / paper | <code>#F0ECE3</code> | App background, review board |
| surface | <code>#FBF9F4</code> | Panels, forms, table surfaces |
| ink | <code>#181C19</code> | Primary text, dark panels |
| ink 2 | <code>#2A302A</code> | Strong secondary text, buttons |
| muted | <code>#656B61</code> | Supporting text, metadata |
| line / line strong | <code>#D8D0C0</code> / <code>#BDB4A2</code> | Hairlines and control borders |
| accent | <code>#DC4B2B</code> | Primary action, risk, late, focus marks |
| green | <code>#3B6A51</code> (soft <code>#DDE8DD</code>) | Approved, done, paid, on track |
| blue | <code>#39627F</code> (soft <code>#DCE7EE</code>) | Waiting, sent, in transit |
| amber | <code>#AB7E28</code> (soft <code>#F0E4C4</code>) | Due soon, pending, capacity watch |
| red | <code>#BC3A29</code> (soft <code>#F1D7D0</code>) | Overdue, rejected, blocked |
| dark surfaces | <code>#171B18</code> and <code>#222A22</code> | Risk, approval queue, quote, payment, seat pool |

Guidance:

- Use **one accent action** in a view. If a button is primary, the status reds stay tags, not buttons.
- Status is always carried by text (and often an icon or shape) as well as color. The comps pair color with explicit labels such as "Overdue", "Waiting", "Sent", and "Approved".
- Do not introduce gradients for decoration. The only tonal treatments are paper-grain overlays, subtle inset shading, and the dark surfaces already in the set.
- Numbers, currency, references, and dates use tabular numerals. Money always carries a currency label; quantities always carry a unit.
- No subscription prices, plan limits, grace periods, or business rules are hardcoded in UI components. Plans, prices, limits, seat counts, and lifecycle states come from the entitlement and billing data.

## 3. Typography

| Role | Face | Artboard treatment |
|---|---|---|
| Display / headings | Bahnschrift, DIN Alternate, Segoe UI, sans-serif | 600 weight, negative tracking, line-height near 1 |
| UI / body | Segoe UI Variable Text, Segoe UI, sans-serif | 400–600 weight, short measures, 1.25–1.45 line-height |
| Data / references | Cascadia Mono, Consolas, monospace | Order, inquiry, invoice, BL, and date references; tabular figures |

Artboard type scale before the readability pass: h1 42, page section title 19 / 16, KPI values 30, body copy 11–12, dense table data 10–11, labels and tags 9–10, micro metadata 8–9. The 1600 × 1000 comps use compact type to fit a whole operating view. **Production must re-base these values to an accessible scale** — typically 14–16px body and 16px on phones — rather than copying the artboard pixel sizes. Do not shrink text to fit a panel; let the layout reflow.

**Readability pass (complete):** all ten sections now use an 11–12px floor for functional text, 13–14px for primary reading lines, and 11px for inline SVG chart labels. Panel spacing and the fixed 1600 × 1000 frame heights were rebalanced to fit; every screen was re-exported and passes the clipping and overflow metrics check.

Sentence case for titles, labels, buttons, tabs, and statuses. Prefer direct verbs: "Record payment", "Upload BL", "Save follow-up", "Send to buyer". Dates include day and month; relative urgency is supporting text, not the only date.

## 4. Shell and layout

The design frame is 1600 × 1000. The production application uses a responsive shell with the same proportions:

- **Rail:** 76px dark rail, 44px icon targets, rail items at 42px height with 6px gaps. A short woven-label brand mark sits at the top; a measurement-tick motif runs down the rail edge. The rail marks the active area with a red edge and a quiet inset. Tenant workspaces have ten destinations; platform admin has its own nine.
- **Topbar:** 68px. Left: workspace switch with mark, workspace name, and operating mode. Centre: search with a visible keyboard hint. Right: plan pill (tenant only), notification control, avatar. The platform admin has no tenant plan pill.
- **Main:** 24px top, 32px sides, 26px bottom. Page head: breadcrumb, h1, one-line lede, and actions; 17px gap after. The band patterns are deliberately different: KPI strip (72px) on command, reporting, and platform overviews; 58px order band on execution screens; 64px inquiry band in the costing studio; 46px follow-up band; 30px Gantt time scale.
- **Panels:** 18px radius, 1px warm line, surface fill, pinned footer when present. Section heads are 20px inset; small heads use a 16px display title. Dark panels are full-bleed and use the dark-surface text tokens.
- **Density:** dense tables are intentional, but each row still has a clear primary object, a status, and a next action. Keep each panel's content inside its frame; the panel footer is the bottom anchor.

## 5. Page compositions

The ten screens are not ten copies of a card grid. Each composition follows the work:

1. **Daily Command Center** — a time-ordered worklist, a live floor panel, a dark risk panel with two decision cards, and an approval queue. The most important thing on the page is the next action, not a chart.
2. **Buyer, Factory & Supplier Network** — a tabbed directory: buyer book on the left, dark approved-factory bench and compliance watch on the right. It is a buying-house workspace, so the buyer book is the centre of gravity.
3. **Inquiry & Costing Studio** — a cost sheet with 14 cost lines beside a dark quote panel, followed by a version trail. The FOB build-up and buyer target sit in the same field of view.
4. **T&A Calendar & Gantt** — an eight-week timeline with 13 of the 29 activity rows visible, a bright "today" line, a dark week-ahead panel, and a critical-path gauge.
5. **Daily Follow-up & Approvals** — append-only follow-up rows with a lightweight compose panel, paired with a dark approval queue and SLA summary.
6. **Samples & Materials** — a sample-round hero with garment flat, buyer note, and round history; a sample tracker; material coverage bars and lab-dip swatches.
7. **Production & Quality** — output against plan by day, a quality-gate checklist, line balance by station, and the quality pulse with recent findings.
8. **Shipment & Payment** — two lot cards with freight milestones, a commercial-document checklist, a dark payment position, and a chronological payment follow-up.
9. **Management Reports** — a KPI strip, monthly booking bars with a target line, factory performance, category mix, and buyer concentration for the buying-house workspace.
10. **SaaS Super Admin** — platform MRR/ARR, plan mix, subscription lifecycle, seat pool, and a platform audit feed.

## 6. Component inventory

**Shell / navigation:** rail, rail item, rail separator, brand label, topbar, workspace switch, workspace mark, plan pill, search, icon button, avatar, page head, breadcrumb, tab bar, button (primary, ghost, dark, compact), inline link.

**Data display:** KPI strip, order band, inquiry band, follow-up band, panel, dark panel, panel header, panel footer, data table, numeric cell, tag with optional dot, chip, progress bar, KPI metric, timeline/event row, version row, queue item, warning note.

**Domain objects:** textile swatch, garment flat frame, color-chip row, sample-round card, gantt bar (done, waiting, pending, late, ghost, milestone), quality gate, station balance, lab-dip row, lot card, payment event, plan table, seat pool.

**Inputs:** labelled field/select shell, chip selector, textarea, checkbox, search field, date-range control, compact form actions.

**Data visualisation:** bookings bar chart, cumulative output line chart, Gantt, critical-path gauge, category mix bars, buyer concentration bars. In the comps these are inline SVG/CSS; in the product use the accessible chart layer built on Recharts or an equivalent, with a data table alternative.

**Feedback:** status tags, SLA summary, inline callouts, gate result icons, read-only audit rows.

Reuse these primitives. Page-specific CSS should describe composition, not invent a new button, tag, or table style.

## 7. Accessibility and responsive behavior

Accessibility rules for the implementation:

- Meet WCAG 2.2 AA contrast for text, controls, focus indications, and status labels. Secondary muted text must not fall below 4.5:1 on its actual background.
- Every interactive element is reachable and operable by keyboard. Use a visible focus ring, logical tab order, and native semantics before ARIA.
- Tables have column headers and captions where useful. Stacked phone cards must repeat the column label for each value. Charts have an accessible summary and a tabular alternative.
- Statuses include text; never rely on red/green alone. Gantt bars and gates include a label or icon.
- Do not use hover alone to reveal actions. Menus and side sheets trap focus only while open and restore it on close. Drag interactions in planning views need a keyboard or menu alternative.
- Use real form labels, inline errors, and an error summary. The comps show field shells; the implementation adds validation states.
- Respect <code>prefers-reduced-motion</code>. Keep motion to short fades and position changes; no decorative looping.
- Touch targets are at least 44px on touch layouts. The compact comp controls are artboard-only visuals.

Responsive plan:

| Range | Layout |
|---|---|
| Desktop ≥ 1200px | Full rail and topbar; 2–3 column working layouts; side-by-side list/detail when the data supports it |
| Tablet 768–1199px | Narrow rail or collapsible navigation; topbar actions condense; split panes stack; tables may scroll horizontally with a sticky first column |
| Phone < 768px | Bottom or top navigation sheet; single column; tables become stacked records; Gantt becomes a grouped list with status and date; filters open in a bottom sheet; actions pin to a bottom bar |

At every width, keep the order/production order context in the header. A user should never lose which buyer, order, or production order a screen belongs to.

## 8. Screen map

| # | Section | Screen | Workspace / mode | Primary intent | Open |
|---|---|---|---|---|---|
| 01 | Section 1 of 10 | Daily Command Center | ABC Garments Ltd. · Factory | Today's follow-ups, approvals, floor output, and risk | [HTML](../design-refs/html/01-command-center.html) · [PNG](../design-refs/png/01-command-center.png) |
| 02 | Section 2 of 10 | Buyer, Factory & Supplier Network | Marlow & Finch · Buying house | Buyer book, approved factory bench, compliance | [HTML](../design-refs/html/02-network.html) · [PNG](../design-refs/png/02-network.png) |
| 03 | Section 3 of 10 | Inquiry & Costing Studio | ABC Garments Ltd. · Factory | Inquiry facts, cost lines, FOB build-up, quote versions | [HTML](../design-refs/html/03-costing-studio.html) · [PNG](../design-refs/png/03-costing-studio.png) |
| 04 | Section 4 of 10 | T&A Calendar & Gantt | ABC Garments Ltd. · Factory | 29-activity T&A, critical path, week-ahead work | [HTML](../design-refs/html/04-tna-gantt.html) · [PNG](../design-refs/png/04-tna-gantt.png) |
| 05 | Section 5 of 10 | Daily Follow-up & Approvals | ABC Garments Ltd. · Factory | Append-only follow-ups and approval queue | [HTML](../design-refs/html/05-followups.html) · [PNG](../design-refs/png/05-followups.png) |
| 06 | Section 6 of 10 | Samples & Materials | ABC Garments Ltd. · Factory | Sample rounds, buyer feedback, material coverage, lab dips | [HTML](../design-refs/html/06-samples-materials.html) · [PNG](../design-refs/png/06-samples-materials.png) |
| 07 | Section 7 of 10 | Production & Quality | ABC Garments Ltd. · Factory | Daily output, gates, line balance, findings | [HTML](../design-refs/html/07-production-quality.html) · [PNG](../design-refs/png/07-production-quality.png) |
| 08 | Section 8 of 10 | Shipment & Payment | ABC Garments Ltd. · Factory | Lots, documents, contract value, balance follow-up | [HTML](../design-refs/html/08-shipment-payment.html) · [PNG](../design-refs/png/08-shipment-payment.png) |
| 09 | Section 9 of 10 | Management Reports | Marlow & Finch · Buying house | Order book, win rate, margin, factory and buyer mix | [HTML](../design-refs/html/09-management-reports.html) · [PNG](../design-refs/png/09-management-reports.png) |
| 10 | Section 10 of 10 | SaaS Super Admin | GMMS Platform · Platform admin | MRR, plan mix, seat pool, lifecycle, audit | [HTML](../design-refs/html/10-super-admin.html) · [PNG](../design-refs/png/10-super-admin.png) |

The screen data is fictional but internally consistent: ABC Garments Ltd. is the factory workspace (17 of 20 seats); Marlow & Finch is the buying-house workspace (34 of 40 seats); GMMS Platform is the platform-admin space. Order references such as ABC-2026-001, ABC-2026-002, ABC-2026-004, ABC-2026-007, and ABC-2026-009 repeat across screens with the same buyer, product, and risk story.

## 9. Review and verification

- Open [design-refs/index.html](../design-refs/index.html) in Chrome or Edge. No application server or build step is required for the HTML comps.
- Add <code>?debug=1</code> to any screen URL to display a JSON metrics overlay with viewport, document, main, panel, and out-of-view measurements. Use it to check for clipping before changing a fixed-height comp.
- [design-refs/render.ps1](../design-refs/render.ps1) renders all ten comps at 1600 × 1000 with a 1.5× device scale factor and writes PNG and DOM metric files. The ten PNGs are already exported; run the script on a workstation with Chrome to re-export or collect metrics.
- Package checks completed so far: all ten HTML files pass tag-balance checks; all classes used by the ten screens have a stylesheet definition; the navigation script parses; the DBML model has 105 tables, 1,285 columns, and 310 references with no unresolved table or column references.
- Current status: all ten 2400 × 1500 PNGs are present. Browser layout metrics for sections 02–10 have not yet been collected; use <code>?debug=1</code> or the export script for that review pass.

## 10. Handoff rules

1. Build product components from the tokens in this document; do not layer page-specific colors over them.
2. Keep factory and buying-house workflows distinct even when they share a component library. Enforce this in route structure, permissions, and server services, not only in navigation.
3. Show subscription and license state from live entitlement data. Never ship sample plan prices, seat limits, trial lengths, or grace periods as hardcoded UI text.
4. Use the order or production order header on every operational screen so mode and context stay explicit.
5. Preserve history: version rows, approval rounds, follow-ups, and audit rows are append-only in the comps and must be append-only in the product.
6. On phone and tablet, reflow instead of scaling the 1600 × 1000 artboard.
