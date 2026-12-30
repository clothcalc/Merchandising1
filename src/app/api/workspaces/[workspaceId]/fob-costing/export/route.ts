import { getCurrentSession } from '@/lib/auth/next';
import { requireWorkspaceAccess } from '@/lib/auth/access';
import { isAppError } from '@/lib/errors';
import {
  COSTING_SECTION_KEYS,
  computeCostingSheet,
  type CostingLine,
  type CostingLineBasis,
  type CostingSection,
  type CostingSectionKey,
  type CostingSheetState
} from '@/lib/merchandising/costing-sheet';
import {
  buildCostingPdfOptions,
  buildCostingXlsxOptions,
  costingExportFilename
} from '@/lib/merchandising/costing-sheet-export';
import { pdfTableResponse, styledXlsxResponse } from '@/lib/workflow/office';

export const dynamic = 'force-dynamic';

const MAX_LINES_PER_SECTION = 150;
const VALID_BASIS: CostingLineBasis[] = [
  'dozen',
  'piece',
  'pcs',
  'percent_material_cm',
  'percent_cost_so_far',
  'fob_percent'
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function text(value: unknown, max: number): string {
  return typeof value === 'string' ? value.slice(0, max) : '';
}

function numberValue(value: unknown, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

function parseLine(raw: unknown): CostingLine | null {
  if (!isRecord(raw)) return null;
  const basis = raw.basis as CostingLineBasis;
  if (!VALID_BASIS.includes(basis)) return null;
  const isPercent = basis.startsWith('percent') || basis === 'fob_percent';
  return {
    id: text(raw.id, 80) || 'line',
    name: text(raw.name, 180) || 'Cost item',
    basis,
    consumption: numberValue(raw.consumption, 0, 1_000_000),
    perPieces: numberValue(raw.perPieces, 1, 1_000_000),
    wastagePct: isPercent ? 0 : numberValue(raw.wastagePct, 0, 100),
    unitPrice: isPercent ? 0 : numberValue(raw.unitPrice, 0, 1_000_000),
    unitLabel: text(raw.unitLabel, 16) || (isPercent ? '%' : 'pc')
  };
}

function parseSection(raw: unknown): CostingSection | null {
  if (!isRecord(raw)) return null;
  const key = raw.key as CostingSectionKey;
  if (!COSTING_SECTION_KEYS.includes(key)) return null;
  if (!Array.isArray(raw.lines) || raw.lines.length > MAX_LINES_PER_SECTION) return null;
  const lines: CostingLine[] = [];
  for (const item of raw.lines) {
    const line = parseLine(item);
    if (!line) return null;
    lines.push(line);
  }
  return { key, title: text(raw.title, 120) || key, lines };
}

function parseSheet(raw: unknown): CostingSheetState | null {
  if (!isRecord(raw) || !isRecord(raw.meta)) return null;
  if (!Array.isArray(raw.sections) || raw.sections.length > 10) return null;
  const sections: CostingSection[] = [];
  const seen = new Set<CostingSectionKey>();
  for (const item of raw.sections) {
    const section = parseSection(item);
    if (!section || seen.has(section.key)) return null;
    seen.add(section.key);
    sections.push(section);
  }
  if (sections.length === 0) return null;
  const meta = raw.meta;
  return {
    templateId: text(raw.templateId, 80) || 'custom',
    meta: {
      styleName: text(meta.styleName, 120),
      styleNo: text(meta.styleNo, 60),
      buyerName: text(meta.buyerName, 120),
      orderQty: numberValue(meta.orderQty, 0, 100_000_000),
      currency: text(meta.currency, 8) || 'USD',
      date: text(meta.date, 24),
      merchandiser: text(meta.merchandiser, 120),
      notes: text(meta.notes, 500)
    },
    sections
  };
}

export async function POST(
  request: Request,
  context: { params: Promise<{ workspaceId: string }> }
) {
  try {
    const { workspaceId } = await context.params;
    const session = await getCurrentSession();
    if (!session) return new Response('Unauthorized', { status: 401 });
    await requireWorkspaceAccess(session.userId, workspaceId);

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return new Response('Invalid request body.', { status: 400 });
    }
    if (!isRecord(body)) return new Response('Invalid request body.', { status: 400 });

    const format = body.format === 'pdf' ? 'pdf' : body.format === 'xlsx' ? 'xlsx' : null;
    if (!format) return new Response('Unsupported export format.', { status: 400 });

    const sheet = parseSheet(body.sheet);
    if (!sheet) return new Response('Invalid costing sheet payload.', { status: 400 });

    const computation = computeCostingSheet(sheet);
    const filename = costingExportFilename(sheet, format);
    if (format === 'xlsx') {
      return styledXlsxResponse(filename, buildCostingXlsxOptions(sheet, computation));
    }
    return pdfTableResponse(filename, buildCostingPdfOptions(sheet, computation));
  } catch (error) {
    if (isAppError(error)) return new Response(error.message, { status: error.httpStatus });
    console.error('FOB costing sheet export failed', error);
    return new Response('Export failed.', { status: 500 });
  }
}
