#!/usr/bin/env node
// Garment CAD consumption calculator (cascade from GarmentCalc advanced workspace).
// Usage:
//   node consumption-calculator.mjs            -> T-shirt worked example
//   node consumption-calculator.mjs input.json
//
// input.json:
// {
//   "blueprint": 1.793988,       // net kg/dozen (knit) or yards/piece (woven), WA = 0
//   "type": "knit",              // "knit" (kg/dozen) | "woven" (yards/piece)
//   "orderQty": 1200,
//   "shrinkLengthPct": 3,
//   "shrinkWidthPct": 2,
//   "markerEfficiencyPct": 85,
//   "wastagePct": 5,
//   "bufferPct": 5,
//   "liningScalePct": 0,         // optional, e.g. 90 for separate lining
//   "sizeRatios": { "XS": 1, "S": 2, "M": 3, "L": 3, "XL": 2, "XXL": 1 }
// }

import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const round = (value, digits = 5) => Math.round(value * 10 ** digits) / 10 ** digits;

export function blueprintFromFormula(measurements, formula) {
  const env = { ...measurements, WA: 0 };
  const keys = Object.keys(env).sort((a, b) => b.length - a.length);
  let expression = formula;
  for (const key of keys) {
    expression = expression.replace(new RegExp(`\\b${key}\\b`, 'g'), String(env[key]));
  }
  if (!/^[0-9+\-*/().\s]+$/.test(expression)) throw new Error('Formula has unknown variables: ' + expression);
  const value = Function('"use strict"; return (' + expression + ')')();
  if (!Number.isFinite(value) || value <= 0) throw new Error('Formula did not evaluate to a positive number');
  return value;
}

export function advancedConsumption(input) {
  const type = input.type === 'woven' ? 'woven' : 'knit';
  const qty = Number(input.orderQty) || 0;
  const shrinkFactor = (1 + (Number(input.shrinkLengthPct) || 0) / 100) * (1 + (Number(input.shrinkWidthPct) || 0) / 100);
  const efficiencyFactor = 100 / (Number(input.markerEfficiencyPct) || 100);
  const wastage = Number(input.wastagePct) || 0;
  const unitConsumption = input.blueprint * shrinkFactor * efficiencyFactor * (1 + wastage / 100);
  const orderBase = type === 'knit' ? unitConsumption * (qty / 12) : unitConsumption * qty;
  const bufferPct = input.bufferPct === undefined ? 5 : Number(input.bufferPct) || 0;
  const allowed = orderBase * (1 + bufferPct / 100);
  const liningScalePct = Number(input.liningScalePct) || 0;
  let lining = null;
  if (liningScalePct > 0) {
    const liningUnit = input.blueprint * (liningScalePct / 100);
    const liningBase = type === 'knit' ? liningUnit * (qty / 12) : liningUnit * qty;
    lining = {
      unit: round(liningUnit),
      base: round(liningBase, 2),
      purchase: round(liningBase * (1 + wastage / 100), 2)
    };
  }
  const sizes = input.sizeRatios ? Object.entries(input.sizeRatios) : [];
  const totalRatio = sizes.reduce((sum, [, ratio]) => sum + Number(ratio), 0);
  const allocation = sizes.map(([size, ratio]) => {
    const pcs = totalRatio > 0 ? Math.round(qty * (Number(ratio) / totalRatio)) : 0;
    const fabric = type === 'knit' ? unitConsumption * (pcs / 12) : unitConsumption * pcs;
    return { size, ratio: Number(ratio), pcs, fabric: round(fabric, 2) };
  });
  return {
    type,
    unit: type === 'knit' ? 'kg/dozen' : 'yards/piece',
    blueprint: round(input.blueprint),
    shrinkFactor: round(shrinkFactor, 5),
    efficiencyFactor: round(efficiencyFactor, 5),
    unitConsumption: round(unitConsumption),
    orderBase: round(orderBase, 2),
    bufferPct,
    allowed: round(allowed, 2),
    lining,
    allocation
  };
}

const example = {
  blueprint: ((70 + 2 + 1.5) * (50 + 5 + 1.5) * 2 * 12 * 180) / 10000000,
  type: 'knit',
  orderQty: 1200,
  shrinkLengthPct: 3,
  shrinkWidthPct: 2,
  markerEfficiencyPct: 85,
  wastagePct: 5,
  bufferPct: 5,
  sizeRatios: { XS: 1, S: 2, M: 3, L: 3, XL: 2, XXL: 1 }
};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const input = process.argv[2] ? JSON.parse(readFileSync(process.argv[2], 'utf8')) : example;
  console.log(JSON.stringify(advancedConsumption(input), null, 2));
}
