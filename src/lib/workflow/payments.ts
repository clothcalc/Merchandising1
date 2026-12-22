import { Prisma, type PaymentMethod, type PaymentReceiptStatus } from '@prisma/client';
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
  requiredDate,
  requiredNumber,
  requireWorkflowAccess
} from './shared';
import { dateOnly, roundQuantity, toQuantityNumber } from './materials-calc';
import { todayInTimeZone } from './tna-calc';
import {
  computeInvoiceAging,
  computeInvoicePaymentSummary,
  invoiceAgingBucketLabel,
  summarizeInvoiceAging
} from './shipment-calc';

type Tx = Prisma.TransactionClient;

const PAYMENT_FEATURE = 'module.payments';

export const PAYMENT_METHODS: PaymentMethod[] = [
  'BANK_TRANSFER',
  'LC',
  'TT',
  'CHEQUE',
  'CASH',
  'OTHER'
];

export const PAYMENT_RECEIPT_STATUSES: PaymentReceiptStatus[] = ['DRAFT', 'CONFIRMED', 'CANCELLED'];

function normalizeDate(value: Date | string | null | undefined): Date | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return new Date(date.toISOString().slice(0, 10) + 'T00:00:00.000Z');
}

function dateString(value: Date | string | null | undefined): string | null {
  return dateOnly(value);
}

export async function requirePaymentAccess(
  userId: string,
  workspaceId: string,
  permission = 'payment_receipt.read',
  mode: 'read' | 'write' = 'read'
) {
  requireUuid(workspaceId, 'The workspace could not be found.');
  return requireWorkflowAccess(userId, workspaceId, {
    permission,
    feature: PAYMENT_FEATURE,
    mode
  });
}

const receiptCreateSchema = z.object({
  invoiceId: z.string().uuid('Select an invoice.'),
  receiptNo: optionalText(80, 'Receipt number'),
  amount: requiredNumber('Amount', { positive: true, max: 99999999999 }),
  currency: optionalCurrencyField,
  receivedDate: requiredDate('Received date'),
  method: z.enum(PAYMENT_METHODS as [PaymentMethod, ...PaymentMethod[]]).optional(),
  reference: optionalText(200, 'Reference'),
  bankName: optionalText(200, 'Bank name'),
  notes: optionalText(4000, 'Notes')
});

export type PaymentReceiptInput = z.input<typeof receiptCreateSchema>;

const receiptUpdateSchema = z.object({
  amount: requiredNumber('Amount', { positive: true, max: 99999999999 }).optional(),
  receivedDate: optionalText(20, 'Received date'),
  method: z.enum(PAYMENT_METHODS as [PaymentMethod, ...PaymentMethod[]]).optional(),
  reference: optionalText(200, 'Reference'),
  bankName: optionalText(200, 'Bank name'),
  notes: optionalText(4000, 'Notes')
});

export type PaymentReceiptUpdateInput = z.input<typeof receiptUpdateSchema>;

const receiptCancelSchema = z.object({
  cancelReason: requiredText(2000, 'Cancellation reason')
});

export type PaymentReceiptCancelInput = z.input<typeof receiptCancelSchema>;

async function ensureReceiptNumberAvailable(tx: Tx, workspaceId: string, receiptNo: string): Promise<void> {
  const existing = await tx.paymentReceipt.findFirst({
    where: { workspaceId, receiptNo },
    select: { id: true }
  });
  if (existing) {
    throw new ConflictError('Receipt number is already in use.', 'RECEIPT_NUMBER_TAKEN', {
      receiptNo: 'Receipt number is already in use.'
    });
  }
}

type InvoiceForPayment = {
  id: string;
  invoiceNo: string;
  status: string;
  currency: string;
  totalAmount: Prisma.Decimal;
  orderId: string;
  order: { orderNo: string; sourceInquiryId: string | null };
};

