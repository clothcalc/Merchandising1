import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  AQL_REFERENCE_AQL_COLUMNS,
  AQL_REFERENCE_CODE_TABLE,
  AQL_REFERENCE_LEVELS,
  AQL_REFERENCE_PLANS,
  CALCULATORS,
  CALCULATOR_CATEGORIES,
  calculatorById,
  defaultValues,
  resolveAqlPlan,
  resolveUnit,
  type CalculatorOutcome,
  type ToolValue
} from '../src/lib/merchandising/formulas';
import {
  CURRENCY_OPTIONS,
  SUPPORTED_CURRENCIES,
  isSupportedCurrency
} from '../src/lib/merchandising/currencies';
import {
  COSTING_SECTION_KEYS,
  COSTING_TEMPLATES,
  COSTING_TEMPLATE_GROUPS,
  computeCostingSheet,
  createCostingSheet,
  type CostingSheetState
} from '../src/lib/merchandising/costing-sheet';
import {
  buildCostingPdfOptions,
  buildCostingXlsxOptions,
  costingExportFilename
} from '../src/lib/merchandising/costing-sheet-export';
import { buildStyledXlsx, buildTablePdf } from '../src/lib/workflow/office';

function run(id: string, overrides: Record<string, ToolValue> = {}): CalculatorOutcome {
  const definition = calculatorById(id);
  return definition.compute({ ...defaultValues(definition), ...overrides });
}

function metric(outcome: CalculatorOutcome, label: string, unit?: string): number | string {
  const found = outcome.metrics.find((item) => item.label === label && (unit === undefined || item.unit === unit));
  assert.ok(found, 'Missing metric "' + label + '"' + (unit ? ' (' + unit + ')' : ''));
  return found.value;
}

function approx(actual: number | string, expected: number, epsilon = 1e-3): void {
  assert.equal(typeof actual, 'number', 'Expected numeric metric, got ' + typeof actual);
  assert.ok(
    Math.abs((actual as number) - expected) <= epsilon,
    'Expected ' + expected + ' ± ' + epsilon + ', got ' + actual
  );
}

test('merchandising calculator catalogue is complete and computes defaults', () => {
  assert.ok(CALCULATORS.length >= 35, 'Expected a broad calculator catalogue');
  const ids = new Set<string>();
  for (const calculator of CALCULATORS) {
    assert.ok(!ids.has(calculator.id), 'Duplicate calculator id ' + calculator.id);
    ids.add(calculator.id);
    assert.ok((CALCULATOR_CATEGORIES as readonly string[]).includes(calculator.category), calculator.id + ' has unknown category');
    assert.ok(calculator.title.length > 3, calculator.id + ' title');
    assert.ok(calculator.description.length > 20, calculator.id + ' description');
    assert.ok(calculator.formula.length > 0, calculator.id + ' needs formula reference');
    assert.ok(calculator.reference.length > 5, calculator.id + ' needs reference');
    assert.ok(calculator.verifiedWith.length > 10, calculator.id + ' needs verified example');
    assert.ok(calculator.fields.length > 0, calculator.id + ' needs fields');
    const outcome = calculator.compute(defaultValues(calculator));
    assert.ok(outcome.metrics.length > 0, calculator.id + ' produces no metrics');
    for (const item of outcome.metrics) {
      if (typeof item.value === 'number') {
        assert.ok(Number.isFinite(item.value), calculator.id + ' / ' + item.label + ' is not finite');
      }
    }
  }
});

