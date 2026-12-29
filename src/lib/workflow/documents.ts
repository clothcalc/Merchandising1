import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { Prisma } from 'gmms-prisma-sqlite';
import { withTenant } from '../prisma';
import { ConflictError, NotFoundError, PermissionError, ValidationError } from '../errors';
import { zodFieldErrors } from '../validation';
import { optionalText, requiredText } from '../crm/shared';
import { requireUuid } from '../team/shared';
import {
  logWorkflowEvent,
  requireWorkflowAccess,
  type WorkflowAccessMode
} from './shared';
import { approvalFeatureForType } from './materials-calc';
import { enforceStorageLimit, syncStorageUsage } from './storage';

export type DocumentTargetType =
  | 'INQUIRY'
  | 'ORDER'
  | 'QUOTATION'
  | 'COSTING_VERSION'
  | 'TNA_ACTIVITY'
  | 'FOLLOW_UP'
  | 'SAMPLE'
  | 'LAB_DIP'
  | 'LAB_DIP_ROUND'
  | 'FABRIC_BOOKING'
  | 'TRIM_BOOKING'
  | 'APPROVAL_REQUEST'
  | 'QUALITY_INSPECTION'
  | 'QUALITY_DEFECT'
  | 'PRODUCTION_REPORT'
  | 'SHIPMENT'
  | 'COMMERCIAL_INVOICE'
  | 'PAYMENT_RECEIPT';

export const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024;

export type DocumentUploadInput = {
  targetType: DocumentTargetType;
  targetId: string;
  title: string;
  category: string;
  description?: string | null;
  isConfidential?: boolean;
  fileName: string;
  mimeType?: string | null;
  content: Uint8Array | ArrayBuffer | Buffer;
  changeNote?: string | null;
};

const uploadSchema = z.object({
  targetType: z.enum([
    'INQUIRY',
    'ORDER',
    'QUOTATION',
    'COSTING_VERSION',
    'TNA_ACTIVITY',
    'FOLLOW_UP',
    'SAMPLE',
    'LAB_DIP',
    'LAB_DIP_ROUND',
    'FABRIC_BOOKING',
    'TRIM_BOOKING',
    'APPROVAL_REQUEST',
    'QUALITY_INSPECTION',
    'QUALITY_DEFECT',
    'PRODUCTION_REPORT',
    'SHIPMENT',
    'COMMERCIAL_INVOICE',
    'PAYMENT_RECEIPT'
  ]),
  targetId: z.string().uuid('Select a valid linked record.'),
  title: requiredText(200, 'Document title'),
  category: requiredText(60, 'Document category').transform((value) => value.toUpperCase()),
  description: optionalText(2000, 'Description'),
  isConfidential: z.boolean().optional(),
  fileName: requiredText(255, 'File name'),
  mimeType: optionalText(160, 'File type'),
  changeNote: optionalText(1000, 'Change note')
});

const versionSchema = z.object({
  fileName: requiredText(255, 'File name'),
  mimeType: optionalText(160, 'File type'),
  changeNote: optionalText(1000, 'Change note')
});

const ALLOWED_EXTENSIONS = new Set([
  'pdf', 'png', 'jpg', 'jpeg', 'webp', 'gif', 'txt', 'csv', 'xls', 'xlsx', 'doc', 'docx', 'zip', 'ai', 'psd', 'dxf', 'svg'
]);

