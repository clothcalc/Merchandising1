import { Prisma, type CommercialInvoiceStatus } from '@prisma/client';
import { z } from 'zod';
import { withTenant } from '../prisma';
import { ConflictError, NotFoundError, ValidationError } from '../errors';
import { zodFieldErrors } from '../validation';
import { optionalText, requiredText } from '../crm/shared';
import { requireUuid } from '../team/shared';
import {
  formatAmount,
  logWorkflowEvent,
  nextReference,
  optionalCurrencyField,
  optionalDateField,
  requiredNumber,
  requireWorkflowAccess
} from './shared';
import { dateOnly, roundQuantity, toQuantityNumber } from './materials-calc';
import { todayInTimeZone } from './tna-calc';
import {
  computeInvoiceAging,
  computeInvoicePaymentSummary,
  invoiceAgingBucketLabel,
  summarizeInvoiceAging,
  type InvoiceAgingBucket,
  type InvoiceAgingState
} from './shipment-calc';
import { summarizeShipmentAllocations } from './shipment-calc';

type Tx = Prisma.TransactionClient;

const INVOICE_FEATURE = 'module.shipment';
const PAYMENT_FEATURE = 'module.payments';

export const COMMERCIAL_INVOICE_STATUSES: CommercialInvoiceStatus[] = [
  'DRAFT',
  'ISSUED',
  'PARTIALLY_PAID',
  'PAID',
  'SUPERSEDED',
  'CANCELLED'
];

export const ACTIVE_COMMERCIAL_INVOICE_STATUSES: CommercialInvoiceStatus[] = [
  'DRAFT',
  'ISSUED',
  'PARTIALLY_PAID',
  'PAID'
];

function normalizeDate(value: Date | string | null | undefined): Date | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return new Date(date.toISOString().slice(0, 10) + 'T00:00:00.000Z');
}

function dateString(value: Date | string | null | undefined): string | null {
  return dateOnly(value);
}

export async function requireInvoiceAccess(
  userId: string,
  workspaceId: string,
  permission = 'commercial_invoice.read',
  mode: 'read' | 'write' = 'read'
) {
  requireUuid(workspaceId, 'The workspace could not be found.');
  return requireWorkflowAccess(userId, workspaceId, {
    permission,
    feature: INVOICE_FEATURE,
    mode
  });
}

const invoiceLineSchema = z.object({
  description: requiredText(500, 'Line description'),
  styleNo: optionalText(120, 'Style number'),
  quantity: requiredNumber('Quantity', { positive: true, max: 999999999 }),
  unit: optionalText(40, 'Unit'),
  unitPrice: requiredNumber('Unit price', { min: 0, max: 999999999 })
});

export type CommercialInvoiceLineInput = z.input<typeof invoiceLineSchema>;

const invoiceCreateSchema = z.object({
  orderId: z.string().uuid('Select an order.'),
  invoiceNo: optionalText(80, 'Invoice number'),
  currency: optionalCurrencyField,
  issueDate: optionalDateField,
  dueDate: optionalDateField,
  paymentTerms: optionalText(200, 'Payment terms'),
  buyerReference: optionalText(120, 'Buyer reference'),
  notes: optionalText(4000, 'Notes'),
  lines: z.array(invoiceLineSchema).min(1, 'Add at least one invoice line.').max(100)
});

export type CommercialInvoiceInput = z.input<typeof invoiceCreateSchema>;

const invoiceUpdateSchema = invoiceCreateSchema
  .omit({ orderId: true, invoiceNo: true, currency: true })
  .partial();

export type CommercialInvoiceUpdateInput = z.input<typeof invoiceUpdateSchema>;

const invoiceIssueSchema = z.object({
  issueDate: optionalDateField,
  dueDate: optionalDateField,
  paymentTerms: optionalText(200, 'Payment terms'),
  buyerReference: optionalText(120, 'Buyer reference'),
  notes: optionalText(4000, 'Notes')
});

export type CommercialInvoiceIssueInput = z.input<typeof invoiceIssueSchema>;

const invoiceCancelSchema = z.object({
  cancelReason: requiredText(2000, 'Cancellation reason')
});

export type CommercialInvoiceCancelInput = z.input<typeof invoiceCancelSchema>;

const invoiceRevisionSchema = z.object({
  invoiceNo: optionalText(80, 'Invoice number'),
  issueDate: optionalDateField,
  dueDate: optionalDateField,
  paymentTerms: optionalText(200, 'Payment terms'),
  buyerReference: optionalText(120, 'Buyer reference'),
  notes: optionalText(4000, 'Revision note'),
  reason: optionalText(2000, 'Revision reason'),
  lines: z.array(invoiceLineSchema).min(1, 'Add at least one invoice line.').max(100).optional()
});

export type CommercialInvoiceRevisionInput = z.input<typeof invoiceRevisionSchema>;

type PreparedLine = {
  sortOrder: number;
  description: string;
  styleNo: string | null;
  quantity: Prisma.Decimal;
  unit: string;
  unitPrice: Prisma.Decimal;
  amount: Prisma.Decimal;
};