async function recomputeInvoiceStatus(
  tx: Tx,
  workspaceId: string,
  invoiceId: string
): Promise<{
  invoice: InvoiceForPayment;
  status: string;
  payments: ReturnType<typeof computeInvoicePaymentSummary>;
}> {
  const invoice = await tx.commercialInvoice.findFirst({
    where: { id: invoiceId, workspaceId },
    select: {
      id: true,
      invoiceNo: true,
      status: true,
      currency: true,
      totalAmount: true,
      orderId: true,
      order: { select: { orderNo: true, sourceInquiryId: true } }
    }
  });
  if (!invoice) throw new NotFoundError('The commercial invoice could not be found in this workspace.');
  const receipts = await tx.paymentReceipt.findMany({
    where: { workspaceId, invoiceId },
    select: { amount: true, status: true }
  });
  const summary = computeInvoicePaymentSummary(invoice.totalAmount, receipts);
  let nextStatus: string = invoice.status;
  if (invoice.status !== 'DRAFT' && invoice.status !== 'CANCELLED' && invoice.status !== 'SUPERSEDED') {
    if (summary.confirmedPaidAmount <= 0) nextStatus = 'ISSUED';
    else if (summary.outstandingAmount <= 0) nextStatus = 'PAID';
    else nextStatus = 'PARTIALLY_PAID';
    if (nextStatus !== invoice.status) {
      await tx.commercialInvoice.update({ where: { id: invoice.id }, data: { status: nextStatus as never } });
    }
  }
  return { invoice, status: nextStatus, payments: summary };
}

async function reservedAmountForInvoice(
  tx: Tx,
  workspaceId: string,
  invoiceId: string,
  excludeReceiptId?: string
): Promise<number> {
  const rows = await tx.paymentReceipt.findMany({
    where: {
      workspaceId,
      invoiceId,
      status: { in: ['DRAFT', 'CONFIRMED'] },
      ...(excludeReceiptId ? { id: { not: excludeReceiptId } } : {})
    },
    select: { amount: true }
  });
  return roundQuantity(rows.reduce((sum, row) => sum + toQuantityNumber(row.amount), 0));
}

export async function createPaymentReceipt(userId: string, workspaceId: string, input: PaymentReceiptInput) {
  await requirePaymentAccess(userId, workspaceId, 'payment_receipt.create', 'write');
  const parsed = receiptCreateSchema.safeParse(input);
  if (!parsed.success) throw new ValidationError('Please check the highlighted fields.', zodFieldErrors(parsed.error));
  const data = parsed.data;
  const receivedDate = normalizeDate(data.receivedDate);
  if (!receivedDate) {
    throw new ValidationError('Please check the highlighted fields.', { receivedDate: 'Enter a valid received date.' });
  }

  return withTenant(workspaceId, userId, async (tx) => {
    const invoice = await tx.commercialInvoice.findFirst({
      where: { id: data.invoiceId, workspaceId },
      include: { order: { select: { orderNo: true, sourceInquiryId: true } } }
    });
    if (!invoice) throw new NotFoundError('The commercial invoice could not be found in this workspace.');
    if (invoice.status === 'DRAFT' || invoice.status === 'CANCELLED' || invoice.status === 'SUPERSEDED') {
      throw new ConflictError(
        'Payment receipts can only be recorded against an issued commercial invoice.',
        'INVOICE_NOT_RECEIVABLE'
      );
    }
    if (invoice.status === 'PAID') {
      throw new ConflictError('This invoice is already fully paid.', 'INVOICE_ALREADY_PAID');
    }
    if (data.currency && data.currency !== invoice.currency) {
      throw new ValidationError('Please check the highlighted fields.', {
        currency: 'Receipt currency must match the invoice currency (' + invoice.currency + ').'
      });
    }
    const total = toQuantityNumber(invoice.totalAmount);
    const reserved = await reservedAmountForInvoice(tx, workspaceId, invoice.id);
    const amount = roundQuantity(data.amount);
    if (roundQuantity(reserved + amount) > total + 0.00005) {
      const remaining = Math.max(roundQuantity(total - reserved), 0);
      throw new ConflictError(
        'Payment receipt exceeds the invoice outstanding balance of ' + formatAmount(remaining) + ' ' + invoice.currency + '.',
        'RECEIPT_EXCEEDS_OUTSTANDING',
        { amount: 'Amount cannot exceed the remaining balance of ' + formatAmount(remaining) + '.' }
      );
    }
    let receiptNo: string;
    if (data.receiptNo && data.receiptNo.trim()) {
      receiptNo = data.receiptNo.trim().slice(0, 80);
      await ensureReceiptNumberAvailable(tx, workspaceId, receiptNo);
    } else {
      receiptNo = await nextReference(tx, workspaceId, 'payment_receipt', 'RCPT');
    }
    const receipt = await tx.paymentReceipt.create({
      data: {
        workspaceId,
        invoiceId: invoice.id,
        orderId: invoice.orderId,
        receiptNo,
        status: 'DRAFT',
        amount: new Prisma.Decimal(data.amount),
        currency: invoice.currency,
        receivedDate,
        method: data.method ?? 'BANK_TRANSFER',
        reference: data.reference ?? null,
        bankName: data.bankName ?? null,
        notes: data.notes ?? null,
        recordedBy: userId
      }
    });
    await logWorkflowEvent(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'workflow.payment_receipt_created',
      eventType: 'PAYMENT_RECEIPT_CREATED',
      title: 'Payment receipt ' + receipt.receiptNo + ' recorded for ' + invoice.invoiceNo,
      summary:
        invoice.order.orderNo + ' - ' + invoice.currency + ' ' + formatAmount(receipt.amount) +
        ' via ' + receipt.method + ' on ' + (dateString(receivedDate) ?? 'n/a'),
      inquiryId: invoice.order.sourceInquiryId,
      orderId: invoice.orderId,
      entityType: 'PAYMENT_RECEIPT',
      entityId: receipt.id,
      afterData: {
        receiptId: receipt.id,
        receiptNo: receipt.receiptNo,
        invoiceId: invoice.id,
        invoiceNo: invoice.invoiceNo,
        amount: formatAmount(receipt.amount),
        currency: receipt.currency,
        receivedDate: dateString(receivedDate),
        method: receipt.method,
        status: receipt.status
      }
    });
    return {
      id: receipt.id,
      receiptNo: receipt.receiptNo,
      status: receipt.status,
      amount: formatAmount(receipt.amount),
      invoiceStatus: invoice.status
    };
  });
}