function sanitizeFileName(name: string): string {
  const base = name.replace(/\\/g, '/').split('/').pop() ?? 'document';
  // Strip control characters and path-style traversal characters.
  const cleaned = base.replace(/[\u0000-\u001f\u007f<>:"|?*]/g, '_').trim();
  return cleaned.slice(0, 255) || 'document';
}

function mimeFromFileName(fileName: string): string {
  const extension = fileName.toLowerCase().split('.').pop() ?? '';
  switch (extension) {
    case 'pdf':
      return 'application/pdf';
    case 'png':
      return 'image/png';
    case 'jpg':
    case 'jpeg':
      return 'image/jpeg';
    case 'webp':
      return 'image/webp';
    case 'csv':
      return 'text/csv';
    case 'txt':
      return 'text/plain';
    case 'xlsx':
      return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    case 'xls':
      return 'application/vnd.ms-excel';
    case 'docx':
      return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    case 'doc':
      return 'application/msword';
    case 'zip':
      return 'application/zip';
    default:
      return 'application/octet-stream';
  }
}

function validateFile(fileName: string, mimeType: string | null, content: Uint8Array) {
  const extension = fileName.toLowerCase().split('.').pop() ?? '';
  if (!ALLOWED_EXTENSIONS.has(extension)) {
    throw new ValidationError('This file type is not allowed. Upload a document, image or archive file.', {
      file: 'Allowed types: pdf, office documents, csv, txt, images, zip or design files.'
    });
  }
  if (content.byteLength === 0) {
    throw new ValidationError('The uploaded file is empty.', { file: 'Choose a non-empty file.' });
  }
  if (content.byteLength > MAX_DOCUMENT_BYTES) {
    throw new ValidationError('The uploaded file is larger than the 10 MB single-file limit.', {
      file: 'Choose a file no larger than 10 MB.'
    });
  }
  if (mimeType && /^(application\/x-msdownload|application\/x-executable|text\/html|application\/javascript)/i.test(mimeType)) {
    throw new ValidationError('This file type is not allowed.', { file: 'Choose a document, image or archive file.' });
  }
}

async function resolveTarget(
  tx: Prisma.TransactionClient,
  workspaceId: string,
  targetType: DocumentTargetType,
  targetId: string
): Promise<{
  feature: string;
  inquiryId: string | null;
  orderId: string | null;
  entityType: string;
}> {
  if (targetType === 'INQUIRY') {
    const inquiry = await tx.inquiry.findFirst({ where: { id: targetId, workspaceId }, select: { id: true } });
    if (!inquiry) throw new NotFoundError('The linked inquiry could not be found in this workspace.');
    return { feature: 'module.inquiry', inquiryId: inquiry.id, orderId: null, entityType: 'INQUIRY' };
  }
  if (targetType === 'ORDER') {
    const order = await tx.order.findFirst({ where: { id: targetId, workspaceId }, select: { id: true } });
    if (!order) throw new NotFoundError('The linked order could not be found in this workspace.');
    return { feature: 'module.orders', inquiryId: null, orderId: order.id, entityType: 'ORDER' };
  }
  if (targetType === 'QUOTATION') {
    const quotation = await tx.quotation.findFirst({
      where: { id: targetId, workspaceId },
      select: { id: true, inquiryId: true }
    });
    if (!quotation) throw new NotFoundError('The linked quotation could not be found in this workspace.');
    return { feature: 'module.quotation', inquiryId: quotation.inquiryId, orderId: null, entityType: 'QUOTATION' };
  }
  if (targetType === 'TNA_ACTIVITY') {
    const activity = await tx.tnaActivity.findFirst({
      where: { id: targetId, workspaceId },
      select: { id: true, orderId: true, order: { select: { sourceInquiryId: true } } }
    });
    if (!activity) throw new NotFoundError('The linked T&A activity could not be found in this workspace.');
    return {
      feature: 'module.tna',
      inquiryId: activity.order.sourceInquiryId,
      orderId: activity.orderId,
      entityType: 'TNA_ACTIVITY'
    };
  }
  if (targetType === 'FOLLOW_UP') {
    const entry = await tx.followUpEntry.findFirst({
      where: { id: targetId, workspaceId },
      select: { id: true, orderId: true, order: { select: { sourceInquiryId: true } } }
    });
    if (!entry) throw new NotFoundError('The linked follow-up entry could not be found in this workspace.');
    return {
      feature: 'module.tna',
      inquiryId: entry.order.sourceInquiryId,
      orderId: entry.orderId,
      entityType: 'FOLLOW_UP'
    };
  }
  if (targetType === 'SAMPLE') {
    const sample = await tx.sample.findFirst({
      where: { id: targetId, workspaceId },
      select: { id: true, orderId: true, order: { select: { sourceInquiryId: true } } }
    });
    if (!sample) throw new NotFoundError('The linked sample could not be found in this workspace.');
    return {
      feature: 'module.samples',
      inquiryId: sample.order.sourceInquiryId,
      orderId: sample.orderId,
      entityType: 'SAMPLE'
    };
  }
  if (targetType === 'LAB_DIP') {
    const labDip = await tx.labDip.findFirst({
      where: { id: targetId, workspaceId },
      select: { id: true, orderId: true, order: { select: { sourceInquiryId: true } } }
    });
    if (!labDip) throw new NotFoundError('The linked lab dip could not be found in this workspace.');
    return {
      feature: 'module.materials',
      inquiryId: labDip.order.sourceInquiryId,
      orderId: labDip.orderId,
      entityType: 'LAB_DIP'
    };
  }
  if (targetType === 'LAB_DIP_ROUND') {
    const round = await tx.labDipRound.findFirst({
      where: { id: targetId, workspaceId },
      select: {
        id: true,
        labDip: { select: { orderId: true, order: { select: { sourceInquiryId: true } } } }
      }
    });
    if (!round) throw new NotFoundError('The linked lab dip round could not be found in this workspace.');
    return {
      feature: 'module.materials',
      inquiryId: round.labDip.order.sourceInquiryId,
      orderId: round.labDip.orderId,
      entityType: 'LAB_DIP_ROUND'
    };
  }
  if (targetType === 'FABRIC_BOOKING') {
    const booking = await tx.fabricBooking.findFirst({
      where: { id: targetId, workspaceId },
      select: { id: true, orderId: true, order: { select: { sourceInquiryId: true } } }
    });
    if (!booking) throw new NotFoundError('The linked fabric booking could not be found in this workspace.');
    return {
      feature: 'module.materials',
      inquiryId: booking.order.sourceInquiryId,
      orderId: booking.orderId,
      entityType: 'FABRIC_BOOKING'
    };
  }
  if (targetType === 'TRIM_BOOKING') {
    const booking = await tx.trimBooking.findFirst({
      where: { id: targetId, workspaceId },
      select: { id: true, orderId: true, order: { select: { sourceInquiryId: true } } }
    });
    if (!booking) throw new NotFoundError('The linked trim booking could not be found in this workspace.');
    return {
      feature: 'module.materials',
      inquiryId: booking.order.sourceInquiryId,
      orderId: booking.orderId,
      entityType: 'TRIM_BOOKING'
    };
  }
  if (targetType === 'QUALITY_INSPECTION') {
    const inspection = await tx.qualityInspection.findFirst({
      where: { id: targetId, workspaceId },
      select: { id: true, orderId: true, order: { select: { sourceInquiryId: true } } }
    });
    if (!inspection) throw new NotFoundError('The linked quality inspection could not be found in this workspace.');
    return {
      feature: 'module.quality',
      inquiryId: inspection.order.sourceInquiryId,
      orderId: inspection.orderId,
      entityType: 'QUALITY_INSPECTION'
    };
  }
  if (targetType === 'QUALITY_DEFECT') {
    const defect = await tx.qualityDefect.findFirst({
      where: { id: targetId, workspaceId },
      select: { id: true, orderId: true, order: { select: { sourceInquiryId: true } } }
    });
    if (!defect) throw new NotFoundError('The linked quality defect could not be found in this workspace.');
    return {
      feature: 'module.quality',
      inquiryId: defect.order.sourceInquiryId,
      orderId: defect.orderId,
      entityType: 'QUALITY_DEFECT'
    };
  }
  if (targetType === 'PRODUCTION_REPORT') {
    const report = await tx.productionDailyReport.findFirst({
      where: { id: targetId, workspaceId },
      select: { id: true, orderId: true, order: { select: { sourceInquiryId: true } } }
    });
    if (!report) throw new NotFoundError('The linked production report could not be found in this workspace.');
    return {
      feature: 'module.production',
      inquiryId: report.order.sourceInquiryId,
      orderId: report.orderId,
      entityType: 'PRODUCTION_REPORT'
    };
  }
  if (targetType === 'SHIPMENT') {
    const shipment = await tx.shipment.findFirst({
      where: { id: targetId, workspaceId },
      select: { id: true, orderId: true, order: { select: { sourceInquiryId: true } } }
    });
    if (!shipment) throw new NotFoundError('The linked shipment could not be found in this workspace.');
    return {
      feature: 'module.shipment',
      inquiryId: shipment.order.sourceInquiryId,
      orderId: shipment.orderId,
      entityType: 'SHIPMENT'
    };
  }
  if (targetType === 'COMMERCIAL_INVOICE') {
    const invoice = await tx.commercialInvoice.findFirst({
      where: { id: targetId, workspaceId },
      select: { id: true, orderId: true, order: { select: { sourceInquiryId: true } } }
    });
    if (!invoice) throw new NotFoundError('The linked commercial invoice could not be found in this workspace.');
    return {
      feature: 'module.shipment',
      inquiryId: invoice.order.sourceInquiryId,
      orderId: invoice.orderId,
      entityType: 'COMMERCIAL_INVOICE'
    };
  }
  if (targetType === 'PAYMENT_RECEIPT') {
    const receipt = await tx.paymentReceipt.findFirst({
      where: { id: targetId, workspaceId },
      select: { id: true, orderId: true, order: { select: { sourceInquiryId: true } } }
    });
    if (!receipt) throw new NotFoundError('The linked payment receipt could not be found in this workspace.');
    return {
      feature: 'module.payments',
      inquiryId: receipt.order.sourceInquiryId,
      orderId: receipt.orderId,
      entityType: 'PAYMENT_RECEIPT'
    };
  }
  if (targetType === 'APPROVAL_REQUEST') {
    const request = await tx.approvalRequest.findFirst({
      where: { id: targetId, workspaceId },
      select: { id: true, orderId: true, type: true, order: { select: { sourceInquiryId: true } } }
    });
    if (!request) throw new NotFoundError('The linked approval request could not be found in this workspace.');
    return {
      feature: approvalFeatureForType(request.type),
      inquiryId: request.order.sourceInquiryId,
      orderId: request.orderId,
      entityType: 'APPROVAL_REQUEST'
    };
  }
  const version = await tx.costingVersion.findFirst({
    where: { id: targetId, workspaceId },
    include: { sheet: { select: { inquiryId: true } } }
  });
  if (!version) throw new NotFoundError('The linked costing version could not be found in this workspace.');
  return { feature: 'module.costing', inquiryId: version.sheet.inquiryId, orderId: null, entityType: 'COSTING_VERSION' };
}

export type DocumentView = {
  id: string;
  title: string;
  category: string;
  description: string | null;
  isConfidential: boolean;
  createdBy: string | null;
  createdAt: Date;
  updatedAt: Date;
  latestVersion: {
    id: string;
    versionNo: number;
    fileName: string;
    mimeType: string;
    sizeBytes: number;
    uploadedAt: Date;
    uploadedBy: string | null;
  } | null;
  versionCount: number;
};

export async function uploadDocument(userId: string, workspaceId: string, input: DocumentUploadInput) {
  requireUuid(workspaceId, 'The workspace could not be found.');
  const parsed = uploadSchema.safeParse(input);
  if (!parsed.success) {
    throw new ValidationError('Please check the highlighted fields.', zodFieldErrors(parsed.error));
  }
  const data = parsed.data;
  const content = input.content instanceof Uint8Array ? input.content : new Uint8Array(input.content);
  const fileName = sanitizeFileName(data.fileName);
  const mimeType = data.mimeType?.trim().slice(0, 160) || mimeFromFileName(fileName);
  validateFile(fileName, mimeType, content);
  const checksum = createHash('sha256').update(content).digest('hex');

  return withTenant(workspaceId, userId, async (tx) => {
    const target = await resolveTarget(tx, workspaceId, data.targetType, data.targetId);
    const access = await requireWorkflowAccess(userId, workspaceId, {
      permission: 'document.upload',
      feature: target.feature,
      mode: 'write'
    });
    await enforceStorageLimit(tx, workspaceId, access.entitlement.features, content.byteLength);
    const document = await tx.document.create({
      data: {
        workspaceId,
        category: data.category,
        title: data.title,
        description: data.description,
        isConfidential: data.isConfidential ?? false,
        createdBy: userId
      }
    });
    const version = await tx.documentVersion.create({
      data: {
        workspaceId,
        documentId: document.id,
        versionNo: 1,
        fileName,
        originalFileName: data.fileName.slice(0, 255),
        mimeType,
        sizeBytes: BigInt(content.byteLength),
        storageKey: 'workspace/' + workspaceId + '/documents/' + document.id + '/v1',
        checksumSha256: checksum,
        content: Buffer.from(content),
        uploadedBy: userId,
        changeNote: data.changeNote ?? 'Initial upload'
      }
    });
    await tx.documentLink.create({
      data: {
        workspaceId,
        documentId: document.id,
        targetType: data.targetType,
        targetId: data.targetId,
        linkedBy: userId
      }
    });
    await syncStorageUsage(tx, workspaceId);
    await logWorkflowEvent(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'workflow.document_uploaded',
      eventType: 'DOCUMENT_UPLOADED',
      title: 'Document uploaded: ' + document.title,
      summary: fileName + ' (' + content.byteLength + ' bytes) linked to ' + data.targetType.toLowerCase(),
      inquiryId: target.inquiryId,
      orderId: target.orderId,
      entityType: document.isConfidential ? 'DOCUMENT_CONFIDENTIAL' : 'DOCUMENT',
      entityId: document.id,
      afterData: {
        documentId: document.id,
        versionId: version.id,
        targetType: data.targetType,
        targetId: data.targetId,
        category: document.category,
        fileName,
        sizeBytes: content.byteLength,
        checksumSha256: checksum
      }
    });
    return { id: document.id, versionId: version.id };
  });
}

export async function addDocumentVersion(
  userId: string,
  workspaceId: string,
  documentId: string,
  input: {
    fileName: string;
    mimeType?: string | null;
    content: Uint8Array | ArrayBuffer | Buffer;
    changeNote?: string | null;
  }
) {
  requireUuid(workspaceId, 'The workspace could not be found.');
  requireUuid(documentId, 'The document could not be found.');
  const parsed = versionSchema.safeParse(input);
  if (!parsed.success) throw new ValidationError('Please check the highlighted fields.', zodFieldErrors(parsed.error));
  const data = parsed.data;
  const content = input.content instanceof Uint8Array ? input.content : new Uint8Array(input.content);
  const fileName = sanitizeFileName(data.fileName);
  const mimeType = data.mimeType?.trim().slice(0, 160) || mimeFromFileName(fileName);
  validateFile(fileName, mimeType, content);
  const checksum = createHash('sha256').update(content).digest('hex');

  return withTenant(workspaceId, userId, async (tx) => {
    const document = await tx.document.findFirst({
      where: { id: documentId, workspaceId },
      include: { links: { orderBy: { linkedAt: 'desc' } }, versions: { orderBy: { versionNo: 'desc' }, take: 1 } }
    });
    if (!document) throw new NotFoundError('The document could not be found in this workspace.');
    const link = document.links[0];
    let feature = 'module.inquiry';
    let inquiryId: string | null = null;
    let orderId: string | null = null;
    if (link) {
      const target = await resolveTarget(tx, workspaceId, link.targetType as DocumentTargetType, link.targetId);
      feature = target.feature;
      inquiryId = target.inquiryId;
      orderId = target.orderId;
    }
    const access = await requireWorkflowAccess(userId, workspaceId, {
      permission: 'document.upload',
      feature,
      mode: 'write'
    });
    await enforceStorageLimit(tx, workspaceId, access.entitlement.features, content.byteLength);
    const nextVersionNo = (document.versions[0]?.versionNo ?? 0) + 1;
    const version = await tx.documentVersion.create({
      data: {
        workspaceId,
        documentId: document.id,
        versionNo: nextVersionNo,
        fileName,
        originalFileName: data.fileName.slice(0, 255),
        mimeType,
        sizeBytes: BigInt(content.byteLength),
        storageKey: 'workspace/' + workspaceId + '/documents/' + document.id + '/v' + nextVersionNo,
        checksumSha256: checksum,
        content: Buffer.from(content),
        uploadedBy: userId,
        changeNote: data.changeNote ?? 'New version'
      }
    });
    await tx.document.update({ where: { id: document.id }, data: { updatedAt: new Date() } });
    await syncStorageUsage(tx, workspaceId);
    await logWorkflowEvent(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'workflow.document_version_uploaded',
      eventType: 'DOCUMENT_VERSION_UPLOADED',
      title: 'Document version ' + nextVersionNo + ' uploaded',
      summary: document.title + ' — ' + fileName,
      inquiryId,
      orderId,
      entityType: link?.targetType ?? 'DOCUMENT',
      entityId: link?.targetId ?? document.id,
      afterData: {
        documentId: document.id,
        versionId: version.id,
        versionNo: nextVersionNo,
        fileName,
        sizeBytes: content.byteLength,
        checksumSha256: checksum
      }
    });
    return { documentId: document.id, versionId: version.id, versionNo: nextVersionNo };
  });
}