test('fabric & material formulas match worked examples', () => {
  const knit = run('knit-cad-consumption');
  approx(metric(knit, 'Blueprint (net)'), 1.793988, 1e-5);
  approx(metric(knit, 'Unit consumption'), 2.3282376264, 1e-6);
  approx(metric(knit, 'Order base need'), 232.82376264, 1e-4);
  approx(metric(knit, 'Allowed with buffer'), 244.464950772, 1e-4);
  // Independent recomputation of the blueprint and cascade.
  const blueprint = ((70 + 2 + 1.5) * (50 + 5 + 1.5) * 2 * 12 * 180) / 10_000_000;
  approx(
    metric(knit, 'Unit consumption'),
    blueprint * 1.03 * 1.02 * (100 / 85) * 1.05,
    1e-9
  );

  const marker = run('marker-fabric-consumption');
  approx(metric(marker, 'Net consumption'), 1.5);
  approx(metric(marker, 'With shrinkage'), 1.5 / 0.97, 1e-9);
  approx(metric(marker, 'Total consumption'), (1.5 / 0.97) * 1.03, 1e-9);
  approx(metric(marker, 'Consumption per dozen'), ((1.5 / 0.97) * 1.03) * 12, 1e-9);
  const markerNoShrink = run('marker-fabric-consumption', { shrinkagePct: 0 });
  approx(metric(markerNoShrink, 'Total consumption'), 1.545, 1e-9);

  const gsm = run('fabric-gsm');
  approx(metric(gsm, 'GSM'), 182, 1e-9);
  approx(metric(gsm, 'Fabric weight'), 182 / 33.906, 1e-6);
  approx(metric(gsm, 'Grams per linear metre'), 182 * 58 * 0.0254, 1e-6);

  const kgMeter = run('fabric-kg-meter');
  approx(metric(kgMeter, 'Length', 'm'), (25 * 1000) / (180 * 72 * 0.0254), 1e-9);
  approx(metric(kgMeter, 'Length', 'yd'), (25 * 1000) / (180 * 72 * 0.0254) / 0.9144, 1e-9);
  approx(metric(kgMeter, 'Metres per kg'), (25 * 1000) / (180 * 72 * 0.0254) / 25, 1e-9);
  const tubular = run('fabric-kg-meter', { widthMode: 'tubular' });
  approx(metric(tubular, 'Length', 'm'), (25 * 1000) / (180 * 72 * 2 * 0.0254), 1e-9);

  const fabricCost = run('fabric-cost-kg-to-metre');
  approx(metric(fabricCost, 'GLM'), 180 * 58 * 0.0254, 1e-9);
  approx(metric(fabricCost, 'Cost per kg'), 440 * 1.05 * 1.03, 1e-9);
  approx(metric(fabricCost, 'Cost per metre'), (440 * 1.05 * 1.03 * 180 * 58 * 0.0254) / 1000, 1e-9);
  approx(metric(fabricCost, 'Cost per yard'), ((440 * 1.05 * 1.03 * 180 * 58 * 0.0254) / 1000) * 0.9144, 1e-9);

  const booking = run('fabric-booking');
  approx(metric(booking, 'Garments to cut'), 10200);
  approx(metric(booking, 'Net fabric'), 15300);
  approx(metric(booking, 'Fabric to book', 'm'), 15300 * 1.05 * 1.03, 1e-6);
  approx(metric(booking, 'Fabric to book', 'yd'), (15300 * 1.05 * 1.03) / 0.9144, 1e-6);
  approx(metric(booking, 'Estimated weight'), (15300 * 1.05 * 1.03 * 58 * 0.0254 * 180) / 1000, 1e-4);

  const shrink = run('fabric-shrinkage');
  approx(metric(shrink, 'Length shrinkage'), 5, 1e-9);
  approx(metric(shrink, 'Width shrinkage'), (150 - 145) / 150 * 100, 1e-9);
  approx(metric(shrink, 'Area shrinkage'), 100 * (1 - 0.95 * (1 - 5 / 150)), 1e-9);
  approx(metric(shrink, 'Cut length for target'), 100 / 0.95, 1e-9);
  const growth = run('fabric-shrinkage', { afterLengthCm: 102 });
  approx(metric(growth, 'Length shrinkage'), -2, 1e-9);
  approx(metric(growth, 'Cut length for target'), 100 / 1.02, 1e-9);

  const yarn = run('yarn-count');
  approx(metric(yarn, 'Tex'), 590.5 / 30, 1e-9);
  approx(metric(yarn, 'Metric count'), 1000 / (590.5 / 30), 1e-6);
  approx(metric(yarn, 'Denier'), 9 * (590.5 / 30), 1e-9);
  approx(metric(yarn, 'dtex'), 10 * (590.5 / 30), 1e-9);
  const yarnTex = run('yarn-count', { knownSystem: 'Tex', knownValue: 20 });
  approx(metric(yarnTex, 'English cotton count'), 590.5 / 20, 1e-9);
  approx(metric(yarnTex, 'Denier'), 180, 1e-9);
  const yarnDenier = run('yarn-count', { knownSystem: 'Denier', knownValue: 150 });
  approx(metric(yarnDenier, 'Tex'), 150 / 9, 1e-9);

  const thread = run('thread-consumption');
  approx(metric(thread, 'Net thread per garment'), 2.5, 1e-9);
  approx(metric(thread, 'Gross thread per garment'), 2.75, 1e-9);
  approx(metric(thread, 'Thread for order'), 13750, 1e-9);
  approx(metric(thread, 'Cones required'), 3);
  const thread2 = run('thread-consumption', { seamLengthCm: 100, factor: 14, wastagePct: 0, orderQty: 1000, coneLengthM: 5000 });
  approx(metric(thread2, 'Net thread per garment'), 14, 1e-9);
  approx(metric(thread2, 'Thread for order'), 14000, 1e-9);
  approx(metric(thread2, 'Cones required'), 3);
});

test('costing formulas match worked examples', () => {
  const fob = run('fob-costing');
  approx(metric(fob, 'Direct cost'), 7, 1e-9);
  approx(metric(fob, 'Overhead'), 0.56, 1e-9);
  approx(metric(fob, 'Total cost'), 7.56, 1e-9);
  approx(metric(fob, 'Profit'), 0.9072, 1e-9);
  approx(metric(fob, 'FOB price'), (7.56 * 1.12) / 0.95, 1e-9);
  approx(metric(fob, 'Commission'), ((7.56 * 1.12) / 0.95) * 0.05, 1e-9);
  const fob100 = run('fob-costing', {
    fabricCost: 100,
    trimsCost: 0,
    processingCost: 0,
    manufacturingCost: 0,
    packagingCost: 0,
    testingCost: 0,
    transportCost: 0,
    overheadPct: 8,
    profitPct: 12,
    commissionPct: 5,
    orderQty: 1000
  });
  approx(metric(fob100, 'Direct cost'), 100, 1e-9);
  approx(metric(fob100, 'Total cost'), 108, 1e-9);
  approx(metric(fob100, 'Profit'), 12.96, 1e-9);
  approx(metric(fob100, 'FOB price'), 127.326315789, 1e-6);
  approx(metric(fob100, 'Order FOB value'), 127326.315789, 1e-3);

  const cm = run('cm-from-monthly');
  approx(metric(cm, 'Machine-hour cost'), 144.230769231, 1e-6);
  approx(metric(cm, 'CM per piece'), 20.032051282, 1e-6);
  approx(metric(cm, 'CM per dozen'), 240.384615385, 1e-6);
  approx(metric(cm, 'CM per dozen (USD)'), 240.384615385 / 78, 1e-6);

  const cpm = run('cpm-cm');
  approx(metric(cpm, 'Available minutes'), 6_240_000, 1e-6);
  approx(metric(cpm, 'Earned minutes'), 4_992_000, 1e-6);
  approx(metric(cpm, 'CPM at 100%'), 2, 1e-9);
  approx(metric(cpm, 'CPM at target efficiency'), 2.5, 1e-9);
  approx(metric(cpm, 'CM per piece'), 30, 1e-9);
  approx(metric(cpm, 'CM per dozen'), 360, 1e-9);
  const cpm100 = run('cpm-cm', { efficiencyPct: 100 });
  approx(metric(cpm100, 'CPM at target efficiency'), 2, 1e-9);
  approx(metric(cpm100, 'CM per piece'), 24, 1e-9);

  const margin = run('profit-margin-markup');
  approx(metric(margin, 'Profit per piece'), 4, 1e-9);
  approx(metric(margin, 'Profit margin'), 40, 1e-9);
  approx(metric(margin, 'Cost markup'), (4 / 6) * 100, 1e-9);
  approx(metric(margin, 'Price for target margin'), 10, 1e-9);
  const margin50 = run('profit-margin-markup', { targetMarginPct: 50 });
  approx(metric(margin50, 'Price for target margin'), 12, 1e-9);

  const packaging = run('packaging-cost');
  approx(metric(packaging, 'Carton share per piece'), 0.018, 1e-9);
  approx(metric(packaging, 'Packaging per piece'), 0.128, 1e-9);
  approx(metric(packaging, 'Cartons required'), 200);
  approx(metric(packaging, 'Total packaging cost'), 1280, 1e-9);

  const print = run('print-cost');
  approx(metric(print, 'Printing per piece'), 0.1, 1e-9);
  approx(metric(print, 'Screens per piece'), 0.006, 1e-9);
  approx(metric(print, 'Print cost per piece'), 0.106 * 1.03, 1e-9);
  approx(metric(print, 'Total order print cost'), 0.106 * 1.03 * 5000, 1e-6);

  const embroidery = run('embroidery-cost');
  approx(metric(embroidery, 'Stitching per piece'), 2.4, 1e-9);
  approx(metric(embroidery, 'Setup share per piece'), 0.01, 1e-9);
  approx(metric(embroidery, 'Embroidery cost per piece'), 2.51 * 1.03, 1e-9);
  approx(metric(embroidery, 'Total order cost'), 2.51 * 1.03 * 5000, 1e-6);
});