export async function updatePaymentReceipt(
  userId: string,
  workspaceId: string,
  receiptId: string,
  input: PaymentReceiptUpdateInput
) {
  requireUuid(receiptId, 'The payment receipt could not be found.');
  await requirePaymentAccess(userId, workspaceId, 'payment_receipt.update', 'write');
  const parsed = receiptUpdateSchema.safeParse(input);
  if (!parsed.success) throw new ValidationError('Please check the highlighted fields.', zodFieldErrors(parsed.error));
  const data = parsed.data;

  return withTenant(workspaceId, userId, async (tx) => {
    const receipt = await tx.paymentReceipt.findFirst({
      where: { id: receiptId, workspaceId },
      include: {
        invoice: { select: { id: true, invoiceNo: true, status: true, totalAmount: true, currency: true, orderId: true } }
      }
    });
    if (!receipt) throw new NotFoundError('The payment receipt could not be found in this workspace.');
    if (receipt.status !== 'DRAFT') {
      throw new ConflictError('Only draft payment receipts can be edited.', 'RECEIPT_NOT_EDITABLE');
    }
    if (
      receipt.invoice.status !== 'ISSUED' &&
      receipt.invoice.status !== 'PARTIALLY_PAID'
    ) {
      throw new ConflictError(
        'This receipt belongs to an invoice that can no longer receive payments.',
        'INVOICE_NOT_RECEIVABLE'
      );
    }
    const update: Prisma.PaymentReceiptUncheckedUpdateInput = {};
    if (data.amount !== undefined) {
      const total = toQuantityNumber(receipt.invoice.totalAmount);
      const reserved = await reservedAmountForInvoice(tx, workspaceId, receipt.invoiceId, receipt.id);
      const amount = roundQuantity(data.amount);
      if (roundQuantity(reserved + amount) > total + 0.00005) {
        const remaining = Math.max(roundQuantity(total - reserved), 0);
        throw new ConflictError(
          'Payment receipt exceeds the invoice outstanding balance of ' + formatAmount(remaining) + ' ' + receipt.currency + '.',
          'RECEIPT_EXCEEDS_OUTSTANDING',
          { amount: 'Amount cannot exceed the remaining balance of ' + formatAmount(remaining) + '.' }
        );
      }
      update.amount = new Prisma.Decimal(data.amount);
    }
    if (data.receivedDate !== undefined) {
      const parsedDate = parseDateInput(data.receivedDate);
      if (!parsedDate) {
        throw new ValidationError('Please check the highlighted fields.', { receivedDate: 'Enter a valid received date.' });
      }
      update.receivedDate = parsedDate;
    }
    if (data.method !== undefined) update.method = data.method;
    if (data.reference !== undefined) update.reference = data.reference ?? null;
    if (data.bankName !== undefined) update.bankName = data.bankName ?? null;
    if (data.notes !== undefined) update.notes = data.notes ?? null;
    if (Object.keys(update).length === 0) {
      return { id: receipt.id, receiptNo: receipt.receiptNo, changed: false };
    }
    const updated = await tx.paymentReceipt.update({ where: { id: receipt.id }, data: update });
    await logWorkflowEvent(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'workflow.payment_receipt_updated',
      eventType: 'PAYMENT_RECEIPT_UPDATED',
      title: 'Payment receipt ' + receipt.receiptNo + ' updated',
      summary: receipt.invoice.invoiceNo + ' - ' + receipt.currency + ' ' + formatAmount(updated.amount),
      orderId: receipt.orderId,
      entityType: 'PAYMENT_RECEIPT',
      entityId: receipt.id,
      beforeData: {
        amount: formatAmount(receipt.amount),
        receivedDate: dateString(receipt.receivedDate),
        method: receipt.method,
        reference: receipt.reference,
        bankName: receipt.bankName
      },
      afterData: {
        amount: formatAmount(updated.amount),
        receivedDate: dateString(updated.receivedDate),
        method: updated.method,
        reference: updated.reference,
        bankName: updated.bankName
      }
    });
    return { id: updated.id, receiptNo: updated.receiptNo, changed: true };
  });
}