function prepareLines(lines: z.output<typeof invoiceLineSchema>[]): PreparedLine[] {
  return lines.map((line, index) => {
    const quantity = new Prisma.Decimal(line.quantity);
    const unitPrice = new Prisma.Decimal(line.unitPrice);
    const amount = quantity
      .mul(unitPrice)
      .toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP);
    const unit = line.unit && line.unit.trim() ? line.unit.trim().slice(0, 40) : 'PCS';
    return {
      sortOrder: index,
      description: line.description.trim().slice(0, 500),
      styleNo: line.styleNo && line.styleNo.trim() ? line.styleNo.trim().slice(0, 120) : null,
      quantity,
      unit,
      unitPrice,
      amount
    };
  });
}

function sumLines(lines: Array<{ amount: Prisma.Decimal }>): Prisma.Decimal {
  return lines
    .reduce((sum, line) => sum.plus(line.amount), new Prisma.Decimal(0))
    .toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP);
}

function validateInvoiceDates(issueDate: Date | null, dueDate: Date | null): void {
  if (issueDate && dueDate && dueDate.getTime() < issueDate.getTime()) {
    throw new ValidationError('Please check the highlighted fields.', {
      dueDate: 'Due date must be on or after the issue date.'
    });
  }
}

async function ensureInvoiceNumberAvailable(
  tx: Tx,
  workspaceId: string,
  invoiceNo: string,
  excludeId?: string
): Promise<void> {
  const existing = await tx.commercialInvoice.findFirst({
    where: {
      workspaceId,
      invoiceNo,
      ...(excludeId ? { id: { not: excludeId } } : {})
    },
    select: { id: true }
  });
  if (existing) {
    throw new ConflictError('Invoice number is already in use.', 'INVOICE_NUMBER_TAKEN', {
      invoiceNo: 'Invoice number is already in use.'
    });
  }
}

async function loadInvoiceOrder(tx: Tx, workspaceId: string, orderId: string) {
  const order = await tx.order.findFirst({
    where: { id: orderId, workspaceId },
    select: {
      id: true,
      orderNo: true,
      status: true,
      quantity: true,
      unitPrice: true,
      orderValue: true,
      currency: true,
      paymentTerms: true,
      incoterms: true,
      shipmentDate: true,
      deliveryDate: true,
      sourceInquiryId: true,
      buyer: { select: { id: true, name: true } }
    }
  });
  if (!order) throw new NotFoundError('The order could not be found in this workspace.');
  if (order.status === 'DRAFT') {
    throw new ConflictError('Confirm the buyer order before raising a commercial invoice.', 'ORDER_NOT_CONFIRMED');
  }
  if (order.status === 'CANCELLED') {
    throw new ConflictError('A cancelled order cannot be invoiced.', 'ORDER_CLOSED');
  }
  return order;
}

export async function createCommercialInvoice(
  userId: string,
  workspaceId: string,
  input: CommercialInvoiceInput
) {
  await requireInvoiceAccess(userId, workspaceId, 'commercial_invoice.create', 'write');
  const parsed = invoiceCreateSchema.safeParse(input);
  if (!parsed.success) throw new ValidationError('Please check the highlighted fields.', zodFieldErrors(parsed.error));
  const data = parsed.data;
  const issueDate = normalizeDate(data.issueDate);
  const dueDate = normalizeDate(data.dueDate);
  validateInvoiceDates(issueDate, dueDate);

  return withTenant(workspaceId, userId, async (tx) => {
    const order = await loadInvoiceOrder(tx, workspaceId, data.orderId);
    if (data.currency && data.currency !== order.currency) {
      throw new ValidationError('Please check the highlighted fields.', {
        currency: 'Invoice currency must match the order currency (' + order.currency + ').'
      });
    }
    const active = await tx.commercialInvoice.findFirst({
      where: {
        workspaceId,
        orderId: order.id,
        status: { in: ACTIVE_COMMERCIAL_INVOICE_STATUSES as CommercialInvoiceStatus[] }
      },
      select: { id: true, invoiceNo: true, status: true }
    });
    if (active) {
      throw new ConflictError(
        'This order already has an active commercial invoice (' +
          active.invoiceNo +
          '). Revise or cancel it before creating another.',
        'ACTIVE_INVOICE_EXISTS',
        { orderId: 'An active commercial invoice already exists for this order.' }
      );
    }
    const lines = prepareLines(data.lines);
    const totalAmount = sumLines(lines);
    const latestRevision = await tx.commercialInvoice.aggregate({
      where: { workspaceId, orderId: order.id },
      _max: { revisionNo: true }
    });
    const revisionNo = (latestRevision._max.revisionNo ?? 0) + 1;
    let invoiceNo: string;
    if (data.invoiceNo && data.invoiceNo.trim()) {
      invoiceNo = data.invoiceNo.trim().slice(0, 80);
      await ensureInvoiceNumberAvailable(tx, workspaceId, invoiceNo);
    } else {
      invoiceNo = await nextReference(tx, workspaceId, 'commercial_invoice', 'CINV');
    }
    const invoice = await tx.commercialInvoice.create({
      data: {
        workspaceId,
        orderId: order.id,
        invoiceNo,
        revisionNo,
        status: 'DRAFT',
        currency: order.currency,
        totalAmount,
        issueDate,
        dueDate,
        paymentTerms: data.paymentTerms ?? order.paymentTerms ?? null,
        buyerReference: data.buyerReference ?? null,
        notes: data.notes ?? null,
        createdBy: userId
      }
    });
    await tx.commercialInvoiceLine.createMany({
      data: lines.map((line) => ({
        workspaceId,
        invoiceId: invoice.id,
        sortOrder: line.sortOrder,
        description: line.description,
        styleNo: line.styleNo,
        quantity: line.quantity,
        unit: line.unit,
        unitPrice: line.unitPrice,
        amount: line.amount
      }))
    });
    await logWorkflowEvent(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'workflow.commercial_invoice_created',
      eventType: 'COMMERCIAL_INVOICE_CREATED',
      title: 'Commercial invoice ' + invoice.invoiceNo + ' created for order ' + order.orderNo,
      summary:
        order.orderNo + ' / ' + order.buyer.name + ' - ' + invoice.currency + ' ' +
        formatAmount(totalAmount) + ', ' + lines.length + ' line(s)',
      inquiryId: order.sourceInquiryId,
      orderId: order.id,
      entityType: 'COMMERCIAL_INVOICE',
      entityId: invoice.id,
      afterData: {
        invoiceId: invoice.id,
        invoiceNo: invoice.invoiceNo,
        revisionNo: invoice.revisionNo,
        orderId: order.id,
        orderNo: order.orderNo,
        status: invoice.status,
        currency: invoice.currency,
        totalAmount: formatAmount(totalAmount),
        lineCount: lines.length
      }
    });
    return {
      id: invoice.id,
      invoiceNo: invoice.invoiceNo,
      revisionNo: invoice.revisionNo,
      status: invoice.status,
      totalAmount: formatAmount(totalAmount)
    };
  });
}