test('IE & production formulas match worked examples', () => {
  const smv = run('smv');
  approx(metric(smv, 'Basic time'), 0.75, 1e-9);
  approx(metric(smv, 'SMV / SAM'), 0.75 * 1.15, 1e-9);
  approx(metric(smv, 'Output per hour'), (60 / (0.75 * 1.15)) * 0.8, 1e-9);
  const smv100 = run('smv', { efficiencyPct: 100 });
  approx(metric(smv100, 'Output per hour'), 60 / (0.75 * 1.15), 1e-9);

  const eff = run('line-efficiency');
  approx(metric(eff, 'Earned minutes'), 8000, 1e-9);
  approx(metric(eff, 'Available minutes'), 9600, 1e-9);
  approx(metric(eff, 'Line efficiency'), (8000 / 9600) * 100, 1e-9);

  const capacity = run('production-capacity');
  approx(metric(capacity, 'Hourly per line'), 70, 1e-9);
  approx(metric(capacity, 'Daily per line'), 560, 1e-9);
  approx(metric(capacity, 'Factory daily output'), 560, 1e-9);
  approx(metric(capacity, 'Days to complete'), 10);
  const capacity11 = run('production-capacity', { orderQty: 6000 });
  approx(metric(capacity11, 'Days to complete'), 11);
  const capacity2 = run('production-capacity', { lines: 2 });
  approx(metric(capacity2, 'Factory daily output'), 1120, 1e-9);
  approx(metric(capacity2, 'Days to complete'), 5);

  const manpower = run('manpower-required');
  approx(metric(manpower, 'Operators required'), 20, 1e-9);
  approx(metric(manpower, 'Operators to deploy'), 20);
  const manpower21 = run('manpower-required', { targetOutput: 600 });
  approx(metric(manpower21, 'Operators required'), 600 * 12 / (480 * 0.7), 1e-9);
  approx(metric(manpower21, 'Operators to deploy'), Math.ceil(600 * 12 / (480 * 0.7)));

  const balance = run('line-balance-takt');
  approx(metric(balance, 'Pitch time', 'min'), 12 / 10, 1e-9);
  approx(metric(balance, 'Pitch time', 'sec'), 72, 1e-9);
  approx(metric(balance, 'Line balance efficiency'), (12 / (10 * 1.5)) * 100, 1e-9);
  approx(metric(balance, 'Takt time', 'min'), 480 / 600, 1e-9);
  approx(metric(balance, 'Takt time', 'sec'), 48, 1e-9);

  const loss = run('efficiency-loss');
  approx(metric(loss, 'Efficiency loss'), 15, 1e-9);
  approx(metric(loss, 'Available minutes'), 9600, 1e-9);
  approx(metric(loss, 'Lost standard minutes'), 1440, 1e-9);
  approx(metric(loss, 'Lost cost'), 3600, 1e-9);
  const gain = run('efficiency-loss', { actualEfficiencyPct: 85 });
  approx(metric(gain, 'Efficiency loss'), 0, 1e-9);
  approx(metric(gain, 'Lost standard minutes'), 0, 1e-9);
});

