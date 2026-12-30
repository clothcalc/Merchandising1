/**
 * FOB costing sheet templates and calculation engine.
 *
 * The sheet mirrors the standard merchandising FOB table:
 * A. Fabric Cost, B. Trims & Accessories, C. Value-Added Processes,
 * D. Cost of Making (CM), E. Commercial, Testing & Margin.
 * Pure data + pure calculation so the builder UI and export tests share one
 * source of truth.
 */

export type CostingLineBasis =
  | 'dozen'
  | 'piece'
  | 'pcs'
  | 'percent_material_cm'
  | 'percent_cost_so_far'
  | 'fob_percent';

export type CostingLine = {
  id: string;
  name: string;
  basis: CostingLineBasis;
  consumption: number;
  perPieces: number;
  wastagePct: number;
  unitPrice: number;
  unitLabel: string;
};

export type CostingSectionKey = 'fabric' | 'trims' | 'process' | 'cm' | 'commercial';

export type CostingSection = {
  key: CostingSectionKey;
  title: string;
  lines: CostingLine[];
};

export type CostingMeta = {
  styleName: string;
  styleNo: string;
  buyerName: string;
  orderQty: number;
  currency: string;
  date: string;
  merchandiser: string;
  notes: string;
};

export type CostingSheetState = {
  templateId: string;
  meta: CostingMeta;
  sections: CostingSection[];
};

type TemplateLine = Omit<CostingLine, 'id'>;

export type CostingTemplate = {
  id: string;
  name: string;
  group: 'Knit' | 'Woven' | 'Bags' | 'Other';
  description: string;
  defaultOrderQty: number;
  sections: Array<{ key: CostingSectionKey; title: string; lines: TemplateLine[] }>;
};

export const COSTING_SECTION_TITLES: Record<CostingSectionKey, string> = {
  fabric: 'A. Fabric Cost',
  trims: 'B. Trims & Accessories',
  process: 'C. Value-Added Processes',
  cm: 'D. Cost of Making (CM)',
  commercial: 'E. Commercial, Testing & Margin'
};

export const COSTING_SECTION_KEYS: CostingSectionKey[] = ['fabric', 'trims', 'process', 'cm', 'commercial'];

export const COSTING_CURRENCIES = ['USD', 'EUR', 'GBP', 'INR', 'BDT', 'AUD', 'CAD'];

export const BASIS_OPTIONS: Array<{ value: CostingLineBasis; label: string }> = [
  { value: 'dozen', label: 'Per dozen' },
  { value: 'piece', label: 'Per piece' },
  { value: 'pcs', label: 'Per N pcs' },
  { value: 'percent_material_cm', label: '% of Material + CM' },
  { value: 'percent_cost_so_far', label: '% of cost so far' },
  { value: 'fob_percent', label: '% of FOB (commission)' }
];

export const BASIS_OPTIONS_BY_SECTION: Record<CostingSectionKey, CostingLineBasis[]> = {
  fabric: ['dozen', 'piece', 'pcs'],
  trims: ['dozen', 'piece', 'pcs'],
  process: ['dozen', 'piece', 'pcs'],
  cm: ['dozen', 'piece', 'pcs'],
  commercial: ['dozen', 'piece', 'pcs', 'percent_material_cm', 'percent_cost_so_far', 'fob_percent']
};

const line = (
  name: string,
  basis: CostingLineBasis,
  consumption: number,
  unitPrice: number,
  unitLabel: string,
  wastagePct = 0,
  perPieces = 1
): TemplateLine => ({ name, basis, consumption, perPieces, wastagePct, unitPrice, unitLabel });

const pct = (name: string, basis: CostingLineBasis, percent: number): TemplateLine =>
  line(name, basis, percent, 0, '%');

const sections = (input: {
  fabric: TemplateLine[];
  trims: TemplateLine[];
  process: TemplateLine[];
  cm: TemplateLine[];
  commercial: TemplateLine[];
}): CostingTemplate['sections'] =>
  COSTING_SECTION_KEYS.map((key) => ({ key, title: COSTING_SECTION_TITLES[key], lines: input[key] }));