export async function updateCommercialInvoice(
  userId: string,
  workspaceId: string,
  invoiceId: string,
  input: CommercialInvoiceUpdateInput
) {
  requireUuid(invoiceId, 'The commercial invoice could not be found.');
  await requireInvoiceAccess(userId, workspaceId, 'commercial_invoice.update', 'write');
  const parsed = invoiceUpdateSchema.safeParse(input);
  if (!parsed.success) throw new ValidationError('Please check the highlighted fields.', zodFieldErrors(parsed.error));
  const data = parsed.data;

  return withTenant(workspaceId, userId, async (tx) => {
    const invoice = await tx.commercialInvoice.findFirst({
      where: { id: invoiceId, workspaceId },
      include: {
        order: { select: { orderNo: true, sourceInquiryId: true } },
        lines: { orderBy: { sortOrder: 'asc' } }
      }
    });
    if (!invoice) throw new NotFoundError('The commercial invoice could not be found in this workspace.');
    if (invoice.status !== 'DRAFT') {
      throw new ConflictError(
        'Only draft commercial invoices can be edited. Issue a revision for an issued invoice.',
        'INVOICE_NOT_EDITABLE'
      );
    }
    const nextIssueDate = data.issueDate !== undefined ? normalizeDate(data.issueDate) : invoice.issueDate;
    const nextDueDate = data.dueDate !== undefined ? normalizeDate(data.dueDate) : invoice.dueDate;
    validateInvoiceDates(nextIssueDate, nextDueDate);
    const update: Prisma.CommercialInvoiceUncheckedUpdateInput = {};
    if (data.issueDate !== undefined) update.issueDate = nextIssueDate;
    if (data.dueDate !== undefined) update.dueDate = nextDueDate;
    if (data.paymentTerms !== undefined) update.paymentTerms = data.paymentTerms ?? null;
    if (data.buyerReference !== undefined) update.buyerReference = data.buyerReference ?? null;
    if (data.notes !== undefined) update.notes = data.notes ?? null;
    let newLines: PreparedLine[] | null = null;
    if (data.lines !== undefined) {
      newLines = prepareLines(data.lines);
      update.totalAmount = sumLines(newLines);
    }
    if (Object.keys(update).length === 0 && !newLines) {
      return { id: invoice.id, invoiceNo: invoice.invoiceNo, changed: false };
    }
    if (newLines) {
      await tx.commercialInvoiceLine.deleteMany({ where: { workspaceId, invoiceId: invoice.id } });
      await tx.commercialInvoiceLine.createMany({
        data: newLines.map((line) => ({
          workspaceId,
          invoiceId: invoice.id,
          sortOrder: line.sortOrder,
          description: line.description,
          styleNo: line.styleNo,
          quantity: line.quantity,
          unit: line.unit,
          unitPrice: line.unitPrice,
          amount: line.amount
        }))
      });
    }
    const updated = await tx.commercialInvoice.update({ where: { id: invoice.id }, data: update });
    await logWorkflowEvent(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'workflow.commercial_invoice_updated',
      eventType: 'COMMERCIAL_INVOICE_UPDATED',
      title: 'Commercial invoice ' + invoice.invoiceNo + ' updated',
      summary:
        invoice.order.orderNo + ' - ' +
        (newLines ? newLines.length + ' line(s), total ' + invoice.currency + ' ' + formatAmount(updated.totalAmount) : Object.keys(update).join(', ')),
      inquiryId: invoice.order.sourceInquiryId,
      orderId: invoice.orderId,
      entityType: 'COMMERCIAL_INVOICE',
      entityId: invoice.id,
      beforeData: {
        status: invoice.status,
        totalAmount: formatAmount(invoice.totalAmount),
        issueDate: dateString(invoice.issueDate),
        dueDate: dateString(invoice.dueDate),
        paymentTerms: invoice.paymentTerms,
        buyerReference: invoice.buyerReference,
        lineCount: invoice.lines.length
      },
      afterData: {
        status: updated.status,
        totalAmount: formatAmount(updated.totalAmount),
        issueDate: dateString(updated.issueDate),
        dueDate: dateString(updated.dueDate),
        paymentTerms: updated.paymentTerms,
        buyerReference: updated.buyerReference,
        lineCount: newLines ? newLines.length : invoice.lines.length
      }
    });
    return { id: updated.id, invoiceNo: updated.invoiceNo, changed: true };
  });
}