test('AQL sampling follows ISO 2859-1 / ANSI Z1.4 tables and arrow rules', () => {
  assert.deepEqual(resolveAqlPlan('J', '2.5'), { sampleSize: 80, ac: 5, re: 6, letter: 'J' });
  assert.deepEqual(resolveAqlPlan('J', '4.0'), { sampleSize: 80, ac: 7, re: 8, letter: 'J' });
  assert.deepEqual(resolveAqlPlan('J', '0'), { sampleSize: 80, ac: 0, re: 1, letter: 'J' });
  // E at AQL 2.5 is ↓ → F (20, 1/2); D at AQL 2.5 is ↑ → C (5, 0/1).
  assert.deepEqual(resolveAqlPlan('E', '2.5'), { sampleSize: 20, ac: 1, re: 2, letter: 'F' });
  assert.deepEqual(resolveAqlPlan('D', '2.5'), { sampleSize: 5, ac: 0, re: 1, letter: 'C' });
  // M at AQL 6.5 is ↑ → L (200, 21/22).
  assert.deepEqual(resolveAqlPlan('M', '6.5'), { sampleSize: 200, ac: 21, re: 22, letter: 'L' });

  const plan = run('aql-sampling');
  assert.equal(metric(plan, 'Code letter'), 'J');
  approx(metric(plan, 'Base sample size'), 80);
  approx(metric(plan, 'Sample to inspect'), 80);
  assert.equal(metric(plan, 'Critical plan'), 'Ac 0 / Re 1 @ 80');
  assert.equal(metric(plan, 'Major plan'), 'Ac 5 / Re 6 @ 80');
  assert.equal(metric(plan, 'Minor plan'), 'Ac 7 / Re 8 @ 80');
  assert.equal(plan.verdict?.label, 'PASS');

  const failMajor = run('aql-sampling', { majorObserved: 6 });
  assert.equal(failMajor.verdict?.label, 'FAIL');
  const failCritical = run('aql-sampling', { criticalObserved: 1, majorObserved: 0, minorObserved: 0 });
  assert.equal(failCritical.verdict?.label, 'FAIL');

  const lot60 = run('aql-sampling', { lotQty: 60, majorObserved: 1, minorObserved: 0 });
  assert.equal(metric(lot60, 'Code letter'), 'E');
  approx(metric(lot60, 'Base sample size'), 13);
  assert.equal(metric(lot60, 'Major plan'), 'Ac 1 / Re 2 @ 20');
  approx(metric(lot60, 'Sample to inspect'), 20);
  assert.equal(lot60.verdict?.label, 'PASS');

  const lot30 = run('aql-sampling', { lotQty: 30, majorAql: '2.5', minorAql: '2.5', majorObserved: 0, minorObserved: 0 });
  assert.equal(metric(lot30, 'Code letter'), 'D');
  assert.equal(metric(lot30, 'Critical plan'), 'Ac 0 / Re 1 @ 8');
  assert.equal(metric(lot30, 'Major plan'), 'Ac 0 / Re 1 @ 5');
  // Critical AQL 0 uses the code-letter sample (D = 8), so the larger sample is pulled.
  approx(metric(lot30, 'Sample to inspect'), 8);

  const lot20000 = run('aql-sampling', {
    lotQty: 20000,
    majorAql: '2.5',
    minorAql: '6.5',
    majorObserved: 0,
    minorObserved: 0
  });
  assert.equal(metric(lot20000, 'Code letter'), 'M');
  assert.equal(metric(lot20000, 'Major plan'), 'Ac 14 / Re 15 @ 315');
  assert.equal(metric(lot20000, 'Minor plan'), 'Ac 21 / Re 22 @ 200');
  approx(metric(lot20000, 'Sample to inspect'), 315);

  const tinyLot = run('aql-sampling', { lotQty: 4, level: 'II', criticalAql: '0', majorAql: '2.5', minorAql: '4.0', criticalObserved: 0, majorObserved: 0, minorObserved: 0 });
  assert.equal(metric(tinyLot, 'Code letter'), 'A');
  approx(metric(tinyLot, 'Base sample size'), 2);
  // AQL 2.5 at A follows ↓ ↓ to C (sample 5) > lot 4 → inspect all 4 pieces.
  assert.equal(metric(tinyLot, 'Major plan'), 'Ac 0 / Re 1 @ 5');
  approx(metric(tinyLot, 'Sample to inspect'), 4);
});

test('quality formulas match worked examples', () => {
  const dhu = run('dhu-quality');
  approx(metric(dhu, 'DHU'), 14, 1e-9);
  approx(metric(dhu, 'Defective %'), 11.2, 1e-9);
  approx(metric(dhu, 'First pass yield'), 88.8, 1e-9);
  approx(metric(dhu, 'Defects per defective piece'), 35 / 28, 1e-9);

  const reject = run('reject-cost');
  approx(metric(reject, 'Rejection (scrap)'), 5, 1e-9);
  approx(metric(reject, 'Rework'), 10, 1e-9);
  approx(metric(reject, 'Total defect'), 15, 1e-9);
  approx(metric(reject, 'First pass yield'), 85, 1e-9);
  approx(metric(reject, 'Final yield'), 95, 1e-9);
  approx(metric(reject, 'DHU'), 22, 1e-9);
  approx(metric(reject, 'Cost per good piece'), 20 / 0.95, 1e-9);

  const four = run('fabric-inspection-score');
  approx(metric(four, 'Points per 100 sq yd'), (21 * 3600) / (100 * 58), 1e-9);
  approx(metric(four, 'Points per linear yd'), 0.21, 1e-9);
  assert.equal(four.verdict?.label, 'PASS');
  const fourFail = run('fabric-inspection-score', { totalPoints: 100, buyerLimit: 40 });
  approx(metric(fourFail, 'Points per 100 sq yd'), (100 * 3600) / (100 * 58), 1e-9);
  assert.equal(fourFail.verdict?.label, 'FAIL');

  const ten = run('fabric-inspection-score', { system: 'ten', totalPoints: 36, buyerLimit: 1 });
  approx(metric(ten, 'Points per linear yd'), 0.36, 1e-9);
  assert.equal(ten.verdict?.label, 'PASS');
  const tenFail = run('fabric-inspection-score', { system: 'ten', totalPoints: 120, buyerLimit: 1 });
  approx(metric(tenFail, 'Points per linear yd'), 1.2, 1e-9);
  assert.equal(tenFail.verdict?.label, 'FAIL');

  const granite = run('fabric-inspection-score', { system: 'graniteville', totalPoints: 12, buyerLimit: 40 });
  approx(metric(granite, 'Points per 100 sq yd'), (12 * 3600) / (100 * 58), 1e-9);
  assert.equal(granite.verdict?.label, 'PASS');
});

