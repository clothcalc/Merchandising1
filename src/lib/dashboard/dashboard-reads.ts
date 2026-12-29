import type {
  ApprovalType,
  ProductionPlanStatus,
  ProductionReportStatus,
  ProductionSection,
  SampleStatus
} from 'gmms-prisma-sqlite';
import type { WorkspaceAccess } from '../auth/access';
import { parseStringList } from '../db/json-fields';
import { addDays } from '../dates';
import { withTenant } from '../prisma';
import { notificationMonthlyWindow } from '../workflow/notifications';
import type { TnaActivityCalcInput } from '../workflow/tna-calc';
import { asBool, asDate, asNumber, runSqlBatch, sqlDate, type SqlRow, type SqlStatement } from '../db/sql-batch';

export type DashboardTnaActivityRow = TnaActivityCalcInput & {
  dependsOnCodes: string[];
};

export type DashboardTnaPlanRow = {
  id: string;
  orderId: string;
  productionOrderId: string;
  shipmentDate: Date | null;
  orderNo: string;
  productionOrderNo: string;
  orderAssignedMerchandiserId: string | null;
  productionOrderAssignedMerchandiserId: string | null;
  activities: DashboardTnaActivityRow[];
};

type DashboardPlanLineRow = {
  id: string;
  section: ProductionSection;
  lineName: string;
  plannedQuantity: number;
  targetEfficiencyPercent: number | null;
  plannedStartDate: Date | null;
  plannedEndDate: Date | null;
  remarks: string | null;
};