export async function issueCommercialInvoice(
  userId: string,
  workspaceId: string,
  invoiceId: string,
  input: CommercialInvoiceIssueInput = {}
) {
  requireUuid(invoiceId, 'The commercial invoice could not be found.');
  const access = await requireInvoiceAccess(userId, workspaceId, 'commercial_invoice.confirm', 'write');
  const parsed = invoiceIssueSchema.safeParse(input);
  if (!parsed.success) throw new ValidationError('Please check the highlighted fields.', zodFieldErrors(parsed.error));
  const data = parsed.data;
  const today = todayInTimeZone(access.workspace.timezone);

  return withTenant(workspaceId, userId, async (tx) => {
    const invoice = await tx.commercialInvoice.findFirst({
      where: { id: invoiceId, workspaceId },
      include: {
        order: { select: { orderNo: true, sourceInquiryId: true } },
        _count: { select: { lines: true } }
      }
    });
    if (!invoice) throw new NotFoundError('The commercial invoice could not be found in this workspace.');
    if (invoice.status !== 'DRAFT') {
      throw new ConflictError('Only draft commercial invoices can be issued.', 'INVOICE_NOT_DRAFT');
    }
    if (invoice._count.lines === 0) {
      throw new ConflictError('Add at least one invoice line before issuing this invoice.', 'INVOICE_EMPTY');
    }
    if (toQuantityNumber(invoice.totalAmount) <= 0) {
      throw new ConflictError('The invoice total must be greater than zero before issuing.', 'INVOICE_ZERO_TOTAL');
    }
    const issueDate =
      data.issueDate !== undefined
        ? normalizeDate(data.issueDate)
        : invoice.issueDate ?? normalizeDate(today);
    const dueDate = data.dueDate !== undefined ? normalizeDate(data.dueDate) : invoice.dueDate;
    validateInvoiceDates(issueDate, dueDate);
    const updated = await tx.commercialInvoice.update({
      where: { id: invoice.id },
      data: {
        status: 'ISSUED',
        issueDate,
        dueDate,
        ...(data.paymentTerms !== undefined ? { paymentTerms: data.paymentTerms ?? null } : {}),
        ...(data.buyerReference !== undefined ? { buyerReference: data.buyerReference ?? null } : {}),
        ...(data.notes !== undefined ? { notes: data.notes ?? null } : {}),
        issuedBy: userId,
        issuedAt: new Date()
      }
    });
    await logWorkflowEvent(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'workflow.commercial_invoice_issued',
      eventType: 'COMMERCIAL_INVOICE_ISSUED',
      title: 'Commercial invoice ' + invoice.invoiceNo + ' issued',
      summary:
        invoice.order.orderNo + ' - ' + invoice.currency + ' ' + formatAmount(invoice.totalAmount) +
        ', issue date ' + (dateString(issueDate) ?? 'n/a') +
        (dateString(dueDate) ? ', due ' + dateString(dueDate) : ''),
      inquiryId: invoice.order.sourceInquiryId,
      orderId: invoice.orderId,
      entityType: 'COMMERCIAL_INVOICE',
      entityId: invoice.id,
      beforeData: { status: invoice.status, issueDate: dateString(invoice.issueDate), dueDate: dateString(invoice.dueDate) },
      afterData: {
        status: updated.status,
        issueDate: dateString(updated.issueDate),
        dueDate: dateString(updated.dueDate),
        issuedBy: userId,
        issuedAt: updated.issuedAt ? updated.issuedAt.toISOString() : null
      }
    });
    return {
      id: updated.id,
      invoiceNo: updated.invoiceNo,
      status: updated.status,
      issueDate: dateString(updated.issueDate),
      dueDate: dateString(updated.dueDate)
    };
  });
}