function parseDateInput(value: string | null | undefined): Date | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return null;
  return normalizeDate(parsed);
}

export async function confirmPaymentReceipt(userId: string, workspaceId: string, receiptId: string) {
  requireUuid(receiptId, 'The payment receipt could not be found.');
  await requirePaymentAccess(userId, workspaceId, 'payment_receipt.confirm', 'write');
  return withTenant(workspaceId, userId, async (tx) => {
    const receipt = await tx.paymentReceipt.findFirst({
      where: { id: receiptId, workspaceId },
      include: {
        invoice: {
          select: {
            id: true,
            invoiceNo: true,
            status: true,
            totalAmount: true,
            currency: true,
            orderId: true,
            order: { select: { orderNo: true, sourceInquiryId: true } }
          }
        }
      }
    });
    if (!receipt) throw new NotFoundError('The payment receipt could not be found in this workspace.');
    if (receipt.status !== 'DRAFT') {
      throw new ConflictError('Only draft payment receipts can be confirmed.', 'RECEIPT_NOT_DRAFT');
    }
    if (
      receipt.invoice.status === 'DRAFT' ||
      receipt.invoice.status === 'CANCELLED' ||
      receipt.invoice.status === 'SUPERSEDED'
    ) {
      throw new ConflictError(
        'This receipt belongs to an invoice that can no longer receive payments.',
        'INVOICE_NOT_RECEIVABLE'
      );
    }
    const confirmedRows = await tx.paymentReceipt.findMany({
      where: { workspaceId, invoiceId: receipt.invoiceId, status: 'CONFIRMED' },
      select: { amount: true }
    });
    const confirmedTotal = roundQuantity(
      confirmedRows.reduce((sum, row) => sum + toQuantityNumber(row.amount), 0)
    );
    const total = toQuantityNumber(receipt.invoice.totalAmount);
    const amount = toQuantityNumber(receipt.amount);
    if (roundQuantity(confirmedTotal + amount) > total + 0.00005) {
      const remaining = Math.max(roundQuantity(total - confirmedTotal), 0);
      throw new ConflictError(
        'Confirming this receipt would exceed the invoice total. Remaining balance is ' +
          formatAmount(remaining) + ' ' + receipt.currency + '.',
        'RECEIPT_EXCEEDS_OUTSTANDING',
        { amount: 'Amount cannot exceed the remaining balance of ' + formatAmount(remaining) + '.' }
      );
    }
    const updated = await tx.paymentReceipt.update({
      where: { id: receipt.id },
      data: {
        status: 'CONFIRMED',
        confirmedBy: userId,
        confirmedAt: new Date()
      }
    });
    const previousInvoiceStatus = receipt.invoice.status;
    const result = await recomputeInvoiceStatus(tx, workspaceId, receipt.invoiceId);
    await logWorkflowEvent(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'workflow.payment_receipt_confirmed',
      eventType: 'PAYMENT_RECEIPT_CONFIRMED',
      title: 'Payment receipt ' + receipt.receiptNo + ' confirmed',
      summary:
        receipt.invoice.order.orderNo + ' - ' + receipt.invoice.invoiceNo + ' received ' +
        receipt.currency + ' ' + formatAmount(receipt.amount) +
        '; invoice ' + previousInvoiceStatus + ' to ' + result.status,
      inquiryId: receipt.invoice.order.sourceInquiryId,
      orderId: receipt.orderId,
      entityType: 'PAYMENT_RECEIPT',
      entityId: receipt.id,
      beforeData: { status: receipt.status, invoiceStatus: previousInvoiceStatus },
      afterData: {
        status: updated.status,
        invoiceStatus: result.status,
        confirmedPaidAmount: formatAmount(result.payments.confirmedPaidAmount),
        outstandingAmount: formatAmount(result.payments.outstandingAmount)
      }
    });
    return {
      id: updated.id,
      receiptNo: updated.receiptNo,
      status: updated.status,
      invoiceId: receipt.invoiceId,
      invoiceStatus: result.status,
      confirmedPaidAmount: formatAmount(result.payments.confirmedPaidAmount),
      outstandingAmount: formatAmount(result.payments.outstandingAmount)
    };
  });
}

