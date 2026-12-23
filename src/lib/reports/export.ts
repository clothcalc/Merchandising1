import { writeAudit } from '../audit';
import { csvResponse, type CsvValue } from '../csv';
import { isAppError } from '../errors';
import { withTenant } from '../prisma';
import { pdfTableResponse, xlsxResponse } from '../workflow/office';
import { getReportDefinition, isReportKey } from './catalog';
import { describeFilters, parseReportFilters, parseReportGrouping } from './filters';
import { buildReportExport, reportExportRows } from './service';

/**
 * Report export pipeline shared by the download route and the integration
 * suite. Keeping the whole body here (not just the happy path) means the tested
 * code path is the shipped one, including the audit rows written for rejected
 * and failed attempts.
 */

async function auditReportExport(input: {
  workspaceId: string;
  userId: string;
  action: 'report.exported' | 'report.export_failed';
  reportKey: string;
  format: string;
  filterSummary: string[];
  tableTitle?: string;
  rowCount?: number;
  reason?: string;
}): Promise<void> {
  try {
    await withTenant(input.workspaceId, input.userId, async (tx) => {
      await writeAudit(tx, {
        workspaceId: input.workspaceId,
        actorUserId: input.userId,
        action: input.action,
        entityType: 'REPORT_EXPORT',
        entityId: null,
        afterData: {
          report: input.reportKey,
          title: input.tableTitle ?? null,
          format: input.format,
          filters: input.filterSummary,
          rowCount: input.rowCount ?? null,
          outcome: input.action === 'report.exported' ? 'SUCCESS' : 'FAILED',
          reason: input.reason ?? null
        }
      });
    });
  } catch (error) {
    console.error('Report export audit failed', error);
  }
}

export type ReportExportRequest = {
  workspaceId: string;
  /** Resolved session user, or null when the request is unauthenticated. */
  userId: string | null;
  params: Record<string, string>;
};

export async function exportReportResponse(request: ReportExportRequest): Promise<Response> {
  const { workspaceId, userId, params } = request;
  const reportKey = (params.report ?? 'buyer-wise').trim();
  const format = (params.format ?? 'csv').toLowerCase();
  let filterSummary: string[] = [];

  if (!userId) return new Response('Unauthorized', { status: 401 });

  try {
    if (!isReportKey(reportKey)) {
      await auditReportExport({
        workspaceId,
        userId,
        action: 'report.export_failed',
        reportKey,
        format,
        filterSummary: [],
        reason: 'Unknown report key'
      });
      return new Response('Unknown report.', { status: 400 });
    }

    const filters = parseReportFilters(params);
    const grouping = parseReportGrouping(params.grouping, 'WEEK');

    const { bundle, table } = await buildReportExport({
      userId,
      workspaceId,
      key: reportKey,
      filters,
      grouping
    });
    if (!table) return new Response('Report could not be built.', { status: 500 });

    const definition = getReportDefinition(reportKey);
    const title = definition?.label ?? table.title;
    filterSummary = describeFilters(filters, bundle.labels);
    const stamp = bundle.generatedAt.toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
    const date = bundle.generatedAt.toISOString().slice(0, 10);
    const baseName = 'gmms-report-' + reportKey + '-' + date;
    const { header, rows, footer } = reportExportRows(table);

    const metaHeader: CsvValue[][] = [
      [title],
      ['Date basis', table.dateBasis],
      ['Filters', filterSummary.join('; ')],
      ['Generated at', stamp],
      []
    ];

    const audit = (formatName: string) =>
      auditReportExport({
        workspaceId,
        userId,
        action: 'report.exported',
        reportKey,
        format: formatName,
        filterSummary,
        tableTitle: title,
        rowCount: rows.length
      });

    if (format === 'xlsx') {
      const sheetRows: CsvValue[][] = [...metaHeader, header as CsvValue[], ...rows, ...footer];
      await audit('xlsx');
      return xlsxResponse(baseName + '.xlsx', sheetRows, 'Report');
    }

    if (format === 'pdf') {
      await audit('pdf');
      return pdfTableResponse(baseName + '.pdf', {
        title,
        subtitle: [...filterSummary, 'Generated ' + stamp],
        columns: table.columns.map((column) => ({
          header: column.label,
          width: column.width ?? 1,
          align: column.align === 'right' ? 'right' : 'left'
        })),
        rows: rows.map((row) => row.slice()),
        footer: footer.map((row) => row.filter(Boolean).join('  ')),
        orientation: 'landscape',
        generatedAt: bundle.generatedAt
      });
    }

    const csvRows: CsvValue[][] = [...metaHeader, header as CsvValue[], ...rows, ...footer];
    await audit('csv');
    return csvResponse(baseName + '.csv', csvRows);
  } catch (error) {
    const reason = isAppError(error) ? error.message : 'Export failed';
    await auditReportExport({
      workspaceId,
      userId,
      action: 'report.export_failed',
      reportKey,
      format,
      filterSummary,
      reason
    });
    if (isAppError(error)) return new Response(error.message, { status: error.httpStatus });
    console.error('Report export failed', error);
    return new Response('Export failed.', { status: 500 });
  }
}