export async function cancelCommercialInvoice(
  userId: string,
  workspaceId: string,
  invoiceId: string,
  input: CommercialInvoiceCancelInput
) {
  requireUuid(invoiceId, 'The commercial invoice could not be found.');
  await requireInvoiceAccess(userId, workspaceId, 'commercial_invoice.cancel', 'write');
  const parsed = invoiceCancelSchema.safeParse(input);
  if (!parsed.success) throw new ValidationError('Please check the highlighted fields.', zodFieldErrors(parsed.error));
  const data = parsed.data;

  return withTenant(workspaceId, userId, async (tx) => {
    const invoice = await tx.commercialInvoice.findFirst({
      where: { id: invoiceId, workspaceId },
      include: {
        order: { select: { orderNo: true, sourceInquiryId: true } },
        receipts: { select: { id: true, status: true } }
      }
    });
    if (!invoice) throw new NotFoundError('The commercial invoice could not be found in this workspace.');
    if (invoice.status === 'CANCELLED' || invoice.status === 'SUPERSEDED') {
      throw new ConflictError(
        'A ' + invoice.status.toLowerCase() + ' invoice can no longer be cancelled.',
        'INVOICE_NOT_CANCELLABLE'
      );
    }
    const confirmedReceipts = invoice.receipts.filter((receipt) => receipt.status === 'CONFIRMED');
    if (confirmedReceipts.length > 0) {
      throw new ConflictError(
        'Cancel the confirmed payment receipts before cancelling this invoice.',
        'INVOICE_HAS_CONFIRMED_RECEIPTS'
      );
    }
    const openReceipts = invoice.receipts.filter((receipt) => receipt.status === 'DRAFT');
    if (openReceipts.length > 0) {
      throw new ConflictError(
        'Cancel the draft payment receipts before cancelling this invoice.',
        'INVOICE_HAS_DRAFT_RECEIPTS'
      );
    }
    const updated = await tx.commercialInvoice.update({
      where: { id: invoice.id },
      data: {
        status: 'CANCELLED',
        cancelledAt: new Date(),
        cancelReason: data.cancelReason
      }
    });
    await logWorkflowEvent(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'workflow.commercial_invoice_cancelled',
      eventType: 'COMMERCIAL_INVOICE_CANCELLED',
      title: 'Commercial invoice ' + invoice.invoiceNo + ' cancelled',
      summary: invoice.order.orderNo + ' - ' + data.cancelReason,
      inquiryId: invoice.order.sourceInquiryId,
      orderId: invoice.orderId,
      entityType: 'COMMERCIAL_INVOICE',
      entityId: invoice.id,
      beforeData: { status: invoice.status },
      afterData: { status: updated.status, cancelReason: updated.cancelReason }
    });
    return { id: updated.id, invoiceNo: updated.invoiceNo, status: updated.status };
  });
}

export async function reviseCommercialInvoice(
  userId: string,
  workspaceId: string,
  invoiceId: string,
  input: CommercialInvoiceRevisionInput = {}
) {
  requireUuid(invoiceId, 'The commercial invoice could not be found.');
  await requireInvoiceAccess(userId, workspaceId, 'commercial_invoice.update', 'write');
  const parsed = invoiceRevisionSchema.safeParse(input);
  if (!parsed.success) throw new ValidationError('Please check the highlighted fields.', zodFieldErrors(parsed.error));
  const data = parsed.data;

  return withTenant(workspaceId, userId, async (tx) => {
    const invoice = await tx.commercialInvoice.findFirst({
      where: { id: invoiceId, workspaceId },
      include: {
        order: { select: { orderNo: true, sourceInquiryId: true } },
        lines: { orderBy: { sortOrder: 'asc' } },
        receipts: { select: { id: true, status: true } }
      }
    });
    if (!invoice) throw new NotFoundError('The commercial invoice could not be found in this workspace.');
    if (invoice.status === 'CANCELLED') {
      throw new ConflictError('A cancelled invoice cannot be revised.', 'INVOICE_CANCELLED');
    }
    if (invoice.status === 'SUPERSEDED') {
      throw new ConflictError(
        'This invoice has already been superseded by a later revision.',
        'INVOICE_SUPERSEDED'
      );
    }
    if (invoice.receipts.some((receipt) => receipt.status === 'CONFIRMED')) {
      throw new ConflictError(
        'Invoices with confirmed payment receipts cannot be revised. Cancel the receipts first.',
        'INVOICE_HAS_CONFIRMED_RECEIPTS'
      );
    }
    if (invoice.receipts.some((receipt) => receipt.status === 'DRAFT')) {
      throw new ConflictError(
        'Cancel the draft payment receipts before revising this invoice.',
        'INVOICE_HAS_DRAFT_RECEIPTS'
      );
    }
    const latest = await tx.commercialInvoice.aggregate({
      where: { workspaceId, orderId: invoice.orderId },
      _max: { revisionNo: true }
    });
    const revisionNo = Math.max(invoice.revisionNo, latest._max.revisionNo ?? 1) + 1;
    let nextInvoiceNo: string;
    if (data.invoiceNo && data.invoiceNo.trim()) {
      nextInvoiceNo = data.invoiceNo.trim().slice(0, 80);
      await ensureInvoiceNumberAvailable(tx, workspaceId, nextInvoiceNo);
    } else {
      nextInvoiceNo = await nextReference(tx, workspaceId, 'commercial_invoice', 'CINV');
    }
    const lines: PreparedLine[] = data.lines
      ? prepareLines(data.lines)
      : invoice.lines.map((line, index) => ({
          sortOrder: index,
          description: line.description,
          styleNo: line.styleNo,
          quantity: line.quantity,
          unit: line.unit,
          unitPrice: line.unitPrice,
          amount: line.quantity.mul(line.unitPrice).toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP)
        }));
    const totalAmount = sumLines(lines);
    const issueDate = data.issueDate !== undefined ? normalizeDate(data.issueDate) : null;
    const dueDate = data.dueDate !== undefined ? normalizeDate(data.dueDate) : invoice.dueDate;
    validateInvoiceDates(issueDate, dueDate);
    const reason = data.reason ?? null;
    const next = await tx.commercialInvoice.create({
      data: {
        workspaceId,
        orderId: invoice.orderId,
        invoiceNo: nextInvoiceNo,
        revisionNo,
        supersedesId: invoice.id,
        status: 'DRAFT',
        currency: invoice.currency,
        totalAmount,
        issueDate,
        dueDate,
        paymentTerms: data.paymentTerms !== undefined ? data.paymentTerms ?? null : invoice.paymentTerms,
        buyerReference: data.buyerReference !== undefined ? data.buyerReference ?? null : invoice.buyerReference,
        notes: data.notes !== undefined ? data.notes ?? null : invoice.notes,
        createdBy: userId
      }
    });
    await tx.commercialInvoiceLine.createMany({
      data: lines.map((line) => ({
        workspaceId,
        invoiceId: next.id,
        sortOrder: line.sortOrder,
        description: line.description,
        styleNo: line.styleNo,
        quantity: line.quantity,
        unit: line.unit,
        unitPrice: line.unitPrice,
        amount: line.amount
      }))
    });
    await tx.commercialInvoice.update({
      where: { id: invoice.id },
      data: { status: 'SUPERSEDED' }
    });
    await logWorkflowEvent(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'workflow.commercial_invoice_superseded',
      eventType: 'COMMERCIAL_INVOICE_SUPERSEDED',
      title: 'Commercial invoice ' + invoice.invoiceNo + ' superseded',
      summary: 'Replaced by ' + next.invoiceNo + ' (revision ' + revisionNo + ')' + (reason ? ' - ' + reason : ''),
      inquiryId: invoice.order.sourceInquiryId,
      orderId: invoice.orderId,
      entityType: 'COMMERCIAL_INVOICE',
      entityId: invoice.id,
      beforeData: { status: invoice.status, revisionNo: invoice.revisionNo },
      afterData: { status: 'SUPERSEDED', supersededByInvoiceId: next.id, supersededByInvoiceNo: next.invoiceNo }
    });
    await logWorkflowEvent(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'workflow.commercial_invoice_revised',
      eventType: 'COMMERCIAL_INVOICE_REVISED',
      title: 'Commercial invoice revised: ' + next.invoiceNo + ' (revision ' + revisionNo + ')',
      summary:
        invoice.order.orderNo + ' replaces ' + invoice.invoiceNo + ' - ' + invoice.currency + ' ' +
        formatAmount(totalAmount) + (reason ? ' - ' + reason : ''),
      inquiryId: invoice.order.sourceInquiryId,
      orderId: invoice.orderId,
      entityType: 'COMMERCIAL_INVOICE',
      entityId: next.id,
      afterData: {
        invoiceId: next.id,
        invoiceNo: next.invoiceNo,
        revisionNo,
        supersedesId: invoice.id,
        supersedesInvoiceNo: invoice.invoiceNo,
        status: next.status,
        totalAmount: formatAmount(totalAmount),
        reason
      }
    });
    return {
      id: next.id,
      invoiceNo: next.invoiceNo,
      revisionNo: next.revisionNo,
      supersedesId: invoice.id,
      status: next.status,
      totalAmount: formatAmount(totalAmount)
    };
  });
}