export async function cancelPaymentReceipt(
  userId: string,
  workspaceId: string,
  receiptId: string,
  input: PaymentReceiptCancelInput
) {
  requireUuid(receiptId, 'The payment receipt could not be found.');
  await requirePaymentAccess(userId, workspaceId, 'payment_receipt.cancel', 'write');
  const parsed = receiptCancelSchema.safeParse(input);
  if (!parsed.success) throw new ValidationError('Please check the highlighted fields.', zodFieldErrors(parsed.error));
  const data = parsed.data;
  return withTenant(workspaceId, userId, async (tx) => {
    const receipt = await tx.paymentReceipt.findFirst({
      where: { id: receiptId, workspaceId },
      include: {
        invoice: {
          select: {
            id: true,
            invoiceNo: true,
            status: true,
            totalAmount: true,
            currency: true,
            orderId: true,
            order: { select: { orderNo: true, sourceInquiryId: true } }
          }
        }
      }
    });
    if (!receipt) throw new NotFoundError('The payment receipt could not be found in this workspace.');
    if (receipt.status === 'CANCELLED') {
      throw new ConflictError('This payment receipt is already cancelled.', 'RECEIPT_ALREADY_CANCELLED');
    }
    const wasConfirmed = receipt.status === 'CONFIRMED';
    const updated = await tx.paymentReceipt.update({
      where: { id: receipt.id },
      data: {
        status: 'CANCELLED',
        cancelledAt: new Date(),
        cancelReason: data.cancelReason
      }
    });
    const previousInvoiceStatus = receipt.invoice.status;
    const result = wasConfirmed
      ? await recomputeInvoiceStatus(tx, workspaceId, receipt.invoiceId)
      : null;
    await logWorkflowEvent(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'workflow.payment_receipt_cancelled',
      eventType: 'PAYMENT_RECEIPT_CANCELLED',
      title: 'Payment receipt ' + receipt.receiptNo + ' cancelled',
      summary:
        receipt.invoice.order.orderNo + ' - ' + receipt.invoice.invoiceNo + ': ' + data.cancelReason +
        (result ? '; invoice ' + previousInvoiceStatus + ' to ' + result.status : ''),
      inquiryId: receipt.invoice.order.sourceInquiryId,
      orderId: receipt.orderId,
      entityType: 'PAYMENT_RECEIPT',
      entityId: receipt.id,
      beforeData: { status: receipt.status, invoiceStatus: previousInvoiceStatus },
      afterData: {
        status: updated.status,
        cancelReason: updated.cancelReason,
        invoiceStatus: result?.status ?? previousInvoiceStatus
      }
    });
    return {
      id: updated.id,
      receiptNo: updated.receiptNo,
      status: updated.status,
      invoiceId: receipt.invoiceId,
      invoiceStatus: result?.status ?? previousInvoiceStatus
    };
  });
}

