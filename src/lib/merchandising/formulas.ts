/**
 * Merchandising calculator formulas.
 *
 * Pure functions and metadata shared by the calculator UI and the calculator
 * tests. Every formula carries its reference sources and a worked-example note
 * that is asserted in tests/calculators.test.ts. Results are planning estimates;
 * buyer manuals and licensed standards govern operational decisions.
 */

export type ToolValue = number | string;

/**
 * Marker used in field/metric units wherever the amount is money. Units are
 * rendered through `resolveUnit` so the workspace base currency code (USD, EUR,
 * BDT …) appears at runtime instead of a vague "currency" placeholder. Amounts
 * are never converted: the code only labels the figures already entered.
 */
export const CURRENCY_UNIT_TOKEN = '{ccy}';

export const DEFAULT_CURRENCY_CODE = 'USD';

export function resolveUnit(unit: string | undefined, currencyCode: string): string | undefined {
  if (!unit) return unit;
  if (!unit.includes(CURRENCY_UNIT_TOKEN)) return unit;
  const code = (currencyCode || DEFAULT_CURRENCY_CODE).trim().toUpperCase();
  return unit.split(CURRENCY_UNIT_TOKEN).join(code || DEFAULT_CURRENCY_CODE);
}

export type CalculatorOption = { value: string; label: string };

export type CalculatorField = {
  key: string;
  label: string;
  unit?: string;
  defaultValue: number | string;
  hint?: string;
  min?: number;
  max?: number;
  step?: number;
  inputType?: 'number' | 'date';
  options?: CalculatorOption[];
};

export type MetricTone = 'default' | 'accent' | 'good' | 'warn' | 'bad';

export type CalculatorMetric = {
  label: string;
  value: number | string;
  unit?: string;
  tone?: MetricTone;
  hint?: string;
};

export type CalculatorVerdict = { label: string; tone: 'good' | 'warn' | 'bad' };

export type CalculatorOutcome = {
  metrics: CalculatorMetric[];
  verdict?: CalculatorVerdict;
  note?: string;
};

export type CalculatorDefinition = {
  id: string;
  category: string;
  title: string;
  description: string;
  formula: string[];
  reference: string;
  verifiedWith: string;
  notes?: string[];
  fields: CalculatorField[];
  compute: (values: Record<string, ToolValue>) => CalculatorOutcome;
};

export const CALCULATOR_CATEGORIES = [
  'Fabric & Materials',
  'Costing',
  'IE & Production',
  'Quality & Inspection',
  'Shipping & Planning'
] as const;

const num = (values: Record<string, ToolValue>, key: string, fallback = 0): number => {
  const value = values[key];
  const parsed = typeof value === 'number' ? value : Number.parseFloat(String(value ?? ''));
  return Number.isFinite(parsed) ? parsed : fallback;
};

const str = (values: Record<string, ToolValue>, key: string, fallback = ''): string => {
  const value = values[key];
  return value === undefined || value === null ? fallback : String(value);
};

const safeDiv = (a: number, b: number): number => (Math.abs(b) < 1e-12 ? 0 : a / b);
const nonNegative = (value: number): number => (Number.isFinite(value) && value > 0 ? value : 0);

const parseDateOnly = (value: ToolValue): Date | null => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(value + 'T00:00:00.000Z');
  return Number.isNaN(date.getTime()) ? null : date;
};
const dateOnly = (date: Date): string => date.toISOString().slice(0, 10);
const addDaysTo = (date: Date, days: number): Date => {
  const copy = new Date(date.getTime());
  copy.setUTCDate(copy.getUTCDate() + days);
  return copy;
};
const previousWorkingDay = (date: Date): Date => {
  const copy = new Date(date.getTime());
  while (copy.getUTCDay() === 0) copy.setUTCDate(copy.getUTCDate() - 1);
  return copy;
};

// ---------------------------------------------------------------------------
// AQL tables (ISO 2859-1 / ANSI/ASQ Z1.4 single sampling, normal inspection)
// ---------------------------------------------------------------------------

const AQL_LEVELS = ['S-1', 'S-2', 'S-3', 'S-4', 'I', 'II', 'III'] as const;
export type AqlLevel = (typeof AQL_LEVELS)[number];

const AQL_LOT_BOUNDS: Array<[number, number]> = [
  [2, 8],
  [9, 15],
  [16, 25],
  [26, 50],
  [51, 90],
  [91, 150],
  [151, 280],
  [281, 500],
  [501, 1200],
  [1201, 3200],
  [3201, 10000],
  [10001, 35000],
  [35001, 150000],
  [150001, 500000],
  [500001, Number.POSITIVE_INFINITY]
];

const AQL_CODE_TABLE: Record<AqlLevel, string[]> = {
  'S-1': ['A', 'A', 'A', 'A', 'B', 'B', 'B', 'B', 'C', 'C', 'C', 'C', 'D', 'D', 'D'],
  'S-2': ['A', 'A', 'A', 'B', 'B', 'B', 'C', 'C', 'C', 'D', 'D', 'D', 'E', 'E', 'E'],
  'S-3': ['A', 'A', 'B', 'B', 'C', 'C', 'D', 'D', 'E', 'E', 'F', 'F', 'G', 'G', 'H'],
  'S-4': ['A', 'A', 'B', 'C', 'C', 'D', 'E', 'E', 'F', 'G', 'G', 'H', 'J', 'J', 'K'],
  I: ['A', 'A', 'B', 'C', 'C', 'D', 'E', 'F', 'G', 'H', 'J', 'K', 'L', 'M', 'N'],
  II: ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'J', 'K', 'L', 'M', 'N', 'P', 'Q'],
  III: ['B', 'C', 'D', 'E', 'F', 'G', 'H', 'J', 'K', 'L', 'M', 'N', 'P', 'Q', 'R']
};

const AQL_LETTERS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'J', 'K', 'L', 'M', 'N', 'P', 'Q', 'R'];
const AQL_SAMPLE_SIZES: Record<string, number> = {
  A: 2,
  B: 3,
  C: 5,
  D: 8,
  E: 13,
  F: 20,
  G: 32,
  H: 50,
  J: 80,
  K: 125,
  L: 200,
  M: 315,
  N: 500,
  P: 800,
  Q: 1250,
  R: 2000
};
const AQL_COLUMNS = ['0.65', '1.0', '1.5', '2.5', '4.0', '6.5'];
const AQL_TABLE_II: Record<string, string[]> = {
  A: ['↓', '↓', '↓', '↓', '↓', '0/1'],
  B: ['↓', '↓', '↓', '↓', '0/1', '↑'],
  C: ['↓', '↓', '↓', '0/1', '↑', '↓'],
  D: ['↓', '↓', '0/1', '↑', '↓', '1/2'],
  E: ['↓', '0/1', '↑', '↓', '1/2', '2/3'],
  F: ['0/1', '↑', '↓', '1/2', '2/3', '3/4'],
  G: ['↑', '↓', '1/2', '2/3', '3/4', '5/6'],
  H: ['↓', '1/2', '2/3', '3/4', '5/6', '7/8'],
  J: ['1/2', '2/3', '3/4', '5/6', '7/8', '10/11'],
  K: ['2/3', '3/4', '5/6', '7/8', '10/11', '14/15'],
  L: ['3/4', '5/6', '7/8', '10/11', '14/15', '21/22'],
  M: ['5/6', '7/8', '10/11', '14/15', '21/22', '↑'],
  N: ['7/8', '10/11', '14/15', '21/22', '↑', '↑'],
  P: ['10/11', '14/15', '21/22', '↑', '↑', '↑'],
  Q: ['14/15', '21/22', '↑', '↑', '↑', '↑'],
  R: ['21/22', '↑', '↑', '↑', '↑', '↑']
};

export type AqlPlan = { sampleSize: number; ac: number; re: number; letter: string };

export function aqlCodeLetter(lotQty: number, level: AqlLevel): string {
  const index = Math.max(0, AQL_LOT_BOUNDS.findIndex(([min, max]) => lotQty >= min && lotQty <= max));
  const resolved = index === -1 ? AQL_LOT_BOUNDS.length - 1 : index;
  return AQL_CODE_TABLE[level][resolved];
}

export function resolveAqlPlan(letter: string, aql: string): AqlPlan {
  if (aql === '0') {
    return { sampleSize: AQL_SAMPLE_SIZES[letter], ac: 0, re: 1, letter };
  }
  const colIndex = AQL_COLUMNS.indexOf(aql);
  if (colIndex === -1) throw new Error('Unsupported AQL value: ' + aql);
  let rowIndex = AQL_LETTERS.indexOf(letter);
  if (rowIndex === -1) throw new Error('Unknown sample-size code letter: ' + letter);
  for (let guard = 0; guard < AQL_LETTERS.length; guard += 1) {
    const cell = AQL_TABLE_II[AQL_LETTERS[rowIndex]][colIndex];
    if (cell !== '↓' && cell !== '↑') {
      const [ac, re] = cell.split('/').map((value) => Number(value));
      const resolvedLetter = AQL_LETTERS[rowIndex];
      return { sampleSize: AQL_SAMPLE_SIZES[resolvedLetter], ac, re, letter: resolvedLetter };
    }
    rowIndex += cell === '↓' ? 1 : -1;
    if (rowIndex < 0 || rowIndex >= AQL_LETTERS.length) break;
  }
  throw new Error('Could not resolve AQL plan for letter ' + letter + ' at AQL ' + aql);
}

export const AQL_REFERENCE_LEVELS = AQL_LEVELS;
export const AQL_REFERENCE_AQL_COLUMNS = AQL_COLUMNS;

export type AqlReferenceCodeRow = {
  min: number;
  max: number;
  rangeLabel: string;
  codes: Record<AqlLevel, string>;
};

export type AqlReferencePlanCell = {
  aql: string;
  display: string;
  direction: 'plan' | 'down' | 'up';
  ac: number | null;
  re: number | null;
};

export type AqlReferencePlanRow = {
  letter: string;
  sampleSize: number;
  cells: AqlReferencePlanCell[];
};

function formatLotBound(value: number): string {
  return Number.isFinite(value) ? value.toLocaleString('en-US') : '∞';
}

export const AQL_REFERENCE_CODE_TABLE: AqlReferenceCodeRow[] = AQL_LOT_BOUNDS.map(([min, max], rowIndex) => {
  const codes = {} as Record<AqlLevel, string>;
  for (const level of AQL_LEVELS) codes[level] = AQL_CODE_TABLE[level][rowIndex];
  return {
    min,
    max,
    rangeLabel: formatLotBound(min) + '–' + formatLotBound(max),
    codes
  };
});

export const AQL_REFERENCE_PLANS: AqlReferencePlanRow[] = AQL_LETTERS.map((letter) => ({
  letter,
  sampleSize: AQL_SAMPLE_SIZES[letter],
  cells: AQL_COLUMNS.map((aql, columnIndex) => {
    const raw = AQL_TABLE_II[letter][columnIndex];
    if (raw === '↓' || raw === '↑') {
      return {
        aql,
        display: raw,
        direction: raw === '↓' ? 'down' : 'up',
        ac: null,
        re: null
      };
    }
    const [ac, re] = raw.split('/').map((value) => Number(value));
    return { aql, display: raw, direction: 'plan', ac, re };
  })
}));

const aqlOptions: CalculatorOption[] = ['0', '0.65', '1.0', '1.5', '2.5', '4.0', '6.5'].map((value) => ({
  value,
  label: value === '0' ? '0 (not allowed)' : value
}));

// ---------------------------------------------------------------------------
// Calculator definitions
// ---------------------------------------------------------------------------