export type CommercialInvoiceListFilters = {
  status?: string | null;
  search?: string | null;
  orderId?: string | null;
  limit?: number;
};

function activeAgingState(
  status: string,
  dueDate: Date | null,
  outstandingAmount: number,
  today: string
): InvoiceAgingState {
  if (status !== 'ISSUED' && status !== 'PARTIALLY_PAID') {
    return { dueDate: dateString(dueDate), overdueDays: 0, isOverdue: false, bucket: 'CURRENT' };
  }
  return computeInvoiceAging(dueDate, outstandingAmount, today);
}

export async function listCommercialInvoices(
  userId: string,
  workspaceId: string,
  filters: CommercialInvoiceListFilters = {}
) {
  const access = await requireInvoiceAccess(userId, workspaceId, 'commercial_invoice.read');
  if (filters.orderId) requireUuid(filters.orderId, 'The order could not be found.');
  const today = todayInTimeZone(access.workspace.timezone);
  const statusRaw = (filters.status ?? '').toUpperCase();
  const status = (COMMERCIAL_INVOICE_STATUSES as string[]).includes(statusRaw)
    ? (statusRaw as CommercialInvoiceStatus)
    : null;
  const search = (filters.search ?? '').trim().slice(0, 100);
  const limit = Math.min(Math.max(filters.limit ?? 200, 1), 500);
  return withTenant(workspaceId, userId, async (tx) => {
    const rows = await tx.commercialInvoice.findMany({
      where: {
        workspaceId,
        ...(status ? { status } : {}),
        ...(filters.orderId ? { orderId: filters.orderId } : {}),
        ...(search
          ? {
              OR: [
                { invoiceNo: { contains: search, mode: 'insensitive' } },
                { buyerReference: { contains: search, mode: 'insensitive' } },
                { order: { orderNo: { contains: search, mode: 'insensitive' } } },
                { order: { buyer: { name: { contains: search, mode: 'insensitive' } } } }
              ]
            }
          : {})
      },
      include: {
        order: {
          select: {
            id: true,
            orderNo: true,
            styleNo: true,
            currency: true,
            buyer: { select: { id: true, name: true } }
          }
        },
        receipts: { select: { amount: true, status: true } }
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit
    });
    const items = rows.map((row) => {
      const payments = computeInvoicePaymentSummary(row.totalAmount, row.receipts);
      const aging = activeAgingState(row.status, row.dueDate, payments.outstandingAmount, today);
      return {
        ...row,
        payments,
        aging,
        agingLabel: invoiceAgingBucketLabel(aging.bucket)
      };
    });
    const agingSummary = summarizeInvoiceAging(
      rows.map((row) => ({
        totalAmount: row.totalAmount,
        receipts: row.receipts,
        dueDate: row.dueDate,
        status: row.status
      })),
      today
    );
    return {
      today,
      items,
      total: items.length,
      summary: {
        draft: items.filter((item) => item.status === 'DRAFT').length,
        issued: items.filter((item) => item.status === 'ISSUED').length,
        partiallyPaid: items.filter((item) => item.status === 'PARTIALLY_PAID').length,
        paid: items.filter((item) => item.status === 'PAID').length,
        superseded: items.filter((item) => item.status === 'SUPERSEDED').length,
        cancelled: items.filter((item) => item.status === 'CANCELLED').length,
        outstandingTotal: agingSummary.outstandingTotal,
        overdueInvoiceCount: agingSummary.overdueInvoiceCount,
        overdueAmount: agingSummary.overdueAmount,
        aging: agingSummary.buckets
      }
    };
  });
}

export async function getCommercialInvoice(userId: string, workspaceId: string, invoiceId: string) {
  requireUuid(invoiceId, 'The commercial invoice could not be found.');
  const access = await requireInvoiceAccess(userId, workspaceId, 'commercial_invoice.read');
  const today = todayInTimeZone(access.workspace.timezone);
  const paymentsFeatureEnabled =
    access.entitlement.features[PAYMENT_FEATURE]?.enabled === true &&
    access.permissions.has('payment_receipt.read');
  return withTenant(workspaceId, userId, async (tx) => {
    const invoice = await tx.commercialInvoice.findFirst({
      where: { id: invoiceId, workspaceId },
      include: {
        order: {
          select: {
            id: true,
            orderNo: true,
            buyerPoNo: true,
            styleNo: true,
            styleName: true,
            description: true,
            status: true,
            quantity: true,
            unitPrice: true,
            currency: true,
            shipmentDate: true,
            deliveryDate: true,
            paymentTerms: true,
            incoterms: true,
            sourceInquiryId: true,
            buyer: {
              select: {
                id: true,
                code: true,
                name: true,
                countryCode: true,
                address: true,
                paymentTerms: true,
                incoterms: true
              }
            }
          }
        },
        lines: { orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }] },
        receipts: { orderBy: [{ receivedDate: 'desc' }, { createdAt: 'desc' }] },
        supersedes: { select: { id: true, invoiceNo: true, revisionNo: true, status: true } },
        revisions: {
          select: { id: true, invoiceNo: true, revisionNo: true, status: true, totalAmount: true, createdAt: true },
          orderBy: { revisionNo: 'asc' }
        }
      }
    });
    if (!invoice) throw new NotFoundError('The commercial invoice could not be found in this workspace.');
    const workspace = await tx.workspace.findFirst({
      where: { id: workspaceId },
      select: { name: true, legalName: true, countryCode: true }
    });
    const shipmentRows = await tx.shipment.findMany({
      where: { workspaceId, orderId: invoice.orderId, status: { not: 'CANCELLED' } },
      select: {
        id: true,
        shipmentNo: true,
        status: true,
        mode: true,
        shipmentType: true,
        etd: true,
        eta: true,
        actualShipmentDate: true,
        blNo: true,
        containerNo: true,
        portOfLoading: true,
        portOfDischarge: true,
        allocations: { select: { productionOrderId: true, shippedQuantity: true, cartons: true } }
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }]
    });
    const payments = computeInvoicePaymentSummary(invoice.totalAmount, invoice.receipts);
    const aging = activeAgingState(invoice.status, invoice.dueDate, payments.outstandingAmount, today);
    const confirmedReceipts = invoice.receipts.filter((receipt) => receipt.status === 'CONFIRMED');
    const openReceipts = invoice.receipts.filter((receipt) => receipt.status !== 'CANCELLED');
    return {
      today,
      invoice: {
        ...invoice,
        payments,
        aging,
        agingLabel: invoiceAgingBucketLabel(aging.bucket)
      },
      lines: invoice.lines,
      receipts: invoice.receipts,
      supersedes: invoice.supersedes,
      revisions: invoice.revisions,
      shipments: shipmentRows.map((row) => ({
        id: row.id,
        shipmentNo: row.shipmentNo,
        status: row.status,
        mode: row.mode,
        shipmentType: row.shipmentType,
        etd: row.etd,
        eta: row.eta,
        actualShipmentDate: row.actualShipmentDate,
        blNo: row.blNo,
        containerNo: row.containerNo,
        portOfLoading: row.portOfLoading,
        portOfDischarge: row.portOfDischarge,
        shippedQuantity: summarizeShipmentAllocations(row.allocations).totalShippedQuantity
      })),
      workspace: workspace ?? {
        name: access.workspace.name,
        legalName: access.workspace.legalName,
        countryCode: null
      },
      capabilities: {
        canEdit: invoice.status === 'DRAFT',
        canIssue: invoice.status === 'DRAFT',
        canCancel:
          (invoice.status === 'DRAFT' || invoice.status === 'ISSUED' || invoice.status === 'PARTIALLY_PAID') &&
          confirmedReceipts.length === 0,
        canRevise:
          invoice.status !== 'CANCELLED' &&
          invoice.status !== 'SUPERSEDED' &&
          openReceipts.length === 0,
        canReceivePayments: invoice.status === 'ISSUED' || invoice.status === 'PARTIALLY_PAID',
        paymentsEnabled: paymentsFeatureEnabled,
        hasConfirmedReceipts: confirmedReceipts.length > 0
      }
    };
  });
}