export type PaymentReceiptListFilters = {
  status?: string | null;
  search?: string | null;
  invoiceId?: string | null;
  orderId?: string | null;
  limit?: number;
};

export async function listPaymentReceipts(
  userId: string,
  workspaceId: string,
  filters: PaymentReceiptListFilters = {}
) {
  await requirePaymentAccess(userId, workspaceId, 'payment_receipt.read');
  if (filters.invoiceId) requireUuid(filters.invoiceId, 'The commercial invoice could not be found.');
  if (filters.orderId) requireUuid(filters.orderId, 'The order could not be found.');
  const statusRaw = (filters.status ?? '').toUpperCase();
  const status = (PAYMENT_RECEIPT_STATUSES as string[]).includes(statusRaw)
    ? (statusRaw as PaymentReceiptStatus)
    : null;
  const search = (filters.search ?? '').trim().slice(0, 100);
  const limit = Math.min(Math.max(filters.limit ?? 200, 1), 500);
  return withTenant(workspaceId, userId, async (tx) => {
    const rows = await tx.paymentReceipt.findMany({
      where: {
        workspaceId,
        ...(status ? { status } : {}),
        ...(filters.invoiceId ? { invoiceId: filters.invoiceId } : {}),
        ...(filters.orderId ? { orderId: filters.orderId } : {}),
        ...(search
          ? {
              OR: [
                { receiptNo: { contains: search, mode: 'insensitive' } },
                { reference: { contains: search, mode: 'insensitive' } },
                { bankName: { contains: search, mode: 'insensitive' } },
                { invoice: { invoiceNo: { contains: search, mode: 'insensitive' } } },
                { order: { orderNo: { contains: search, mode: 'insensitive' } } },
                { order: { buyer: { name: { contains: search, mode: 'insensitive' } } } }
              ]
            }
          : {})
      },
      include: {
        invoice: {
          select: {
            id: true,
            invoiceNo: true,
            status: true,
            totalAmount: true,
            currency: true,
            dueDate: true
          }
        },
        order: {
          select: {
            id: true,
            orderNo: true,
            buyer: { select: { id: true, name: true } }
          }
        }
      },
      orderBy: [{ receivedDate: 'desc' }, { createdAt: 'desc' }],
      take: limit
    });
    const confirmedAmount = roundQuantity(
      rows
        .filter((row) => row.status === 'CONFIRMED')
        .reduce((sum, row) => sum + toQuantityNumber(row.amount), 0)
    );
    const draftAmount = roundQuantity(
      rows
        .filter((row) => row.status === 'DRAFT')
        .reduce((sum, row) => sum + toQuantityNumber(row.amount), 0)
    );
    return {
      items: rows,
      total: rows.length,
      summary: {
        total: rows.length,
        draft: rows.filter((row) => row.status === 'DRAFT').length,
        confirmed: rows.filter((row) => row.status === 'CONFIRMED').length,
        cancelled: rows.filter((row) => row.status === 'CANCELLED').length,
        confirmedAmount,
        draftAmount
      }
    };
  });
}

