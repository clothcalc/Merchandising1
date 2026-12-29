import type {
  BillingInterval,
  FeatureValueType,
  MembershipStatus,
  OperatingMode,
  PlanAudience,
  SubscriptionStatus,
  WorkspaceStatus,
  WorkspaceType
} from 'gmms-prisma-sqlite';
import {
  asBool,
  asDate,
  asNumber,
  asOptionalText,
  asText,
  runSqlBatch,
  type SqlStatement
} from '../db/sql-batch';
import { getSystemPrisma } from '../prisma';
import { computeEffectiveStatus, type EntitlementFeature, type EntitlementSnapshot } from '../subscriptions/entitlements';
import type { WorkspaceAccess } from './access';

/**
 * One batched read for the workspace access check.
 *
 * The old path issued a dozen Prisma queries in sequence (membership, roles,
 * permissions, then the entitlement snapshot's subscription, policies,
 * features and seats). None of those reads depend on each other's results, so
 * they now travel as a single D1 batch and are mapped to the same
 * {@link WorkspaceAccess} shape.
 */
export async function loadWorkspaceAccess(
  userId: string,
  workspaceId: string,
  now: Date
): Promise<WorkspaceAccess | null> {
  const statements: SqlStatement[] = [
    {
      key: 'membership',
      sql:
        'SELECT m.id AS "membershipId", m.status AS "membershipStatus", ' +
        'w.id AS "workspaceId", w.name AS "workspaceName", w.legal_name AS "workspaceLegalName", w.type AS "workspaceType", w.mode AS "workspaceMode", w.status AS "workspaceStatus", w.slug AS "workspaceSlug", w.base_currency AS "workspaceBaseCurrency", w.timezone AS "workspaceTimezone", w.billing_email AS "workspaceBillingEmail", ' +
        'u.id AS "userId", u.email AS "email", u.name AS "name", u.phone AS "phone" ' +
        'FROM workspace_memberships m JOIN workspaces w ON w.id = m.workspace_id JOIN users u ON u.id = m.user_id ' +
        "WHERE m.workspace_id = ? AND m.user_id = ? AND m.status = 'ACTIVE' LIMIT 1",
      params: [workspaceId, userId]
    },
    {
      key: 'roles',
      sql:
        'SELECT r.id AS "roleId", r.key AS "roleKey", r.name AS "roleName", mr.created_at AS "linkCreatedAt" ' +
        'FROM membership_roles mr JOIN roles r ON r.id = mr.role_id ' +
        "WHERE mr.membership_id = (SELECT id FROM workspace_memberships WHERE workspace_id = ? AND user_id = ? AND status = 'ACTIVE' LIMIT 1)",
      params: [workspaceId, userId]
    },
    {
      key: 'permissions',
      sql:
        'SELECT DISTINCT rp.permission_key AS "permissionKey" ' +
        'FROM role_permissions rp ' +
        'WHERE rp.workspace_id = ? AND rp.role_id IN (' +
        "SELECT mr.role_id FROM membership_roles mr WHERE mr.membership_id = (SELECT id FROM workspace_memberships WHERE workspace_id = ? AND user_id = ? AND status = 'ACTIVE' LIMIT 1))",
      params: [workspaceId, workspaceId, userId]
    },
    {
      key: 'subscription',
      sql:
        'SELECT s.id AS "id", s.status AS "status", s.billing_interval AS "billingInterval", s.currency AS "currency", s.seat_quantity AS "seatQuantity", s.auto_renew AS "autoRenew", s.current_period_start AS "currentPeriodStart", s.current_period_end AS "currentPeriodEnd", s.trial_start AS "trialStart", s.trial_end AS "trialEnd", s.grace_ends_at AS "graceEndsAt", s.cancel_at_period_end AS "cancelAtPeriodEnd", ' +
        's.plan_version_id AS "planVersionId", pv.version_no AS "versionNo", pv.trial_days AS "trialDays", pv.included_seats AS "includedSeats", pv.min_seats AS "minSeats", pv.max_seats AS "maxSeats", ' +
        'p.code AS "planCode", p.name AS "planName", p.audience AS "planAudience", ' +
        'pp.amount AS "priceAmount", pp.currency AS "priceCurrency", pp.billing_interval AS "priceBillingInterval" ' +
        'FROM subscriptions s JOIN plan_versions pv ON pv.id = s.plan_version_id JOIN plans p ON p.id = pv.plan_id LEFT JOIN plan_prices pp ON pp.id = s.current_plan_price_id ' +
        'WHERE s.workspace_id = ? ORDER BY s.created_at DESC LIMIT 1',
      params: [workspaceId]
    },
    {
      key: 'policies',
      sql:
        'SELECT status AS "status", allow_read AS "allowRead", allow_writes AS "allowWrites", allow_invites AS "allowInvites", allow_new_orders AS "allowNewOrders", allow_automation AS "allowAutomation" FROM subscription_access_policies',
      params: []
    },
    {
      key: 'features',
      sql:
        'SELECT pf.feature_key AS "featureKey", pf.enabled AS "enabled", pf.limit_value AS "limitValue", f.name AS "name", f.category AS "category", f.value_type AS "valueType", f.unit AS "unit", f.quota_period AS "quotaPeriod" ' +
        'FROM plan_features pf JOIN features f ON f.key = pf.feature_key ' +
        'WHERE pf.plan_version_id = (SELECT plan_version_id FROM subscriptions WHERE workspace_id = ? ORDER BY created_at DESC LIMIT 1)',
      params: [workspaceId]
    },
    {
      key: 'seats',
      sql:
        'SELECT status AS "status", COUNT(*) AS "count" FROM license_seats ' +
        'WHERE workspace_id = ? AND subscription_id = (SELECT id FROM subscriptions WHERE workspace_id = ? ORDER BY created_at DESC LIMIT 1) ' +
        'GROUP BY status',
      params: [workspaceId, workspaceId]
    }
  ];

  const results = await runSqlBatch(getSystemPrisma(), statements);
  const membership = results.membership?.[0];
  if (!membership) return null;

  const roleRows = (results.roles ?? [])
    .map((row) => ({
      id: asText(row.roleId),
      key: asText(row.roleKey),
      name: asText(row.roleName),
      createdAt: asDate(row.linkCreatedAt)?.getTime() ?? 0
    }))
    .sort((a, b) => a.createdAt - b.createdAt || a.name.localeCompare(b.name));
  const roles = roleRows.map((row) => ({ id: row.id, key: row.key, name: row.name }));
  const permissions = new Set((results.permissions ?? []).map((row) => asText(row.permissionKey)));

  const workspace = {
    id: asText(membership.workspaceId),
    name: asText(membership.workspaceName),
    legalName: asOptionalText(membership.workspaceLegalName),
    type: asText(membership.workspaceType) as WorkspaceType,
    mode: asText(membership.workspaceMode) as OperatingMode,
    status: asText(membership.workspaceStatus) as WorkspaceStatus,
    slug: asText(membership.workspaceSlug),
    baseCurrency: asText(membership.workspaceBaseCurrency),
    timezone: asText(membership.workspaceTimezone),
    billingEmail: asOptionalText(membership.workspaceBillingEmail)
  };

  const subRow = results.subscription?.[0];
  const subscriptionRow = subRow
    ? {
        id: asText(subRow.id),
        status: asText(subRow.status) as SubscriptionStatus,
        billingInterval: asText(subRow.billingInterval) as BillingInterval,
        currency: asText(subRow.currency),
        seatQuantity: asNumber(subRow.seatQuantity),
        autoRenew: asBool(subRow.autoRenew),
        currentPeriodStart: asDate(subRow.currentPeriodStart),
        currentPeriodEnd: asDate(subRow.currentPeriodEnd),
        trialStart: asDate(subRow.trialStart),
        trialEnd: asDate(subRow.trialEnd),
        graceEndsAt: asDate(subRow.graceEndsAt),
        cancelAtPeriodEnd: asBool(subRow.cancelAtPeriodEnd),
        planVersionId: asText(subRow.planVersionId),
        versionNo: asNumber(subRow.versionNo),
        trialDays: asNumber(subRow.trialDays),
        includedSeats: asNumber(subRow.includedSeats),
        minSeats: asNumber(subRow.minSeats),
        maxSeats: subRow.maxSeats === null || subRow.maxSeats === undefined ? null : asNumber(subRow.maxSeats),
        planCode: asText(subRow.planCode),
        planName: asText(subRow.planName),
        planAudience: asText(subRow.planAudience) as PlanAudience,
        priceAmount: subRow.priceAmount === null || subRow.priceAmount === undefined ? null : String(subRow.priceAmount),
        priceCurrency: asOptionalText(subRow.priceCurrency),
        priceBillingInterval: asOptionalText(subRow.priceBillingInterval) as BillingInterval | null
      }
    : null;

  const storedStatus: SubscriptionStatus | 'NONE' = subscriptionRow?.status ?? 'NONE';
  const effectiveStatus = subscriptionRow ? computeEffectiveStatus(subscriptionRow, now) : ('NONE' as const);
  const policies = (results.policies ?? []).map((row) => ({
    status: asText(row.status) as SubscriptionStatus,
    allowRead: asBool(row.allowRead),
    allowWrites: asBool(row.allowWrites),
    allowInvites: asBool(row.allowInvites),
    allowNewOrders: asBool(row.allowNewOrders),
    allowAutomation: asBool(row.allowAutomation)
  }));
  const policy = effectiveStatus === 'NONE' ? null : policies.find((row) => row.status === effectiveStatus) ?? null;
  const workspaceActive = workspace.status === 'ACTIVE';

  const features: Record<string, EntitlementFeature> = {};
  for (const row of results.features ?? []) {
    const key = asText(row.featureKey);
    features[key] = {
      key,
      name: asText(row.name),
      category: asText(row.category),
      valueType: asText(row.valueType) as FeatureValueType,
      unit: asOptionalText(row.unit),
      quotaPeriod: asOptionalText(row.quotaPeriod),
      enabled: asBool(row.enabled),
      limitValue: row.limitValue === null || row.limitValue === undefined ? null : asNumber(row.limitValue)
    };
  }

  const seats = {
    quantity: subscriptionRow?.seatQuantity ?? 0,
    assigned: 0,
    reserved: 0,
    available: 0,
    revoked: 0
  };
  for (const row of results.seats ?? []) {
    const count = asNumber(row.count);
    const status = asText(row.status);
    if (status === 'ASSIGNED') seats.assigned = count;
    if (status === 'RESERVED') seats.reserved = count;
    if (status === 'AVAILABLE') seats.available = count;
    if (status === 'REVOKED') seats.revoked = count;
  }

  const entitlement: EntitlementSnapshot = {
    workspaceId,
    now,
    access: {
      storedSubscriptionStatus: storedStatus,
      subscriptionStatus: effectiveStatus,
      workspaceStatus: workspace.status,
      read: workspaceActive && !!policy?.allowRead,
      writes: workspaceActive && !!policy?.allowWrites,
      invites: workspaceActive && !!policy?.allowInvites,
      newOrders: workspaceActive && !!policy?.allowNewOrders,
      automation: workspaceActive && !!policy?.allowAutomation
    },
    features,
    seats,
    subscription: subscriptionRow
      ? {
          id: subscriptionRow.id,
          status: subscriptionRow.status,
          effectiveStatus,
          planCode: subscriptionRow.planCode,
          planName: subscriptionRow.planName,
          planAudience: subscriptionRow.planAudience,
          planVersionId: subscriptionRow.planVersionId,
          versionNo: subscriptionRow.versionNo,
          billingInterval: subscriptionRow.billingInterval,
          currency: subscriptionRow.currency,
          seatQuantity: subscriptionRow.seatQuantity,
          trialStart: subscriptionRow.trialStart,
          trialEnd: subscriptionRow.trialEnd,
          currentPeriodStart: subscriptionRow.currentPeriodStart,
          currentPeriodEnd: subscriptionRow.currentPeriodEnd,
          graceEndsAt: subscriptionRow.graceEndsAt,
          cancelAtPeriodEnd: subscriptionRow.cancelAtPeriodEnd,
          autoRenew: subscriptionRow.autoRenew,
          currentPrice:
            subscriptionRow.priceAmount !== null &&
            subscriptionRow.priceCurrency !== null &&
            subscriptionRow.priceBillingInterval !== null
              ? {
                  amount: subscriptionRow.priceAmount,
                  currency: subscriptionRow.priceCurrency,
                  billingInterval: subscriptionRow.priceBillingInterval
                }
              : null
        }
      : null,
    plan: subscriptionRow
      ? {
          code: subscriptionRow.planCode,
          name: subscriptionRow.planName,
          audience: subscriptionRow.planAudience,
          versionId: subscriptionRow.planVersionId,
          versionNo: subscriptionRow.versionNo,
          trialDays: subscriptionRow.trialDays,
          includedSeats: subscriptionRow.includedSeats,
          minSeats: subscriptionRow.minSeats,
          maxSeats: subscriptionRow.maxSeats
        }
      : null
  };

  return {
    userId,
    membershipId: asText(membership.membershipId),
    membershipStatus: asText(membership.membershipStatus) as MembershipStatus,
    workspace,
    user: {
      id: asText(membership.userId),
      email: asText(membership.email),
      name: asText(membership.name),
      phone: asOptionalText(membership.phone)
    },
    roles,
    permissions,
    isWorkspaceOwner: roles.some((role) => role.key === 'owner' || role.key === 'individual_owner'),
    entitlement
  };
}