export const CALCULATORS: CalculatorDefinition[] = [
  {
    id: 'knit-cad-consumption',
    category: 'Fabric & Materials',
    title: 'Knit body-panel consumption (CAD)',
    description:
      'Estimate circular-knit body fabric consumption from finished measurements, GSM and the standard shrinkage, marker efficiency and wastage cascade.',
    formula: [
      'Blueprint (kg/dozen) = (Body length + Hem + Seam allowance) × (Chest half + Ease + Seam allowance) × 2 × 12 × GSM ÷ 10,000,000',
      'Unit factor = (1 + shrink L/100) × (1 + shrink W/100) × (100 ÷ marker efficiency%) × (1 + wastage%/100)',
      'Unit consumption (kg/dozen) = blueprint × unit factor',
      'Order base (kg) = unit consumption × (order qty ÷ 12); allowed = base × (1 + buffer%/100)'
    ],
    reference: 'GarmentCalc advanced CAD consumption; textile-calculators skill; garment-costing skill (fabric consumption).',
    verifiedWith:
      'GarmentCalc T-shirt example: 70 cm body / 50 cm chest / 180 GSM → 1.794 kg/dozen; 2.328 kg/dozen after 3%/2% shrinkage, 85% efficiency, 5% wastage; 232.82 kg base and 244.46 kg with 5% buffer for 1,200 pcs.',
    notes: [
      'Body panels only (front + back): excludes sleeves, collar, pockets and trims — use marker consumption for a full garment.',
      'Shrinkage is compounded across length and width; confirm marker efficiency and wastage from the actual marker and cutting room.'
    ],
    fields: [
      { key: 'bodyLengthCm', label: 'Body length', unit: 'cm', defaultValue: 70, min: 0, step: 0.1, hint: 'High point shoulder to hem' },
      { key: 'hemAllowanceCm', label: 'Hem allowance', unit: 'cm', defaultValue: 2, min: 0, step: 0.1 },
      { key: 'seamAllowanceCm', label: 'Seam allowance', unit: 'cm', defaultValue: 1.5, min: 0, step: 0.1 },
      { key: 'chestHalfCm', label: 'Chest width (half)', unit: 'cm', defaultValue: 50, min: 0, step: 0.1 },
      { key: 'chestEaseCm', label: 'Chest ease', unit: 'cm', defaultValue: 5, min: 0, step: 0.1 },
      { key: 'gsm', label: 'Fabric GSM', unit: 'g/m²', defaultValue: 180, min: 0, step: 1 },
      { key: 'orderQty', label: 'Order quantity', unit: 'pcs', defaultValue: 1200, min: 0, step: 1 },
      { key: 'shrinkLengthPct', label: 'Length shrinkage', unit: '%', defaultValue: 3, min: 0, step: 0.1 },
      { key: 'shrinkWidthPct', label: 'Width shrinkage', unit: '%', defaultValue: 2, min: 0, step: 0.1 },
      { key: 'markerEfficiencyPct', label: 'Marker efficiency', unit: '%', defaultValue: 85, min: 1, max: 100, step: 0.1 },
      { key: 'wastagePct', label: 'Cutting wastage', unit: '%', defaultValue: 5, min: 0, step: 0.1 },
      { key: 'bufferPct', label: 'Procurement buffer', unit: '%', defaultValue: 5, min: 0, step: 0.1 }
    ],
    compute: (values) => {
      const body = num(values, 'bodyLengthCm') + num(values, 'hemAllowanceCm') + num(values, 'seamAllowanceCm');
      const width = num(values, 'chestHalfCm') + num(values, 'chestEaseCm') + num(values, 'seamAllowanceCm');
      const gsm = num(values, 'gsm');
      const blueprint = (body * width * 2 * 12 * gsm) / 10_000_000;
      const shrinkFactor =
        (1 + num(values, 'shrinkLengthPct') / 100) * (1 + num(values, 'shrinkWidthPct') / 100);
      const efficiency = Math.max(1, num(values, 'markerEfficiencyPct', 100));
      const unit =
        blueprint * shrinkFactor * (100 / efficiency) * (1 + num(values, 'wastagePct') / 100);
      const orderQty = nonNegative(num(values, 'orderQty'));
      const base = unit * (orderQty / 12);
      const allowed = base * (1 + num(values, 'bufferPct') / 100);
      return {
        metrics: [
          { label: 'Blueprint (net)', value: blueprint, unit: 'kg/dozen' },
          { label: 'Unit consumption', value: unit, unit: 'kg/dozen', tone: 'accent' },
          { label: 'Consumption per piece', value: unit / 12, unit: 'kg/pc' },
          { label: 'Order base need', value: base, unit: 'kg' },
          { label: 'Allowed with buffer', value: allowed, unit: 'kg', tone: 'accent' }
        ]
      };
    }
  },
  {
    id: 'marker-fabric-consumption',
    category: 'Fabric & Materials',
    title: 'Marker fabric consumption',
    description: 'Calculate fabric consumption per garment from marker length and garment count, with shrinkage and cutting wastage handled explicitly.',
    formula: [
      'Net = marker length ÷ garments per marker',
      'With shrinkage = net ÷ (1 − shrinkage fraction)',
      'Total = with shrinkage × (1 + wastage fraction)',
      'Grams/piece = total metres × fabric width (m) × GSM; metres/dozen = total × 12'
    ],
    reference: 'Apparel Diary fabric consumption calculator; NOSK / TextileSuite marker formulas.',
    verifiedWith:
      'Apparel Diary worked example: 6.0 m marker / 4 garments = 1.5 m net; 3% shrinkage → 1.546 m; +3% wastage → 1.593 m per piece (19.11 m/dozen).',
    notes: [
      'Enter shrinkage as a percentage of original length; the divide-by-(1 − shrinkage) form is the exact pattern allowance when the marker itself does not include shrinkage.',
      'Set shrinkage to 0 when the pattern/marker already includes shrinkage allowance.'
    ],
    fields: [
      { key: 'markerLengthM', label: 'Marker length', unit: 'm', defaultValue: 6, min: 0, step: 0.01 },
      { key: 'garmentsPerMarker', label: 'Garments per marker', unit: 'pcs', defaultValue: 4, min: 1, step: 1 },
      { key: 'shrinkagePct', label: 'Shrinkage allowance', unit: '%', defaultValue: 3, min: 0, step: 0.1 },
      { key: 'wastagePct', label: 'Cutting wastage', unit: '%', defaultValue: 3, min: 0, step: 0.1 },
      { key: 'fabricWidthIn', label: 'Fabric width', unit: 'in', defaultValue: 58, min: 0, step: 0.1 },
      { key: 'gsm', label: 'Fabric GSM', unit: 'g/m²', defaultValue: 180, min: 0, step: 1 }
    ],
    compute: (values) => {
      const markerLength = nonNegative(num(values, 'markerLengthM'));
      const garments = Math.max(1, num(values, 'garmentsPerMarker', 1));
      const shrinkage = Math.min(95, Math.max(0, num(values, 'shrinkagePct')));
      const net = markerLength / garments;
      const withShrinkage = net / (1 - shrinkage / 100);
      const total = withShrinkage * (1 + num(values, 'wastagePct') / 100);
      const grams = total * (num(values, 'fabricWidthIn') * 0.0254) * num(values, 'gsm');
      return {
        metrics: [
          { label: 'Net consumption', value: net, unit: 'm/pc' },
          { label: 'With shrinkage', value: withShrinkage, unit: 'm/pc' },
          { label: 'Total consumption', value: total, unit: 'm/pc', tone: 'accent' },
          { label: 'Consumption per dozen', value: total * 12, unit: 'm/dozen' },
          { label: 'Fabric weight', value: grams, unit: 'g/pc' }
        ]
      };
    }
  },
  {
    id: 'fabric-gsm',
    category: 'Fabric & Materials',
    title: 'Fabric GSM & linear weight',
    description: 'Convert a weighed swatch to GSM, convert to oz/yd² and derive grams per linear metre at the roll width.',
    formula: [
      'GSM = sample weight (g) × 10,000 ÷ (sample length cm × sample width cm)',
      '100 cm² cutter shortcut: GSM = weight (g) × 100',
      'oz/yd² = GSM ÷ 33.906',
      'GLM (g/m) = GSM × fabric width (m); kg per 100 m = GLM × 100 ÷ 1000'
    ],
    reference: 'TextileSuite fabric GSM & GLM formulas; Apparel Diary GSM calculator; NOSK fabric GSM tool.',
    verifiedWith: '1.82 g from a 10 × 10 cm (100 cm²) swatch = 182 GSM; 182 ÷ 33.906 = 5.368 oz/yd²; at 58 in width GLM = 268.12 g/m.',
    notes: [
      'Condition specimens per the buyer test method (ISO 139: 20 °C, 65 % RH) and cut across the width, away from selvedge.',
      'For tubular knits use open width (2 × tube width) in linear-weight calculations.'
    ],
    fields: [
      { key: 'sampleWeightG', label: 'Sample weight', unit: 'g', defaultValue: 1.82, min: 0, step: 0.01 },
      { key: 'sampleLengthCm', label: 'Sample length', unit: 'cm', defaultValue: 10, min: 0.1, step: 0.1 },
      { key: 'sampleWidthCm', label: 'Sample width', unit: 'cm', defaultValue: 10, min: 0.1, step: 0.1 },
      { key: 'fabricWidthIn', label: 'Fabric width', unit: 'in', defaultValue: 58, min: 0, step: 0.1 }
    ],
    compute: (values) => {
      const area = num(values, 'sampleLengthCm') * num(values, 'sampleWidthCm');
      const gsm = safeDiv(num(values, 'sampleWeightG') * 10_000, area);
      const oz = gsm / 33.906;
      const widthM = num(values, 'fabricWidthIn') * 0.0254;
      const glm = gsm * widthM;
      return {
        metrics: [
          { label: 'GSM', value: gsm, unit: 'g/m²', tone: 'accent' },
          { label: 'Fabric weight', value: oz, unit: 'oz/yd²' },
          { label: 'Grams per linear metre', value: glm, unit: 'g/m' },
          { label: 'Weight per 100 m', value: (glm * 100) / 1000, unit: 'kg' }
        ]
      };
    }
  },
  {
    id: 'fabric-kg-meter',
    category: 'Fabric & Materials',
    title: 'Fabric kg ↔ metres / yards',
    description: 'Convert a knit roll weight to length using GSM and open width, including tare and tubular fabrics.',
    formula: [
      'Net weight (kg) = scale weight − tare (tube + polybag)',
      'Open width (m) = width (in) × 0.0254 × (2 for tubular)',
      'Length (m) = net kg × 1000 ÷ GSM ÷ open width (m)',
      'Length (yd) = metres ÷ 0.9144; metres per kg = 1000 ÷ (GSM × width m)'
    ],
    reference: 'TextileSuite kg-to-meter fabric formulas; NOSK; textile-calculators skill.',
    verifiedWith: '25 kg net, 180 GSM, 72 in open width → 75.95 m = 83.06 yd; 3.04 m/kg.',
    notes: [
      'Weight-to-length is an estimate: GSM drift, moisture regain, width variation and roll tension all move the result.',
      'Use open width, not tube width, for GSM calculations; choose "Tubular" to double the entered tube width.'
    ],
    fields: [
      { key: 'scaleWeightKg', label: 'Scale weight', unit: 'kg', defaultValue: 25, min: 0, step: 0.01 },
      { key: 'tareKg', label: 'Tare (tube + polybag)', unit: 'kg', defaultValue: 0, min: 0, step: 0.01 },
      { key: 'gsm', label: 'Fabric GSM', unit: 'g/m²', defaultValue: 180, min: 0, step: 1 },
      { key: 'widthIn', label: 'Roll width', unit: 'in', defaultValue: 72, min: 0, step: 0.1 },
      {
        key: 'widthMode',
        label: 'Width basis',
        defaultValue: 'open',
        options: [
          { value: 'open', label: 'Open width' },
          { value: 'tubular', label: 'Tubular (double width)' }
        ]
      }
    ],
    compute: (values) => {
      const net = Math.max(0, num(values, 'scaleWeightKg') - num(values, 'tareKg'));
      const widthM = num(values, 'widthIn') * 0.0254 * (str(values, 'widthMode') === 'tubular' ? 2 : 1);
      const gsm = num(values, 'gsm');
      const lengthM = safeDiv(net * 1000, gsm * widthM);
      return {
        metrics: [
          { label: 'Net weight', value: net, unit: 'kg' },
          { label: 'Open width', value: widthM, unit: 'm' },
          { label: 'Length', value: lengthM, unit: 'm', tone: 'accent' },
          { label: 'Length', value: lengthM / 0.9144, unit: 'yd' },
          { label: 'Metres per kg', value: safeDiv(lengthM, net), unit: 'm/kg' },
          { label: 'Weight per metre', value: (gsm * widthM) / 1000, unit: 'kg/m' }
        ]
      };
    }
  },
  {
    id: 'fabric-cost-kg-to-metre',
    category: 'Fabric & Materials',
    title: 'Fabric cost: kg price to metre / yard',
    description: 'Translate a mill kilogram quote (with processing, margin and wastage) into cost per linear metre and yard.',
    formula: [
      'GLM (g/m) = GSM × fabric width (m)',
      'Cost per kg = (price + processing + dyeing + finishing + other per kg) × (1 + margin%) × (1 + wastage%)',
      'Cost per metre = cost per kg × GLM ÷ 1000',
      'Cost per yard = cost per metre × 0.9144'
    ],
    reference: 'TextileSuite fabric cost formula; NOSK costing tools; textile-calculators skill.',
    verifiedWith: '180 GSM × 58 in (1.4732 m) = 265.18 g/m; (420 + 20) × 1.05 × 1.03 = 475.86/kg → 126.19/m, 115.39/yd.',
    notes: ['Combine processing, dyeing, finishing and other per-kg charges into the processing field (or add them to the base price).'],
    fields: [
      { key: 'pricePerKg', label: 'Base price per kg', unit: '{ccy}', defaultValue: 420, min: 0, step: 0.01 },
      { key: 'processingPerKg', label: 'Processing / dyeing / finishing', unit: '{ccy}/kg', defaultValue: 20, min: 0, step: 0.01 },
      { key: 'marginPct', label: 'Supplier margin', unit: '%', defaultValue: 5, min: 0, step: 0.1 },
      { key: 'wastagePct', label: 'Wastage', unit: '%', defaultValue: 3, min: 0, step: 0.1 },
      { key: 'gsm', label: 'Fabric GSM', unit: 'g/m²', defaultValue: 180, min: 0, step: 1 },
      { key: 'widthIn', label: 'Fabric width', unit: 'in', defaultValue: 58, min: 0, step: 0.1 }
    ],
    compute: (values) => {
      const widthM = num(values, 'widthIn') * 0.0254;
      const glm = num(values, 'gsm') * widthM;
      const costPerKg =
        (num(values, 'pricePerKg') + num(values, 'processingPerKg')) *
        (1 + num(values, 'marginPct') / 100) *
        (1 + num(values, 'wastagePct') / 100);
      const costPerM = (costPerKg * glm) / 1000;
      return {
        metrics: [
          { label: 'GLM', value: glm, unit: 'g/m' },
          { label: 'Cost per kg', value: costPerKg, unit: '{ccy}/kg', tone: 'accent' },
          { label: 'Cost per metre', value: costPerM, unit: '{ccy}/m', tone: 'accent' },
          { label: 'Cost per yard', value: costPerM * 0.9144, unit: '{ccy}/yd' }
        ]
      };
    }
  },
  {
    id: 'fabric-booking',
    category: 'Fabric & Materials',
    title: 'Fabric requirement & booking',
    description: 'Calculate bulk fabric to book from order quantity, consumption, cutting excess, wastage and shrinkage.',
    formula: [
      'Garments to cut = order qty × (1 + excess%/100)',
      'Net fabric (m) = garments to cut × consumption (m/pc)',
      'Fabric to book (m) = net × (1 + wastage%/100) × (1 + shrinkage%/100)',
      'Yards = metres ÷ 0.9144; estimated kg = metres × width (m) × GSM ÷ 1000'
    ],
    reference: 'TextileSuite fabric requirement / booking formulas; NOSK fabric booking calculator.',
    verifiedWith: '10,000 pcs × 1.02 excess × 1.5 m = 15,300 m net; × 1.05 wastage × 1.03 shrinkage = 16,546.95 m to book.',
    notes: ['Booking quantity is an estimate for mill purchase — confirm against the marker plan, dye-lot minimums and mill roll lengths.'],
    fields: [
      { key: 'orderQty', label: 'Order quantity', unit: 'pcs', defaultValue: 10000, min: 0, step: 1 },
      { key: 'consumptionPerPieceM', label: 'Consumption', unit: 'm/pc', defaultValue: 1.5, min: 0, step: 0.001 },
      { key: 'excessPct', label: 'Cutting excess', unit: '%', defaultValue: 2, min: 0, step: 0.1 },
      { key: 'wastagePct', label: 'Wastage', unit: '%', defaultValue: 5, min: 0, step: 0.1 },
      { key: 'shrinkagePct', label: 'Shrinkage', unit: '%', defaultValue: 3, min: 0, step: 0.1 },
      { key: 'fabricWidthIn', label: 'Fabric width', unit: 'in', defaultValue: 58, min: 0, step: 0.1 },
      { key: 'gsm', label: 'Fabric GSM', unit: 'g/m²', defaultValue: 180, min: 0, step: 1 }
    ],
    compute: (values) => {
      const garmentsToCut = nonNegative(num(values, 'orderQty')) * (1 + num(values, 'excessPct') / 100);
      const net = garmentsToCut * num(values, 'consumptionPerPieceM');
      const toBook = net * (1 + num(values, 'wastagePct') / 100) * (1 + num(values, 'shrinkagePct') / 100);
      const kg = (toBook * (num(values, 'fabricWidthIn') * 0.0254) * num(values, 'gsm')) / 1000;
      return {
        metrics: [
          { label: 'Garments to cut', value: Math.ceil(garmentsToCut), unit: 'pcs' },
          { label: 'Net fabric', value: net, unit: 'm' },
          { label: 'Fabric to book', value: toBook, unit: 'm', tone: 'accent' },
          { label: 'Fabric to book', value: toBook / 0.9144, unit: 'yd' },
          { label: 'Estimated weight', value: kg, unit: 'kg' }
        ]
      };
    }
  },
  {
    id: 'fabric-shrinkage',
    category: 'Fabric & Materials',
    title: 'Fabric shrinkage & cut allowance',
    description: 'Calculate length, width and area shrinkage after washing and the cut size needed for a finished dimension.',
    formula: [
      'Shrinkage% = (before − after) ÷ before × 100 (negative = growth)',
      'Area shrinkage% = 100 × [1 − (1 − length%/100) × (1 − width%/100)]',
      'Cut size = finished size ÷ (1 − shrinkage fraction)'
    ],
    reference: 'Apparel Diary / AIOC fabric shrinkage calculators (ISO 3759 / ISO 5077 / AATCC 135 definitions).',
    verifiedWith: 'Before 100 × 150 cm → after 95 × 145 cm: length 5.00%, width 3.33%, area 8.17%; 100 cm finished length needs a 105.26 cm cut.',
    notes: ['Measure after the buyer-specified wash/conditioning procedure; check growth (negative shrinkage) too.'],
    fields: [
      { key: 'beforeLengthCm', label: 'Length before wash', unit: 'cm', defaultValue: 100, min: 0.1, step: 0.1 },
      { key: 'afterLengthCm', label: 'Length after wash', unit: 'cm', defaultValue: 95, min: 0, step: 0.1 },
      { key: 'beforeWidthCm', label: 'Width before wash', unit: 'cm', defaultValue: 150, min: 0.1, step: 0.1 },
      { key: 'afterWidthCm', label: 'Width after wash', unit: 'cm', defaultValue: 145, min: 0, step: 0.1 },
      { key: 'finishedLengthCm', label: 'Finished length target', unit: 'cm', defaultValue: 100, min: 0, step: 0.1 }
    ],
    compute: (values) => {
      const lengthPct = safeDiv(num(values, 'beforeLengthCm') - num(values, 'afterLengthCm'), num(values, 'beforeLengthCm')) * 100;
      const widthPct = safeDiv(num(values, 'beforeWidthCm') - num(values, 'afterWidthCm'), num(values, 'beforeWidthCm')) * 100;
      const areaPct = 100 * (1 - (1 - lengthPct / 100) * (1 - widthPct / 100));
      const cut = safeDiv(num(values, 'finishedLengthCm'), 1 - lengthPct / 100);
      return {
        metrics: [
          { label: 'Length shrinkage', value: lengthPct, unit: '%', tone: lengthPct > 0 ? 'accent' : 'warn' },
          { label: 'Width shrinkage', value: widthPct, unit: '%' },
          { label: 'Area shrinkage', value: areaPct, unit: '%' },
          { label: 'Cut length for target', value: cut, unit: 'cm', tone: 'accent' }
        ]
      };
    }
  },
  {
    id: 'yarn-count',
    category: 'Fabric & Materials',
    title: 'Yarn count converter',
    description: 'Convert yarn count across Ne, Nm, Tex, Denier and dtex through the tex pivot.',
    formula: [
      'Tex = 590.5 ÷ Ne = 1000 ÷ Nm = Denier ÷ 9 = dtex ÷ 10',
      'Ne = 590.5 ÷ Tex; Nm = 1000 ÷ Tex; Denier = Tex × 9; dtex = Tex × 10'
    ],
    reference: 'TextileSuite / NOSK / Apparel Diary / AIOC yarn count converters; textile-calculators skill.',
    verifiedWith: '30s Ne cotton = 19.683 Tex = 50.802 Nm = 177.15 denier = 196.83 dtex.',
    notes: ['Indirect counts (Ne, Nm) rise as yarn gets finer; direct counts (Tex, Denier, dtex) rise as yarn gets thicker.'],
    fields: [
      {
        key: 'knownSystem',
        label: 'Known count system',
        defaultValue: 'Ne',
        options: ['Ne', 'Nm', 'Tex', 'Denier', 'dtex'].map((value) => ({ value, label: value }))
      },
      { key: 'knownValue', label: 'Count value', defaultValue: 30, min: 0.001, step: 0.01 }
    ],
    compute: (values) => {
      const system = str(values, 'knownSystem', 'Ne');
      const value = num(values, 'knownValue', 0);
      const tex =
        system === 'Ne'
          ? 590.5 / value
          : system === 'Nm'
            ? 1000 / value
            : system === 'Tex'
              ? value
              : system === 'Denier'
                ? value / 9
                : value / 10;
      const safeTex = Math.max(tex, 1e-9);
      return {
        metrics: [
          { label: 'English cotton count', value: 590.5 / safeTex, unit: 'Ne' },
          { label: 'Metric count', value: 1000 / safeTex, unit: 'Nm' },
          { label: 'Tex', value: safeTex, unit: 'g/1000 m', tone: 'accent' },
          { label: 'Denier', value: safeTex * 9, unit: 'g/9000 m' },
          { label: 'dtex', value: safeTex * 10, unit: 'g/10000 m' }
        ]
      };
    }
  },
  {
    id: 'thread-consumption',
    category: 'Fabric & Materials',
    title: 'Thread consumption & cones',
    description: 'Estimate sewing thread metres per garment from seam length, stitch-class factor and wastage, plus cones for an order.',
    formula: [
      'Net thread (m) = seam length (cm) × consumption factor ÷ 100',
      'Gross thread (m) = net × (1 + wastage%/100)',
      'Order thread (m) = gross × order quantity; cones = ceil(order thread ÷ metres per cone)'
    ],
    reference: 'NOSK sewing thread consumption; Apparel Diary / AIOC thread consumption tools; RMG Professionals thread consumption tool.',
    verifiedWith: '100 cm seam × 2.5 factor = 2.5 m net; +10% = 2.75 m/pc; 5,000 pcs = 13,750 m; at 5,000 m/cone = 3 cones.',
    notes: ['Typical single-needle lockstitch factor ≈ 2.5 m/m; 3-thread overlock ≈ 14; 5-thread safety ≈ 18. Confirm from your seam specification via a spool test.'],
    fields: [
      { key: 'seamLengthCm', label: 'Total seam length', unit: 'cm', defaultValue: 100, min: 0, step: 1 },
      { key: 'factor', label: 'Stitch consumption factor', unit: 'm per m seam', defaultValue: 2.5, min: 0, step: 0.1, hint: 'Lockstitch ≈ 2.5; 3-thread overlock ≈ 14; 5-thread safety ≈ 18' },
      { key: 'wastagePct', label: 'Wastage allowance', unit: '%', defaultValue: 10, min: 0, step: 0.1 },
      { key: 'orderQty', label: 'Order quantity', unit: 'pcs', defaultValue: 5000, min: 0, step: 1 },
      { key: 'coneLengthM', label: 'Thread per cone', unit: 'm', defaultValue: 5000, min: 1, step: 1 }
    ],
    compute: (values) => {
      const net = (num(values, 'seamLengthCm') * num(values, 'factor')) / 100;
      const gross = net * (1 + num(values, 'wastagePct') / 100);
      const total = gross * nonNegative(num(values, 'orderQty'));
      const cones = Math.ceil(safeDiv(total, Math.max(1, num(values, 'coneLengthM', 1))));
      return {
        metrics: [
          { label: 'Net thread per garment', value: net, unit: 'm' },
          { label: 'Gross thread per garment', value: gross, unit: 'm', tone: 'accent' },
          { label: 'Thread for order', value: total, unit: 'm' },
          { label: 'Cones required', value: cones, unit: 'cones', tone: 'accent' }
        ]
      };
    }
  },
  {
    id: 'fob-costing',
    category: 'Costing',
    title: 'FOB costing (cost sheet)',
    description: 'Build a per-piece FOB price from fabric, trims, processing, manufacturing, packaging, testing and transport with overhead, profit and commission gross-up.',
    formula: [
      'Direct cost = fabric + trims + processing + manufacturing + packaging + testing/inspection + transport',
      'Total manufacturing cost = direct cost × (1 + overhead%/100)',
      'Profit = total manufacturing cost × profit%/100',
      'FOB price = (total manufacturing cost + profit) ÷ (1 − commission%/100)',
      'Commission = FOB × commission%; order value = FOB × order quantity'
    ],
    reference: 'TextileSuite garment costing formula; NOSK / AIOC FOB cost sheet; garment-costing skill.',
    verifiedWith: 'Direct cost 100, overhead 8%, profit 12%, commission 5% → total 108, profit 12.96, FOB 127.33 (commission 6.37).',
    notes: [
      'Commission is a percentage of the final FOB price, so divide by (1 − commission%) — never multiply cost by (1 + commission%).',
      'GarmentCalc’s alternative chain also solves FOB with buying commission and duty drawback in the denominator; keep one documented convention per sheet.'
    ],
    fields: [
      { key: 'fabricCost', label: 'Fabric', unit: '{ccy}/pc', defaultValue: 4, min: 0, step: 0.01 },
      { key: 'trimsCost', label: 'Trims & accessories', unit: '{ccy}/pc', defaultValue: 0.8, min: 0, step: 0.01 },
      { key: 'processingCost', label: 'Processing / wash', unit: '{ccy}/pc', defaultValue: 0.5, min: 0, step: 0.01 },
      { key: 'manufacturingCost', label: 'Manufacturing (CM)', unit: '{ccy}/pc', defaultValue: 1.2, min: 0, step: 0.01 },
      { key: 'packagingCost', label: 'Packaging', unit: '{ccy}/pc', defaultValue: 0.25, min: 0, step: 0.01 },
      { key: 'testingCost', label: 'Testing & inspection', unit: '{ccy}/pc', defaultValue: 0.15, min: 0, step: 0.01 },
      { key: 'transportCost', label: 'Inland transport & docs', unit: '{ccy}/pc', defaultValue: 0.1, min: 0, step: 0.01 },
      { key: 'overheadPct', label: 'Overhead', unit: '% of direct cost', defaultValue: 8, min: 0, step: 0.1 },
      { key: 'profitPct', label: 'Profit', unit: '% of total cost', defaultValue: 12, min: 0, step: 0.1 },
      { key: 'commissionPct', label: 'Commission', unit: '% of FOB', defaultValue: 5, min: 0, max: 95, step: 0.1 },
      { key: 'orderQty', label: 'Order quantity', unit: 'pcs', defaultValue: 10000, min: 0, step: 1 }
    ],
    compute: (values) => {
      const direct =
        num(values, 'fabricCost') +
        num(values, 'trimsCost') +
        num(values, 'processingCost') +
        num(values, 'manufacturingCost') +
        num(values, 'packagingCost') +
        num(values, 'testingCost') +
        num(values, 'transportCost');
      const overhead = direct * (num(values, 'overheadPct') / 100);
      const total = direct + overhead;
      const profit = total * (num(values, 'profitPct') / 100);
      const commissionPct = Math.min(95, Math.max(0, num(values, 'commissionPct')));
      const fob = (total + profit) / (1 - commissionPct / 100);
      const qty = nonNegative(num(values, 'orderQty'));
      return {
        metrics: [
          { label: 'Direct cost', value: direct, unit: '{ccy}/pc' },
          { label: 'Overhead', value: overhead, unit: '{ccy}/pc' },
          { label: 'Total cost', value: total, unit: '{ccy}/pc' },
          { label: 'Profit', value: profit, unit: '{ccy}/pc' },
          { label: 'FOB price', value: fob, unit: '{ccy}/pc', tone: 'accent' },
          { label: 'Commission', value: fob * (commissionPct / 100), unit: '{ccy}/pc' },
          { label: 'Order FOB value', value: fob * qty, unit: '{ccy}' }
        ]
      };
    }
  },
  {
    id: 'cm-from-monthly',
    category: 'Costing',
    title: 'CM from monthly factory cost',
    description: 'Derive cost of manufacturing (CM) per piece and per dozen from monthly factory running cost, machine count and hourly output.',
    formula: [
      'CM/piece = (monthly running expense ÷ total machines ÷ working days ÷ working hours) × (machines required per item ÷ production per hour)',
      'CM/dozen = CM/piece × 12; USD = local currency ÷ exchange rate'
    ],
    reference: 'SEIP CBLM Apparel Merchandising (Student Guide) Module 4.5; apparel-merchandising-curriculum skill.',
    verifiedWith: 'SEIP example: Tk 30,00,000/month; 100 machines; 25 machines/item; 180 pcs/hr; 26 days; 8 h → Tk 20.03/pc = Tk 240.38/dozen = $3.08/dozen at Tk 78/USD.',
    notes: [
      'Monthly running expense includes rent, electricity, water, commercial costs, transport and worker/staff wages.',
      'Production per hour excludes alteration and rejects; keep the basis consistent with your IE target.'
    ],
    fields: [
      { key: 'monthlyExpense', label: 'Monthly factory expense', unit: '{ccy}', defaultValue: 3000000, min: 0, step: 1000 },
      { key: 'totalMachines', label: 'Total machines in factory', unit: 'machines', defaultValue: 100, min: 1, step: 1 },
      { key: 'machinesPerItem', label: 'Machines required per item', unit: 'machines', defaultValue: 25, min: 0, step: 1 },
      { key: 'productionPerHour', label: 'Production per hour', unit: 'pcs/hr', defaultValue: 180, min: 0.01, step: 1 },
      { key: 'workingDays', label: 'Working days per month', unit: 'days', defaultValue: 26, min: 1, step: 1 },
      { key: 'hoursPerDay', label: 'Working hours per day', unit: 'h', defaultValue: 8, min: 0.1, step: 0.1 },
      { key: 'exchangeRate', label: 'Exchange rate', unit: 'local per USD', defaultValue: 78, min: 0.01, step: 0.1 }
    ],
    compute: (values) => {
      const perMachineHour =
        safeDiv(num(values, 'monthlyExpense'), Math.max(1, num(values, 'totalMachines')) * Math.max(1, num(values, 'workingDays')) * Math.max(0.01, num(values, 'hoursPerDay')));
      const cmPerPiece = (perMachineHour * num(values, 'machinesPerItem')) / Math.max(0.01, num(values, 'productionPerHour'));
      const cmPerDozen = cmPerPiece * 12;
      const rate = Math.max(0.01, num(values, 'exchangeRate', 1));
      return {
        metrics: [
          { label: 'Machine-hour cost', value: perMachineHour, unit: '{ccy}/hr' },
          { label: 'CM per piece', value: cmPerPiece, unit: '{ccy}/pc', tone: 'accent' },
          { label: 'CM per dozen', value: cmPerDozen, unit: '{ccy}/dozen', tone: 'accent' },
          { label: 'CM per dozen (USD)', value: cmPerDozen / rate, unit: 'USD/dozen' }
        ]
      };
    }
  },
  {
    id: 'cpm-cm',
    category: 'Costing',
    title: 'CPM & CM from SMV',
    description: 'Calculate cost per minute at 100% and at target line efficiency, then price a garment’s SMV into CM per piece and dozen.',
    formula: [
      'Available minutes = operators × working days × shift hours × 60',
      'Earned minutes = available minutes × line efficiency% ÷ 100',
      'CPM at 100% = monthly factory cost ÷ available minutes; CPM at target = monthly factory cost ÷ earned minutes',
      'CM/piece = garment SMV × CPM at target; CM/dozen = CM/piece × 12'
    ],
    reference: 'AIOC / Zenivic CPM calculator; Apparel Diary SMV/CM calculator; NOSK line efficiency.',
    verifiedWith: '12,480,000 monthly cost, 500 operators, 26 days, 8 h shifts, 80% efficiency → available 6.24M min, earned 4.992M min; CPM 2.00 at 100% / 2.50 at target; SMV 12 → CM 30.00/pc = 360/dozen.',
    notes: ['Use one CPM convention: CPM at target efficiency = CPM at 100% ÷ efficiency. Never mix both in the same quote.'],
    fields: [
      { key: 'monthlyFactoryCost', label: 'Monthly factory cost', unit: '{ccy}', defaultValue: 12480000, min: 0, step: 1000 },
      { key: 'operators', label: 'Operators', unit: 'people', defaultValue: 500, min: 1, step: 1 },
      { key: 'workingDays', label: 'Working days / month', unit: 'days', defaultValue: 26, min: 1, step: 1 },
      { key: 'shiftHours', label: 'Shift hours / day', unit: 'h', defaultValue: 8, min: 0.1, step: 0.1 },
      { key: 'efficiencyPct', label: 'Line efficiency', unit: '%', defaultValue: 80, min: 1, max: 100, step: 0.1 },
      { key: 'garmentSmv', label: 'Garment SMV', unit: 'min', defaultValue: 12, min: 0.01, step: 0.01 }
    ],
    compute: (values) => {
      const available = num(values, 'operators') * num(values, 'workingDays') * num(values, 'shiftHours') * 60;
      const earned = available * Math.max(0, num(values, 'efficiencyPct')) / 100;
      const cost = num(values, 'monthlyFactoryCost');
      const cpm100 = safeDiv(cost, available);
      const cpmTarget = safeDiv(cost, earned);
      const cmPerPiece = cpmTarget * num(values, 'garmentSmv');
      return {
        metrics: [
          { label: 'Available minutes', value: available, unit: 'min' },
          { label: 'Earned minutes', value: earned, unit: 'min' },
          { label: 'CPM at 100%', value: cpm100, unit: '{ccy}/min' },
          { label: 'CPM at target efficiency', value: cpmTarget, unit: '{ccy}/min', tone: 'accent' },
          { label: 'CM per piece', value: cmPerPiece, unit: '{ccy}/pc', tone: 'accent' },
          { label: 'CM per dozen', value: cmPerPiece * 12, unit: '{ccy}/dozen' }
        ]
      };
    }
  },
  {
    id: 'profit-margin-markup',
    category: 'Costing',
    title: 'Profit margin & markup',
    description: 'Convert between selling price, cost, profit margin on price and cost markup.',
    formula: [
      'Profit = selling price − total cost',
      'Profit margin% = profit ÷ selling price × 100',
      'Markup% = profit ÷ total cost × 100',
      'Selling price for target margin = cost ÷ (1 − margin%/100)'
    ],
    reference: 'TextileSuite margin/markup formulas; AIOC profit margin calculator; garment-costing skill.',
    verifiedWith: 'Selling price 10, cost 6 → profit 4, margin 40.00%, markup 66.67%; to keep 40% margin at cost 6, selling price = 10.',
    notes: ['Margin is a share of selling price; markup is relative to cost. Dividing cost by (1 − margin%) gives the required selling price.'],
    fields: [
      { key: 'sellingPrice', label: 'Selling / FOB price', unit: '{ccy}', defaultValue: 10, min: 0, step: 0.01 },
      { key: 'totalCost', label: 'Total cost', unit: '{ccy}', defaultValue: 6, min: 0, step: 0.01 },
      { key: 'targetMarginPct', label: 'Target margin', unit: '%', defaultValue: 40, min: 0, max: 95, step: 0.1 }
    ],
    compute: (values) => {
      const price = nonNegative(num(values, 'sellingPrice'));
      const cost = nonNegative(num(values, 'totalCost'));
      const profit = price - cost;
      const targetMargin = Math.min(95, Math.max(0, num(values, 'targetMarginPct')));
      return {
        metrics: [
          { label: 'Profit per piece', value: profit, unit: '{ccy}', tone: profit >= 0 ? 'good' : 'bad' },
          { label: 'Profit margin', value: safeDiv(profit, price) * 100, unit: '%', tone: 'accent' },
          { label: 'Cost markup', value: safeDiv(profit, cost) * 100, unit: '%' },
          { label: 'Price for target margin', value: safeDiv(cost, 1 - targetMargin / 100), unit: '{ccy}' }
        ]
      };
    }
  },
  {
    id: 'packaging-cost',
    category: 'Costing',
    title: 'Packaging cost per piece',
    description: 'Sum polybag, hanger, tissue, stickers and carton share into packaging cost per garment and cartons for an order.',
    formula: [
      'Carton share per piece = (carton cost + tape) ÷ pieces per carton',
      'Packaging per piece = polybag + hanger + tissue + stickers + carton share',
      'Cartons = ceil(order quantity ÷ pieces per carton); total = packaging/pc × order quantity'
    ],
    reference: 'TextileSuite packaging cost formula; garment-costing skill.',
    verifiedWith: 'Carton 0.80 + tape 0.10 at 50 pcs/carton = 0.018/pc; with polybag 0.05, hanger 0.03, tissue 0.01, sticker 0.02 → 0.128/pc; 10,000 pcs → 200 cartons, 1,280 total.',
    fields: [
      { key: 'polybagCost', label: 'Polybag', unit: '{ccy}/pc', defaultValue: 0.05, min: 0, step: 0.001 },
      { key: 'hangerCost', label: 'Hanger', unit: '{ccy}/pc', defaultValue: 0.03, min: 0, step: 0.001 },
      { key: 'tissueCost', label: 'Tissue / accessories', unit: '{ccy}/pc', defaultValue: 0.01, min: 0, step: 0.001 },
      { key: 'stickerCost', label: 'Stickers / labels', unit: '{ccy}/pc', defaultValue: 0.02, min: 0, step: 0.001 },
      { key: 'cartonCost', label: 'Master carton', unit: '{ccy}/carton', defaultValue: 0.8, min: 0, step: 0.01 },
      { key: 'tapeCost', label: 'Tape', unit: '{ccy}/carton', defaultValue: 0.1, min: 0, step: 0.01 },
      { key: 'piecesPerCarton', label: 'Pieces per carton', unit: 'pcs', defaultValue: 50, min: 1, step: 1 },
      { key: 'orderQty', label: 'Order quantity', unit: 'pcs', defaultValue: 10000, min: 0, step: 1 }
    ],
    compute: (values) => {
      const cartonShare = safeDiv(num(values, 'cartonCost') + num(values, 'tapeCost'), Math.max(1, num(values, 'piecesPerCarton', 1)));
      const perPiece =
        num(values, 'polybagCost') +
        num(values, 'hangerCost') +
        num(values, 'tissueCost') +
        num(values, 'stickerCost') +
        cartonShare;
      const qty = nonNegative(num(values, 'orderQty'));
      return {
        metrics: [
          { label: 'Carton share per piece', value: cartonShare, unit: '{ccy}/pc' },
          { label: 'Packaging per piece', value: perPiece, unit: '{ccy}/pc', tone: 'accent' },
          { label: 'Cartons required', value: Math.ceil(qty / Math.max(1, num(values, 'piecesPerCarton', 1))), unit: 'cartons' },
          { label: 'Total packaging cost', value: perPiece * qty, unit: '{ccy}' }
        ]
      };
    }
  },
  {
    id: 'print-cost',
    category: 'Costing',
    title: 'Print cost per piece',
    description: 'Calculate screen print cost per piece including per-colour impressions, screen charges spread over the order and rejects.',
    formula: [
      'Printing/piece = colours × rate per colour-position × positions',
      'Screens/piece = colours × positions × screen charge ÷ order quantity',
      'Print/piece = (printing + screens) × (1 + reject%/100)'
    ],
    reference: 'TextileSuite print cost formula; garment-costing skill.',
    verifiedWith: '2 colours × 0.05 × 1 position = 0.10; screens 2 × 15 ÷ 5000 = 0.006; with 3% rejects → 0.1092/pc.',
    fields: [
      { key: 'colours', label: 'Colours', unit: 'colours', defaultValue: 2, min: 0, step: 1 },
      { key: 'ratePerColourPosition', label: 'Rate per colour-position', unit: '{ccy}', defaultValue: 0.05, min: 0, step: 0.001 },
      { key: 'positions', label: 'Print positions', unit: 'positions', defaultValue: 1, min: 0, step: 1 },
      { key: 'screenCharge', label: 'Screen charge', unit: '{ccy}/screen', defaultValue: 15, min: 0, step: 0.1 },
      { key: 'orderQty', label: 'Order quantity', unit: 'pcs', defaultValue: 5000, min: 0.01, step: 1 },
      { key: 'rejectPct', label: 'Reject allowance', unit: '%', defaultValue: 3, min: 0, step: 0.1 }
    ],
    compute: (values) => {
      const colours = num(values, 'colours');
      const positions = num(values, 'positions');
      const printing = colours * num(values, 'ratePerColourPosition') * positions;
      const screens = safeDiv(colours * positions * num(values, 'screenCharge'), Math.max(0.01, num(values, 'orderQty')));
      const perPiece = (printing + screens) * (1 + num(values, 'rejectPct') / 100);
      return {
        metrics: [
          { label: 'Printing per piece', value: printing, unit: '{ccy}/pc' },
          { label: 'Screens per piece', value: screens, unit: '{ccy}/pc' },
          { label: 'Print cost per piece', value: perPiece, unit: '{ccy}/pc', tone: 'accent' },
          { label: 'Total order print cost', value: perPiece * nonNegative(num(values, 'orderQty')), unit: '{ccy}' }
        ]
      };
    }
  },
  {
    id: 'embroidery-cost',
    category: 'Costing',
    title: 'Embroidery cost per piece',
    description: 'Cost embroidery from stitch count and rate per 1,000 stitches with positions, applique, digitising amortisation and reject allowance.',
    formula: [
      'Stitching/piece = stitches ÷ 1000 × rate per 1000 stitches × positions',
      'Per piece = (stitching + applique + digitising ÷ order quantity) × (1 + reject%/100)'
    ],
    reference: 'TextileSuite embroidery cost formula; NOSK costing-embroidery tool; garment-costing skill.',
    verifiedWith: '8,000 stitches at 0.30 per 1,000 × 1 position = 2.40; + applique 0.10 + digitising 50/5000 = 0.01 → 2.51; +3% rejects = 2.5853/pc.',
    fields: [
      { key: 'stitches', label: 'Stitches', unit: 'stitches', defaultValue: 8000, min: 0, step: 100 },
      { key: 'ratePerThousand', label: 'Rate per 1,000 stitches', unit: '{ccy}', defaultValue: 0.3, min: 0, step: 0.001 },
      { key: 'positions', label: 'Positions', unit: 'positions', defaultValue: 1, min: 0, step: 1 },
      { key: 'appliqueCost', label: 'Applique / trims', unit: '{ccy}/pc', defaultValue: 0.1, min: 0, step: 0.001 },
      { key: 'digitizingCost', label: 'Digitising / setup', unit: '{ccy}', defaultValue: 50, min: 0, step: 0.1 },
      { key: 'orderQty', label: 'Order quantity', unit: 'pcs', defaultValue: 5000, min: 0.01, step: 1 },
      { key: 'rejectPct', label: 'Reject allowance', unit: '%', defaultValue: 3, min: 0, step: 0.1 }
    ],
    compute: (values) => {
      const stitching = (num(values, 'stitches') / 1000) * num(values, 'ratePerThousand') * num(values, 'positions');
      const setupShare = safeDiv(num(values, 'digitizingCost'), Math.max(0.01, num(values, 'orderQty')));
      const perPiece = (stitching + num(values, 'appliqueCost') + setupShare) * (1 + num(values, 'rejectPct') / 100);
      return {
        metrics: [
          { label: 'Stitching per piece', value: stitching, unit: '{ccy}/pc' },
          { label: 'Setup share per piece', value: setupShare, unit: '{ccy}/pc' },
          { label: 'Embroidery cost per piece', value: perPiece, unit: '{ccy}/pc', tone: 'accent' },
          { label: 'Total order cost', value: perPiece * nonNegative(num(values, 'orderQty')), unit: '{ccy}' }
        ]
      };
    }
  },
  {
    id: 'smv',
    category: 'IE & Production',
    title: 'SMV / SAM & hourly output',
    description: 'Turn an observed operation time into basic time and standard minute value, and estimate output per hour at line efficiency.',
    formula: [
      'Basic time = observed time × rating% ÷ 100',
      'SMV = basic time × (1 + allowance% ÷ 100)',
      'Output/hour = 60 ÷ SMV × efficiency% ÷ 100'
    ],
    reference: 'TextileSuite SMV formula; NOSK / Apparel Diary / AIOC SMV calculators; garment-production-planning skill.',
    verifiedWith: 'Observed 0.75 min at 100% rating and 15% allowance → basic 0.75, SMV 0.8625 min; at 80% line efficiency ≈ 55.65 pcs/hour.',
    notes: ['SMV and SAM are the same number; factories differ only in label. Allowance covers personal needs, fatigue and unavoidable delays.'],
    fields: [
      { key: 'observedTimeMin', label: 'Observed time', unit: 'min', defaultValue: 0.75, min: 0, step: 0.01 },
      { key: 'ratingPct', label: 'Performance rating', unit: '%', defaultValue: 100, min: 0, step: 1 },
      { key: 'allowancePct', label: 'Allowance', unit: '%', defaultValue: 15, min: 0, step: 0.1 },
      { key: 'efficiencyPct', label: 'Line efficiency', unit: '%', defaultValue: 80, min: 1, max: 100, step: 0.1 }
    ],
    compute: (values) => {
      const basic = num(values, 'observedTimeMin') * (num(values, 'ratingPct') / 100);
      const smv = basic * (1 + num(values, 'allowancePct') / 100);
      return {
        metrics: [
          { label: 'Basic time', value: basic, unit: 'min' },
          { label: 'SMV / SAM', value: smv, unit: 'min', tone: 'accent' },
          { label: 'Output per hour', value: (60 / Math.max(smv, 1e-9)) * (num(values, 'efficiencyPct') / 100), unit: 'pcs/hr' }
        ]
      };
    }
  },
  {
    id: 'line-efficiency',
    category: 'IE & Production',
    title: 'Line efficiency',
    description: 'Compare earned standard minutes with the available operator minutes on a sewing line.',
    formula: [
      'Earned standard minutes = good pieces produced × SMV',
      'Available minutes = operators × working minutes per operator',
      'Efficiency% = earned minutes ÷ available minutes × 100'
    ],
    reference: 'TextileSuite line efficiency formula; NOSK / Apparel Diary / AIOC line efficiency calculators.',
    verifiedWith: '800 pcs × 10 SMV = 8,000 earned min; 20 operators × 480 min = 9,600 available min → 83.33% efficiency.',
    notes: ['State whether helpers are included in the operator count and SMV; keep the basis consistent across reports.'],
    fields: [
      { key: 'goodPieces', label: 'Good pieces produced', unit: 'pcs', defaultValue: 800, min: 0, step: 1 },
      { key: 'smv', label: 'SMV per piece', unit: 'min', defaultValue: 10, min: 0, step: 0.01 },
      { key: 'operators', label: 'Operators', unit: 'people', defaultValue: 20, min: 0, step: 1 },
      { key: 'workingMinutes', label: 'Working minutes per operator', unit: 'min', defaultValue: 480, min: 0, step: 1 }
    ],
    compute: (values) => {
      const earned = num(values, 'goodPieces') * num(values, 'smv');
      const available = num(values, 'operators') * num(values, 'workingMinutes');
      return {
        metrics: [
          { label: 'Earned minutes', value: earned, unit: 'min' },
          { label: 'Available minutes', value: available, unit: 'min' },
          { label: 'Line efficiency', value: safeDiv(earned, available) * 100, unit: '%', tone: 'accent' }
        ]
      };
    }
  },
  {
    id: 'production-capacity',
    category: 'IE & Production',
    title: 'Production capacity & order days',
    description: 'Calculate hourly and daily output per line and factory, and days needed to complete an order.',
    formula: [
      'Hourly per line = operators × 60 × efficiency% ÷ 100 ÷ SMV',
      'Daily per line = hourly × shift hours; factory daily = daily per line × lines',
      'Days = ceil(order quantity ÷ factory daily output)'
    ],
    reference: 'TextileSuite capacity/daily production formulas; AIOC / NOSK capacity calculators.',
    verifiedWith: '20 operators, 8 h, 70% efficiency, 12 min SMV → 70 pcs/hr/line, 560 pcs/day/line; 5,600 pcs on 1 line = 10 days.',
    fields: [
      { key: 'operators', label: 'Operators per line', unit: 'people', defaultValue: 20, min: 1, step: 1 },
      { key: 'shiftHours', label: 'Shift hours', unit: 'h', defaultValue: 8, min: 0.1, step: 0.1 },
      { key: 'efficiencyPct', label: 'Line efficiency', unit: '%', defaultValue: 70, min: 1, max: 100, step: 0.1 },
      { key: 'smv', label: 'SMV per garment', unit: 'min', defaultValue: 12, min: 0.01, step: 0.01 },
      { key: 'lines', label: 'Lines', unit: 'lines', defaultValue: 1, min: 1, step: 1 },
      { key: 'orderQty', label: 'Order quantity', unit: 'pcs', defaultValue: 5600, min: 0, step: 1 }
    ],
    compute: (values) => {
      const hourly = safeDiv(num(values, 'operators') * 60 * (num(values, 'efficiencyPct') / 100), num(values, 'smv'));
      const dailyPerLine = hourly * num(values, 'shiftHours');
      const lines = Math.max(1, num(values, 'lines', 1));
      const factoryDaily = dailyPerLine * lines;
      return {
        metrics: [
          { label: 'Hourly per line', value: hourly, unit: 'pcs/hr' },
          { label: 'Daily per line', value: dailyPerLine, unit: 'pcs/day' },
          { label: 'Factory daily output', value: factoryDaily, unit: 'pcs/day', tone: 'accent' },
          { label: 'Days to complete', value: Math.ceil(safeDiv(num(values, 'orderQty'), factoryDaily)), unit: 'days', tone: 'accent' }
        ]
      };
    }
  },
  {
    id: 'manpower-required',
    category: 'IE & Production',
    title: 'Manpower requirement',
    description: 'Calculate the operators needed to hit a production target from SMV, working minutes and efficiency.',
    formula: [
      'Operators = target output × SMV ÷ (working minutes × efficiency% ÷ 100)',
      'Rounded up to the next whole operator for deployment'
    ],
    reference: 'TextileSuite manpower formula; NOSK / AIOC / Apparel Diary manpower calculators.',
    verifiedWith: 'Target 560 pcs, SMV 12, 480 working minutes, 70% efficiency → 20 operators exactly.',
    fields: [
      { key: 'targetOutput', label: 'Target output', unit: 'pcs', defaultValue: 560, min: 0, step: 1 },
      { key: 'smv', label: 'SMV per garment', unit: 'min', defaultValue: 12, min: 0.01, step: 0.01 },
      { key: 'workingMinutes', label: 'Working minutes', unit: 'min', defaultValue: 480, min: 1, step: 1 },
      { key: 'efficiencyPct', label: 'Line efficiency', unit: '%', defaultValue: 70, min: 1, max: 100, step: 0.1 }
    ],
    compute: (values) => {
      const required = safeDiv(
        num(values, 'targetOutput') * num(values, 'smv'),
        num(values, 'workingMinutes') * (num(values, 'efficiencyPct') / 100)
      );
      return {
        metrics: [
          { label: 'Operators required', value: required, unit: 'people' },
          { label: 'Operators to deploy', value: Math.ceil(required), unit: 'people', tone: 'accent' }
        ]
      };
    }
  },
  {
    id: 'line-balance-takt',
    category: 'IE & Production',
    title: 'Line balancing, pitch & takt',
    description: 'Check pitch time, balance efficiency against the bottleneck operation and takt time for customer demand.',
    formula: [
      'Pitch time = total garment SMV ÷ operators',
      'Line balance efficiency% = total SMV ÷ (operators × bottleneck cycle time) × 100',
      'Takt time = available minutes ÷ customer demand; seconds = minutes × 60'
    ],
    reference: 'AIOC / Zenivic line balancing & takt calculators; TextileSuite capacity/pitch formulas.',
    verifiedWith: '12 min garment, 10 operators, 1.5 min bottleneck → pitch 1.2 min, balance 80%; 480 min ÷ 600 pcs demand → takt 0.8 min = 48 s.',
    notes: ['A line is only as fast as its slowest operation: any operation cycle above takt is a bottleneck and must be split, staffed or simplified.'],
    fields: [
      { key: 'totalSmv', label: 'Total garment SMV', unit: 'min', defaultValue: 12, min: 0.01, step: 0.01 },
      { key: 'operators', label: 'Operators', unit: 'people', defaultValue: 10, min: 1, step: 1 },
      { key: 'bottleneckCycleMin', label: 'Bottleneck cycle time', unit: 'min', defaultValue: 1.5, min: 0.01, step: 0.01 },
      { key: 'availableMinutes', label: 'Available minutes', unit: 'min', defaultValue: 480, min: 1, step: 1 },
      { key: 'demandPieces', label: 'Customer demand', unit: 'pcs', defaultValue: 600, min: 0.01, step: 1 }
    ],
    compute: (values) => {
      const total = num(values, 'totalSmv');
      const operators = Math.max(1, num(values, 'operators', 1));
      const taktMin = safeDiv(num(values, 'availableMinutes'), num(values, 'demandPieces'));
      return {
        metrics: [
          { label: 'Pitch time', value: total / operators, unit: 'min' },
          { label: 'Pitch time', value: (total / operators) * 60, unit: 'sec' },
          { label: 'Line balance efficiency', value: safeDiv(total, operators * num(values, 'bottleneckCycleMin')) * 100, unit: '%', tone: 'accent' },
          { label: 'Takt time', value: taktMin, unit: 'min' },
          { label: 'Takt time', value: taktMin * 60, unit: 'sec', tone: 'accent' }
        ]
      };
    }
  },
  {
    id: 'efficiency-loss',
    category: 'IE & Production',
    title: 'Efficiency loss & downtime cost',
    description: 'Quantify lost standard minutes and cost when actual line efficiency falls below target.',
    formula: [
      'Efficiency loss% = max(0, target efficiency% − actual efficiency%)',
      'Available minutes = operators × shift hours × 60',
      'Lost standard minutes = available minutes × loss% ÷ 100',
      'Lost cost = lost standard minutes × cost per minute'
    ],
    reference: 'AIOC efficiency loss calculator; NOSK / Apparel Diary IE formulas.',
    verifiedWith: 'Target 80%, actual 65% → 15% loss; 20 operators × 8 h × 60 = 9,600 min → 1,440 lost min × 2.5 = 3,600 cost.',
    fields: [
      { key: 'targetEfficiencyPct', label: 'Target efficiency', unit: '%', defaultValue: 80, min: 0, step: 0.1 },
      { key: 'actualEfficiencyPct', label: 'Actual efficiency', unit: '%', defaultValue: 65, min: 0, step: 0.1 },
      { key: 'operators', label: 'Operators', unit: 'people', defaultValue: 20, min: 0, step: 1 },
      { key: 'shiftHours', label: 'Shift hours', unit: 'h', defaultValue: 8, min: 0, step: 0.1 },
      { key: 'costPerMinute', label: 'Cost per minute', unit: '{ccy}/min', defaultValue: 2.5, min: 0, step: 0.01 }
    ],
    compute: (values) => {
      const loss = Math.max(0, num(values, 'targetEfficiencyPct') - num(values, 'actualEfficiencyPct'));
      const available = num(values, 'operators') * num(values, 'shiftHours') * 60;
      const lostMin = available * (loss / 100);
      return {
        metrics: [
          { label: 'Efficiency loss', value: loss, unit: '%', tone: loss > 0 ? 'warn' : 'good' },
          { label: 'Available minutes', value: available, unit: 'min' },
          { label: 'Lost standard minutes', value: lostMin, unit: 'min' },
          { label: 'Lost cost', value: lostMin * num(values, 'costPerMinute'), unit: '{ccy}', tone: 'bad' }
        ]
      };
    }
  },
  {
    id: 'aql-sampling',
    category: 'Quality & Inspection',
    title: 'AQL sampling plan & decision',
    description: 'Look up the ISO 2859-1 / ANSI Z1.4 single-sampling normal-inspection plan for a lot, then judge recorded critical/major/minor defects against Ac/Re.',
    formula: [
      'Code letter from Table I using lot size and inspection level',
      'Table II-A: code letter + AQL → sample size and Ac/Re; ↓ use first plan below, ↑ first plan above',
      'Critical AQL 0: code-letter sample size, Ac 0 / Re 1',
      'Pull the largest sample required by any class; judge each class against its own Ac/Re',
      'Class passes when observed defects ≤ Ac; fails when observed defects ≥ Re (or > Ac)'
    ],
    reference: 'ISO 2859-1 / ANSI/ASQ Z1.4 single-sampling normal-inspection tables (as summarised in garment-quality-qc skill); NOSK / AIOC AQL tools.',
    verifiedWith: 'Lot 1,200 level II → code J (sample 80); AQL 2.5 major 5/6, AQL 4 minor 7/8; 0 critical, 3 major, 6 minor = PASS. Lot 60 level II AQL 2.5 ↓ resolves to F: sample 20, 1/2. Lot 30 level II AQL 2.5 ↑ resolves to C: sample 5, 0/1.',
    notes: [
      'Buyer manual and authorised edition always control; this calculator does not supply a certified table.',
      'Inspection levels fall into two families: general (I, II, III) for routine goods checks — II is the default — and special (S-1 to S-4) for smaller samples used when testing is destructive or costly. Special levels are not a severity scale.',
      'If required sample exceeds lot size, inspect every piece. A passing sample is not automatic shipment release.',
      'Mixed classes needing different sample sizes: inspect the larger sample and judge each class against its own accept number.'
    ],
    fields: [
      { key: 'lotQty', label: 'Lot quantity', unit: 'pcs', defaultValue: 1200, min: 2, step: 1 },
      {
        key: 'level',
        label: 'Inspection level',
        defaultValue: 'II',
        options: AQL_LEVELS.map((value) => ({ value, label: value }))
      },
      { key: 'criticalAql', label: 'Critical AQL', defaultValue: '0', options: aqlOptions },
      { key: 'majorAql', label: 'Major AQL', defaultValue: '2.5', options: aqlOptions },
      { key: 'minorAql', label: 'Minor AQL', defaultValue: '4.0', options: aqlOptions },
      { key: 'criticalObserved', label: 'Critical defects found', unit: 'count', defaultValue: 0, min: 0, step: 1 },
      { key: 'majorObserved', label: 'Major defects found', unit: 'count', defaultValue: 3, min: 0, step: 1 },
      { key: 'minorObserved', label: 'Minor defects found', unit: 'count', defaultValue: 6, min: 0, step: 1 }
    ],
    compute: (values) => {
      const lotQty = Math.max(2, num(values, 'lotQty', 2));
      const level = (AQL_LEVELS.includes(str(values, 'level', 'II') as AqlLevel) ? str(values, 'level', 'II') : 'II') as AqlLevel;
      const letter = aqlCodeLetter(lotQty, level);
      const critical = resolveAqlPlan(letter, str(values, 'criticalAql', '0'));
      const major = resolveAqlPlan(letter, str(values, 'majorAql', '2.5'));
      const minor = resolveAqlPlan(letter, str(values, 'minorAql', '4.0'));
      const requiredSample = Math.max(critical.sampleSize, major.sampleSize, minor.sampleSize);
      const sampleToInspect = Math.min(requiredSample, lotQty);
      const observedCritical = num(values, 'criticalObserved');
      const observedMajor = num(values, 'majorObserved');
      const observedMinor = num(values, 'minorObserved');
      const failed =
        observedCritical > critical.ac || observedMajor > major.ac || observedMinor > minor.ac;
      return {
        metrics: [
          { label: 'Code letter', value: letter },
          { label: 'Base sample size', value: AQL_SAMPLE_SIZES[letter], unit: 'pcs' },
          { label: 'Sample to inspect', value: sampleToInspect, unit: 'pcs', tone: 'accent' },
          { label: 'Critical plan', value: 'Ac ' + critical.ac + ' / Re ' + critical.re + ' @ ' + critical.sampleSize },
          { label: 'Major plan', value: 'Ac ' + major.ac + ' / Re ' + major.re + ' @ ' + major.sampleSize },
          { label: 'Minor plan', value: 'Ac ' + minor.ac + ' / Re ' + minor.re + ' @ ' + minor.sampleSize }
        ],
        verdict: { label: failed ? 'FAIL' : 'PASS', tone: failed ? 'bad' : 'good' },
        note:
          requiredSample > lotQty
            ? 'Required sample exceeds lot size — inspect every piece (lot size ' + lotQty + ').'
            : 'Pull the largest class sample (' + requiredSample + ' pcs) and judge each class against its own Ac/Re.'
      };
    }
  },
  {
    id: 'dhu-quality',
    category: 'Quality & Inspection',
    title: 'DHU, defective % & FPY',
    description: 'Calculate defects per hundred units, defective percentage, first-pass yield and defects per defective piece.',
    formula: [
      'DHU = total defects ÷ pieces inspected × 100',
      'Defective% = defective pieces ÷ pieces inspected × 100',
      'First pass yield% = first-pass pieces ÷ pieces inspected × 100',
      'Defects per defective piece = total defects ÷ defective pieces'
    ],
    reference: 'NOSK / Apparel Diary / AIOC quality formulas; garment-quality-qc skill.',
    verifiedWith: '250 pcs inspected, 35 defects, 28 defective pieces, 222 first-pass → DHU 14.00, defective 11.20%, FPY 88.80%, 1.25 defects/defective piece.',
    notes: ['DHU counts every defect (can exceed 100); defective% counts faulty pieces once. Daily DHU = Σ defects ÷ Σ pieces, not average of hourly DHUs.'],
    fields: [
      { key: 'piecesInspected', label: 'Pieces inspected', unit: 'pcs', defaultValue: 250, min: 1, step: 1 },
      { key: 'totalDefects', label: 'Total defects found', unit: 'defects', defaultValue: 35, min: 0, step: 1 },
      { key: 'defectivePieces', label: 'Defective pieces', unit: 'pcs', defaultValue: 28, min: 0, step: 1 },
      { key: 'firstPassPieces', label: 'First-pass pieces', unit: 'pcs', defaultValue: 222, min: 0, step: 1 }
    ],
    compute: (values) => {
      const inspected = Math.max(1, num(values, 'piecesInspected', 1));
      const defects = nonNegative(num(values, 'totalDefects'));
      const defective = nonNegative(num(values, 'defectivePieces'));
      const firstPass = nonNegative(num(values, 'firstPassPieces'));
      return {
        metrics: [
          { label: 'DHU', value: (defects / inspected) * 100, unit: 'defects/100 pcs', tone: 'accent' },
          { label: 'Defective %', value: (defective / inspected) * 100, unit: '%' },
          { label: 'First pass yield', value: (firstPass / inspected) * 100, unit: '%', tone: 'good' },
          { label: 'Defects per defective piece', value: safeDiv(defects, defective) }
        ]
      };
    }
  },
  {
    id: 'reject-cost',
    category: 'Quality & Inspection',
    title: 'Rejection, rework & cost per good piece',
    description: 'Split non-conforming pieces into scrap and rework, calculate five quality rates and gross up cost per good piece.',
    formula: [
      'Rejection (scrap)% = scrap pieces ÷ total inspected × 100',
      'Rework% = reworkable pieces ÷ total inspected × 100',
      'Total defect% = (scrap + reworkable) ÷ inspected × 100; FPY% = 100 − total defect%',
      'Final yield% = (inspected − scrap) ÷ inspected × 100',
      'Cost per good piece = cost per piece started ÷ (1 − rejection%/100); DHU = defects ÷ inspected × 100'
    ],
    reference: 'AIOC / Zenivic rejection percentage calculator; Apparel Diary DHU/DPMO guide.',
    verifiedWith: '1,000 inspected, 50 scrap, 100 reworkable, 220 defects, cost 20/pc → scrap 5%, rework 10%, total defect 15%, FPY 85%, final yield 95%, DHU 22, cost per good piece 21.05.',
    notes: ['Every rate divides by total pieces inspected — never by pieces passed. Waste/scrap rate uses the same denominator.'],
    fields: [
      { key: 'totalInspected', label: 'Total pieces inspected', unit: 'pcs', defaultValue: 1000, min: 1, step: 1 },
      { key: 'scrapPieces', label: 'Scrap (unrepairable)', unit: 'pcs', defaultValue: 50, min: 0, step: 1 },
      { key: 'reworkPieces', label: 'Reworkable pieces', unit: 'pcs', defaultValue: 100, min: 0, step: 1 },
      { key: 'totalDefects', label: 'Total defects found', unit: 'defects', defaultValue: 220, min: 0, step: 1 },
      { key: 'costPerPiece', label: 'Cost per piece started', unit: '{ccy}', defaultValue: 20, min: 0, step: 0.01 }
    ],
    compute: (values) => {
      const inspected = Math.max(1, num(values, 'totalInspected', 1));
      const scrap = nonNegative(num(values, 'scrapPieces'));
      const rework = nonNegative(num(values, 'reworkPieces'));
      const rejectionPct = (scrap / inspected) * 100;
      const reworkPct = (rework / inspected) * 100;
      const defectPct = ((scrap + rework) / inspected) * 100;
      return {
        metrics: [
          { label: 'Rejection (scrap)', value: rejectionPct, unit: '%', tone: rejectionPct > 3 ? 'bad' : 'good' },
          { label: 'Rework', value: reworkPct, unit: '%' },
          { label: 'Total defect', value: defectPct, unit: '%' },
          { label: 'First pass yield', value: 100 - defectPct, unit: '%' },
          { label: 'Final yield', value: ((inspected - scrap) / inspected) * 100, unit: '%' },
          { label: 'DHU', value: (nonNegative(num(values, 'totalDefects')) / inspected) * 100, unit: 'defects/100 pcs' },
          { label: 'Cost per good piece', value: safeDiv(num(values, 'costPerPiece'), 1 - rejectionPct / 100), unit: '{ccy}', tone: 'accent' }
        ]
      };
    }
  },
  {
    id: 'fabric-inspection-score',
    category: 'Quality & Inspection',
    title: 'Fabric roll scoring (4-point / 10-point / Graniteville)',
    description: 'Convert capped total defect points into the roll score for the buyer’s scoring system and compare with the buyer limit.',
    formula: [
      '4-point & Graniteville 78 score = total points × 3600 ÷ (length yd × width in) → points per 100 sq yd',
      '10-point score = total points ÷ length yd → points per linear yd',
      'Verdict = PASS when score ≤ buyer limit (4-point limit often 40; 10-point often 1 pt/yd or 0.5/yd)',
      'Defect points: 4-point ≤3 in=1, 3–6=2, 6–9=3, >9=4, per-yard cap 4; 10-point warp/weft bands 1/3/5/10, cap 10; Graniteville 9-in steps 1–4, cap ceil(width/9)'
    ],
    reference: 'Fabric Inspection Software scoring-system formulas; fabric-inspection skill; garment-quality-qc.',
    verifiedWith: '100 yd × 58 in roll: 21 pts → 13.0 pts/100 sq yd PASS at 40 (4-point); 36 pts → 0.36 pts/yd PASS at 1 (10-point); 12 pts → 7.4 pts/100 sq yd PASS at 40 (Graniteville 78).',
    notes: [
      'Enter total points after applying per-yard caps and running-defect rules. Buyer manual defines the scoring system, limit, hole rule and tolerances.',
      'Bow, skew, width, length and GSM are separate checks and are never converted into points.'
    ],
    fields: [
      {
        key: 'system',
        label: 'Scoring system',
        defaultValue: 'four',
        options: [
          { value: 'four', label: '4-point (ASTM D5430)' },
          { value: 'ten', label: '10-point' },
          { value: 'graniteville', label: 'Graniteville 78' }
        ]
      },
      { key: 'lengthYd', label: 'Roll length', unit: 'yd', defaultValue: 100, min: 0.01, step: 0.1 },
      { key: 'widthIn', label: 'Roll width', unit: 'in', defaultValue: 58, min: 0.01, step: 0.1 },
      { key: 'totalPoints', label: 'Total defect points', unit: 'points', defaultValue: 21, min: 0, step: 1 },
      { key: 'buyerLimit', label: 'Buyer limit', unit: 'see hint', defaultValue: 40, min: 0, step: 0.1, hint: '4-point/Graniteville: pts per 100 sq yd; 10-point: points per yard (often 1)' }
    ],
    compute: (values) => {
      const system = str(values, 'system', 'four');
      const length = Math.max(0.01, num(values, 'lengthYd', 1));
      const width = Math.max(0.01, num(values, 'widthIn', 1));
      const points = nonNegative(num(values, 'totalPoints'));
      const limit = nonNegative(num(values, 'buyerLimit'));
      if (system === 'ten') {
        const perYard = points / length;
        return {
          metrics: [
            { label: 'Points per linear yd', value: perYard, unit: 'pts/yd', tone: 'accent' },
            { label: 'Total points', value: points, unit: 'pts' },
            { label: 'Buyer limit', value: limit, unit: 'pts/yd' }
          ],
          verdict: { label: perYard <= limit ? 'PASS' : 'FAIL', tone: perYard <= limit ? 'good' : 'bad' }
        };
      }
      const per100 = (points * 3600) / (length * width);
      return {
        metrics: [
          { label: 'Points per 100 sq yd', value: per100, unit: 'pts/100 sq yd', tone: 'accent' },
          { label: 'Points per linear yd', value: points / length, unit: 'pts/yd' },
          { label: 'Buyer limit', value: limit, unit: 'pts/100 sq yd' }
        ],
        verdict: { label: per100 <= limit ? 'PASS' : 'FAIL', tone: per100 <= limit ? 'good' : 'bad' }
      };
    }
  },
  {
    id: 'carton-shipping',
    category: 'Shipping & Planning',
    title: 'Carton CBM, weight & container loading',
    description: 'Calculate carton volume, cartons for an order, shipment CBM/CFT, chargeable air weight and container carton capacity.',
    formula: [
      'Carton CBM = L × W × H (cm) ÷ 1,000,000; CFT = CBM × 35.3147',
      'Cartons = ceil(order qty ÷ pieces per carton); total CBM = carton CBM × cartons',
      'Volumetric air kg = L × W × H ÷ 6000; chargeable kg = max(gross kg, volumetric kg)',
      'Cartons by volume = floor(container usable CBM ÷ carton CBM); by weight = floor(max payload ÷ carton gross kg); use the lower'
    ],
    reference: 'TextileSuite / NOSK / AIOC freight & container formulas; textile-export-trade skill.',
    verifiedWith: '60 × 40 × 30 cm carton = 0.072 CBM (2.54 CFT), 50 pcs/carton, 10,000 pcs → 200 cartons, 14.4 CBM; air volumetric 12 kg; 67 CBM container fits 930 cartons by volume.',
    notes: ['Container capacities are entered from the carrier/forwarder; usable CBM already includes packing loss. Air divisor 6000 cm³/kg is typical — confirm with the forwarder.'],
    fields: [
      { key: 'cartonLengthCm', label: 'Carton length', unit: 'cm', defaultValue: 60, min: 0.1, step: 0.1 },
      { key: 'cartonWidthCm', label: 'Carton width', unit: 'cm', defaultValue: 40, min: 0.1, step: 0.1 },
      { key: 'cartonHeightCm', label: 'Carton height', unit: 'cm', defaultValue: 30, min: 0.1, step: 0.1 },
      { key: 'piecesPerCarton', label: 'Pieces per carton', unit: 'pcs', defaultValue: 50, min: 1, step: 1 },
      { key: 'orderQty', label: 'Order quantity', unit: 'pcs', defaultValue: 10000, min: 0, step: 1 },
      { key: 'cartonGrossWeightKg', label: 'Carton gross weight', unit: 'kg', defaultValue: 12, min: 0, step: 0.1 },
      { key: 'containerUsableCbm', label: 'Container usable volume', unit: 'm³', defaultValue: 67, min: 0, step: 0.1, hint: 'e.g. 20ft ~33, 40ft ~67, 40HC ~76, 45HC ~86 — confirm with carrier' },
      { key: 'containerMaxPayloadKg', label: 'Container max payload', unit: 'kg', defaultValue: 26500, min: 0, step: 100 }
    ],
    compute: (values) => {
      const cbm = (num(values, 'cartonLengthCm') * num(values, 'cartonWidthCm') * num(values, 'cartonHeightCm')) / 1_000_000;
      const cft = cbm * 35.3147;
      const piecesPerCarton = Math.max(1, num(values, 'piecesPerCarton', 1));
      const cartons = Math.ceil(nonNegative(num(values, 'orderQty')) / piecesPerCarton);
      const volumetricKg =
        (num(values, 'cartonLengthCm') * num(values, 'cartonWidthCm') * num(values, 'cartonHeightCm')) / 6000;
      const gross = nonNegative(num(values, 'cartonGrossWeightKg'));
      const byVolume = Math.floor(safeDiv(num(values, 'containerUsableCbm'), cbm));
      const byWeight = Math.floor(safeDiv(num(values, 'containerMaxPayloadKg'), gross));
      return {
        metrics: [
          { label: 'Carton volume', value: cbm, unit: 'CBM' },
          { label: 'Carton volume', value: cft, unit: 'CFT' },
          { label: 'Cartons required', value: cartons, unit: 'cartons', tone: 'accent' },
          { label: 'Total shipment volume', value: cbm * cartons, unit: 'CBM' },
          { label: 'Air volumetric weight', value: volumetricKg, unit: 'kg/carton' },
          { label: 'Chargeable air weight', value: Math.max(gross, volumetricKg), unit: 'kg/carton' },
          { label: 'Container cartons (volume)', value: byVolume, unit: 'cartons' },
          { label: 'Container cartons (weight)', value: byWeight, unit: 'cartons' },
          { label: 'Container cartons usable', value: Math.min(byVolume, byWeight), unit: 'cartons', tone: 'accent' }
        ]
      };
    }
  },
  {
    id: 'size-ratio',
    category: 'Shipping & Planning',
    title: 'Size ratio breakdown',
    description: 'Split an order quantity into size-wise pieces from a size ratio.',
    formula: [
      'Size quantity = total order quantity × (size ratio ÷ sum of all ratios)',
      'Round to whole pieces and reconcile any rounding remainder with the buyer'
    ],
    reference: 'AIOC size breakdown calculator; TextileSuite / NOSK size-ratio planning.',
    verifiedWith: '6,000 pcs at S:M:L:XL = 1:2:2:1 → S 1,000; M 2,000; L 2,000; XL 1,000.',
    notes: ['Check size ratios against the PO and marker plan; conversion to dozens may leave a remainder.'],
    fields: [
      { key: 'orderQty', label: 'Order quantity', unit: 'pcs', defaultValue: 6000, min: 0, step: 1 },
      { key: 'ratioXS', label: 'XS ratio', defaultValue: 0, min: 0, step: 1 },
      { key: 'ratioS', label: 'S ratio', defaultValue: 1, min: 0, step: 1 },
      { key: 'ratioM', label: 'M ratio', defaultValue: 2, min: 0, step: 1 },
      { key: 'ratioL', label: 'L ratio', defaultValue: 2, min: 0, step: 1 },
      { key: 'ratioXL', label: 'XL ratio', defaultValue: 1, min: 0, step: 1 },
      { key: 'ratioXXL', label: 'XXL ratio', defaultValue: 0, min: 0, step: 1 }
    ],
    compute: (values) => {
      const sizes: Array<[string, string]> = [
        ['XS', 'ratioXS'],
        ['S', 'ratioS'],
        ['M', 'ratioM'],
        ['L', 'ratioL'],
        ['XL', 'ratioXL'],
        ['XXL', 'ratioXXL']
      ];
      const ratios = sizes.map(([, key]) => nonNegative(num(values, key)));
      const total = ratios.reduce((sum, value) => sum + value, 0);
      const qty = nonNegative(num(values, 'orderQty'));
      const metrics: CalculatorMetric[] = sizes
        .map(([label], index) => ({
          label: 'Size ' + label,
          value: total > 0 ? Math.round((qty * ratios[index]) / total) : 0,
          unit: 'pcs',
          tone: ratios[index] > 0 ? ('accent' as const) : ('default' as const)
        }))
        .filter((metric, index) => ratios[index] > 0 || metric.value > 0);
      return { metrics, note: total <= 0 ? 'Enter at least one size ratio.' : undefined };
    }
  },
  {
    id: 'order-quantity',
    category: 'Shipping & Planning',
    title: 'Planned cutting quantity',
    description: 'Add cutting excess to the buyer PO quantity so enough pieces are cut to cover rejections and defects.',
    formula: [
      'Cutting quantity = order quantity × (1 + cutting wastage% ÷ 100)',
      'Excess pieces = cutting quantity − order quantity'
    ],
    reference: 'AIOC planned cutting order quantity calculator; TextileSuite excess cut logic.',
    verifiedWith: '10,000 pcs with 3% cutting wastage → 10,300 pieces to cut (300 extra).',
    fields: [
      { key: 'orderQty', label: 'Buyer order quantity', unit: 'pcs', defaultValue: 10000, min: 0, step: 1 },
      { key: 'cuttingWastagePct', label: 'Cutting excess / wastage', unit: '%', defaultValue: 3, min: 0, step: 0.1, hint: 'Typically 2–5% to cover rejects and defects' }
    ],
    compute: (values) => {
      const qty = nonNegative(num(values, 'orderQty'));
      const cutting = qty * (1 + num(values, 'cuttingWastagePct') / 100);
      return {
        metrics: [
          { label: 'Cutting quantity', value: Math.ceil(cutting), unit: 'pcs', tone: 'accent' },
          { label: 'Extra pieces', value: Math.ceil(cutting) - qty, unit: 'pcs' }
        ]
      };
    }
  },
  {
    id: 'measurement-tolerance',
    category: 'Quality & Inspection',
    title: 'Measurement tolerance & fit check',
    description: 'Check a point of measure against its specification and plus/minus tolerance, with an immediate pass/fail fit result.',
    formula: [
      'Deviation = measured value − specification',
      'Allowed range = (specification − minus tolerance) to (specification + plus tolerance)',
      'PASS when −minus tolerance ≤ deviation ≤ +plus tolerance'
    ],
    reference: 'Garment quality measurement tolerance practice; NOSK / AIOC fit & measurement checker.',
    verifiedWith: 'Spec 70 cm, minus tolerance 0.5, plus tolerance 0.5 → allowed 69.5 to 70.5; measured 71.2 gives +1.2 deviation = FAIL; measured 70.3 = PASS.',
    notes: ['Use the buyer-approved measuring method, points of measure and tolerances; measure on the agreed garment side and conditions.'],
    fields: [
      { key: 'specValue', label: 'Specification', unit: 'cm', defaultValue: 70, step: 0.1 },
      { key: 'measuredValue', label: 'Measured value', unit: 'cm', defaultValue: 70.3, step: 0.1 },
      { key: 'tolerancePlus', label: 'Plus tolerance', unit: 'cm', defaultValue: 0.5, min: 0, step: 0.1 },
      { key: 'toleranceMinus', label: 'Minus tolerance', unit: 'cm', defaultValue: 0.5, min: 0, step: 0.1 }
    ],
    compute: (values) => {
      const spec = num(values, 'specValue');
      const measured = num(values, 'measuredValue');
      const plus = nonNegative(num(values, 'tolerancePlus'));
      const minus = nonNegative(num(values, 'toleranceMinus'));
      const deviation = measured - spec;
      const pass = deviation >= -minus - 1e-9 && deviation <= plus + 1e-9;
      return {
        metrics: [
          { label: 'Deviation', value: deviation, unit: 'cm', tone: pass ? 'good' : 'bad' },
          { label: 'Allowed minimum', value: spec - minus, unit: 'cm' },
          { label: 'Allowed maximum', value: spec + plus, unit: 'cm' },
          { label: 'Tolerance range', value: '±' + minus + ' / +' + plus, unit: 'cm' }
        ],
        verdict: { label: pass ? 'PASS' : 'FAIL', tone: pass ? 'good' : 'bad' }
      };
    }
  },
  {
    id: 'trim-cost',
    category: 'Costing',
    title: 'Trim consumption & cost',
    description: 'Calculate quantity required and cost for a trim item from per-garment usage, order quantity, wastage and unit rate.',
    formula: [
      'Base quantity = quantity per garment × order quantity',
      'Quantity with wastage = base × (1 + wastage%/100)',
      'Total cost = quantity with wastage × rate per unit; cost per garment = total cost ÷ order quantity'
    ],
    reference: 'TextileSuite trims cost formula; NOSK trims consumption; garment-costing skill.',
    verifiedWith: '6 pcs/garment, 10,000 pcs order, 5% wastage, rate 0.02/unit → 63,000 units, total cost 1,260, cost 0.126/garment.',
    fields: [
      { key: 'qtyPerGarment', label: 'Quantity per garment', unit: 'pcs/gmt', defaultValue: 6, min: 0, step: 0.01 },
      { key: 'orderQty', label: 'Order quantity', unit: 'pcs', defaultValue: 10000, min: 0, step: 1 },
      { key: 'wastagePct', label: 'Wastage', unit: '%', defaultValue: 5, min: 0, step: 0.1 },
      { key: 'ratePerUnit', label: 'Rate per unit', unit: '{ccy}', defaultValue: 0.02, min: 0, step: 0.001 }
    ],
    compute: (values) => {
      const qty = nonNegative(num(values, 'orderQty'));
      const base = num(values, 'qtyPerGarment') * qty;
      const withWastage = base * (1 + num(values, 'wastagePct') / 100);
      const total = withWastage * num(values, 'ratePerUnit');
      return {
        metrics: [
          { label: 'Base quantity', value: base, unit: 'units' },
          { label: 'Quantity with wastage', value: withWastage, unit: 'units', tone: 'accent' },
          { label: 'Total trim cost', value: total, unit: '{ccy}', tone: 'accent' },
          { label: 'Cost per garment', value: safeDiv(total, qty), unit: '{ccy}/pc' }
        ]
      };
    }
  },
  {
    id: 'order-variance',
    category: 'Shipping & Planning',
    title: 'Order shortage & excess check',
    description: 'Compare packed or shipped quantity against the buyer PO and check it against the allowed shipment tolerance.',
    formula: [
      'Variance (pcs) = actual packed/shipped − PO quantity',
      'Variance% = variance ÷ PO quantity × 100',
      'Within tolerance when |variance%| ≤ buyer tolerance%; otherwise short (negative) or excess (positive)'
    ],
    reference: 'AIOC order shortage & excess calculator; TextileSuite shipment ratio planning.',
    verifiedWith: 'PO 10,000, packed 9,850, tolerance ±2% → variance −150 pcs (−1.50%) = within tolerance.',
    notes: ['Check whether the buyer tolerance is a percentage of PO quantity or a fixed piece allowance; enter the agreed figure.'],
    fields: [
      { key: 'poQty', label: 'PO quantity', unit: 'pcs', defaultValue: 10000, min: 1, step: 1 },
      { key: 'shippedQty', label: 'Actual packed / shipped', unit: 'pcs', defaultValue: 9850, min: 0, step: 1 },
      { key: 'tolerancePct', label: 'Allowed tolerance', unit: '±%', defaultValue: 2, min: 0, step: 0.1 }
    ],
    compute: (values) => {
      const po = Math.max(1, num(values, 'poQty', 1));
      const shipped = num(values, 'shippedQty');
      const tolerance = nonNegative(num(values, 'tolerancePct'));
      const variance = shipped - po;
      const variancePct = (variance / po) * 100;
      const within = Math.abs(variancePct) <= tolerance + 1e-9;
      return {
        metrics: [
          { label: 'Variance', value: variance, unit: 'pcs', tone: within ? 'good' : variance < 0 ? 'bad' : 'warn' },
          { label: 'Variance', value: variancePct, unit: '%', tone: 'accent' },
          { label: 'Allowed tolerance', value: tolerance, unit: '±%' }
        ],
        verdict: {
          label: within ? 'Within tolerance' : variance < 0 ? 'Short shipment' : 'Excess shipment',
          tone: within ? 'good' : variance < 0 ? 'bad' : 'warn'
        }
      };
    }
  },
  {
    id: 'fabric-distortion',
    category: 'Quality & Inspection',
    title: 'Bow, skew, width & length check',
    description: 'Check fabric distortion against buyer limits: bow %, skew %, skew angle, width deviation and length variance vs mill ticket.',
    formula: [
      'Bow% = bow depth ÷ fabric width × 100',
      'Skew% = skew distance ÷ fabric width × 100; skew angle = atan(skew ÷ width) × 180 ÷ π',
      'Width deviation% = (actual width − nominal width) ÷ nominal width × 100',
      'Length variance (short)% = (mill ticket length − actual length) ÷ mill ticket length × 100',
      'PASS when each measure is within its buyer limit/tolerance'
    ],
    reference: 'Fabric Inspection Software bow & skew calculator (ASTM D3882 method); fabric-inspection skill.',
    verifiedWith: '58 in fabric: 0.8 in bow = 1.38%; 1.5 in skew = 2.59%, angle 1.48°; 119.5 yd vs 120 yd ticket = 0.42% short; 58 in actual vs 58 in nominal = 0% → PASS against 2% / 3% / 1% / 1%.',
    notes: ['Measure on relaxed full-width fabric at start, middle and end; report the worst and average. Bow/skew limits belong to the buyer specification and are never converted into defect points.'],
    fields: [
      { key: 'bowDepthIn', label: 'Bow depth', unit: 'in', defaultValue: 0.8, min: 0, step: 0.01 },
      { key: 'skewDistanceIn', label: 'Skew distance', unit: 'in', defaultValue: 1.5, min: 0, step: 0.01 },
      { key: 'fabricWidthIn', label: 'Fabric width (measured)', unit: 'in', defaultValue: 58, min: 0.1, step: 0.1 },
      { key: 'bowLimitPct', label: 'Buyer bow limit', unit: '%', defaultValue: 2, min: 0, step: 0.1 },
      { key: 'skewLimitPct', label: 'Buyer skew limit', unit: '%', defaultValue: 3, min: 0, step: 0.1 },
      { key: 'nominalWidthIn', label: 'Nominal width', unit: 'in', defaultValue: 58, min: 0.1, step: 0.1 },
      { key: 'widthTolerancePct', label: 'Width tolerance', unit: '±%', defaultValue: 1, min: 0, step: 0.1 },
      { key: 'actualLengthYd', label: 'Actual length', unit: 'yd', defaultValue: 119.5, min: 0, step: 0.1 },
      { key: 'ticketLengthYd', label: 'Mill ticket length', unit: 'yd', defaultValue: 120, min: 0.1, step: 0.1 },
      { key: 'lengthTolerancePct', label: 'Length tolerance', unit: '±%', defaultValue: 1, min: 0, step: 0.1 }
    ],
    compute: (values) => {
      const width = Math.max(0.1, num(values, 'fabricWidthIn', 1));
      const nominal = Math.max(0.1, num(values, 'nominalWidthIn', 1));
      const ticket = Math.max(0.1, num(values, 'ticketLengthYd', 1));
      const bowPct = (nonNegative(num(values, 'bowDepthIn')) / width) * 100;
      const skewPct = (nonNegative(num(values, 'skewDistanceIn')) / width) * 100;
      const skewAngle = (Math.atan(nonNegative(num(values, 'skewDistanceIn')) / width) * 180) / Math.PI;
      const widthDev = ((width - nominal) / nominal) * 100;
      const lengthVariance = ((ticket - nonNegative(num(values, 'actualLengthYd'))) / ticket) * 100;
      const pass =
        bowPct <= num(values, 'bowLimitPct') + 1e-9 &&
        skewPct <= num(values, 'skewLimitPct') + 1e-9 &&
        Math.abs(widthDev) <= num(values, 'widthTolerancePct') + 1e-9 &&
        Math.abs(lengthVariance) <= num(values, 'lengthTolerancePct') + 1e-9;
      return {
        metrics: [
          { label: 'Bow', value: bowPct, unit: '%', tone: bowPct <= num(values, 'bowLimitPct') ? 'good' : 'bad' },
          { label: 'Skew', value: skewPct, unit: '%', tone: skewPct <= num(values, 'skewLimitPct') ? 'good' : 'bad' },
          { label: 'Skew angle', value: skewAngle, unit: '°' },
          { label: 'Width deviation', value: widthDev, unit: '%' },
          { label: 'Length variance (short +)', value: lengthVariance, unit: '%' }
        ],
        verdict: { label: pass ? 'PASS' : 'FAIL', tone: pass ? 'good' : 'bad' }
      };
    }
  },
  {
    id: 'cutting-loss',
    category: 'Fabric & Materials',
    title: 'Cutting room fabric loss reconciliation',
    description: 'Reconcile fabric issued to cutting against fabric used in garments and compare actual wastage with the allowance.',
    formula: [
      'Fabric used (m) = garments cut × standard consumption per piece',
      'Wastage (m) = fabric issued − fabric used',
      'Wastage% = wastage ÷ fabric issued × 100',
      'Actual consumption (m/pc) = fabric issued ÷ garments cut',
      'PASS when wastage% ≤ allowed wastage%'
    ],
    reference: 'TextileSuite / NOSK cutting wastage & fabric loss formulas; AIOC cutting wastage calculator.',
    verifiedWith: '1,120 m issued, 1,000 garments × 1.05 m = 1,050 m used → 70 m wastage = 6.25%; actual consumption 1.12 m/pc; FAIL against 5% allowance.',
    notes: ['Cutting wastage includes end loss, splices and remnants outside the marker; actual consumption from issued fabric is the true usage figure.'],
    fields: [
      { key: 'fabricIssuedM', label: 'Fabric issued', unit: 'm', defaultValue: 1120, min: 0, step: 0.1 },
      { key: 'garmentsCut', label: 'Garments cut', unit: 'pcs', defaultValue: 1000, min: 1, step: 1 },
      { key: 'standardConsumptionM', label: 'Standard consumption', unit: 'm/pc', defaultValue: 1.05, min: 0, step: 0.001 },
      { key: 'allowedWastagePct', label: 'Allowed wastage', unit: '%', defaultValue: 5, min: 0, step: 0.1 }
    ],
    compute: (values) => {
      const issued = nonNegative(num(values, 'fabricIssuedM'));
      const garments = Math.max(1, num(values, 'garmentsCut', 1));
      const used = garments * num(values, 'standardConsumptionM');
      const wastage = issued - used;
      const wastagePct = safeDiv(wastage, issued) * 100;
      const pass = wastagePct <= num(values, 'allowedWastagePct') + 1e-9;
      return {
        metrics: [
          { label: 'Fabric used', value: used, unit: 'm' },
          { label: 'Wastage', value: wastage, unit: 'm', tone: pass ? 'default' : 'bad' },
          { label: 'Wastage', value: wastagePct, unit: '%', tone: 'accent' },
          { label: 'Actual consumption', value: issued / garments, unit: 'm/pc' }
        ],
        verdict: { label: pass ? 'Within allowance' : 'Above allowance', tone: pass ? 'good' : 'bad' }
      };
    }
  },
  {
    id: 'wash-cost',
    category: 'Costing',
    title: 'Wash / denim cost per garment',
    description: 'Calculate wet-process cost per garment from garment weight, process rate, bath liquor ratio, chemical dose and reject allowance.',
    formula: [
      'Bath volume (L) = load weight (kg) × liquor ratio (L/kg)',
      'Chemical charge (kg) = bath volume × dose (g/L) ÷ 1000',
      'Chemical cost per garment = chemical charge × chemical price ÷ garments per load',
      'Process cost per garment = garment weight × wash rate per kg',
      'Total per garment = (process + chemical cost) × (1 + reject%/100)'
    ],
    reference: 'NOSK AI wash dosing formula; TextileSuite washing cost formula; garment-costing skill.',
    verifiedWith: '0.5 kg garment, 20/kg wash rate, 30 kg load, 60 garments/load, 8 L/kg liquor, 2 g/L chemical at 80/kg, 3% rejects → bath 240 L, 0.48 kg chemical = 0.64/pc; process 10/pc; total 10.96/pc.',
    notes: ['Chemical recipes must be approved for the fabric, equipment and buyer requirements; enter validated doses and local rates.'],
    fields: [
      { key: 'garmentWeightKg', label: 'Garment weight', unit: 'kg', defaultValue: 0.5, min: 0, step: 0.01 },
      { key: 'washRatePerKg', label: 'Wash process rate', unit: '{ccy}/kg', defaultValue: 20, min: 0, step: 0.01 },
      { key: 'loadKg', label: 'Machine load', unit: 'kg', defaultValue: 30, min: 0, step: 0.1 },
      { key: 'garmentsPerLoad', label: 'Garments per load', unit: 'pcs', defaultValue: 60, min: 1, step: 1 },
      { key: 'liquorRatio', label: 'Liquor ratio', unit: 'L/kg', defaultValue: 8, min: 0, step: 0.1 },
      { key: 'chemicalDoseGPerL', label: 'Chemical dose', unit: 'g/L', defaultValue: 2, min: 0, step: 0.01 },
      { key: 'chemicalPricePerKg', label: 'Chemical price', unit: '{ccy}/kg', defaultValue: 80, min: 0, step: 0.01 },
      { key: 'rejectPct', label: 'Reject allowance', unit: '%', defaultValue: 3, min: 0, step: 0.1 }
    ],
    compute: (values) => {
      const load = nonNegative(num(values, 'loadKg'));
      const garmentsPerLoad = Math.max(1, num(values, 'garmentsPerLoad', 1));
      const bathVolume = load * num(values, 'liquorRatio');
      const chemicalKg = (bathVolume * num(values, 'chemicalDoseGPerL')) / 1000;
      const chemicalPerGarment = safeDiv(chemicalKg * num(values, 'chemicalPricePerKg'), garmentsPerLoad);
      const processPerGarment = num(values, 'garmentWeightKg') * num(values, 'washRatePerKg');
      const totalPerGarment = (processPerGarment + chemicalPerGarment) * (1 + num(values, 'rejectPct') / 100);
      return {
        metrics: [
          { label: 'Bath volume', value: bathVolume, unit: 'L' },
          { label: 'Chemical charge', value: chemicalKg, unit: 'kg/load' },
          { label: 'Chemical cost per garment', value: chemicalPerGarment, unit: '{ccy}/pc' },
          { label: 'Process cost per garment', value: processPerGarment, unit: '{ccy}/pc' },
          { label: 'Total wash cost per garment', value: totalPerGarment, unit: '{ccy}/pc', tone: 'accent' }
        ]
      };
    }
  },
  {
    id: 'tna-lead-time',
    category: 'Shipping & Planning',
    title: 'T&A lead-time planner (back-plan from ex-factory)',
    description: 'Roll up order lead time and back-calculate the latest order start date from a confirmed ex-factory date, moving Sunday landings to Saturday.',
    formula: [
      'Total lead time = lab dip days + max(fabric sourcing, trim sourcing) + sewing days + finishing days + buffer days',
      'Order start date = ex-factory date − total lead time',
      'If the start date lands on Sunday, move to the previous working day (Saturday)'
    ],
    reference: 'AIOC lead time / TNA calculator; GarmentCalc TNA calendar; apparel-merchandising skill.',
    verifiedWith: 'Ex-factory 20 Feb 2027; lab dip 35, fabric 30, trim 25, sewing 25, finishing 10, buffer 5 → 105 days; start date = 7 Nov 2026 (Saturday).',
    notes: ['Lead times are starter planning values — replace with actual buyer/mill history. The tool adjusts Sundays only; move other holidays manually.', 'When a milestone slips, revise the date with a reason and keep the original planned date visible.'],
    fields: [
      { key: 'exFactoryDate', label: 'Ex-factory / ship date', inputType: 'date', defaultValue: '2027-02-20' },
      { key: 'labDipDays', label: 'Lab dip approval', unit: 'days', defaultValue: 35, min: 0, step: 1 },
      { key: 'fabricSourceDays', label: 'Fabric sourcing & inspection', unit: 'days', defaultValue: 30, min: 0, step: 1 },
      { key: 'trimSourceDays', label: 'Trim sourcing', unit: 'days', defaultValue: 25, min: 0, step: 1 },
      { key: 'sewingDays', label: 'Sewing production', unit: 'days', defaultValue: 25, min: 0, step: 1 },
      { key: 'finishingDays', label: 'Finishing & packing', unit: 'days', defaultValue: 10, min: 0, step: 1 },
      { key: 'bufferDays', label: 'Buffer', unit: 'days', defaultValue: 5, min: 0, step: 1 }
    ],
    compute: (values) => {
      const exFactory = parseDateOnly(values.exFactoryDate);
      const totalLead =
        nonNegative(num(values, 'labDipDays')) +
        Math.max(nonNegative(num(values, 'fabricSourceDays')), nonNegative(num(values, 'trimSourceDays'))) +
        nonNegative(num(values, 'sewingDays')) +
        nonNegative(num(values, 'finishingDays')) +
        nonNegative(num(values, 'bufferDays'));
      if (!exFactory) {
        return {
          metrics: [{ label: 'Total lead time', value: totalLead, unit: 'days' }],
          note: 'Choose a valid ex-factory date.'
        };
      }
      const start = previousWorkingDay(addDaysTo(exFactory, -totalLead));
      return {
        metrics: [
          { label: 'Total lead time', value: totalLead, unit: 'days', tone: 'accent' },
          { label: 'Latest order start date', value: dateOnly(start), tone: 'accent' },
          { label: 'Ex-factory date', value: dateOnly(exFactory) }
        ],
        note: 'Back-planned start date uses ' + dateOnly(start) + ' (previous working day if the raw result was a Sunday).'
      };
    }
  },
  {
    id: 'working-days',
    category: 'Shipping & Planning',
    title: 'Working days between dates',
    description: 'Count calendar days and working days between two inclusive dates for a 5-day or 6-day factory workweek.',
    formula: [
      'Calendar days = count of dates from start to end, both ends included',
      'Working days = calendar days minus non-working weekend days',
      '5-day week: Sat + Sun off; 6-day week: Sun off'
    ],
    reference: 'AIOC working days & working time calculators; TextileSuite lead-time planning.',
    verifiedWith: '2 Nov 2026 to 29 Nov 2026 inclusive = 28 calendar days; 6-day week = 24 working days (4 Sundays off); 5-day week = 20 working days (8 weekend days off).',
    notes: ['Holidays are not auto-detected; subtract declared factory holidays from working days.'],
    fields: [
      { key: 'startDate', label: 'Start date', inputType: 'date', defaultValue: '2026-11-02' },
      { key: 'endDate', label: 'End date', inputType: 'date', defaultValue: '2026-11-29' },
      {
        key: 'workweek',
        label: 'Workweek',
        defaultValue: '6',
        options: [
          { value: '6', label: '6-day week (Mon–Sat)' },
          { value: '5', label: '5-day week (Mon–Fri)' }
        ]
      }
    ],
    compute: (values) => {
      const start = parseDateOnly(values.startDate);
      const end = parseDateOnly(values.endDate);
      if (!start || !end || end.getTime() < start.getTime()) {
        return { metrics: [{ label: 'Calendar days', value: 0, unit: 'days' }, { label: 'Working days', value: 0, unit: 'days', tone: 'accent' }], note: 'Choose a valid start and end date (end on or after start).' };
      }
      const calendarDays = Math.round((end.getTime() - start.getTime()) / 86_400_000) + 1;
      const sixDay = str(values, 'workweek', '6') === '6';
      let workingDays = 0;
      for (let i = 0; i < calendarDays; i += 1) {
        const day = addDaysTo(start, i).getUTCDay();
        if (day === 0) continue;
        if (!sixDay && day === 6) continue;
        workingDays += 1;
      }
      return {
        metrics: [
          { label: 'Calendar days', value: calendarDays, unit: 'days' },
          { label: 'Working days', value: workingDays, unit: 'days', tone: 'accent' },
          { label: 'Non-working days', value: calendarDays - workingDays, unit: 'days' }
        ]
      };
    }
  },
  {
    id: 'cif-landed-cost',
    category: 'Shipping & Planning',
    title: 'CIF & landed cost ladder',
    description: 'Build CFR, marine insurance, CIF, duty, import tax and landed cost per piece from an FOB unit price.',
    formula: [
      'CFR = FOB + freight per piece',
      'Insurance = CFR × (1 + uplift%/100) × insurance rate%/100',
      'CIF = CFR + insurance',
      'Duty = CIF × duty%/100; Tax = (CIF + duty) × tax%/100',
      'Landed cost = CIF + duty + tax + local charges per piece'
    ],
    reference: 'TextileSuite FOB→CIF / landed cost formulas; AIOC duty & tariff calculator; textile-export-trade skill.',
    verifiedWith: 'FOB 5.00, freight 0.50, insurance 0.20% with 10% uplift, duty 12%, tax 5%, local charges 0.10 → CFR 5.50, insurance 0.0121, CIF 5.5121, duty 0.6615, tax 0.3087, landed ≈ 6.5822/pc.',
    notes: ['Rates are user-entered and illustrative; verify HS code, destination duty/tax, insurance rate and local charges with the buyer/forwarder. CIF ends at the destination port; inland delivery and clearance belong in landed cost.'],
    fields: [
      { key: 'fobUnitPrice', label: 'FOB unit price', unit: '{ccy}/pc', defaultValue: 5, min: 0, step: 0.01 },
      { key: 'freightPerPiece', label: 'Freight per piece', unit: '{ccy}/pc', defaultValue: 0.5, min: 0, step: 0.01 },
      { key: 'insuranceRatePct', label: 'Insurance rate', unit: '%', defaultValue: 0.2, min: 0, step: 0.01 },
      { key: 'insuranceUpliftPct', label: 'Insured value uplift', unit: '%', defaultValue: 10, min: 0, step: 0.1 },
      { key: 'dutyPct', label: 'Duty rate', unit: '%', defaultValue: 12, min: 0, step: 0.1 },
      { key: 'taxPct', label: 'Import tax / VAT', unit: '%', defaultValue: 5, min: 0, step: 0.1 },
      { key: 'localChargesPerPiece', label: 'Local charges', unit: '{ccy}/pc', defaultValue: 0.1, min: 0, step: 0.01 }
    ],
    compute: (values) => {
      const fob = nonNegative(num(values, 'fobUnitPrice'));
      const cfr = fob + nonNegative(num(values, 'freightPerPiece'));
      const insurance = cfr * (1 + num(values, 'insuranceUpliftPct') / 100) * (num(values, 'insuranceRatePct') / 100);
      const cif = cfr + insurance;
      const duty = cif * (num(values, 'dutyPct') / 100);
      const tax = (cif + duty) * (num(values, 'taxPct') / 100);
      const landed = cif + duty + tax + nonNegative(num(values, 'localChargesPerPiece'));
      return {
        metrics: [
          { label: 'CFR', value: cfr, unit: '{ccy}/pc' },
          { label: 'Insurance', value: insurance, unit: '{ccy}/pc' },
          { label: 'CIF', value: cif, unit: '{ccy}/pc', tone: 'accent' },
          { label: 'Duty', value: duty, unit: '{ccy}/pc' },
          { label: 'Import tax', value: tax, unit: '{ccy}/pc' },
          { label: 'Landed cost per piece', value: landed, unit: '{ccy}/pc', tone: 'accent' }
        ]
      };
    }
  },
  {
    id: 'fabric-defect-points',
    category: 'Quality & Inspection',
    title: 'Fabric defect points helper (4-point / 10-point / Graniteville)',
    description: 'Score one fabric defect by length, direction and scoring system, and show the per-yard cap for the roll.',
    formula: [
      '4-point: ≤3 in = 1; >3–6 = 2; >6–9 = 3; >9 = 4; max 4 points per defect; per-yard cap 4',
      '10-point: warp ≤1 = 1, 1–5 = 3, 5–10 = 5, 10–36 = 10; weft ≤1 = 1, 1–5 = 3, 5 to half width = 5, over half width = 10; per-yard cap 10',
      'Graniteville 78: ≤9 = 1, 9–18 = 2, 18–27 = 3, 27–36 = 4; per-yard cap = ceil(width in ÷ 9)'
    ],
    reference: 'Fabric Inspection Software scoring-system bands (ASTM D5430 4-point, 10-point, Graniteville 78); fabric-inspection skill.',
    verifiedWith: '4 in warp on 58 in fabric: 4-point = 2 pts; 10-point = 3 pts (1–5 in warp); Graniteville 78 = 1 pt; 12 in warp: 4 / 10 / 2 pts; 10-point per-yard cap 10, Graniteville cap ceil(58/9) = 7.',
    notes: ['Holes/openings follow the buyer rule (common 4-point rule: ≤1 in = 2, >1 in = 4). Running defects earn points for every yard they continue; cap total points per linear yard before scoring the roll.'],
    fields: [
      {
        key: 'system',
        label: 'Scoring system',
        defaultValue: 'four',
        options: [
          { value: 'four', label: '4-point (ASTM D5430)' },
          { value: 'ten', label: '10-point' },
          { value: 'graniteville', label: 'Graniteville 78' }
        ]
      },
      { key: 'defectLengthIn', label: 'Defect length', unit: 'in', defaultValue: 4, min: 0, step: 0.1 },
      {
        key: 'direction',
        label: 'Direction (10-point)',
        defaultValue: 'warp',
        options: [
          { value: 'warp', label: 'Warp / length' },
          { value: 'weft', label: 'Weft / filling' }
        ]
      },
      { key: 'widthIn', label: 'Fabric width', unit: 'in', defaultValue: 58, min: 0.1, step: 0.1 }
    ],
    compute: (values) => {
      const system = str(values, 'system', 'four');
      const length = nonNegative(num(values, 'defectLengthIn'));
      const width = Math.max(0.1, num(values, 'widthIn', 1));
      const weft = str(values, 'direction', 'warp') === 'weft';
      let points: number;
      let cap: number;
      if (system === 'ten') {
        cap = 10;
        points = length <= 1 ? 1 : length <= 5 ? 3 : weft ? (length <= width / 2 ? 5 : 10) : length <= 10 ? 5 : 10;
      } else if (system === 'graniteville') {
        cap = Math.ceil(width / 9);
        points = length <= 9 ? 1 : length <= 18 ? 2 : length <= 27 ? 3 : 4;
      } else {
        cap = 4;
        points = length <= 3 ? 1 : length <= 6 ? 2 : length <= 9 ? 3 : 4;
      }
      return {
        metrics: [
          { label: 'Defect points', value: points, unit: 'pts', tone: 'accent' },
          { label: 'Max points per linear yard', value: cap, unit: 'pts/yd' },
          { label: 'Defect length', value: length, unit: 'in' }
        ],
        note: 'Score each defect, then apply the per-yard cap to the sum of points in each yard (running defects count for every yard they continue).'
      };
    }
  }
];

export function calculatorById(id: string): CalculatorDefinition {
  const found = CALCULATORS.find((calculator) => calculator.id === id);
  if (!found) throw new Error('Unknown calculator: ' + id);
  return found;
}

export function defaultValues(calculator: CalculatorDefinition): Record<string, ToolValue> {
  const values: Record<string, ToolValue> = {};
  for (const field of calculator.fields) values[field.key] = field.defaultValue;
  return values;
}