export async function listInvoiceOrderOptions(userId: string, workspaceId: string) {
  await requireInvoiceAccess(userId, workspaceId, 'commercial_invoice.read');
  return withTenant(workspaceId, userId, async (tx) => {
    const orders = await tx.order.findMany({
      where: {
        workspaceId,
        status: { in: ['CONFIRMED', 'ON_HOLD', 'IN_PRODUCTION', 'READY_TO_SHIP', 'PARTIALLY_SHIPPED', 'SHIPPED', 'COMPLETED'] }
      },
      select: {
        id: true,
        orderNo: true,
        buyerPoNo: true,
        styleNo: true,
        styleName: true,
        quantity: true,
        unitPrice: true,
        orderValue: true,
        currency: true,
        status: true,
        paymentTerms: true,
        incoterms: true,
        shipmentDate: true,
        deliveryDate: true,
        buyer: { select: { id: true, name: true } },
        commercialInvoices: {
          where: { status: { in: ACTIVE_COMMERCIAL_INVOICE_STATUSES as CommercialInvoiceStatus[] } },
          select: { id: true, invoiceNo: true, revisionNo: true, status: true },
          take: 1
        }
      },
      orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
      take: 300
    });
    return orders.map((order) => {
      const activeInvoice = order.commercialInvoices[0] ?? null;
      const quantity = toQuantityNumber(order.quantity);
      const unitPrice = order.unitPrice
        ? toQuantityNumber(order.unitPrice)
        : order.orderValue && quantity > 0
          ? roundQuantity(toQuantityNumber(order.orderValue) / quantity)
          : 0;
      return {
        id: order.id,
        orderNo: order.orderNo,
        buyerPoNo: order.buyerPoNo,
        styleNo: order.styleNo,
        styleName: order.styleName,
        styleLabel: order.styleName || order.styleNo || order.orderNo,
        quantity,
        unitPrice,
        currency: order.currency,
        status: order.status,
        paymentTerms: order.paymentTerms,
        incoterms: order.incoterms,
        shipmentDate: order.shipmentDate,
        deliveryDate: order.deliveryDate,
        buyerName: order.buyer.name,
        hasActiveInvoice: activeInvoice !== null,
        activeInvoice
      };
    });
  });
}