export const COSTING_TEMPLATES: CostingTemplate[] = [
  {
    id: 'knit-tshirt',
    name: 'Knit T-Shirt',
    group: 'Knit',
    description: 'Basic single-jersey crew-neck T-shirt with rib collar, labels, print and carton.',
    defaultOrderQty: 1200,
    sections: sections({
      fabric: [
        line('Shell — Single jersey 180 GSM', 'dozen', 2.2, 6.5, 'kg', 5),
        line('Rib collar & cuffs', 'dozen', 0.2, 7.0, 'kg', 5)
      ],
      trims: [
        line('Sewing thread', 'pcs', 1, 2.2, 'cone', 0, 40),
        line('Neck label & care label', 'piece', 1, 0.08, 'set', 3),
        line('Polybag', 'piece', 1, 0.04, 'pc', 2),
        line('Export carton', 'pcs', 1, 1.1, 'ctn', 2, 50)
      ],
      process: [line('Screen print / embroidery', 'piece', 1, 0.2, 'pc')],
      cm: [line('Cutting, sewing, finishing & factory overhead', 'piece', 1, 0.45, 'pc')],
      commercial: [
        line('Lab testing & inspection', 'dozen', 1, 0.5, 'lot'),
        pct('Commercial / L/C & bank charges', 'percent_material_cm', 3.5),
        pct('Factory profit / margin', 'percent_cost_so_far', 10),
        pct('Buying house commission', 'fob_percent', 0)
      ]
    })
  },
  {
    id: 'knit-polo',
    name: 'Knit Polo Shirt',
    group: 'Knit',
    description: 'Pique polo shirt with collar/cuff rib, buttons, embroidery and export packing.',
    defaultOrderQty: 1200,
    sections: sections({
      fabric: [
        line('Shell — Pique 220 GSM', 'dozen', 2.4, 7.2, 'kg', 5),
        line('Collar & cuff rib', 'dozen', 0.32, 7.8, 'kg', 5)
      ],
      trims: [
        line('Sewing thread', 'pcs', 1, 2.5, 'cone', 0, 40),
        line('Buttons', 'piece', 3, 0.015, 'pcs', 3),
        line('Labels (main, care, size)', 'piece', 1, 0.08, 'set', 3),
        line('Polybag', 'piece', 1, 0.04, 'pc', 2),
        line('Export carton', 'pcs', 1, 1.1, 'ctn', 2, 50)
      ],
      process: [line('Chest embroidery', 'piece', 1, 0.35, 'pc')],
      cm: [line('Cutting, sewing, finishing & factory overhead', 'piece', 1, 0.85, 'pc')],
      commercial: [
        line('Lab testing & inspection', 'dozen', 1, 0.8, 'lot'),
        pct('Commercial / L/C & bank charges', 'percent_material_cm', 3.5),
        pct('Factory profit / margin', 'percent_cost_so_far', 10),
        pct('Buying house commission', 'fob_percent', 0)
      ]
    })
  },
  {
    id: 'knit-hoodie',
    name: 'Hoodie / Sweatshirt',
    group: 'Knit',
    description: 'Fleece pullover hoodie with rib cuffs/hem, drawcord, eyelets and chest print.',
    defaultOrderQty: 800,
    sections: sections({
      fabric: [
        line('Shell — Fleece 320 GSM', 'dozen', 4.8, 5.2, 'kg', 5),
        line('Rib cuffs & hem', 'dozen', 0.45, 6.2, 'kg', 5)
      ],
      trims: [
        line('Sewing thread', 'pcs', 1, 2.8, 'cone', 0, 30),
        line('Drawstring cord', 'piece', 1, 0.08, 'pc', 3),
        line('Metal eyelets', 'piece', 2, 0.01, 'pcs', 3),
        line('Labels (main, care, size)', 'piece', 1, 0.08, 'set', 3),
        line('Polybag', 'piece', 1, 0.05, 'pc', 2),
        line('Export carton', 'pcs', 1, 1.2, 'ctn', 2, 30)
      ],
      process: [line('Chest print', 'piece', 1, 0.3, 'pc')],
      cm: [line('Cutting, sewing, finishing & factory overhead', 'piece', 1, 1.55, 'pc')],
      commercial: [
        line('Lab testing & inspection', 'dozen', 1, 1.0, 'lot'),
        pct('Commercial / L/C & bank charges', 'percent_material_cm', 3.5),
        pct('Factory profit / margin', 'percent_cost_so_far', 12),
        pct('Buying house commission', 'fob_percent', 0)
      ]
    })
  },
  {
    id: 'knit-tank',
    name: 'Tank Top / Crop Top',
    group: 'Knit',
    description: 'Lightweight jersey tank or crop top with binding, label and small print.',
    defaultOrderQty: 1500,
    sections: sections({
      fabric: [
        line('Shell — Single jersey 160 GSM', 'dozen', 1.2, 6.8, 'kg', 5),
        line('Neck & armhole binding', 'dozen', 0.12, 6.9, 'kg', 5)
      ],
      trims: [
        line('Sewing thread', 'pcs', 1, 2.0, 'cone', 0, 40),
        line('Labels (main, care, size)', 'piece', 1, 0.06, 'set', 3),
        line('Polybag', 'piece', 1, 0.04, 'pc', 2),
        line('Export carton', 'pcs', 1, 1.0, 'ctn', 2, 60)
      ],
      process: [line('Small chest print', 'piece', 1, 0.18, 'pc')],
      cm: [line('Cutting, sewing, finishing & factory overhead', 'piece', 1, 0.35, 'pc')],
      commercial: [
        line('Lab testing & inspection', 'dozen', 1, 0.4, 'lot'),
        pct('Commercial / L/C & bank charges', 'percent_material_cm', 3.5),
        pct('Factory profit / margin', 'percent_cost_so_far', 10),
        pct('Buying house commission', 'fob_percent', 0)
      ]
    })
  },
  {
    id: 'knit-leggings',
    name: 'Leggings / Joggers',
    group: 'Knit',
    description: 'Stretch knit leggings or joggers with elastic waistband, drawcord and heat-transfer logo.',
    defaultOrderQty: 1200,
    sections: sections({
      fabric: [
        line('Shell — Stretch knit 240 GSM', 'dozen', 2.8, 5.8, 'kg', 5),
        line('Waistband elastic', 'piece', 0.6, 0.35, 'yd', 3)
      ],
      trims: [
        line('Sewing thread', 'pcs', 1, 2.2, 'cone', 0, 40),
        line('Drawcord', 'piece', 0.8, 0.08, 'yd', 3),
        line('Labels (main, care, size)', 'piece', 1, 0.06, 'set', 3),
        line('Polybag', 'piece', 1, 0.04, 'pc', 2),
        line('Export carton', 'pcs', 1, 1.0, 'ctn', 2, 60)
      ],
      process: [line('Heat transfer logo', 'piece', 1, 0.12, 'pc')],
      cm: [line('Cutting, sewing, finishing & factory overhead', 'piece', 1, 0.75, 'pc')],
      commercial: [
        line('Lab testing & inspection', 'dozen', 1, 0.5, 'lot'),
        pct('Commercial / L/C & bank charges', 'percent_material_cm', 3.5),
        pct('Factory profit / margin', 'percent_cost_so_far', 10),
        pct('Buying house commission', 'fob_percent', 0)
      ]
    })
  },
  {
    id: 'knit-sweater',
    name: 'Sweater / Knitwear',
    group: 'Knit',
    description: 'Flat-knit or circular-knit sweater with yarn/fabric input, labels, softening and packing.',
    defaultOrderQty: 600,
    sections: sections({
      fabric: [line('Yarn / fabric', 'dozen', 3.2, 9.5, 'kg', 3)],
      trims: [
        line('Sewing thread', 'pcs', 1, 2.5, 'cone', 0, 25),
        line('Labels (main, care, size)', 'piece', 1, 0.08, 'set', 3),
        line('Polybag', 'piece', 1, 0.05, 'pc', 2),
        line('Export carton', 'pcs', 1, 1.2, 'ctn', 2, 20)
      ],
      process: [line('Washing / softening', 'piece', 1, 0.4, 'pc')],
      cm: [line('Cutting, sewing, finishing & factory overhead', 'piece', 1, 2.4, 'pc')],
      commercial: [
        line('Lab testing & inspection', 'dozen', 1, 1.2, 'lot'),
        pct('Commercial / L/C & bank charges', 'percent_material_cm', 3.5),
        pct('Factory profit / margin', 'percent_cost_so_far', 12),
        pct('Buying house commission', 'fob_percent', 0)
      ]
    })
  },
  {
    id: 'woven-shirt',
    name: 'Woven Long-Sleeve Shirt',
    group: 'Woven',
    description: 'Standard woven shirt costing matching the reference layout: shell, contrast, interlining, trims, wash, print and CM.',
    defaultOrderQty: 1200,
    sections: sections({
      fabric: [
        line('Shell / Main fabric', 'dozen', 18, 2.2, 'yd', 5),
        line('Contrast / pocketing / rib', 'dozen', 1.5, 1.1, 'yd', 5),
        line('Interlining / fusible', 'dozen', 2, 0.45, 'yd', 3)
      ],
      trims: [
        line('Sewing thread', 'pcs', 1, 1.8, 'cone', 0, 18),
        line('Buttons / zipper / rivets', 'piece', 8, 0.015, 'pcs', 3),
        line('Labels (main, care, size)', 'piece', 1, 0.06, 'set', 3),
        line('Hangtag, price ticket, barcode', 'piece', 1, 0.05, 'set', 3),
        line('Polybag', 'piece', 1, 0.04, 'pc', 2),
        line('Export carton', 'pcs', 1, 1.2, 'ctn', 2, 24)
      ],
      process: [
        line('Garment wash (enzyme / softener)', 'piece', 1, 0.35, 'pc'),
        line('Screen print / embroidery', 'piece', 1, 0.25, 'pc')
      ],
      cm: [line('Cutting, sewing, finishing & factory overhead', 'piece', 1, 1.1, 'pc')],
      commercial: [
        line('Lab testing & inspection', 'dozen', 1, 0.6, 'lot'),
        pct('Commercial / L/C & bank charges', 'percent_material_cm', 3.5),
        pct('Factory profit / margin', 'percent_cost_so_far', 10),
        pct('Buying house commission', 'fob_percent', 0)
      ]
    })
  },
  {
    id: 'woven-denim',
    name: 'Denim Jeans / Bottoms',
    group: 'Woven',
    description: 'Five-pocket denim jeans or bottoms with pocket lining, rivets, zip and garment wash.',
    defaultOrderQty: 1000,
    sections: sections({
      fabric: [
        line('Shell — Denim', 'piece', 1.45, 3.2, 'yd', 5),
        line('Pocket lining', 'piece', 0.22, 1.1, 'yd', 5),
        line('Interlining / fusible', 'piece', 0.1, 0.45, 'yd', 3)
      ],
      trims: [
        line('Sewing thread', 'pcs', 1, 2.8, 'cone', 0, 25),
        line('Buttons / rivets', 'piece', 6, 0.025, 'pcs', 3),
        line('Zipper', 'piece', 1, 0.35, 'pc', 2),
        line('Labels (main, care, size)', 'piece', 1, 0.08, 'set', 3),
        line('Polybag', 'piece', 1, 0.04, 'pc', 2),
        line('Export carton', 'pcs', 1, 1.2, 'ctn', 2, 24)
      ],
      process: [line('Garment wash', 'piece', 1, 0.85, 'pc')],
      cm: [line('Cutting, sewing, finishing & factory overhead', 'piece', 1, 1.4, 'pc')],
      commercial: [
        line('Lab testing & inspection', 'dozen', 1, 1.0, 'lot'),
        pct('Commercial / L/C & bank charges', 'percent_material_cm', 3.5),
        pct('Factory profit / margin', 'percent_cost_so_far', 12),
        pct('Buying house commission', 'fob_percent', 0)
      ]
    })
  },
  {
    id: 'woven-chinos',
    name: 'Chinos / Woven Trousers',
    group: 'Woven',
    description: 'Cotton twill chinos or woven trousers with pocketing, zip, buttons and pressing.',
    defaultOrderQty: 1000,
    sections: sections({
      fabric: [
        line('Shell — Cotton twill', 'piece', 1.35, 2.8, 'yd', 5),
        line('Pocketing', 'piece', 0.25, 1.05, 'yd', 5),
        line('Interlining / fusible', 'piece', 0.08, 0.45, 'yd', 3)
      ],
      trims: [
        line('Sewing thread', 'pcs', 1, 2.6, 'cone', 0, 25),
        line('Buttons', 'piece', 4, 0.02, 'pcs', 3),
        line('Zipper', 'piece', 1, 0.3, 'pc', 2),
        line('Labels (main, care, size)', 'piece', 1, 0.07, 'set', 3),
        line('Polybag', 'piece', 1, 0.04, 'pc', 2),
        line('Export carton', 'pcs', 1, 1.1, 'ctn', 2, 24)
      ],
      process: [line('Pressing / creasing', 'piece', 1, 0.12, 'pc')],
      cm: [line('Cutting, sewing, finishing & factory overhead', 'piece', 1, 1.05, 'pc')],
      commercial: [
        line('Lab testing & inspection', 'dozen', 1, 0.8, 'lot'),
        pct('Commercial / L/C & bank charges', 'percent_material_cm', 3.5),
        pct('Factory profit / margin', 'percent_cost_so_far', 11),
        pct('Buying house commission', 'fob_percent', 0)
      ]
    })
  },
  {
    id: 'woven-shorts',
    name: 'Woven Shorts',
    group: 'Woven',
    description: 'Casual woven shorts with pocketing, button/zip fly, light wash and carton packing.',
    defaultOrderQty: 1500,
    sections: sections({
      fabric: [
        line('Shell — Woven cotton', 'piece', 0.85, 2.4, 'yd', 5),
        line('Pocketing', 'piece', 0.16, 1.05, 'yd', 5)
      ],
      trims: [
        line('Sewing thread', 'pcs', 1, 2.4, 'cone', 0, 30),
        line('Button', 'piece', 1, 0.02, 'pc', 3),
        line('Zipper', 'piece', 1, 0.25, 'pc', 2),
        line('Labels (main, care, size)', 'piece', 1, 0.07, 'set', 3),
        line('Polybag', 'piece', 1, 0.04, 'pc', 2),
        line('Export carton', 'pcs', 1, 1.0, 'ctn', 2, 36)
      ],
      process: [line('Garment wash', 'piece', 1, 0.2, 'pc')],
      cm: [line('Cutting, sewing, finishing & factory overhead', 'piece', 1, 0.65, 'pc')],
      commercial: [
        line('Lab testing & inspection', 'dozen', 1, 0.5, 'lot'),
        pct('Commercial / L/C & bank charges', 'percent_material_cm', 3.5),
        pct('Factory profit / margin', 'percent_cost_so_far', 10),
        pct('Buying house commission', 'fob_percent', 0)
      ]
    })
  },
  {
    id: 'woven-jacket',
    name: 'Woven Jacket / Outerwear',
    group: 'Woven',
    description: 'Lined woven jacket with interlining, zip, snaps and garment wash.',
    defaultOrderQty: 600,
    sections: sections({
      fabric: [
        line('Shell fabric', 'piece', 2.3, 3.6, 'yd', 5),
        line('Lining fabric', 'piece', 1.6, 1.8, 'yd', 5),
        line('Interlining / fusible', 'piece', 0.35, 0.45, 'yd', 3)
      ],
      trims: [
        line('Sewing thread', 'pcs', 1, 3.2, 'cone', 0, 20),
        line('Zipper', 'piece', 1, 0.9, 'pc', 2),
        line('Snap buttons', 'piece', 4, 0.03, 'pcs', 3),
        line('Labels (main, care, size)', 'piece', 1, 0.09, 'set', 3),
        line('Polybag', 'piece', 1, 0.06, 'pc', 2),
        line('Export carton', 'pcs', 1, 1.4, 'ctn', 2, 12)
      ],
      process: [line('Garment dye / wash', 'piece', 1, 0.6, 'pc')],
      cm: [line('Cutting, sewing, finishing & factory overhead', 'piece', 1, 2.2, 'pc')],
      commercial: [
        line('Lab testing & inspection', 'dozen', 1, 1.5, 'lot'),
        pct('Commercial / L/C & bank charges', 'percent_material_cm', 3.5),
        pct('Factory profit / margin', 'percent_cost_so_far', 12),
        pct('Buying house commission', 'fob_percent', 0)
      ]
    })
  },
  {
    id: 'woven-dress',
    name: 'Woven Dress',
    group: 'Woven',
    description: 'Lined woven dress with zip, interlining, print and export packing.',
    defaultOrderQty: 800,
    sections: sections({
      fabric: [
        line('Shell fabric', 'piece', 2.1, 2.6, 'yd', 5),
        line('Lining fabric', 'piece', 0.5, 1.3, 'yd', 5),
        line('Interlining / fusible', 'piece', 0.1, 0.45, 'yd', 3)
      ],
      trims: [
        line('Sewing thread', 'pcs', 1, 2.5, 'cone', 0, 30),
        line('Zipper', 'piece', 1, 0.25, 'pc', 2),
        line('Labels (main, care, size)', 'piece', 1, 0.07, 'set', 3),
        line('Polybag', 'piece', 1, 0.04, 'pc', 2),
        line('Export carton', 'pcs', 1, 1.0, 'ctn', 2, 40)
      ],
      process: [line('Print / finishing', 'piece', 1, 0.15, 'pc')],
      cm: [line('Cutting, sewing, finishing & factory overhead', 'piece', 1, 1.05, 'pc')],
      commercial: [
        line('Lab testing & inspection', 'dozen', 1, 0.8, 'lot'),
        pct('Commercial / L/C & bank charges', 'percent_material_cm', 3.5),
        pct('Factory profit / margin', 'percent_cost_so_far', 11),
        pct('Buying house commission', 'fob_percent', 0)
      ]
    })
  },
  {
    id: 'bag-tote',
    name: 'Tote Bag',
    group: 'Bags',
    description: 'Canvas tote bag with webbing handles, label, screen print and master carton.',
    defaultOrderQty: 2000,
    sections: sections({
      fabric: [
        line('Shell — Canvas', 'piece', 0.6, 2.4, 'yd', 5),
        line('Webbing handles', 'piece', 1.2, 0.45, 'yd', 3)
      ],
      trims: [
        line('Sewing thread', 'pcs', 1, 2.2, 'cone', 0, 40),
        line('Woven label', 'piece', 1, 0.06, 'pc', 3),
        line('Polybag', 'piece', 1, 0.04, 'pc', 2),
        line('Export carton', 'pcs', 1, 1.0, 'ctn', 2, 50)
      ],
      process: [line('Screen print', 'piece', 1, 0.2, 'pc')],
      cm: [line('Cutting, stitching, finishing & overhead', 'piece', 1, 0.45, 'pc')],
      commercial: [
        line('Lab testing & inspection', 'dozen', 1, 0.4, 'lot'),
        pct('Commercial / L/C & bank charges', 'percent_material_cm', 3),
        pct('Factory profit / margin', 'percent_cost_so_far', 10),
        pct('Buying house commission', 'fob_percent', 0)
      ]
    })
  },
  {
    id: 'bag-backpack',
    name: 'Backpack',
    group: 'Bags',
    description: 'Multi-panel backpack with lining, padding, zippers, buckles and logo embroidery.',
    defaultOrderQty: 1000,
    sections: sections({
      fabric: [
        line('Shell fabric', 'piece', 1.1, 3.2, 'yd', 5),
        line('Lining fabric', 'piece', 0.8, 1.5, 'yd', 5),
        line('Foam padding', 'piece', 0.3, 2.0, 'yd', 3)
      ],
      trims: [
        line('Sewing thread', 'pcs', 1, 3.0, 'cone', 0, 20),
        line('Zippers', 'piece', 3, 0.25, 'pcs', 3),
        line('Buckles / adjusters', 'piece', 4, 0.04, 'pcs', 3),
        line('Webbing straps', 'piece', 2.5, 0.15, 'yd', 3),
        line('Labels (main, care)', 'piece', 1, 0.08, 'set', 3),
        line('Polybag', 'piece', 1, 0.06, 'pc', 2),
        line('Export carton', 'pcs', 1, 1.3, 'ctn', 2, 12)
      ],
      process: [line('Logo embroidery', 'piece', 1, 0.35, 'pc')],
      cm: [line('Cutting, stitching, finishing & overhead', 'piece', 1, 1.6, 'pc')],
      commercial: [
        line('Lab testing & inspection', 'dozen', 1, 0.8, 'lot'),
        pct('Commercial / L/C & bank charges', 'percent_material_cm', 3.5),
        pct('Factory profit / margin', 'percent_cost_so_far', 12),
        pct('Buying house commission', 'fob_percent', 0)
      ]
    })
  },
  {
    id: 'bag-drawstring',
    name: 'Drawstring Pouch',
    group: 'Bags',
    description: 'Small drawstring pouch with cord, cord lock, print and bulk carton.',
    defaultOrderQty: 3000,
    sections: sections({
      fabric: [line('Shell fabric', 'piece', 0.25, 1.6, 'yd', 5)],
      trims: [
        line('Sewing thread', 'pcs', 1, 1.5, 'cone', 0, 100),
        line('Drawstring cord', 'piece', 0.9, 0.1, 'yd', 3),
        line('Cord lock', 'piece', 1, 0.03, 'pc', 3),
        line('Label', 'piece', 1, 0.05, 'pc', 3),
        line('Export carton', 'pcs', 1, 0.8, 'ctn', 2, 100)
      ],
      process: [line('Screen print', 'piece', 1, 0.15, 'pc')],
      cm: [line('Cutting, stitching, finishing & overhead', 'piece', 1, 0.25, 'pc')],
      commercial: [
        line('Lab testing & inspection', 'dozen', 1, 0.3, 'lot'),
        pct('Commercial / L/C & bank charges', 'percent_material_cm', 3),
        pct('Factory profit / margin', 'percent_cost_so_far', 10),
        pct('Buying house commission', 'fob_percent', 0)
      ]
    })
  },
  {
    id: 'bag-shopping',
    name: 'Non-Woven Shopping Bag',
    group: 'Bags',
    description: 'Reusable non-woven shopping bag with handles, print and carton packing.',
    defaultOrderQty: 5000,
    sections: sections({
      fabric: [
        line('Shell — Non-woven fabric', 'piece', 0.4, 1.2, 'yd', 5),
        line('Handle material', 'piece', 0.8, 0.12, 'yd', 3)
      ],
      trims: [
        line('Label', 'piece', 1, 0.04, 'pc', 3),
        line('Export carton', 'pcs', 1, 0.9, 'ctn', 2, 100)
      ],
      process: [line('Print', 'piece', 1, 0.18, 'pc')],
      cm: [line('Cutting, stitching, finishing & overhead', 'piece', 1, 0.2, 'pc')],
      commercial: [
        line('Lab testing & inspection', 'dozen', 1, 0.3, 'lot'),
        pct('Commercial / L/C & bank charges', 'percent_material_cm', 3),
        pct('Factory profit / margin', 'percent_cost_so_far', 10),
        pct('Buying house commission', 'fob_percent', 0)
      ]
    })
  },
  {
    id: 'other-swimwear',
    name: 'Swimwear',
    group: 'Other',
    description: 'Stretch swimwear with lining, elastic, heat-transfer logo and labels.',
    defaultOrderQty: 1000,
    sections: sections({
      fabric: [
        line('Shell — Swimwear fabric', 'dozen', 1.6, 12.0, 'kg', 5),
        line('Lining fabric', 'dozen', 0.7, 8.0, 'kg', 5),
        line('Elastic', 'piece', 2.0, 0.18, 'yd', 3)
      ],
      trims: [
        line('Sewing thread', 'pcs', 1, 2.5, 'cone', 0, 50),
        line('Labels (main, care, size)', 'piece', 1, 0.06, 'set', 3),
        line('Polybag', 'piece', 1, 0.04, 'pc', 2),
        line('Export carton', 'pcs', 1, 0.9, 'ctn', 2, 60)
      ],
      process: [line('Heat transfer logo', 'piece', 1, 0.15, 'pc')],
      cm: [line('Cutting, sewing, finishing & factory overhead', 'piece', 1, 0.95, 'pc')],
      commercial: [
        line('Lab testing & inspection', 'dozen', 1, 0.8, 'lot'),
        pct('Commercial / L/C & bank charges', 'percent_material_cm', 3.5),
        pct('Factory profit / margin', 'percent_cost_so_far', 12),
        pct('Buying house commission', 'fob_percent', 0)
      ]
    })
  },
  {
    id: 'other-blank',
    name: 'Blank / Custom Sheet',
    group: 'Other',
    description: 'Empty five-section costing sheet — add your own fabric, trims, processes, CM and margin lines.',
    defaultOrderQty: 1000,
    sections: sections({ fabric: [], trims: [], process: [], cm: [], commercial: [] })
  }
];