test('shipping, planning and ratio formulas match worked examples', () => {
  const carton = run('carton-shipping');
  approx(metric(carton, 'Carton volume', 'CBM'), 0.072, 1e-9);
  approx(metric(carton, 'Carton volume', 'CFT'), 0.072 * 35.3147, 1e-9);
  approx(metric(carton, 'Cartons required'), 200);
  approx(metric(carton, 'Total shipment volume'), 14.4, 1e-9);
  approx(metric(carton, 'Air volumetric weight'), 12, 1e-9);
  approx(metric(carton, 'Chargeable air weight'), 12, 1e-9);
  approx(metric(carton, 'Container cartons (volume)'), 930);
  approx(metric(carton, 'Container cartons (weight)'), 2208);
  approx(metric(carton, 'Container cartons usable'), 930);
  const heavy = run('carton-shipping', { cartonGrossWeightKg: 30 });
  approx(metric(heavy, 'Chargeable air weight'), 30, 1e-9);
  approx(metric(heavy, 'Container cartons (weight)'), Math.floor(26500 / 30));
  approx(metric(heavy, 'Container cartons usable'), Math.min(930, Math.floor(26500 / 30)));

  const ratio = run('size-ratio');
  approx(metric(ratio, 'Size S'), 1000);
  approx(metric(ratio, 'Size M'), 2000);
  approx(metric(ratio, 'Size L'), 2000);
  approx(metric(ratio, 'Size XL'), 1000);
  const ratioEqual = run('size-ratio', { orderQty: 6000, ratioS: 1, ratioM: 1, ratioL: 1, ratioXL: 1 });
  approx(metric(ratioEqual, 'Size S'), 1500);
  approx(metric(ratioEqual, 'Size XL'), 1500);

  const cutting = run('order-quantity');
  approx(metric(cutting, 'Cutting quantity'), 10300);
  approx(metric(cutting, 'Extra pieces'), 300);
});

test('second-batch merchandising calculators match worked examples', () => {
  const measure = run('measurement-tolerance');
  approx(metric(measure, 'Deviation'), 0.3, 1e-9);
  approx(metric(measure, 'Allowed minimum'), 69.5, 1e-9);
  approx(metric(measure, 'Allowed maximum'), 70.5, 1e-9);
  assert.equal(measure.verdict?.label, 'PASS');
  const measureFail = run('measurement-tolerance', { measuredValue: 71.2 });
  approx(metric(measureFail, 'Deviation'), 1.2, 1e-9);
  assert.equal(measureFail.verdict?.label, 'FAIL');

  const trim = run('trim-cost');
  approx(metric(trim, 'Base quantity'), 60000);
  approx(metric(trim, 'Quantity with wastage'), 63000, 1e-9);
  approx(metric(trim, 'Total trim cost'), 1260, 1e-9);
  approx(metric(trim, 'Cost per garment'), 0.126, 1e-9);

  const variance = run('order-variance');
  approx(metric(variance, 'Variance', 'pcs'), -150, 1e-9);
  approx(metric(variance, 'Variance', '%'), -1.5, 1e-9);
  assert.equal(variance.verdict?.label, 'Within tolerance');
  const short = run('order-variance', { shippedQty: 9700 });
  approx(metric(short, 'Variance', '%'), -3, 1e-9);
  assert.equal(short.verdict?.label, 'Short shipment');
  const excess = run('order-variance', { shippedQty: 10300 });
  approx(metric(excess, 'Variance', '%'), 3, 1e-9);
  assert.equal(excess.verdict?.label, 'Excess shipment');

  const distortion = run('fabric-distortion');
  approx(metric(distortion, 'Bow'), (0.8 / 58) * 100, 1e-9);
  approx(metric(distortion, 'Skew'), (1.5 / 58) * 100, 1e-9);
  approx(metric(distortion, 'Skew angle'), (Math.atan(1.5 / 58) * 180) / Math.PI, 1e-9);
  approx(metric(distortion, 'Width deviation'), 0, 1e-9);
  approx(metric(distortion, 'Length variance (short +)'), (0.5 / 120) * 100, 1e-9);
  assert.equal(distortion.verdict?.label, 'PASS');
  const badBow = run('fabric-distortion', { bowDepthIn: 1.5 });
  assert.equal(badBow.verdict?.label, 'FAIL');
  const shortLength = run('fabric-distortion', { actualLengthYd: 117 });
  assert.equal(shortLength.verdict?.label, 'FAIL');

  const loss = run('cutting-loss');
  approx(metric(loss, 'Fabric used'), 1050, 1e-9);
  approx(metric(loss, 'Wastage', 'm'), 70, 1e-9);
  approx(metric(loss, 'Wastage', '%'), 6.25, 1e-9);
  approx(metric(loss, 'Actual consumption'), 1.12, 1e-9);
  assert.equal(loss.verdict?.label, 'Above allowance');
  const lossOk = run('cutting-loss', { fabricIssuedM: 1100 });
  approx(metric(lossOk, 'Wastage', 'm'), 50, 1e-9);
  approx(metric(lossOk, 'Wastage', '%'), (50 / 1100) * 100, 1e-9);
  assert.equal(lossOk.verdict?.label, 'Within allowance');

  const wash = run('wash-cost');
  approx(metric(wash, 'Bath volume'), 240, 1e-9);
  approx(metric(wash, 'Chemical charge'), 0.48, 1e-9);
  approx(metric(wash, 'Chemical cost per garment'), 0.64, 1e-9);
  approx(metric(wash, 'Process cost per garment'), 10, 1e-9);
  approx(metric(wash, 'Total wash cost per garment'), 10.64 * 1.03, 1e-9);

  const tna = run('tna-lead-time');
  approx(metric(tna, 'Total lead time'), 105, 1e-9);
  assert.equal(metric(tna, 'Latest order start date'), '2026-11-07');
  assert.equal(metric(tna, 'Ex-factory date'), '2027-02-20');
  const sunday = run('tna-lead-time', {
    exFactoryDate: '2026-12-07',
    labDipDays: 0,
    fabricSourceDays: 0,
    trimSourceDays: 0,
    sewingDays: 0,
    finishingDays: 0,
    bufferDays: 1
  });
  // 7 Dec 2026 − 1 day = Sunday 6 Dec → previous working day Saturday 5 Dec.
  assert.equal(metric(sunday, 'Latest order start date'), '2026-12-05');

  const working = run('working-days');
  approx(metric(working, 'Calendar days'), 28);
  approx(metric(working, 'Working days'), 24);
  approx(metric(working, 'Non-working days'), 4);
  const working5 = run('working-days', { workweek: '5' });
  approx(metric(working5, 'Working days'), 20);
  approx(metric(working5, 'Non-working days'), 8);

  const landed = run('cif-landed-cost');
  approx(metric(landed, 'CFR'), 5.5, 1e-9);
  approx(metric(landed, 'Insurance'), 5.5 * 1.1 * 0.002, 1e-9);
  approx(metric(landed, 'CIF'), 5.5 + 5.5 * 1.1 * 0.002, 1e-9);
  approx(metric(landed, 'Duty'), (5.5 + 5.5 * 1.1 * 0.002) * 0.12, 1e-9);
  const cif = 5.5 + 5.5 * 1.1 * 0.002;
  const duty = cif * 0.12;
  const tax = (cif + duty) * 0.05;
  approx(metric(landed, 'Import tax'), tax, 1e-9);
  approx(metric(landed, 'Landed cost per piece'), cif + duty + tax + 0.1, 1e-9);

  const points = run('fabric-defect-points');
  approx(metric(points, 'Defect points'), 2, 1e-9);
  approx(metric(points, 'Max points per linear yard'), 4, 1e-9);
  const tenWarp = run('fabric-defect-points', { system: 'ten', defectLengthIn: 4 });
  approx(metric(tenWarp, 'Defect points'), 3, 1e-9);
  approx(metric(tenWarp, 'Max points per linear yard'), 10, 1e-9);
  const tenWeft = run('fabric-defect-points', { system: 'ten', defectLengthIn: 20, direction: 'weft', widthIn: 58 });
  approx(metric(tenWeft, 'Defect points'), 5, 1e-9);
  const tenWeftWide = run('fabric-defect-points', { system: 'ten', defectLengthIn: 40, direction: 'weft', widthIn: 58 });
  approx(metric(tenWeftWide, 'Defect points'), 10, 1e-9);
  const granite = run('fabric-defect-points', { system: 'graniteville', defectLengthIn: 12, widthIn: 58 });
  approx(metric(granite, 'Defect points'), 2, 1e-9);
  approx(metric(granite, 'Max points per linear yard'), 7, 1e-9);
  const fourLong = run('fabric-defect-points', { defectLengthIn: 12 });
  approx(metric(fourLong, 'Defect points'), 4, 1e-9);
});