export type ShipmentPrintData = Awaited<ReturnType<typeof getShipmentPrintData>>;

export async function getShipmentPrintData(userId: string, workspaceId: string, shipmentId: string) {
  requireUuid(shipmentId, 'The shipment could not be found.');
  const access = await requireWorkflowAccess(userId, workspaceId, {
    permission: 'shipment.read',
    feature: INVOICE_FEATURE,
    mode: 'read'
  });
  return withTenant(workspaceId, userId, async (tx) => {
    const shipment = await tx.shipment.findFirst({
      where: { id: shipmentId, workspaceId },
      include: {
        order: {
          select: {
            id: true,
            orderNo: true,
            buyerPoNo: true,
            styleNo: true,
            styleName: true,
            description: true,
            quantity: true,
            currency: true,
            shipmentDate: true,
            paymentTerms: true,
            incoterms: true,
            buyer: {
              select: {
                id: true,
                code: true,
                name: true,
                countryCode: true,
                address: true,
                paymentTerms: true,
                incoterms: true
              }
            }
          }
        },
        allocations: {
          include: {
            productionOrder: {
              select: {
                id: true,
                productionOrderNo: true,
                quantity: true,
                factoryPoNo: true,
                factory: { select: { id: true, name: true } }
              }
            }
          },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }]
        },
        exceptions: {
          where: { status: 'APPROVED' },
          select: { id: true, productionOrderId: true, excessQuantity: true, reason: true, decidedAt: true }
        }
      }
    });
    if (!shipment) throw new NotFoundError('The shipment could not be found in this workspace.');
    const workspace = await tx.workspace.findFirst({
      where: { id: workspaceId },
      select: { name: true, legalName: true, countryCode: true }
    });
    const allocationSummary = summarizeShipmentAllocations(shipment.allocations);
    return {
      shipment,
      workspace: workspace ?? {
        name: access.workspace.name,
        legalName: access.workspace.legalName,
        countryCode: null
      },
      totals: {
        allocatedQuantity: allocationSummary.totalShippedQuantity,
        allocationCartons: allocationSummary.totalCartons,
        allocationCount: allocationSummary.allocationCount,
        productionOrderCount: allocationSummary.productionOrderCount,
        shipmentCartons: shipment.cartons ?? allocationSummary.totalCartons,
        cartonSource: shipment.cartons !== null ? 'SHIPMENT' : allocationSummary.totalCartons > 0 ? 'ALLOCATIONS' : 'NONE',
        approvedExceptionQuantity: roundQuantity(
          shipment.exceptions.reduce((sum, exception) => sum + toQuantityNumber(exception.excessQuantity), 0)
        )
      }
    };
  });
}

export function shipmentModeLabel(value: string): string {
  return value.charAt(0) + value.slice(1).toLowerCase();
}

export function agingBucketLabel(bucket: InvoiceAgingBucket): string {
  return invoiceAgingBucketLabel(bucket);
}
