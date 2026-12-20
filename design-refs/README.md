# GMMS Phase 0 design references

Ten fixed **1600 × 1000** interface comps for the Garments Merchandising Management System, one per operating view. The board at [index.html](index.html) is the review entry point. The system direction and the screen map are in [docs/08-ui-ux-direction.md](../docs/08-ui-ux-direction.md).

**Current export status:** all ten screens have been rendered at **2400 × 1500**, with the PNGs in [png](png). The review board shows the PNG for every section and links to the live HTML and the individual PNG. All ten pass the clipping and overflow check.

## The ten sections

| # | Screen | Workspace context | HTML comp | PNG |
|---|---|---|---|---|
| 01 | Daily Command Center | ABC Garments Ltd. · Factory | [01-command-center.html](html/01-command-center.html) | [Rendered](png/01-command-center.png) |
| 02 | Buyer, Factory & Supplier Network | Marlow & Finch · Buying house | [02-network.html](html/02-network.html) | [Rendered](png/02-network.png) |
| 03 | Inquiry & Costing Studio | ABC Garments Ltd. · Factory | [03-costing-studio.html](html/03-costing-studio.html) | [Rendered](png/03-costing-studio.png) |
| 04 | T&A Calendar & Gantt | ABC Garments Ltd. · Factory | [04-tna-gantt.html](html/04-tna-gantt.html) | [Rendered](png/04-tna-gantt.png) |
| 05 | Daily Follow-up & Approvals | ABC Garments Ltd. · Factory | [05-followups.html](html/05-followups.html) | [Rendered](png/05-followups.png) |
| 06 | Samples & Materials | ABC Garments Ltd. · Factory | [06-samples-materials.html](html/06-samples-materials.html) | [Rendered](png/06-samples-materials.png) |
| 07 | Production & Quality | ABC Garments Ltd. · Factory | [07-production-quality.html](html/07-production-quality.html) | [Rendered](png/07-production-quality.png) |
| 08 | Shipment & Payment | ABC Garments Ltd. · Factory | [08-shipment-payment.html](html/08-shipment-payment.html) | [Rendered](png/08-shipment-payment.png) |
| 09 | Management Reports | Marlow & Finch · Buying house | [09-management-reports.html](html/09-management-reports.html) | [Rendered](png/09-management-reports.png) |
| 10 | SaaS Super Admin | GMMS Platform · Platform admin | [10-super-admin.html](html/10-super-admin.html) | [Rendered](png/10-super-admin.png) |

Each source frame covers one section only. The export script writes one PNG per screen and never combines sections. The gallery page is a review board for navigating the ten comps, not a combined design image.

## Review

1. Open [index.html](index.html) in Chrome or Edge. No server, build step, or internet connection is needed.
2. Scroll the board. Each card has a "Section X of 10" label, the workspace context, the rationale, and a preview. Click a preview to open its full-size HTML screen in a new tab.
3. The authored frame is fixed at 1600 × 1000; do not expect a full-size screen to scroll. Anything clipped at that size is a layout finding, and the ?debug=1 metrics list it.
4. Add **?debug=1** to a screen URL to append a JSON metrics block from [src/chrome.js](src/chrome.js). It reports the viewport, document, main area, panels, clipped elements, and out-of-view elements.
5. All data is fictional but consistent across screens. ABC Garments Ltd. is the factory workspace, Marlow & Finch is the buying-house workspace, and GMMS Platform is the platform-admin space.

## Export PNGs

Requirements: Windows PowerShell 5.1 or PowerShell 7+, and Chrome or Edge. The script finds the browser from CHROME_PATH, the standard install locations, or the -Browser argument.

Run from this folder:

~~~powershell
powershell -ExecutionPolicy Bypass -File .\render.ps1 -SkipExisting
~~~

To re-export everything:

~~~powershell
powershell -ExecutionPolicy Bypass -File .\render.ps1
~~~

Options:

- **-SkipExisting** keeps any valid PNG already on disk.
- **-NoMetrics** skips the dump-dom pass.
- **-Only** limits the run to one screen, for example <code>-Only 01</code>.
- **-Browser** takes a full path, for example <code>-Browser 'C:\Program Files\Google\Chrome\Application\chrome.exe'</code>.

Outputs:

- <code>png/&lt;screen&gt;.png</code> — 2400 × 1500 pixels, from 1600 × 1000 at a 1.5 device scale factor.
- <code>png/_debug/&lt;screen&gt;.dom.html</code> — the DOM with the <code>?debug=1</code> metrics block appended, unless -NoMetrics is used.

The board uses static PNG previews, so it does not depend on iframes or client-side scripting. The export script writes only inside this folder and uses, then removes, a temporary system browser profile.

## Folder map

~~~text
design-refs/
  index.html              review board
  README.md               this file
  render.ps1              PNG + DOM-metrics export
  src/
    styles.css            tokens, shell, components, screen compositions
    chrome.js             tenant/platform rail, workspace switch, topbar, debug overlay
  html/
    01-command-center.html
    ...
    10-super-admin.html
  png/
    01-command-center.png ... 10-super-admin.png   the ten exports
~~~

The prototype uses system fonts (Bahnschrift / Segoe UI / Cascadia Mono fallbacks) and inline SVG. There are no webfont, image, or network requests.

## Design rules in force

- One shared palette and component set across factory, buying house, and platform admin views; different workflows and content.
- Dark surfaces only for risk, approval queue, quote, capacity, payment, and platform audit.
- Every status uses text as well as colour.
- Prices, plan limits, trial timing, and grace periods are data-driven in the product. The comps show configuration examples, not constants.
- The product must reflow for tablet and phone. Do not ship the fixed 1600 × 1000 artboard as the responsive interface.
- Version rows, follow-ups, approvals, and audit rows are append-only.
- Readability pass complete on all ten sections: functional text now uses an 11–12px floor, primary reading text 13–14px, and inline SVG chart labels 11px. The fixed frames were rebalanced and re-exported; all ten pass the clipping and overflow check.

## Known limitations

- The phase has no application code. These are design references and the implementation blueprint in <code>docs/</code>.
- The comps do not cover authentication screens, onboarding, mobile-specific layouts, email templates, or every CRUD dialog. Those follow the same primitives in Phase 1 and later.
- The PNGs are the current rendered reference. All ten 1600 × 1000 frames pass the metrics check for clipped or out-of-view elements, but responsive reflow still needs to be built and tested.