test('FOB costing sheet template catalogue covers knit, woven, bags and blank sheets', () => {
  assert.ok(COSTING_TEMPLATES.length >= 15, 'Expected a broad category template catalogue');
  const ids = new Set<string>();
  for (const template of COSTING_TEMPLATES) {
    assert.ok(!ids.has(template.id), 'Duplicate costing template id ' + template.id);
    ids.add(template.id);
    assert.ok((COSTING_TEMPLATE_GROUPS as string[]).includes(template.group), template.id + ' has unknown group');
    assert.ok(template.name.length > 2, template.id + ' needs a name');
    assert.ok(template.description.length > 15, template.id + ' needs a description');
    assert.deepEqual(
      template.sections.map((section) => section.key),
      [...COSTING_SECTION_KEYS],
      template.id + ' must contain the five standard sections in order'
    );
    const allLines = template.sections.flatMap((section) => section.lines);
    const threadLines = allLines.filter((item) => item.name === 'Sewing thread');
    for (const threadLine of threadLines) {
      assert.equal(threadLine.unitLabel, 'm', template.id + ' sewing thread must be measured in meters');
      assert.equal(threadLine.basis, 'piece', template.id + ' sewing thread must use a per-piece meter rate');
      assert.equal(threadLine.perPieces, 1, template.id + ' sewing thread must not use a cone pack');
      assert.ok(
        threadLine.unitPrice > 0 && threadLine.unitPrice < 0.01,
        template.id + ' sewing thread unit price should be a rate per meter'
      );
    }
    assert.equal(
      allLines.some((item) => item.unitLabel.toLowerCase() === 'cone' || /cone/i.test(item.name)),
      false,
      template.id + ' must not contain cone-based thread lines'
    );
    assert.equal(
      allLines.some((item) => /Labels\s*\(|Neck label|Woven label|^Label$/i.test(item.name)),
      false,
      template.id + ' must list main, care and size labels separately'
    );
    if (template.id !== 'other-blank') {
      assert.ok(allLines.some((item) => item.name === 'Main label'), template.id + ' needs a main label line');
      assert.ok(allLines.some((item) => item.name === 'Care label'), template.id + ' needs a care label line');
      assert.ok(allLines.some((item) => item.name === 'Size label'), template.id + ' needs a size label line');
      assert.ok(threadLines.length > 0, template.id + ' should include a meter-based sewing thread line');
    }
    const sheet = createCostingSheet(template.id);
    const computed = computeCostingSheet(sheet);
    for (const section of computed.sections) {
      assert.ok(Number.isFinite(section.subtotalDozen), template.id + ' / ' + section.key + ' subtotal is not finite');
    }
    assert.ok(Number.isFinite(computed.totalFobDozen), template.id + ' total is not finite');
    if (template.id === 'other-blank') {
      assert.equal(computed.materialCmDozen, 0);
      assert.equal(computed.totalFobDozen, 0);
    } else {
      assert.ok(computed.totalFobDozen > 0, template.id + ' should produce a positive FOB');
      assert.ok(computed.totalFobPc > 0, template.id + ' should produce a positive per-piece FOB');
    }
  }
});

test('woven long-sleeve shirt template reproduces the reference $80.11/dzn sample sheet', () => {
  const sheet = createCostingSheet('woven-shirt');
  const computed = computeCostingSheet(sheet);

  const fabric = computed.sections.find((section) => section.key === 'fabric');
  assert.ok(fabric);
  const shell = fabric.lines[0];
  assert.equal(shell.name, 'Shell / Main fabric');
  // 18.00 yd/dzn + 5% wastage at $2.20/yd = $41.58/dzn.
  approx(shell.costDozen, 41.58, 1e-9);
  approx(shell.effectiveConsumption, 18.9, 1e-9);
  approx(fabric.subtotalDozen, 44.2395, 1e-9);

  const trims = computed.sections.find((section) => section.key === 'trims');
  assert.ok(trims);
  const thread = trims.lines.find((line) => line.name === 'Sewing thread');
  assert.ok(thread, 'Missing sewing thread line');
  assert.equal(thread.unitLabel, 'm');
  assert.equal(thread.basis, 'piece');
  assert.equal(thread.consumption, 250);
  assert.equal(thread.unitPrice, 0.0004);
  assert.equal(thread.consumptionText, '250.00 m/gmt');
  assert.equal(thread.unitPriceText, '$0.0004 / m');
  approx(thread.costDozen, 1.2, 1e-9);
  assert.deepEqual(
    trims.lines.filter((line) => /label/i.test(line.name)).map((line) => line.name),
    ['Main label', 'Care label', 'Size label']
  );

  approx(computed.totalsBySection.trims.dozen, 5.1444, 1e-9);
  approx(computed.totalsBySection.process.dozen, 7.2, 1e-9);
  approx(computed.totalsBySection.cm.dozen, 13.2, 1e-9);
  approx(computed.materialCmDozen, 69.7839, 1e-9);
  approx(computed.commercialDozen, 10.32507015, 1e-8);
  approx(computed.totalFobDozen, 80.10897015, 1e-8);
  assert.equal(computed.totalFobDozen.toFixed(2), '80.11');
  approx(computed.totalFobPc, 80.10897015 / 12, 1e-8);
  approx(computed.totalOrderValue, (80.10897015 / 12) * 1200, 1e-6);
  assert.equal(computed.orderQty, 1200);
});

test('costing sheet line bases compute quantity, percentage and commission lines correctly', () => {
  const sheet = createCostingSheet('other-blank');
  const fabric = sheet.sections.find((section) => section.key === 'fabric')!;
  const trims = sheet.sections.find((section) => section.key === 'trims')!;
  const commercial = sheet.sections.find((section) => section.key === 'commercial')!;
  fabric.lines.push(
    {
      id: 'f-dozen',
      name: 'Dozen line',
      basis: 'dozen',
      consumption: 1,
      perPieces: 1,
      wastagePct: 10,
      unitPrice: 100,
      unitLabel: 'yd'
    },
    {
      id: 'f-piece',
      name: 'Piece line',
      basis: 'piece',
      consumption: 1.5,
      perPieces: 1,
      wastagePct: 5,
      unitPrice: 2.2,
      unitLabel: 'yd'
    }
  );
  trims.lines.push({
    id: 't-pcs',
    name: 'Thread cone',
    basis: 'pcs',
    consumption: 1,
    perPieces: 24,
    wastagePct: 0,
    unitPrice: 2.4,
    unitLabel: 'cone'
  });
  commercial.lines.push(
    {
      id: 'c-lab',
      name: 'Testing',
      basis: 'dozen',
      consumption: 1,
      perPieces: 1,
      wastagePct: 0,
      unitPrice: 1,
      unitLabel: 'lot'
    },
    {
      id: 'c-profit',
      name: 'Profit',
      basis: 'percent_cost_so_far',
      consumption: 10,
      perPieces: 1,
      wastagePct: 0,
      unitPrice: 0,
      unitLabel: '%'
    },
    {
      id: 'c-commission',
      name: 'Commission',
      basis: 'fob_percent',
      consumption: 5,
      perPieces: 1,
      wastagePct: 0,
      unitPrice: 0,
      unitLabel: '%'
    }
  );

  const computed = computeCostingSheet(sheet);
  // Dozen line: 1 × 1.10 × 100 = 110/dzn. Piece line: 1.5 × 1.05 × 2.2 = 3.465/pc = 41.58/dzn.
  approx(computed.totalsBySection.fabric.dozen, 151.58, 1e-9);
  approx(computed.sections.find((section) => section.key === 'fabric')!.lines[1].costPc, 3.465, 1e-9);
  approx(computed.totalsBySection.trims.dozen, 1.2, 1e-9);
  const materialCm = 110 + 41.58 + 1.2;
  approx(computed.materialCmDozen, materialCm, 1e-9);
  // Testing 1/dzn, then profit 10% of (material + CM + testing), then commission
  // grossed up so 5% of the final FOB is recovered.
  const beforeCommission = materialCm + 1 + (materialCm + 1) * 0.1;
  const finalFob = beforeCommission / 0.95;
  approx(computed.commercialDozen, finalFob - materialCm, 1e-9);
  approx(computed.totalFobDozen, finalFob, 1e-9);
  approx(computed.totalFobPc, finalFob / 12, 1e-9);
  assert.equal(computed.totalFobDozen > computed.materialCmDozen, true);
});

test('FOB costing sheet exports produce valid styled Excel and PDF layouts', () => {
  const sheet: CostingSheetState = createCostingSheet('woven-shirt');
  sheet.meta.styleNo = 'GMMS-2601';
  sheet.meta.buyerName = 'Reference Buyer';
  const computed = computeCostingSheet(sheet);

  const xlsxOptions = buildCostingXlsxOptions(sheet, computed);
  assert.equal(xlsxOptions.sheetName, 'FOB Costing');
  assert.equal(xlsxOptions.columnWidths.length, 6);
  assert.ok(xlsxOptions.merges && xlsxOptions.merges.length > 5);
  const headerRow = xlsxOptions.rows.find((row) => row.cells[0]?.value === 'Cost Component');
  assert.ok(headerRow, 'Missing header row');
  assert.equal(headerRow.cells.length, 6);
  assert.ok(
    xlsxOptions.rows.some((row) => row.cells[0]?.value === 'TOTAL FOB PRICE' && row.cells[4]?.style === 'totalMoney'),
    'Missing styled total row'
  );
  assert.ok(
    xlsxOptions.rows.some((row) => typeof row.cells[0]?.value === 'string' && row.cells[0].value.startsWith('Order value: USD 8,010.90')),
    'Missing order value footer row'
  );
  const threadRow = xlsxOptions.rows.find((row) => row.cells[0]?.value === 'Sewing thread');
  assert.ok(threadRow, 'Missing sewing thread row');
  assert.equal(threadRow.cells[1]?.value, '250.00 m/gmt');
  assert.equal(threadRow.cells[3]?.value, '$0.0004 / m');
  assert.equal(xlsxOptions.rows.some((row) => row.cells[0]?.value === 'Labels (main, care, size)'), false);
  for (const merge of xlsxOptions.merges ?? []) {
    assert.match(merge, /^A\d+:[DF]\d+$/, 'Unexpected merge range ' + merge);
  }

  const xlsxBytes = buildStyledXlsx(xlsxOptions);
  assert.ok(xlsxBytes.length > 1000);
  assert.equal(xlsxBytes[0], 0x50);
  assert.equal(xlsxBytes[1], 0x4b);

  const pdfOptions = buildCostingPdfOptions(sheet, computed);
  assert.equal(pdfOptions.columns.length, 6);
  assert.equal(pdfOptions.orientation, 'landscape');
  assert.ok(pdfOptions.rows.some((row) => row[0] === 'TOTAL FOB PRICE'));
  assert.ok((pdfOptions.footer ?? []).some((line) => line.includes('80.11')));
  const pdfBytes = buildTablePdf(pdfOptions);
  assert.ok(pdfBytes.length > 1000);
  assert.equal(String.fromCharCode(pdfBytes[0], pdfBytes[1], pdfBytes[2], pdfBytes[3]), '%PDF');

  assert.equal(costingExportFilename(sheet, 'xlsx'), 'gmms-fob-costing-gmms-2601-' + new Date().toISOString().slice(0, 10) + '.xlsx');
  assert.equal(costingExportFilename(sheet, 'pdf').endsWith('.pdf'), true);
});

test('AQL reference chart data mirrors Table I code letters and Table II-A Ac/Re plans', () => {
  assert.deepEqual([...AQL_REFERENCE_LEVELS], ['S-1', 'S-2', 'S-3', 'S-4', 'I', 'II', 'III']);
  assert.deepEqual([...AQL_REFERENCE_AQL_COLUMNS], ['0.65', '1.0', '1.5', '2.5', '4.0', '6.5']);
  assert.equal(AQL_REFERENCE_CODE_TABLE.length, 15);
  assert.equal(AQL_REFERENCE_PLANS.length, 16);

  const rangeFor = (lot: number) => {
    const row = AQL_REFERENCE_CODE_TABLE.find((item) => lot >= item.min && lot <= item.max);
    assert.ok(row, 'Missing AQL chart row for lot ' + lot);
    return row;
  };
  assert.equal(rangeFor(1200).rangeLabel, '501–1,200');
  assert.equal(rangeFor(1200).codes.II, 'J');
  assert.equal(rangeFor(60).codes.II, 'E');
  assert.equal(rangeFor(30).codes.II, 'D');
  assert.equal(rangeFor(500001).rangeLabel, '500,001–∞');

  const planRow = (letter: string) => {
    const row = AQL_REFERENCE_PLANS.find((item) => item.letter === letter);
    assert.ok(row, 'Missing AQL chart plan row ' + letter);
    return row;
  };
  const planCell = (letter: string, aql: string) => {
    const cell = planRow(letter).cells.find((item) => item.aql === aql);
    assert.ok(cell, 'Missing AQL chart cell ' + letter + ' / ' + aql);
    return cell;
  };

  assert.equal(planRow('J').sampleSize, 80);
  assert.deepEqual(planCell('J', '2.5'), { aql: '2.5', display: '5/6', direction: 'plan', ac: 5, re: 6 });
  assert.equal(planRow('J').sampleSize, resolveAqlPlan('J', '2.5').sampleSize);
  assert.equal(planCell('E', '2.5').direction, 'down');
  assert.equal(planCell('D', '2.5').direction, 'up');
  assert.equal(planCell('R', '0.65').display, '21/22');
});

test('calculator money units show the workspace currency code instead of a vague placeholder', () => {
  assert.deepEqual([...SUPPORTED_CURRENCIES], ['USD', 'EUR', 'BDT', 'GBP', 'JPY', 'CNY']);
  assert.equal(CURRENCY_OPTIONS.length, SUPPORTED_CURRENCIES.length);
  assert.equal(CURRENCY_OPTIONS.some((option) => option.value === 'INR'), false);
  assert.equal(isSupportedCurrency('USD'), true);
  assert.equal(isSupportedCurrency('eur'), true);
  assert.equal(isSupportedCurrency('INR'), false);

  // resolveUnit expands the token; it never converts the amount itself.
  assert.equal(resolveUnit('{ccy}', 'USD'), 'USD');
  assert.equal(resolveUnit('{ccy}/pc', 'EUR'), 'EUR/pc');
  assert.equal(resolveUnit('{ccy}/kg', 'BDT'), 'BDT/kg');
  assert.equal(resolveUnit('{ccy}/min', 'GBP'), 'GBP/min');
  assert.equal(resolveUnit('{ccy}', ''), 'USD');
  assert.equal(resolveUnit('pcs', 'EUR'), 'pcs');
  assert.equal(resolveUnit(undefined, 'EUR'), undefined);

  // Every currency-token unit resolves for each supported code, and no field
  // or default metric still shows the old literal "currency" placeholder.
  for (const definition of CALCULATORS) {
    const units = [
      ...definition.fields.map((field) => ({ label: field.label, unit: field.unit })),
      ...definition.compute(defaultValues(definition)).metrics.map((item) => ({ label: item.label, unit: item.unit }))
    ];
    for (const entry of units) {
      if (!entry.unit) continue;
      assert.equal(
        /\bcurrency\b/i.test(entry.unit),
        false,
        definition.id + ' / ' + entry.label + ' still shows the literal currency placeholder'
      );
      if (entry.unit.includes('{ccy}')) {
        const resolved = resolveUnit(entry.unit, 'BDT');
        assert.ok(resolved && resolved.includes('BDT'), definition.id + ' / ' + entry.label + ' must resolve to BDT');
        assert.equal(resolved.includes('{ccy}'), false);
      }
    }
  }
});