export async function listDocumentsForTarget(
  userId: string,
  workspaceId: string,
  targetType: DocumentTargetType,
  targetId: string
): Promise<DocumentView[]> {
  requireUuid(workspaceId, 'The workspace could not be found.');
  requireUuid(targetId, 'The linked record could not be found.');
  return withTenant(workspaceId, userId, async (tx) => {
    const target = await resolveTarget(tx, workspaceId, targetType, targetId);
    const access = await requireWorkflowAccess(userId, workspaceId, {
      permission: 'document.read',
      feature: target.feature,
      mode: 'read'
    });
    const links = await tx.documentLink.findMany({
      where: { workspaceId, targetType, targetId },
      include: {
        document: {
          include: {
            versions: { orderBy: { versionNo: 'desc' } }
          }
        }
      },
      orderBy: { linkedAt: 'desc' }
    });
    const canSeeConfidential = access.permissions.has('document.manage_access');
    const views: DocumentView[] = [];
    for (const link of links) {
      const doc = link.document;
      if (doc.isConfidential && !canSeeConfidential && doc.createdBy !== userId) continue;
      const latest = doc.versions[0];
      views.push({
        id: doc.id,
        title: doc.title,
        category: doc.category,
        description: doc.description,
        isConfidential: doc.isConfidential,
        createdBy: doc.createdBy,
        createdAt: doc.createdAt,
        updatedAt: doc.updatedAt,
        versionCount: doc.versions.length,
        latestVersion: latest
          ? {
              id: latest.id,
              versionNo: latest.versionNo,
              fileName: latest.fileName,
              mimeType: latest.mimeType,
              sizeBytes: Number(latest.sizeBytes),
              uploadedAt: latest.uploadedAt,
              uploadedBy: latest.uploadedBy
            }
          : null
      });
    }
    return views;
  });
}