export const COSTING_TEMPLATE_GROUPS: Array<'Knit' | 'Woven' | 'Bags' | 'Other'> = ['Knit', 'Woven', 'Bags', 'Other'];

export const DEFAULT_COSTING_TEMPLATE_ID = 'woven-shirt';

export function getCostingTemplate(templateId: string): CostingTemplate {
  return COSTING_TEMPLATES.find((template) => template.id === templateId) ?? COSTING_TEMPLATES[0];
}

export function currencySymbol(code: string): string {
  switch (code) {
    case 'USD':
      return '$';
    case 'EUR':
      return 'EUR ';
    case 'GBP':
      return 'GBP ';
    case 'INR':
      return 'INR ';
    case 'BDT':
      return 'BDT ';
    case 'AUD':
      return 'AUD ';
    case 'CAD':
      return 'CAD ';
    default:
      return code + ' ';
  }
}

export function formatFixed(value: number, digits = 2): string {
  if (!Number.isFinite(value)) return (0).toFixed(digits);
  return value.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

export function formatMoney(value: number, currency: string, digits = 2): string {
  return currencySymbol(currency) + formatFixed(value, digits);
}

export function formatCompact(value: number): string {
  if (!Number.isFinite(value)) return '0';
  return value.toLocaleString('en-US', { maximumFractionDigits: 2 });
}

let lineCounter = 0;

export function createCostingLine(basis: CostingLineBasis = 'piece', sectionKey?: CostingSectionKey): CostingLine {
  lineCounter += 1;
  const usePercent = basis.startsWith('percent') || basis === 'fob_percent';
  return {
    id: 'line-' + Date.now().toString(36) + '-' + lineCounter,
    name: sectionKey === 'commercial' && basis === 'percent_material_cm'
      ? 'Commercial / L/C & bank charges'
      : sectionKey === 'commercial' && basis === 'percent_cost_so_far'
        ? 'Factory profit / margin'
        : sectionKey === 'commercial' && basis === 'fob_percent'
          ? 'Buying house commission'
          : 'New item',
    basis,
    consumption: usePercent ? 0 : 1,
    perPieces: 1,
    wastagePct: 0,
    unitPrice: 0,
    unitLabel: usePercent ? '%' : 'pc'
  };
}

export function createCostingSheet(templateId: string = DEFAULT_COSTING_TEMPLATE_ID): CostingSheetState {
  const template = getCostingTemplate(templateId);
  return {
    templateId: template.id,
    meta: {
      styleName: template.name,
      styleNo: '',
      buyerName: '',
      orderQty: template.defaultOrderQty,
      currency: 'USD',
      date: '',
      merchandiser: '',
      notes: ''
    },
    sections: template.sections.map((section) => ({
      key: section.key,
      title: section.title,
      lines: section.lines.map((item, index) => ({
        ...item,
        id: template.id + '-' + section.key + '-' + index
      }))
    }))
  };
}

export type ComputedCostingLine = CostingLine & {
  effectiveConsumption: number;
  consumptionText: string;
  wastageText: string;
  unitPriceText: string;
  costDozen: number;
  costPc: number;
};

export type ComputedCostingSection = {
  key: CostingSectionKey;
  title: string;
  lines: ComputedCostingLine[];
  subtotalDozen: number;
  subtotalPc: number;
};

export type CostingComputation = {
  sections: ComputedCostingSection[];
  totalsBySection: Record<CostingSectionKey, { dozen: number; pc: number }>;
  materialCmDozen: number;
  materialCmPc: number;
  commercialDozen: number;
  commercialPc: number;
  totalFobDozen: number;
  totalFobPc: number;
  totalOrderValue: number;
  pcsPerDozen: number;
  currency: string;
  orderQty: number;
};

const PCS_PER_DOZEN = 12;

function lineDisplay(line: CostingLine, effective: number, currency: string): {
  consumptionText: string;
  wastageText: string;
  unitPriceText: string;
} {
  const unit = line.unitLabel || 'unit';
  if (line.basis === 'percent_material_cm') {
    return {
      consumptionText: formatCompact(line.consumption) + '% of Material + CM',
      wastageText: '—',
      unitPriceText: '—'
    };
  }
  if (line.basis === 'percent_cost_so_far') {
    return {
      consumptionText: formatCompact(line.consumption) + '% of Total Cost',
      wastageText: '—',
      unitPriceText: '—'
    };
  }
  if (line.basis === 'fob_percent') {
    return {
      consumptionText: formatCompact(line.consumption) + '% of FOB',
      wastageText: '—',
      unitPriceText: '—'
    };
  }
  const consumptionText =
    line.basis === 'dozen'
      ? formatFixed(line.consumption, 2) + ' ' + unit + '/dzn'
      : line.basis === 'piece'
        ? formatFixed(line.consumption, 2) + ' ' + unit + '/gmt'
        : formatFixed(line.consumption, 2) + ' ' + unit + ' / ' + formatCompact(line.perPieces) + ' pcs';
  const wastageText =
    line.wastagePct <= 0
      ? '—'
      : line.basis === 'dozen'
        ? formatCompact(line.wastagePct) + '% (' + formatFixed(effective, 2) + ' ' + unit + ')'
        : formatCompact(line.wastagePct) + '%';
  const unitPriceText = currencySymbol(currency) + formatFixed(line.unitPrice, 2) + ' / ' + unit;
  return { consumptionText, wastageText, unitPriceText };
}

function computeQuantityCost(line: CostingLine, percentBase: number): {
  costDozen: number;
  costPc: number;
  effective: number;
} {
  const wastageFactor = 1 + Math.max(0, line.wastagePct) / 100;
  const price = Math.max(0, line.unitPrice);
  if (line.basis === 'dozen') {
    const effective = line.consumption * wastageFactor;
    const costDozen = effective * price;
    return { costDozen, costPc: costDozen / PCS_PER_DOZEN, effective };
  }
  if (line.basis === 'piece') {
    const effective = line.consumption * wastageFactor;
    const costPc = effective * price;
    return { costDozen: costPc * PCS_PER_DOZEN, costPc, effective };
  }
  if (line.basis === 'pcs') {
    const effective = line.consumption * wastageFactor;
    const costPc = (effective * price) / Math.max(1e-9, line.perPieces || 1);
    return { costDozen: costPc * PCS_PER_DOZEN, costPc, effective };
  }
  if (line.basis === 'percent_material_cm') {
    const costDozen = percentBase * (line.consumption / 100);
    return { costDozen, costPc: costDozen / PCS_PER_DOZEN, effective: line.consumption };
  }
  if (line.basis === 'percent_cost_so_far') {
    const costDozen = percentBase * (line.consumption / 100);
    return { costDozen, costPc: costDozen / PCS_PER_DOZEN, effective: line.consumption };
  }
  // fob_percent: gross up the cost so commission is recovered on FOB
  const rate = Math.min(95, Math.max(0, line.consumption)) / 100;
  const fob = percentBase / (1 - rate);
  const costDozen = fob - percentBase;
  return { costDozen, costPc: costDozen / PCS_PER_DOZEN, effective: line.consumption };
}

export function computeCostingSheet(sheet: CostingSheetState): CostingComputation {
  const currency = sheet.meta.currency || 'USD';
  const sectionsByKey = new Map(sheet.sections.map((section) => [section.key, section]));
  const ordered = COSTING_SECTION_KEYS.map((key) => sectionsByKey.get(key) ?? { key, title: COSTING_SECTION_TITLES[key], lines: [] });
  const quantitySections = ordered.filter((section) => section.key !== 'commercial');
  const commercialSection = ordered.find((section) => section.key === 'commercial') ?? {
    key: 'commercial' as const,
    title: COSTING_SECTION_TITLES.commercial,
    lines: []
  };

  const computedByKey = new Map<CostingSectionKey, ComputedCostingSection>();
  for (const section of quantitySections) {
    let subtotalDozen = 0;
    const computedLines: ComputedCostingLine[] = section.lines.map((line) => {
      const { costDozen, costPc, effective } = computeQuantityCost(line, 0);
      subtotalDozen += costDozen;
      return {
        ...line,
        effectiveConsumption: effective,
        ...lineDisplay(line, effective, currency),
        costDozen,
        costPc
      };
    });
    computedByKey.set(section.key, {
      key: section.key,
      title: section.title,
      lines: computedLines,
      subtotalDozen,
      subtotalPc: subtotalDozen / PCS_PER_DOZEN
    });
  }

  const materialCmDozen = COSTING_SECTION_KEYS.filter((key) => key !== 'commercial').reduce(
    (sum, key) => sum + (computedByKey.get(key)?.subtotalDozen ?? 0),
    0
  );

  let costSoFar = materialCmDozen;
  const commercialLines: ComputedCostingLine[] = commercialSection.lines.map((line) => {
    const isPercent = line.basis === 'percent_material_cm' || line.basis === 'percent_cost_so_far' || line.basis === 'fob_percent';
    if (line.basis === 'fob_percent') {
      const rate = Math.min(95, Math.max(0, line.consumption)) / 100;
      const fob = costSoFar / (1 - rate);
      const costDozen = fob - costSoFar;
      const costPc = costDozen / PCS_PER_DOZEN;
      costSoFar = fob;
      return {
        ...line,
        effectiveConsumption: line.consumption,
        ...lineDisplay(line, line.consumption, currency),
        costDozen,
        costPc
      };
    }
    const base = line.basis === 'percent_material_cm' ? materialCmDozen : line.basis === 'percent_cost_so_far' ? costSoFar : 0;
    const { costDozen, costPc, effective } = computeQuantityCost(line, base);
    costSoFar += costDozen;
    return {
      ...line,
      effectiveConsumption: effective,
      ...lineDisplay(line, effective, currency),
      costDozen,
      costPc
    };
  });
  const commercialSubtotalDozen = commercialLines.reduce((sum, line) => sum + line.costDozen, 0);
  computedByKey.set('commercial', {
    key: 'commercial',
    title: commercialSection.title,
    lines: commercialLines,
    subtotalDozen: commercialSubtotalDozen,
    subtotalPc: commercialSubtotalDozen / PCS_PER_DOZEN
  });

  const sections = COSTING_SECTION_KEYS.map((key) => computedByKey.get(key)!);
  const totalsBySection = {} as Record<CostingSectionKey, { dozen: number; pc: number }>;
  for (const section of sections) {
    totalsBySection[section.key] = { dozen: section.subtotalDozen, pc: section.subtotalPc };
  }
  // Total FOB is the running cost after all commercial lines (including any
  // FOB commission gross-up), which equals material+CM plus commercial lines.
  const totalFobDozen = materialCmDozen + commercialSubtotalDozen;
  const totalFobPc = totalFobDozen / PCS_PER_DOZEN;
  const orderQty = Number.isFinite(sheet.meta.orderQty) ? Math.max(0, sheet.meta.orderQty) : 0;

  return {
    sections,
    totalsBySection,
    materialCmDozen,
    materialCmPc: materialCmDozen / PCS_PER_DOZEN,
    commercialDozen: commercialSubtotalDozen,
    commercialPc: commercialSubtotalDozen / PCS_PER_DOZEN,
    totalFobDozen,
    totalFobPc,
    totalOrderValue: totalFobPc * orderQty,
    pcsPerDozen: PCS_PER_DOZEN,
    currency,
    orderQty
  };
}

export type ExportCostingRow =
  | { kind: 'section'; label: string }
  | {
      kind: 'line';
      name: string;
      consumption: string;
      wastage: string;
      unitPrice: string;
      costDozen: number;
      costPc: number;
    }
  | { kind: 'subtotal'; label: string; costDozen: number; costPc: number }
  | { kind: 'total'; label: string; costDozen: number; costPc: number };

export function buildCostingExportRows(sheet: CostingSheetState, computation: CostingComputation): ExportCostingRow[] {
  const rows: ExportCostingRow[] = [];
  for (const section of computation.sections) {
    rows.push({ kind: 'section', label: section.title });
    for (const line of section.lines) {
      rows.push({
        kind: 'line',
        name: line.name,
        consumption: line.consumptionText,
        wastage: line.wastageText,
        unitPrice: line.unitPriceText,
        costDozen: line.costDozen,
        costPc: line.costPc
      });
    }
    const subtotalLabel = section.key === 'commercial' ? 'Sub-Total: Commercial, Testing & Margin' : 'Sub-Total: ' + section.title.replace(/^[A-E]\.\s*/, '');
    rows.push({ kind: 'subtotal', label: subtotalLabel, costDozen: section.subtotalDozen, costPc: section.subtotalPc });
  }
  rows.push({ kind: 'total', label: 'TOTAL FOB PRICE', costDozen: computation.totalFobDozen, costPc: computation.totalFobPc });
  return rows;
}