type DashboardPlanReportRow = {
  id: string;
  reportNo: string;
  reportDate: Date;
  section: ProductionSection;
  lineName: string | null;
  planQuantity: number;
  actualQuantity: number;
  manpower: number | null;
  workingMinutes: number;
  downtimeMinutes: number;
  delayReason: string | null;
  remarks: string | null;
  status: ProductionReportStatus;
  reportedBy: string | null;
  closedBy: string | null;
  closedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

/**
 * Batched dashboard reads.
 *
 * Every read the dashboard needs is packed into one `runSqlBatch` call so the
 * live D1 database performs a single round trip instead of the many dozens
 * Prisma emits when it loads nested relations. The rows are returned in the
 * same shapes the existing mappers expect, with the same feature, permission
 * and workspace filters as before.
 */

function text(value: unknown): string {
  return value === null || value === undefined ? '' : String(value);
}

function optionalText(value: unknown): string | null {
  return value === null || value === undefined ? null : String(value);
}

export async function loadDashboardData(access: WorkspaceAccess, now: Date) {
  const workspaceId = access.workspace.id;
  const userId = access.userId;
  const features = access.entitlement.features;
  const can = (permission: string) => access.permissions.has(permission);
  const crm = features['module.crm']?.enabled === true;
  const team = features['module.team']?.enabled === true && access.workspace.type === 'COMPANY';
  const tnaEnabled = features['module.tna']?.enabled === true && access.permissions.has('tna.read');
  const followUpEnabled = features['module.tna']?.enabled === true && access.permissions.has('followup.read');
  const notificationsEnabled =
    features['module.notifications']?.enabled === true && access.permissions.has('notification.read');
  const samplesEnabled = features['module.samples']?.enabled === true && access.permissions.has('sample.read');
  const materialsEnabled =
    features['module.materials']?.enabled === true &&
    (access.permissions.has('fabric_booking.read') ||
      access.permissions.has('trim_booking.read') ||
      access.permissions.has('lab_dip.read'));
  const approvalsEnabled =
    access.permissions.has('approval.read') &&
    (features['module.samples']?.enabled === true ||
      features['module.materials']?.enabled === true ||
      features['module.orders']?.enabled === true);
  const productionEnabled =
    features['module.production']?.enabled === true && access.permissions.has('production_report.read');
  const qualityEnabled =
    features['module.quality']?.enabled === true &&
    (access.permissions.has('quality_inspection.read') || access.permissions.has('defect.read'));
  const shipmentsEnabled =
    features['module.shipment']?.enabled === true && access.permissions.has('shipment.read');
  const paymentsEnabled =
    features['module.payments']?.enabled === true && access.permissions.has('payment_receipt.read');
  const wantsInspections = qualityEnabled && access.permissions.has('quality_inspection.read');
  const wantsDefects = qualityEnabled && access.permissions.has('defect.read');
  const wantsCommunication = crm && can('communication.read');
  const wantsTeam = team && can('team.read');
  const wantsPeople = tnaEnabled || followUpEnabled;
  const canBuyers = crm && can('buyer.read');
  const canFactories = crm && can('factory.read');
  const canSuppliers = crm && can('supplier.read');
  const canFabric = materialsEnabled && access.permissions.has('fabric_booking.read');
  const canTrim = materialsEnabled && access.permissions.has('trim_booking.read');
  const canLabDip = materialsEnabled && access.permissions.has('lab_dip.read');

  const weekAhead = addDays(now, 7);
  const nowText = sqlDate(now);
  const weekAheadText = sqlDate(weekAhead);
  const notificationWindow = notificationMonthlyWindow(now);

  const statements: SqlStatement[] = [];
  const add = (key: string, sql: string, params: unknown[]) => {
    statements.push({ key, sql, params });
  };

  // ---- summary counts and communication follow-ups ----
  if (canBuyers) {
    add('buyerCount', 'SELECT COUNT(*) AS "count" FROM buyers WHERE workspace_id = ? AND status = \'ACTIVE\'', [workspaceId]);
  }
  if (canFactories) {
    add('factoryCount', 'SELECT COUNT(*) AS "count" FROM factories WHERE workspace_id = ? AND status = \'ACTIVE\'', [workspaceId]);
  }
  if (canSuppliers) {
    add('supplierCount', 'SELECT COUNT(*) AS "count" FROM suppliers WHERE workspace_id = ? AND status = \'ACTIVE\'', [workspaceId]);
  }
  if (wantsCommunication) {
    add('communicationCount', 'SELECT COUNT(*) AS "count" FROM communications WHERE workspace_id = ? AND archived_at IS NULL', [workspaceId]);
    add('followUpsOverdue', 'SELECT COUNT(*) AS "count" FROM communications WHERE workspace_id = ? AND archived_at IS NULL AND next_follow_up_at < ?', [workspaceId, nowText]);
    add('followUpsUpcoming', 'SELECT COUNT(*) AS "count" FROM communications WHERE workspace_id = ? AND archived_at IS NULL AND next_follow_up_at >= ? AND next_follow_up_at <= ?', [workspaceId, nowText, weekAheadText]);
    add(
      'pendingItems',
      'SELECT id AS "id", subject AS "subject", type AS "type", direction AS "direction", next_follow_up_at AS "nextFollowUpAt" FROM communications WHERE workspace_id = ? AND archived_at IS NULL AND next_follow_up_at IS NOT NULL ORDER BY next_follow_up_at ASC LIMIT 5',
      [workspaceId]
    );
    add(
      'recentCommunications',
      'SELECT id AS "id", subject AS "subject", type AS "type", direction AS "direction", occurred_at AS "occurredAt" FROM communications WHERE workspace_id = ? AND archived_at IS NULL ORDER BY occurred_at DESC LIMIT 4',
      [workspaceId]
    );
  }
  if (wantsTeam) {
    add('activeMemberCount', 'SELECT COUNT(*) AS "count" FROM workspace_memberships WHERE workspace_id = ? AND status = \'ACTIVE\'', [workspaceId]);
    add('pendingInvitationCount', 'SELECT COUNT(*) AS "count" FROM workspace_invitations WHERE workspace_id = ? AND status = \'PENDING\' AND expires_at > ?', [workspaceId, nowText]);
  }

  // ---- T&A and follow-up worklists ----
  if (tnaEnabled) {
    add(
      'tnaPlans',
      'SELECT p.id AS "id", p.order_id AS "orderId", p.production_order_id AS "productionOrderId", p.shipment_date AS "shipmentDate", p.created_at AS "createdAt", o.order_no AS "orderNo", o.assigned_merchandiser_id AS "orderAssignedMerchandiserId", po.production_order_no AS "productionOrderNo", po.assigned_merchandiser_id AS "productionOrderAssignedMerchandiserId" FROM tna_plans p JOIN orders o ON o.id = p.order_id JOIN production_orders po ON po.id = p.production_order_id WHERE p.workspace_id = ? ORDER BY p.created_at ASC',
      [workspaceId]
    );
    add(
      'tnaActivities',
      'SELECT a.id AS "id", a.plan_id AS "planId", a.code AS "code", a.name AS "name", a.section AS "section", a.department AS "department", a.sort_order AS "sortOrder", a.planned_date AS "plannedDate", a.revised_date AS "revisedDate", a.actual_date AS "actualDate", a.status AS "status", a.priority AS "priority", a.is_critical AS "isCritical", a.delay_reason AS "delayReason", a.remarks AS "remarks", a.buyer_approval_state AS "buyerApprovalState", a.depends_on_codes AS "dependsOnCodes", a.duration_days AS "durationDays", a.responsible_user_id AS "responsibleUserId", a.attachment_document_id AS "attachmentDocumentId" FROM tna_activities a WHERE a.workspace_id = ? ORDER BY a.sort_order ASC, a.code ASC',
      [workspaceId]
    );
    add(
      'upcomingOrders',
      'SELECT o.id AS "id", o.order_no AS "orderNo", o.shipment_date AS "shipmentDate", b.name AS "buyerName" FROM orders o JOIN buyers b ON b.id = o.buyer_id WHERE o.workspace_id = ? AND o.status IN (\'CONFIRMED\', \'IN_PRODUCTION\', \'READY_TO_SHIP\', \'PARTIALLY_SHIPPED\') AND o.shipment_date IS NOT NULL ORDER BY o.shipment_date ASC LIMIT 40',
      [workspaceId]
    );
  }
  if (followUpEnabled) {
    add(
      'followUpEntries',
      'SELECT f.id AS "id", f.subject AS "subject", f.category AS "category", f.next_follow_up_date AS "nextFollowUpDate", f.responsible_user_id AS "responsibleUserId", f.next_action AS "nextAction", f.order_id AS "orderId", f.production_order_id AS "productionOrderId", o.order_no AS "orderNo", o.assigned_merchandiser_id AS "orderAssignedMerchandiserId", po.production_order_no AS "productionOrderNo", po.assigned_merchandiser_id AS "productionOrderAssignedMerchandiserId" FROM follow_up_entries f JOIN orders o ON o.id = f.order_id LEFT JOIN production_orders po ON po.id = f.production_order_id WHERE f.workspace_id = ? AND f.next_follow_up_date IS NOT NULL ORDER BY f.next_follow_up_date ASC, f.occurred_at DESC LIMIT 200',
      [workspaceId]
    );
    add(
      'followUpSupersessions',
      'SELECT supersedes_id AS "supersedesId" FROM follow_up_entries WHERE workspace_id = ? AND supersedes_id IS NOT NULL',
      [workspaceId]
    );
  }
  if (notificationsEnabled) {
    add(
      'notificationItems',
      'SELECT id AS "id", title AS "title", body AS "body", severity AS "severity", action_url AS "actionUrl", created_at AS "createdAt" FROM notifications WHERE workspace_id = ? AND user_id = ? AND read_at IS NULL ORDER BY created_at DESC, id DESC LIMIT 5',
      [workspaceId, userId]
    );
    add(
      'notificationUnreadCount',
      'SELECT COUNT(*) AS "count" FROM notifications WHERE workspace_id = ? AND user_id = ? AND read_at IS NULL',
      [workspaceId, userId]
    );
    add(
      'notificationUsedCount',
      'SELECT COUNT(*) AS "count" FROM notifications WHERE workspace_id = ? AND created_at >= ? AND created_at < ?',
      [workspaceId, sqlDate(notificationWindow.start), sqlDate(notificationWindow.end)]
    );
  }
  if (wantsPeople) {
    add(
      'dashboardUsers',
      'SELECT DISTINCT u.id AS "id", u.name AS "name" FROM users u WHERE u.id IN (SELECT COALESCE(a.responsible_user_id, po.assigned_merchandiser_id, o.assigned_merchandiser_id) FROM tna_activities a JOIN tna_plans p ON p.id = a.plan_id JOIN orders o ON o.id = p.order_id LEFT JOIN production_orders po ON po.id = p.production_order_id WHERE a.workspace_id = ? UNION SELECT COALESCE(f.responsible_user_id, po2.assigned_merchandiser_id, o2.assigned_merchandiser_id) FROM follow_up_entries f JOIN orders o2 ON o2.id = f.order_id LEFT JOIN production_orders po2 ON po2.id = f.production_order_id WHERE f.workspace_id = ?)',
      [workspaceId, workspaceId]
    );
  }

  // ---- samples, approvals and materials ----
  if (samplesEnabled) {
    add(
      'samples',
      'SELECT s.id AS "id", s.sample_no AS "sampleNo", s.title AS "title", s.category AS "category", s.status AS "status", s.order_id AS "orderId", o.order_no AS "orderNo", b.name AS "buyerName", po.production_order_no AS "productionOrderNo", sr.due_date AS "latestDueDate" FROM samples s JOIN orders o ON o.id = s.order_id JOIN buyers b ON b.id = o.buyer_id LEFT JOIN production_orders po ON po.id = s.production_order_id LEFT JOIN sample_revisions sr ON sr.sample_id = s.id AND sr.revision_no = (SELECT MAX(sr2.revision_no) FROM sample_revisions sr2 WHERE sr2.sample_id = s.id) WHERE s.workspace_id = ? ORDER BY s.updated_at DESC, s.id DESC LIMIT 200',
      [workspaceId]
    );
  }
  if (approvalsEnabled) {
    add(
      'approvals',
      'SELECT a.id AS "id", a.approval_no AS "approvalNo", a.title AS "title", a.type AS "type", a.status AS "status", a.order_id AS "orderId", a.deadline AS "deadline", o.order_no AS "orderNo", b.name AS "buyerName", po.production_order_no AS "productionOrderNo" FROM approval_requests a JOIN orders o ON o.id = a.order_id JOIN buyers b ON b.id = o.buyer_id LEFT JOIN production_orders po ON po.id = a.production_order_id WHERE a.workspace_id = ? AND a.status IN (\'DRAFT_REQUEST\', \'PENDING\', \'REJECTED\') ORDER BY a.deadline ASC, a.created_at DESC LIMIT 200',
      [workspaceId]
    );
  }
  if (canFabric) {
    add(
      'fabricBookings',
      'SELECT f.id AS "id", f.fabric_booking_no AS "fabricBookingNo", f.fabric_name AS "fabricName", f.unit AS "unit", f.status AS "status", f.order_id AS "orderId", f.production_order_id AS "productionOrderId", f.required_quantity AS "requiredQuantity", f.required_in_house_date AS "requiredInHouseDate", o.order_no AS "orderNo", po.production_order_no AS "productionOrderNo" FROM fabric_bookings f JOIN orders o ON o.id = f.order_id JOIN production_orders po ON po.id = f.production_order_id WHERE f.workspace_id = ? ORDER BY f.updated_at DESC, f.id DESC LIMIT 200',
      [workspaceId]
    );
    add(
      'fabricDeliveries',
      'SELECT d.fabric_booking_id AS "bookingId", d.received_quantity AS "receivedQuantity", d.accepted_quantity AS "acceptedQuantity", d.rejected_quantity AS "rejectedQuantity", d.delivery_date AS "deliveryDate" FROM fabric_deliveries d WHERE d.workspace_id = ? AND d.fabric_booking_id IN (SELECT id FROM fabric_bookings WHERE workspace_id = ? ORDER BY updated_at DESC, id DESC LIMIT 200)',
      [workspaceId, workspaceId]
    );
  }
  if (canTrim) {
    add(
      'trimBookings',
      'SELECT t.id AS "id", t.trim_booking_no AS "trimBookingNo", t.item_name AS "itemName", t.unit AS "unit", t.status AS "status", t.order_id AS "orderId", t.production_order_id AS "productionOrderId", t.required_quantity AS "requiredQuantity", t.required_in_house_date AS "requiredInHouseDate", o.order_no AS "orderNo", po.production_order_no AS "productionOrderNo" FROM trim_bookings t JOIN orders o ON o.id = t.order_id JOIN production_orders po ON po.id = t.production_order_id WHERE t.workspace_id = ? ORDER BY t.updated_at DESC, t.id DESC LIMIT 200',
      [workspaceId]
    );
    add(
      'trimDeliveries',
      'SELECT d.trim_booking_id AS "bookingId", d.received_quantity AS "receivedQuantity", d.accepted_quantity AS "acceptedQuantity", d.rejected_quantity AS "rejectedQuantity", d.delivery_date AS "deliveryDate" FROM trim_deliveries d WHERE d.workspace_id = ? AND d.trim_booking_id IN (SELECT id FROM trim_bookings WHERE workspace_id = ? ORDER BY updated_at DESC, id DESC LIMIT 200)',
      [workspaceId, workspaceId]
    );
  }
  if (canLabDip) {
    add(
      'labDips',
      'SELECT l.id AS "id", l.lab_dip_no AS "labDipNo", l.color_name AS "colorName", l.order_id AS "orderId", l.production_order_id AS "productionOrderId", l.status AS "status", l.target_date AS "targetDate", o.order_no AS "orderNo", po.production_order_no AS "productionOrderNo" FROM lab_dips l JOIN orders o ON o.id = l.order_id LEFT JOIN production_orders po ON po.id = l.production_order_id WHERE l.workspace_id = ? ORDER BY l.updated_at DESC, l.id DESC LIMIT 200',
      [workspaceId]
    );
    add(
      'labDipRounds',
      'SELECT r.lab_dip_id AS "labDipId", r.id AS "id", r.round_no AS "roundNo", ar.id AS "approvalRequestId", ar.deadline AS "deadline" FROM lab_dip_rounds r LEFT JOIN approval_requests ar ON ar.lab_dip_round_id = r.id WHERE r.workspace_id = ? ORDER BY r.round_no DESC',
      [workspaceId]
    );
  }

  // ---- production, quality, shipments, payments ----
  if (productionEnabled) {
    add(
      'productionOrders',
      'SELECT po.id AS "id", po.order_id AS "orderId", po.production_order_no AS "productionOrderNo", po.factory_id AS "factoryId", f.name AS "factoryName", o.order_no AS "orderNo", b.name AS "buyerName" FROM production_orders po JOIN factories f ON f.id = po.factory_id JOIN orders o ON o.id = po.order_id JOIN buyers b ON b.id = o.buyer_id WHERE po.workspace_id = ? ORDER BY po.updated_at DESC, po.id DESC LIMIT 300',
      [workspaceId]
    );
    const planScope =
      'SELECT p.id FROM production_plans p WHERE p.workspace_id = ? AND p.production_order_id IN (SELECT id FROM production_orders WHERE workspace_id = ? ORDER BY updated_at DESC, id DESC LIMIT 300)';
    add(
      'productionPlans',
      'SELECT p.id AS "id", p.workspace_id AS "workspaceId", p.order_id AS "orderId", p.production_order_id AS "productionOrderId", p.plan_no AS "planNo", p.planned_start_date AS "plannedStartDate", p.planned_ship_date AS "plannedShipDate", p.status AS "status", p.notes AS "notes", p.created_by AS "createdBy", p.created_at AS "createdAt", p.updated_at AS "updatedAt" FROM production_plans p WHERE p.id IN (' + planScope + ')',
      [workspaceId, workspaceId]
    );
    add(
      'productionPlanLines',
      'SELECT l.id AS "id", l.plan_id AS "planId", l.section AS "section", l.line_name AS "lineName", l.planned_quantity AS "plannedQuantity", l.target_efficiency_percent AS "targetEfficiencyPercent", l.planned_start_date AS "plannedStartDate", l.planned_end_date AS "plannedEndDate", l.remarks AS "remarks" FROM production_plan_lines l WHERE l.workspace_id = ? AND l.plan_id IN (' + planScope + ') ORDER BY l.section ASC, l.line_name ASC',
      [workspaceId, workspaceId, workspaceId]
    );
    add(
      'productionReports',
      'SELECT r.id AS "id", r.plan_id AS "planId", r.report_no AS "reportNo", r.report_date AS "reportDate", r.section AS "section", r.line_name AS "lineName", r.plan_quantity AS "planQuantity", r.actual_quantity AS "actualQuantity", r.manpower AS "manpower", r.working_minutes AS "workingMinutes", r.downtime_minutes AS "downtimeMinutes", r.delay_reason AS "delayReason", r.remarks AS "remarks", r.status AS "status", r.reported_by AS "reportedBy", r.closed_by AS "closedBy", r.closed_at AS "closedAt", r.created_at AS "createdAt", r.updated_at AS "updatedAt" FROM production_daily_reports r WHERE r.workspace_id = ? AND r.plan_id IN (' + planScope + ') ORDER BY r.report_date ASC, r.created_at ASC',
      [workspaceId, workspaceId, workspaceId]
    );
  }
  if (wantsInspections) {
    add(
      'qualityInspections',
      'SELECT qi.id AS "id", qi.inspection_no AS "inspectionNo", qi.type AS "type", qi.status AS "status", qi.order_id AS "orderId", o.order_no AS "orderNo", b.name AS "buyerName", qi.production_order_id AS "productionOrderId", po.production_order_no AS "productionOrderNo", f.name AS "factoryName", qi.scheduled_date AS "scheduledDate", qi.inspection_date AS "inspectionDate", (SELECT COUNT(*) FROM quality_defects qd WHERE qd.inspection_id = qi.id) AS "defectCount" FROM quality_inspections qi JOIN orders o ON o.id = qi.order_id JOIN buyers b ON b.id = o.buyer_id JOIN production_orders po ON po.id = qi.production_order_id JOIN factories f ON f.id = po.factory_id WHERE qi.workspace_id = ? ORDER BY qi.created_at DESC, qi.id DESC LIMIT 200',
      [workspaceId]
    );
  }
  if (wantsDefects) {
    add(
      'qualityDefects',
      'SELECT qd.id AS "id", qd.code AS "code", qd.description AS "description", qd.severity AS "severity", qd.status AS "status", qd.due_date AS "dueDate", qd.order_id AS "orderId", qd.production_order_id AS "productionOrderId", qi.id AS "inspectionId", qi.inspection_no AS "inspectionNo", qi.type AS "inspectionType", o.order_no AS "orderNo", po.production_order_no AS "productionOrderNo" FROM quality_defects qd JOIN quality_inspections qi ON qi.id = qd.inspection_id JOIN orders o ON o.id = qd.order_id JOIN production_orders po ON po.id = qd.production_order_id WHERE qd.workspace_id = ? ORDER BY qd.created_at DESC, qd.id DESC LIMIT 200',
      [workspaceId]
    );
  }
  if (shipmentsEnabled) {
    add(
      'shipments',
      'SELECT s.id AS "id", s.shipment_no AS "shipmentNo", s.status AS "status", s.mode AS "mode", s.shipment_type AS "shipmentType", s.order_id AS "orderId", o.order_no AS "orderNo", b.name AS "buyerName", s.etd AS "etd", s.eta AS "eta", s.bl_no AS "blNo", s.cartons AS "cartons", s.buyer_confirmation_status AS "buyerConfirmationStatus" FROM shipments s JOIN orders o ON o.id = s.order_id JOIN buyers b ON b.id = o.buyer_id WHERE s.workspace_id = ? ORDER BY s.created_at DESC, s.id DESC LIMIT 200',
      [workspaceId]
    );
    add(
      'shipmentAllocations',
      'SELECT a.shipment_id AS "shipmentId", a.production_order_id AS "productionOrderId", a.shipped_quantity AS "shippedQuantity", a.cartons AS "cartons" FROM shipment_allocations a WHERE a.workspace_id = ? AND a.shipment_id IN (SELECT id FROM shipments WHERE workspace_id = ? ORDER BY created_at DESC, id DESC LIMIT 200)',
      [workspaceId, workspaceId]
    );
    add(
      'shipmentExceptions',
      'SELECT e.shipment_id AS "shipmentId", e.status AS "status" FROM shipment_exceptions e WHERE e.workspace_id = ? AND e.shipment_id IN (SELECT id FROM shipments WHERE workspace_id = ? ORDER BY created_at DESC, id DESC LIMIT 200)',
      [workspaceId, workspaceId]
    );
  }
  if (paymentsEnabled) {
    const invoiceScope =
      "SELECT id FROM commercial_invoices WHERE workspace_id = ? AND status IN ('ISSUED', 'PARTIALLY_PAID', 'PAID') ORDER BY due_date ASC, created_at ASC LIMIT 300";
    add(
      'paymentInvoices',
      'SELECT i.id AS "id", i.invoice_no AS "invoiceNo", i.revision_no AS "revisionNo", i.status AS "status", i.currency AS "currency", i.total_amount AS "totalAmount", i.due_date AS "dueDate", i.order_id AS "orderId", o.order_no AS "orderNo", b.name AS "buyerName" FROM commercial_invoices i JOIN orders o ON o.id = i.order_id JOIN buyers b ON b.id = o.buyer_id WHERE i.workspace_id = ? AND i.status IN (\'ISSUED\', \'PARTIALLY_PAID\', \'PAID\') ORDER BY i.due_date ASC, i.created_at ASC LIMIT 300',
      [workspaceId]
    );
    add(
      'paymentReceipts',
      'SELECT r.invoice_id AS "invoiceId", r.amount AS "amount", r.status AS "status" FROM payment_receipts r WHERE r.workspace_id = ? AND r.invoice_id IN (' + invoiceScope + ')',
      [workspaceId, workspaceId]
    );
  }

  return withTenant(workspaceId, userId, async (tx) => {
    const results = await runSqlBatch(tx, statements);
    const rows = (key: string): SqlRow[] => results[key] ?? [];
    const count = (key: string): number => asNumber(rows(key)[0]?.count);

    // ---- summary ----
    const counts = {
      buyers: canBuyers ? count('buyerCount') : null,
      factories: canFactories ? count('factoryCount') : null,
      suppliers: canSuppliers ? count('supplierCount') : null,
      communications: wantsCommunication ? count('communicationCount') : null,
      activeMembers: wantsTeam ? count('activeMemberCount') : null,
      pendingInvitations: wantsTeam ? count('pendingInvitationCount') : null
    };
    const followUps = wantsCommunication
      ? { overdue: count('followUpsOverdue'), upcoming: count('followUpsUpcoming') }
      : null;
    const pendingItems = rows('pendingItems').map((row) => ({
      id: text(row.id),
      subject: optionalText(row.subject),
      type: text(row.type),
      direction: optionalText(row.direction),
      nextFollowUpAt: asDate(row.nextFollowUpAt)!
    }));
    const recent = rows('recentCommunications').map((row) => ({
      id: text(row.id),
      subject: optionalText(row.subject),
      type: text(row.type),
      direction: optionalText(row.direction),
      occurredAt: asDate(row.occurredAt)!
    }));

    const activitiesByPlan = new Map<string, DashboardTnaActivityRow[]>();
    for (const row of rows('tnaActivities')) {
      const planId = text(row.planId);
      const list = activitiesByPlan.get(planId) ?? [];
      list.push({
        id: text(row.id),
        code: text(row.code),
        name: text(row.name),
        section: text(row.section),
        department: text(row.department),
        sortOrder: asNumber(row.sortOrder),
        plannedDate: asDate(row.plannedDate),
        revisedDate: asDate(row.revisedDate),
        actualDate: asDate(row.actualDate),
        status: text(row.status),
        priority: text(row.priority),
        isCritical: asBool(row.isCritical),
        delayReason: optionalText(row.delayReason),
        remarks: optionalText(row.remarks),
        buyerApprovalState: text(row.buyerApprovalState),
        dependsOnCodes: parseStringList(row.dependsOnCodes),
        durationDays: asNumber(row.durationDays),
        responsibleUserId: optionalText(row.responsibleUserId),
        attachmentDocumentId: optionalText(row.attachmentDocumentId)
      });
      activitiesByPlan.set(planId, list);
    }
    const tnaPlans: DashboardTnaPlanRow[] = tnaEnabled
      ? rows('tnaPlans').map((row) => ({
          id: text(row.id),
          orderId: text(row.orderId),
          productionOrderId: text(row.productionOrderId),
          shipmentDate: asDate(row.shipmentDate),
          orderNo: text(row.orderNo),
          productionOrderNo: text(row.productionOrderNo),
          orderAssignedMerchandiserId: optionalText(row.orderAssignedMerchandiserId),
          productionOrderAssignedMerchandiserId: optionalText(row.productionOrderAssignedMerchandiserId),
          activities: activitiesByPlan.get(text(row.id)) ?? []
        }))
      : [];
    const upcomingOrders = rows('upcomingOrders').map((row) => ({
      id: text(row.id),
      orderNo: text(row.orderNo),
      shipmentDate: asDate(row.shipmentDate),
      buyer: { name: text(row.buyerName) }
    }));
    const followUpEntries = rows('followUpEntries').map((row) => {
      const productionOrderId = optionalText(row.productionOrderId);
      return {
        id: text(row.id),
        subject: text(row.subject),
        category: text(row.category),
        nextFollowUpDate: asDate(row.nextFollowUpDate)!,
        responsibleUserId: optionalText(row.responsibleUserId),
        nextAction: optionalText(row.nextAction),
        orderId: text(row.orderId),
        productionOrderId,
        order: {
          id: text(row.orderId),
          orderNo: text(row.orderNo),
          assignedMerchandiserId: optionalText(row.orderAssignedMerchandiserId)
        },
        productionOrder:
          productionOrderId === null
            ? null
            : {
                id: productionOrderId,
                productionOrderNo: text(row.productionOrderNo),
                assignedMerchandiserId: optionalText(row.productionOrderAssignedMerchandiserId)
              }
      };
    });
    const followUpSupersessions = rows('followUpSupersessions').map((row) => ({
      supersedesId: text(row.supersedesId)
    }));
    const notificationItems = rows('notificationItems').map((row) => ({
      id: text(row.id),
      title: text(row.title),
      body: text(row.body),
      severity: text(row.severity),
      actionUrl: optionalText(row.actionUrl),
      createdAt: asDate(row.createdAt)!
    }));
    const notificationUnread = notificationsEnabled ? count('notificationUnreadCount') : 0;
    const notificationUsed = notificationsEnabled ? count('notificationUsedCount') : 0;
    const userMap = new Map<string, string>();
    for (const row of rows('dashboardUsers')) userMap.set(text(row.id), text(row.name));

    // ---- materials ----
    const sampleRows = samplesEnabled
      ? rows('samples').map((row) => ({
          id: text(row.id),
          sampleNo: text(row.sampleNo),
          title: text(row.title),
          category: text(row.category),
          status: text(row.status) as SampleStatus,
          orderId: text(row.orderId),
          order: { orderNo: text(row.orderNo), buyer: { name: text(row.buyerName) } },
          productionOrder:
            row.productionOrderNo === null || row.productionOrderNo === undefined
              ? null
              : { productionOrderNo: text(row.productionOrderNo) },
          revisions: row.latestDueDate ? [{ dueDate: asDate(row.latestDueDate) }] : []
        }))
      : [];
    const approvalRows = approvalsEnabled
      ? rows('approvals').map((row) => ({
          id: text(row.id),
          approvalNo: text(row.approvalNo),
          title: text(row.title),
          type: text(row.type) as ApprovalType,
          status: text(row.status),
          orderId: text(row.orderId),
          deadline: asDate(row.deadline),
          order: { orderNo: text(row.orderNo), buyer: { name: text(row.buyerName) } },
          productionOrder:
            row.productionOrderNo === null || row.productionOrderNo === undefined
              ? null
              : { productionOrderNo: text(row.productionOrderNo) }
        }))
      : [];

    const deliveriesByBooking = (key: string) => {
      const map = new Map<
        string,
        Array<{
          receivedQuantity: number;
          acceptedQuantity: number;
          rejectedQuantity: number;
          deliveryDate: Date;
        }>
      >();
      for (const row of rows(key)) {
        const id = text(row.bookingId);
        const list = map.get(id) ?? [];
        list.push({
          receivedQuantity: asNumber(row.receivedQuantity),
          acceptedQuantity: asNumber(row.acceptedQuantity),
          rejectedQuantity: asNumber(row.rejectedQuantity),
          deliveryDate: asDate(row.deliveryDate)!
        });
        map.set(id, list);
      }
      return map;
    };

    const fabricRows = canFabric
      ? (() => {
          const deliveries = deliveriesByBooking('fabricDeliveries');
          return rows('fabricBookings').map((row) => {
            const id = text(row.id);
            return {
              id,
              orderId: text(row.orderId),
              fabricBookingNo: text(row.fabricBookingNo),
              fabricName: text(row.fabricName),
              unit: text(row.unit),
              status: text(row.status),
              requiredQuantity: asNumber(row.requiredQuantity),
              requiredInHouseDate: asDate(row.requiredInHouseDate),
              order: { orderNo: text(row.orderNo) },
              productionOrder: { productionOrderNo: text(row.productionOrderNo) },
              deliveries: deliveries.get(id) ?? []
            };
          });
        })()
      : [];
    const trimRows = canTrim
      ? (() => {
          const deliveries = deliveriesByBooking('trimDeliveries');
          return rows('trimBookings').map((row) => {
            const id = text(row.id);
            return {
              id,
              orderId: text(row.orderId),
              trimBookingNo: text(row.trimBookingNo),
              itemName: text(row.itemName),
              unit: text(row.unit),
              status: text(row.status),
              requiredQuantity: asNumber(row.requiredQuantity),
              requiredInHouseDate: asDate(row.requiredInHouseDate),
              order: { orderNo: text(row.orderNo) },
              productionOrder: { productionOrderNo: text(row.productionOrderNo) },
              deliveries: deliveries.get(id) ?? []
            };
          });
        })()
      : [];

    const latestRoundByDip = new Map<string, SqlRow>();
    for (const row of rows('labDipRounds')) {
      const labDipId = text(row.labDipId);
      const existing = latestRoundByDip.get(labDipId);
      if (!existing || asNumber(row.roundNo) > asNumber(existing.roundNo)) latestRoundByDip.set(labDipId, row);
    }
    const labDipRows = canLabDip
      ? rows('labDips').map((row) => {
          const id = text(row.id);
          const latest = latestRoundByDip.get(id);
          return {
            id,
            labDipNo: text(row.labDipNo),
            colorName: text(row.colorName),
            orderId: text(row.orderId),
            status: text(row.status),
            targetDate: asDate(row.targetDate),
            order: { orderNo: text(row.orderNo) },
            productionOrder:
              row.productionOrderNo === null || row.productionOrderNo === undefined
                ? null
                : { productionOrderNo: text(row.productionOrderNo) },
            rounds: latest
              ? [
                  {
                    approvalRequest:
                      latest.approvalRequestId === null || latest.approvalRequestId === undefined
                        ? null
                        : { deadline: asDate(latest.deadline) }
                  }
                ]
              : []
          };
        })
      : [];

    // ---- operations ----
    const plansByOrder = new Map<string, SqlRow>();
    for (const row of rows('productionPlans')) plansByOrder.set(text(row.productionOrderId), row);
    const linesByPlan = new Map<string, DashboardPlanLineRow[]>();
    for (const row of rows('productionPlanLines')) {
      const planId = text(row.planId);
      const list = linesByPlan.get(planId) ?? [];
      list.push({
        id: text(row.id),
        section: text(row.section) as ProductionSection,
        lineName: text(row.lineName),
        plannedQuantity: asNumber(row.plannedQuantity),
        targetEfficiencyPercent:
          row.targetEfficiencyPercent === null || row.targetEfficiencyPercent === undefined
            ? null
            : asNumber(row.targetEfficiencyPercent),
        plannedStartDate: asDate(row.plannedStartDate),
        plannedEndDate: asDate(row.plannedEndDate),
        remarks: optionalText(row.remarks)
      });
      linesByPlan.set(planId, list);
    }
    const reportsByPlan = new Map<string, DashboardPlanReportRow[]>();
    for (const row of rows('productionReports')) {
      const planId = text(row.planId);
      const list = reportsByPlan.get(planId) ?? [];
      list.push({
        id: text(row.id),
        reportNo: text(row.reportNo),
        reportDate: asDate(row.reportDate)!,
        section: text(row.section) as ProductionSection,
        lineName: optionalText(row.lineName),
        planQuantity: asNumber(row.planQuantity),
        actualQuantity: asNumber(row.actualQuantity),
        manpower: row.manpower === null || row.manpower === undefined ? null : asNumber(row.manpower),
        workingMinutes: asNumber(row.workingMinutes),
        downtimeMinutes: asNumber(row.downtimeMinutes),
        delayReason: optionalText(row.delayReason),
        remarks: optionalText(row.remarks),
        status: text(row.status) as ProductionReportStatus,
        reportedBy: optionalText(row.reportedBy),
        closedBy: optionalText(row.closedBy),
        closedAt: asDate(row.closedAt),
        createdAt: asDate(row.createdAt)!,
        updatedAt: asDate(row.updatedAt)!
      });
      reportsByPlan.set(planId, list);
    }
    const productionOrderRows = productionEnabled
      ? rows('productionOrders').map((row) => {
          const id = text(row.id);
          const plan = plansByOrder.get(id);
          return {
            id,
            orderId: text(row.orderId),
            productionOrderNo: text(row.productionOrderNo),
            factory: { id: text(row.factoryId), name: text(row.factoryName) },
            order: {
              id: text(row.orderId),
              orderNo: text(row.orderNo),
              buyer: { name: text(row.buyerName) }
            },
            productionPlan: plan
              ? {
                  id: text(plan.id),
                  workspaceId: text(plan.workspaceId),
                  orderId: text(plan.orderId),
                  productionOrderId: text(plan.productionOrderId),
                  planNo: text(plan.planNo),
                  plannedStartDate: asDate(plan.plannedStartDate),
                  plannedShipDate: asDate(plan.plannedShipDate),
                  status: text(plan.status) as ProductionPlanStatus,
                  notes: optionalText(plan.notes),
                  createdBy: optionalText(plan.createdBy),
                  createdAt: asDate(plan.createdAt)!,
                  updatedAt: asDate(plan.updatedAt)!,
                  lines: linesByPlan.get(text(plan.id)) ?? [],
                  reports: reportsByPlan.get(text(plan.id)) ?? []
                }
              : null
          };
        })
      : [];

    const qualityInspectionRows = wantsInspections
      ? rows('qualityInspections').map((row) => ({
          id: text(row.id),
          inspectionNo: text(row.inspectionNo),
          type: text(row.type),
          status: text(row.status),
          orderId: text(row.orderId),
          scheduledDate: asDate(row.scheduledDate),
          inspectionDate: asDate(row.inspectionDate),
          order: { id: text(row.orderId), orderNo: text(row.orderNo), buyer: { name: text(row.buyerName) } },
          productionOrder: {
            productionOrderNo: text(row.productionOrderNo),
            factory: { name: text(row.factoryName) }
          },
          _count: { defects: asNumber(row.defectCount) }
        }))
      : [];
    const qualityDefectRows = wantsDefects
      ? rows('qualityDefects').map((row) => ({
          id: text(row.id),
          code: text(row.code),
          description: text(row.description),
          severity: text(row.severity),
          status: text(row.status),
          dueDate: asDate(row.dueDate)!,
          orderId: text(row.orderId),
          inspection: {
            id: text(row.inspectionId),
            inspectionNo: text(row.inspectionNo),
            type: text(row.inspectionType)
          },
          order: { orderNo: text(row.orderNo) },
          productionOrder: { productionOrderNo: text(row.productionOrderNo) }
        }))
      : [];

    // ---- logistics ----
    const allocationsByShipment = new Map<
      string,
      Array<{ productionOrderId: string; shippedQuantity: number; cartons: number | null }>
    >();
    for (const row of rows('shipmentAllocations')) {
      const id = text(row.shipmentId);
      const list = allocationsByShipment.get(id) ?? [];
      list.push({
        productionOrderId: text(row.productionOrderId),
        shippedQuantity: asNumber(row.shippedQuantity),
        cartons: row.cartons === null || row.cartons === undefined ? null : asNumber(row.cartons)
      });
      allocationsByShipment.set(id, list);
    }
    const exceptionsByShipment = new Map<string, Array<{ status: string }>>();
    for (const row of rows('shipmentExceptions')) {
      const id = text(row.shipmentId);
      const list = exceptionsByShipment.get(id) ?? [];
      list.push({ status: text(row.status) });
      exceptionsByShipment.set(id, list);
    }
    const shipmentDashboardRows = shipmentsEnabled
      ? rows('shipments').map((row) => {
          const id = text(row.id);
          return {
            id,
            shipmentNo: text(row.shipmentNo),
            status: text(row.status),
            mode: text(row.mode),
            shipmentType: text(row.shipmentType),
            orderId: text(row.orderId),
            etd: asDate(row.etd),
            eta: asDate(row.eta),
            blNo: optionalText(row.blNo),
            cartons: row.cartons === null || row.cartons === undefined ? null : asNumber(row.cartons),
            buyerConfirmationStatus: text(row.buyerConfirmationStatus),
            order: { orderNo: text(row.orderNo), buyer: { name: text(row.buyerName) } },
            allocations: allocationsByShipment.get(id) ?? [],
            exceptions: exceptionsByShipment.get(id) ?? []
          };
        })
      : [];

    const receiptsByInvoice = new Map<string, Array<{ amount: number; status: string }>>();
    for (const row of rows('paymentReceipts')) {
      const id = text(row.invoiceId);
      const list = receiptsByInvoice.get(id) ?? [];
      list.push({ amount: asNumber(row.amount), status: text(row.status) });
      receiptsByInvoice.set(id, list);
    }
    const paymentInvoiceRows = paymentsEnabled
      ? rows('paymentInvoices').map((row) => {
          const id = text(row.id);
          return {
            id,
            invoiceNo: text(row.invoiceNo),
            revisionNo: asNumber(row.revisionNo),
            status: text(row.status),
            currency: text(row.currency),
            totalAmount: asNumber(row.totalAmount),
            dueDate: asDate(row.dueDate),
            orderId: text(row.orderId),
            order: { orderNo: text(row.orderNo), buyer: { name: text(row.buyerName) } },
            receipts: receiptsByInvoice.get(id) ?? []
          };
        })
      : [];

    return {
      counts,
      followUps,
      pendingItems,
      recent,
      tnaPlans,
      upcomingOrders,
      followUpEntries,
      followUpSupersessions,
      notificationItems,
      notificationUnread,
      notificationUsed,
      userMap,
      sampleRows,
      approvalRows,
      fabricRows,
      trimRows,
      labDipRows,
      productionOrderRows,
      qualityInspectionRows,
      qualityDefectRows,
      shipmentDashboardRows,
      paymentInvoiceRows
    };
  });
}