export async function getDocumentContent(
  userId: string,
  workspaceId: string,
  documentId: string,
  versionNo?: number
) {
  requireUuid(workspaceId, 'The workspace could not be found.');
  requireUuid(documentId, 'The document could not be found.');
  return withTenant(workspaceId, userId, async (tx) => {
    const document = await tx.document.findFirst({
      where: { id: documentId, workspaceId },
      include: {
        links: { orderBy: { linkedAt: 'desc' }, take: 1 },
        versions: {
          where: versionNo ? { versionNo } : undefined,
          orderBy: { versionNo: 'desc' },
          take: 1
        }
      }
    });
    if (!document) throw new NotFoundError('The document could not be found in this workspace.');
    const link = document.links[0];
    const target = link
      ? await resolveTarget(tx, workspaceId, link.targetType as DocumentTargetType, link.targetId)
      : { feature: 'module.inquiry', inquiryId: null, orderId: null, entityType: 'DOCUMENT' };
    const access = await requireWorkflowAccess(userId, workspaceId, {
      permission: 'document.download',
      feature: target.feature,
      mode: 'read'
    });
    if (document.isConfidential && !access.permissions.has('document.manage_access') && document.createdBy !== userId) {
      throw new PermissionError('This confidential document is restricted to roles with document access management.');
    }
    const version = document.versions[0];
    if (!version || !version.content) throw new NotFoundError('The requested document version has no stored file.');
    return {
      documentId: document.id,
      title: document.title,
      versionNo: version.versionNo,
      fileName: version.fileName,
      mimeType: version.mimeType,
      sizeBytes: Number(version.sizeBytes),
      checksumSha256: version.checksumSha256,
      uploadedAt: version.uploadedAt,
      content: Buffer.from(version.content)
    };
  });
}

