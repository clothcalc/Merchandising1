#!/usr/bin/env node
// Fabric roll scoring helper for 4-point, 10-point and Graniteville 78 systems.
// Usage:
//   node four-point-calculator.mjs                 -> runs the worked example
//   node four-point-calculator.mjs roll.json       -> scores defects from JSON file
//
// JSON shape:
// {
//   "system": "four" | "ten" | "graniteville",
//   "lengthYd": 100,
//   "widthIn": 58,
//   "limit": 40,                 // pts/100 sq yd for four/graniteville; pts per yard for ten (default 1)
//   "defects": [
//     { "lengthIn": 2, "yard": 10, "direction": "warp", "runsYd": 1 }
//   ]
// }

import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const ceil = Math.ceil;

export function pointsForDefect(system, defect, widthIn) {
  const length = Number(defect.lengthIn);
  const direction = defect.direction === 'weft' ? 'weft' : 'warp';
  if (system === 'four') {
    if (length <= 3) return 1;
    if (length <= 6) return 2;
    if (length <= 9) return 3;
    return 4;
  }
  if (system === 'ten') {
    if (length <= 1) return 1;
    if (length <= 5) return 3;
    if (direction === 'weft') {
      if (length <= widthIn / 2) return 5;
      return 10;
    }
    if (length <= 10) return 5;
    return 10;
  }
  if (system === 'graniteville') {
    if (length <= 9) return 1;
    if (length <= 18) return 2;
    if (length <= 27) return 3;
    return 4;
  }
  throw new Error('Unknown scoring system: ' + system);
}

export function yardCap(system, widthIn) {
  if (system === 'four') return 4;
  if (system === 'ten') return 10;
  if (system === 'graniteville') return ceil(widthIn / 9);
  throw new Error('Unknown scoring system: ' + system);
}

export function scoreRoll({ system, lengthYd, widthIn, limit, defects }) {
  const cap = yardCap(system, widthIn);
  const yards = Math.max(1, ceil(lengthYd));
  const perYard = new Array(yards).fill(0);
  for (const defect of defects) {
    const points = pointsForDefect(system, defect, widthIn);
    const runs = Math.max(1, Math.ceil(defect.runsYd ?? 1));
    const start = Math.max(0, Math.min(yards - 1, Math.floor(defect.yard ?? 0)));
    for (let i = 0; i < runs && start + i < yards; i += 1) {
      perYard[start + i] += points;
    }
  }
  const totalPoints = perYard.reduce((sum, points) => sum + Math.min(points, cap), 0);

  if (system === 'ten') {
    const allowedPerYard = limit ?? 1;
    return {
      system,
      totalPoints,
      yards: lengthYd,
      limit: allowedPerYard,
      verdict: totalPoints <= lengthYd * allowedPerYard ? 'PASS' : 'FAIL'
    };
  }
  const rawScore = (totalPoints * 3600) / (lengthYd * widthIn);
  const rounded = Math.round(rawScore * 10) / 10;
  return {
    system,
    totalPoints,
    lengthYd,
    widthIn,
    limit: limit ?? 40,
    pointsPer100SqYd: rounded,
    verdict: rounded <= (limit ?? 40) ? 'PASS' : 'FAIL'
  };
}

const example = {
  system: 'four',
  lengthYd: 100,
  widthIn: 58,
  defects: [
    { lengthIn: 2, yard: 10, direction: 'warp' },
    { lengthIn: 5, yard: 25, direction: 'weft' },
    { lengthIn: 8, yard: 43, direction: 'warp' },
    { lengthIn: 1, yard: 61, direction: 'warp' },
    { lengthIn: 20, yard: 75, direction: 'weft' },
    { lengthIn: 4, yard: 86, direction: 'warp', runsYd: 3 },
    { lengthIn: 12, yard: 99, direction: 'warp' }
  ]
};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const input = process.argv[2] ? JSON.parse(readFileSync(process.argv[2], 'utf8')) : null;
  if (input) {
    console.log(JSON.stringify(scoreRoll(input), null, 2));
  } else {
    for (const system of ['four', 'ten', 'graniteville']) {
      console.log(system, JSON.stringify(scoreRoll({ ...example, system, limit: system === 'ten' ? 1 : 40 })));
    }
  }
}