export async function getPaymentsOverview(userId: string, workspaceId: string) {
  const access = await requirePaymentAccess(userId, workspaceId, 'payment_receipt.read');
  const today = todayInTimeZone(access.workspace.timezone);
  return withTenant(workspaceId, userId, async (tx) => {
    const invoices = await tx.commercialInvoice.findMany({
      where: {
        workspaceId,
        status: { in: ['ISSUED', 'PARTIALLY_PAID', 'PAID'] }
      },
      include: {
        receipts: { select: { amount: true, status: true } },
        order: {
          select: {
            id: true,
            orderNo: true,
            buyer: { select: { id: true, name: true } }
          }
        }
      },
      orderBy: [{ dueDate: 'asc' }, { createdAt: 'asc' }]
    });
    const aging = summarizeInvoiceAging(
      invoices.map((invoice) => ({
        totalAmount: invoice.totalAmount,
        receipts: invoice.receipts,
        dueDate: invoice.dueDate,
        status: invoice.status
      })),
      today
    );
    const rows = invoices.map((invoice) => {
      const payments = computeInvoicePaymentSummary(invoice.totalAmount, invoice.receipts);
      const agingState =
        invoice.status === 'ISSUED' || invoice.status === 'PARTIALLY_PAID'
          ? computeInvoiceAging(invoice.dueDate, payments.outstandingAmount, today)
          : { dueDate: dateString(invoice.dueDate), overdueDays: 0, isOverdue: false, bucket: 'CURRENT' as const };
      return {
        id: invoice.id,
        invoiceNo: invoice.invoiceNo,
        revisionNo: invoice.revisionNo,
        status: invoice.status,
        currency: invoice.currency,
        totalAmount: toQuantityNumber(invoice.totalAmount),
        issueDate: dateString(invoice.issueDate),
        dueDate: dateString(invoice.dueDate),
        orderId: invoice.orderId,
        orderNo: invoice.order.orderNo,
        buyerName: invoice.order.buyer.name,
        payments,
        aging: agingState,
        agingLabel: invoiceAgingBucketLabel(agingState.bucket)
      };
    });
    const recentReceipts = await tx.paymentReceipt.findMany({
      where: { workspaceId },
      include: {
        invoice: { select: { id: true, invoiceNo: true } },
        order: {
          select: {
            id: true,
            orderNo: true,
            buyer: { select: { name: true } }
          }
        }
      },
      orderBy: [{ receivedDate: 'desc' }, { createdAt: 'desc' }],
      take: 20
    });
    const [draftReceipts, confirmedReceipts, cancelledReceipts, confirmedAmountAgg, draftAmountAgg] =
      await Promise.all([
        tx.paymentReceipt.count({ where: { workspaceId, status: 'DRAFT' } }),
        tx.paymentReceipt.count({ where: { workspaceId, status: 'CONFIRMED' } }),
        tx.paymentReceipt.count({ where: { workspaceId, status: 'CANCELLED' } }),
        tx.paymentReceipt.aggregate({
          where: { workspaceId, status: 'CONFIRMED' },
          _sum: { amount: true }
        }),
        tx.paymentReceipt.aggregate({
          where: { workspaceId, status: 'DRAFT' },
          _sum: { amount: true }
        })
      ]);
    return {
      today,
      summary: {
        invoicedTotal: roundQuantity(invoices.reduce((sum, invoice) => sum + toQuantityNumber(invoice.totalAmount), 0)),
        outstandingTotal: aging.outstandingTotal,
        overdueInvoiceCount: aging.overdueInvoiceCount,
        overdueAmount: aging.overdueAmount,
        confirmedReceiptAmount: toQuantityNumber(confirmedAmountAgg._sum.amount),
        draftReceiptAmount: toQuantityNumber(draftAmountAgg._sum.amount),
        receiptCounts: {
          draft: draftReceipts,
          confirmed: confirmedReceipts,
          cancelled: cancelledReceipts
        }
      },
      aging: {
        ...aging,
        buckets: aging.buckets.map((bucket) => ({
          ...bucket,
          label: invoiceAgingBucketLabel(bucket.bucket)
        }))
      },
      invoices: rows,
      recentReceipts
    };
  });
}

export function paymentMethodLabel(value: string): string {
  switch (value) {
    case 'BANK_TRANSFER':
      return 'Bank transfer';
    case 'LC':
      return 'Letter of credit';
    case 'TT':
      return 'Telegraphic transfer';
    case 'CHEQUE':
      return 'Cheque';
    case 'CASH':
      return 'Cash';
    case 'OTHER':
      return 'Other';
    default:
      return value;
  }
}