export async function listDocumentVersions(userId: string, workspaceId: string, documentId: string) {
  requireUuid(workspaceId, 'The workspace could not be found.');
  requireUuid(documentId, 'The document could not be found.');
  return withTenant(workspaceId, userId, async (tx) => {
    const document = await tx.document.findFirst({
      where: { id: documentId, workspaceId },
      include: { links: { take: 1 } }
    });
    if (!document) throw new NotFoundError('The document could not be found in this workspace.');
    const link = document.links[0];
    const target = link
      ? await resolveTarget(tx, workspaceId, link.targetType as DocumentTargetType, link.targetId)
      : { feature: 'module.inquiry', inquiryId: null, orderId: null, entityType: 'DOCUMENT' };
    const access = await requireWorkflowAccess(userId, workspaceId, {
      permission: 'document.read',
      feature: target.feature,
      mode: 'read'
    });
    if (document.isConfidential && !access.permissions.has('document.manage_access') && document.createdBy !== userId) {
      throw new PermissionError('This confidential document is restricted.');
    }
    return tx.documentVersion.findMany({
      where: { workspaceId, documentId },
      orderBy: { versionNo: 'desc' },
      select: {
        id: true,
        documentId: true,
        versionNo: true,
        fileName: true,
        originalFileName: true,
        mimeType: true,
        sizeBytes: true,
        uploadedBy: true,
        uploadedAt: true,
        changeNote: true,
        checksumSha256: true
      }
    });
  });
}

export async function linkDocumentToTarget(
  userId: string,
  workspaceId: string,
  documentId: string,
  targetType: DocumentTargetType,
  targetId: string
) {
  requireUuid(workspaceId, 'The workspace could not be found.');
  requireUuid(documentId, 'The document could not be found.');
  requireUuid(targetId, 'The linked record could not be found.');
  return withTenant(workspaceId, userId, async (tx) => {
    const document = await tx.document.findFirst({ where: { id: documentId, workspaceId } });
    if (!document) throw new NotFoundError('The document could not be found in this workspace.');
    const target = await resolveTarget(tx, workspaceId, targetType, targetId);
    await requireWorkflowAccess(userId, workspaceId, {
      permission: 'document.update',
      feature: target.feature,
      mode: 'write'
    });
    const existing = await tx.documentLink.findUnique({
      where: { documentId_targetType_targetId: { documentId, targetType, targetId } }
    });
    if (existing) return existing;
    const created = await tx.documentLink.create({
      data: { workspaceId, documentId, targetType, targetId, linkedBy: userId }
    });
    await logWorkflowEvent(tx, {
      workspaceId,
      actorUserId: userId,
      action: 'workflow.document_linked',
      eventType: 'DOCUMENT_LINKED',
      title: 'Document linked',
      summary: document.title + ' linked to ' + targetType.toLowerCase(),
      inquiryId: target.inquiryId,
      orderId: target.orderId,
      entityType: target.entityType,
      entityId: targetId,
      afterData: { documentId, targetType, targetId }
    });
    return created;
  });
}

export function canUploadDocuments(permissionSet: Set<string>): boolean {
  return permissionSet.has('document.upload');
}

export function canDownloadDocuments(permissionSet: Set<string>): boolean {
  return permissionSet.has('document.download');
}

export function assertTargetAccessMode(mode: WorkflowAccessMode): WorkflowAccessMode {
  return mode;
}
