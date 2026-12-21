// Runtime seed configuration for the Phase 1 permission catalog, default role
// templates, feature catalog, subscription access policy and local plan
// fixtures. Plan prices and limits below are DEV/UAT FIXTURES, not commercial
// decisions. Runtime services read configuration from the database only.

export type PermissionSeed = {
  key: string;
  name: string;
  description: string;
  resource: string;
  action: string;
};

type ResourceDef = { label: string; actions: string[] };

export const ACTION_LABELS: Record<string, string> = {
  read: 'View',
  create: 'Create',
  update: 'Edit',
  archive: 'Archive',
  export: 'Export',
  submit: 'Submit',
  approve: 'Approve',
  reject: 'Reject',
  convert: 'Convert',
  cancel: 'Cancel',
  revise: 'Revise',
  allocate: 'Allocate',
  close: 'Close',
  approve_internal: 'Approve internally',
  manage_template: 'Manage templates',
  correct: 'Correct',
  decide: 'Decide',
  waive: 'Waive',
  regenerate: 'Regenerate',
  confirm: 'Confirm',
  upload: 'Upload',
  download: 'Download',
  manage_access: 'Manage access',
  manage: 'Manage',
  'update.operational': 'Edit operational fields',
  'update.commercial': 'Edit commercial fields'
};

export const RESOURCES: Record<string, ResourceDef> = {
  buyer: { label: 'Buyers', actions: ['read', 'create', 'update', 'archive', 'export'] },
  factory: { label: 'Factories', actions: ['read', 'create', 'update', 'archive', 'export'] },
  supplier: { label: 'Suppliers', actions: ['read', 'create', 'update', 'archive', 'export'] },
  contact: { label: 'CRM contacts', actions: ['read', 'create', 'update', 'archive', 'export'] },
  communication: { label: 'CRM communications', actions: ['read', 'create', 'update', 'archive'] },
  inquiry: { label: 'Inquiries', actions: ['read', 'create', 'update', 'submit', 'approve', 'reject', 'export', 'convert'] },
  rfq: { label: 'Factory RFQs', actions: ['read', 'create', 'update', 'cancel', 'export'] },
  costing: { label: 'Costings', actions: ['read', 'create', 'update', 'submit', 'approve', 'reject', 'export'] },
  quotation: { label: 'Quotations', actions: ['read', 'create', 'update', 'submit', 'approve', 'reject', 'export', 'convert'] },
  factory_quotation: { label: 'Factory quotations', actions: ['read', 'create', 'update', 'submit', 'approve', 'export'] },
  order: { label: 'Orders', actions: ['read', 'create', 'update.operational', 'update.commercial', 'revise', 'cancel', 'approve', 'export'] },
  production_order: { label: 'Production orders', actions: ['read', 'create', 'allocate', 'update', 'close'] },
  tna: { label: 'T&A plans', actions: ['read', 'create', 'update', 'approve', 'regenerate', 'manage_template', 'export'] },
  followup: { label: 'Daily follow-ups', actions: ['read', 'create', 'correct', 'export'] },
  approval: { label: 'Buyer approvals', actions: ['read', 'create', 'submit', 'decide', 'waive', 'export'] },
  sample: { label: 'Samples', actions: ['read', 'create', 'update', 'approve_internal', 'export'] },
  lab_dip: { label: 'Lab dips', actions: ['read', 'create', 'update', 'approve_internal', 'export'] },
  fabric_booking: { label: 'Fabric bookings', actions: ['read', 'create', 'update', 'approve_internal', 'export'] },
  trim_booking: { label: 'Trim bookings', actions: ['read', 'create', 'update', 'approve_internal', 'export'] },
  production_report: { label: 'Production reports', actions: ['read', 'create', 'update', 'close', 'export'] },
  quality_inspection: { label: 'Quality inspections', actions: ['read', 'create', 'update', 'close', 'export'] },
  defect: { label: 'Quality defects', actions: ['read', 'create', 'update', 'close', 'export'] },
  shipment: { label: 'Shipments', actions: ['read', 'create', 'update', 'confirm', 'cancel', 'export'] },
  commercial_invoice: { label: 'Commercial invoices', actions: ['read', 'create', 'update', 'confirm', 'cancel', 'export'] },
  payment_receipt: { label: 'Payment receipts', actions: ['read', 'create', 'update', 'confirm', 'cancel', 'export'] },
  document: { label: 'Documents', actions: ['read', 'upload', 'update', 'archive', 'download', 'manage_access'] },
  report: { label: 'Reports', actions: ['read', 'export'] },
  team: { label: 'Team', actions: ['read', 'manage'] },
  role: { label: 'Roles', actions: ['read', 'manage'] },
  department: { label: 'Departments', actions: ['read', 'manage'] },
  subscription: { label: 'Subscription', actions: ['read', 'manage'] },
  license: { label: 'Licences', actions: ['read', 'manage'] },
  audit: { label: 'Audit log', actions: ['read', 'export'] },
  settings: { label: 'Workspace settings', actions: ['read', 'manage'] }
};

export const permissionSeeds: PermissionSeed[] = Object.entries(RESOURCES).flatMap(([resource, def]) =>
  def.actions.map((action) => ({
    key: `${resource}.${action}`,
    name: `${ACTION_LABELS[action] ?? action} — ${def.label}`,
    description: `${ACTION_LABELS[action] ?? action} permission for ${def.label.toLowerCase()}.`,
    resource,
    action
  }))
);

function allPermissionKeys(): string[] {
  return Object.entries(RESOURCES).flatMap(([resource, def]) => def.actions.map((action) => `${resource}.${action}`));
}

function read(resource: string): Record<string, string[]> {
  return { [resource]: [`${resource}.read`] };
}

function keys(resource: string, actions: string[]): Record<string, string[]> {
  return { [resource]: actions.map((action) => `${resource}.${action}`) };
}

function merge(...parts: Record<string, string[]>[]): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const part of parts) {
    for (const [resource, actions] of Object.entries(part)) {
      const set = new Set([...(out[resource] ?? []), ...actions]);
      out[resource] = [...set];
    }
  }
  return out;
}

const crmRead = merge(read('buyer'), read('factory'), read('supplier'), read('contact'), read('communication'));
const crmWork = merge(
  keys('buyer', ['read', 'create', 'update', 'export']),
  keys('factory', ['read', 'create', 'update', 'export']),
  keys('supplier', ['read', 'create', 'update', 'export']),
  keys('contact', ['read', 'create', 'update', 'export']),
  keys('communication', ['read', 'create', 'update'])
);
const crmManage = merge(
  keys('buyer', ['read', 'create', 'update', 'archive', 'export']),
  keys('factory', ['read', 'create', 'update', 'archive', 'export']),
  keys('supplier', ['read', 'create', 'update', 'archive', 'export']),
  keys('contact', ['read', 'create', 'update', 'archive', 'export']),
  keys('communication', ['read', 'create', 'update', 'archive'])
);

const baseRead = merge(
  read('inquiry'),
  read('rfq'),
  read('costing'),
  read('quotation'),
  read('factory_quotation'),
  read('order'),
  read('production_order'),
  read('tna'),
  read('followup'),
  read('approval'),
  read('sample'),
  read('lab_dip'),
  read('fabric_booking'),
  read('trim_booking'),
  read('production_report'),
  read('quality_inspection'),
  read('defect'),
  read('shipment'),
  read('commercial_invoice'),
  read('payment_receipt'),
  read('document'),
  keys('report', ['read', 'export'])
);

const departmentUpdate = merge(
  keys('tna', ['read', 'update']),
  keys('followup', ['read', 'create', 'correct'])
);

export type RoleSeed = {
  key: string;
  name: string;
  description: string;
  isEditable: boolean;
  permissionKeys: string[];
};

function grantMap(map: Record<string, string[]>): string[] {
  // keys()/read() already return fully-qualified permission keys.
  return Object.entries(map).flatMap(([, permissionKeys]) => permissionKeys);
}

const allKeys = allPermissionKeys();
const ownManageExcluded = new Set(['team.manage', 'role.manage', 'department.manage', 'subscription.manage', 'license.manage', 'settings.manage']);

const senior = grantMap(
  merge(
    crmWork,
    keys('inquiry', ['read', 'create', 'update', 'export']),
    keys('rfq', ['read', 'create', 'update', 'export']),
    keys('costing', ['read', 'create', 'update', 'submit', 'export']),
    keys('quotation', ['read', 'create', 'update', 'submit', 'export']),
    keys('factory_quotation', ['read', 'create', 'update', 'submit', 'export']),
    keys('order', ['read', 'create', 'update.operational', 'export']),
    keys('production_order', ['read']),
    keys('tna', ['read', 'create', 'update', 'export']),
    keys('followup', ['read', 'create', 'correct', 'export']),
    keys('approval', ['read', 'create', 'export']),
    keys('sample', ['read', 'create', 'update', 'export']),
    keys('lab_dip', ['read', 'create', 'update', 'export']),
    keys('fabric_booking', ['read', 'create', 'update', 'export']),
    keys('trim_booking', ['read', 'create', 'update', 'export']),
    keys('production_report', ['read', 'create', 'update', 'export']),
    keys('quality_inspection', ['read', 'export']),
    keys('defect', ['read', 'export']),
    keys('shipment', ['read', 'create', 'update', 'export']),
    keys('commercial_invoice', ['read', 'export']),
    keys('payment_receipt', ['read', 'export']),
    keys('document', ['read', 'upload', 'update', 'download']),
    keys('report', ['read', 'export'])
  )
);

const merchandiser = grantMap(
  merge(
    crmWork,
    keys('inquiry', ['read', 'create', 'update', 'export']),
    keys('rfq', ['read', 'create', 'update', 'export']),
    keys('costing', ['read', 'create', 'update', 'submit', 'export']),
    keys('quotation', ['read', 'create', 'update', 'submit', 'export']),
    keys('factory_quotation', ['read', 'create', 'update', 'submit', 'export']),
    keys('order', ['read', 'create', 'update.operational', 'export']),
    keys('production_order', ['read']),
    keys('tna', ['read', 'create', 'update', 'export']),
    keys('followup', ['read', 'create', 'correct', 'export']),
    keys('approval', ['read', 'create', 'export']),
    keys('sample', ['read', 'create', 'update', 'export']),
    keys('lab_dip', ['read', 'create', 'update', 'export']),
    keys('fabric_booking', ['read', 'create', 'update', 'export']),
    keys('trim_booking', ['read', 'create', 'update', 'export']),
    keys('production_report', ['read', 'update', 'export']),
    keys('quality_inspection', ['read']),
    keys('defect', ['read']),
    keys('shipment', ['read', 'update', 'export']),
    keys('commercial_invoice', ['read']),
    keys('payment_receipt', ['read']),
    keys('document', ['read', 'upload', 'update', 'download']),
    keys('report', ['read', 'export'])
  )
);

const sampleCoordinator = grantMap(
  merge(
    crmRead,
    read('inquiry'),
    read('rfq'),
    read('order'),
    read('production_order'),
    keys('tna', ['read', 'update']),
    keys('followup', ['read', 'create', 'correct']),
    keys('approval', ['read', 'create']),
    keys('sample', ['read', 'create', 'update', 'approve_internal', 'export']),
    keys('lab_dip', ['read', 'create', 'update', 'approve_internal', 'export']),
    keys('fabric_booking', ['read']),
    keys('trim_booking', ['read']),
    keys('production_report', ['read']),
    keys('quality_inspection', ['read']),
    keys('defect', ['read']),
    keys('shipment', ['read']),
    keys('document', ['read', 'upload', 'update', 'download']),
    keys('report', ['read', 'export'])
  )
);

const production = grantMap(
  merge(
    crmRead,
    read('inquiry'),
    read('rfq'),
    read('order'),
    read('production_order'),
    keys('tna', ['read', 'update']),
    keys('followup', ['read', 'create', 'correct']),
    keys('approval', ['read']),
    read('sample'),
    read('lab_dip'),
    keys('fabric_booking', ['read']),
    keys('trim_booking', ['read']),
    keys('production_report', ['read', 'create', 'update', 'close', 'export']),
    read('quality_inspection'),
    read('defect'),
    keys('shipment', ['read']),
    keys('document', ['read', 'upload', 'update', 'download']),
    keys('report', ['read', 'export'])
  )
);

const quality = grantMap(
  merge(
    crmRead,
    read('inquiry'),
    read('rfq'),
    read('order'),
    read('production_order'),
    keys('tna', ['read', 'update']),
    keys('followup', ['read', 'create', 'correct']),
    keys('approval', ['read']),
    read('sample'),
    read('lab_dip'),
    keys('fabric_booking', ['read']),
    keys('trim_booking', ['read']),
    read('production_report'),
    keys('quality_inspection', ['read', 'create', 'update', 'close', 'export']),
    keys('defect', ['read', 'create', 'update', 'close', 'export']),
    keys('shipment', ['read']),
    keys('document', ['read', 'upload', 'update', 'download']),
    keys('report', ['read', 'export'])
  )
);

const commercial = grantMap(
  merge(
    crmRead,
    read('inquiry'),
    read('rfq'),
    read('costing'),
    read('quotation'),
    read('factory_quotation'),
    read('order'),
    read('production_order'),
    keys('tna', ['read', 'update']),
    keys('followup', ['read', 'create', 'correct']),
    keys('approval', ['read']),
    read('sample'),
    read('lab_dip'),
    keys('fabric_booking', ['read']),
    keys('trim_booking', ['read']),
    read('production_report'),
    read('quality_inspection'),
    read('defect'),
    keys('shipment', ['read', 'create', 'update', 'confirm', 'cancel', 'export']),
    keys('commercial_invoice', ['read', 'create', 'update', 'confirm', 'cancel', 'export']),
    keys('payment_receipt', ['read', 'create', 'update', 'confirm', 'cancel', 'export']),
    keys('document', ['read', 'upload', 'update', 'download']),
    keys('report', ['read', 'export'])
  )
);

const viewer = grantMap(
  merge(
    crmRead,
    baseRead
  )
);

export const roleSeeds: RoleSeed[] = [
  {
    key: 'owner',
    name: 'Owner / Administrator',
    description: 'Full workspace control, including team, roles, licences and settings.',
    isEditable: false,
    permissionKeys: allKeys
  },
  {
    key: 'manager',
    name: 'Merchandising Manager',
    description: 'Manages merchandising operations and reviews work; team and billing management are restricted.',
    isEditable: true,
    permissionKeys: allKeys.filter((key) => !ownManageExcluded.has(key))
  },
  {
    key: 'senior_merchandiser',
    name: 'Senior Merchandiser',
    description: 'Manages assigned buyers and orders and creates operational records.',
    isEditable: true,
    permissionKeys: senior
  },
  {
    key: 'merchandiser',
    name: 'Merchandiser',
    description: 'Works on assigned buyers and orders across the merchandising lifecycle.',
    isEditable: true,
    permissionKeys: merchandiser
  },
  {
    key: 'sample_coordinator',
    name: 'Sample Coordinator',
    description: 'Coordinates samples, lab dips and internal sample approvals.',
    isEditable: true,
    permissionKeys: sampleCoordinator
  },
  {
    key: 'production',
    name: 'Production Team',
    description: 'Owns production plans, daily reports and production milestones.',
    isEditable: true,
    permissionKeys: production
  },
  {
    key: 'quality',
    name: 'Quality Team',
    description: 'Owns inspections, defects and corrective quality actions.',
    isEditable: true,
    permissionKeys: quality
  },
  {
    key: 'commercial',
    name: 'Commercial / Shipping Team',
    description: 'Handles shipments, commercial documents, invoices and payment follow-up.',
    isEditable: true,
    permissionKeys: commercial
  },
  {
    key: 'viewer',
    name: 'Viewer / Management',
    description: 'Read-only access to operational data and reports.',
    isEditable: true,
    permissionKeys: viewer
  },
  {
    key: 'individual_owner',
    name: 'Individual Owner',
    description: 'Owns a private personal workspace. Cannot manage employees, roles or departments.',
    isEditable: false,
    permissionKeys: allKeys.filter((key) => !/^(team|role|department)\./.test(key))
  }
];

// ---------------------------------------------------------------------------
// Feature catalog and plan fixtures
// ---------------------------------------------------------------------------

export const featureSeeds: {
  key: string;
  name: string;
  category: string;
  valueType: 'BOOLEAN' | 'QUOTA' | 'LEVEL';
  unit: string | null;
  quotaPeriod: string | null;
}[] = [
  { key: 'module.crm', name: 'CRM and contacts', category: 'Modules', valueType: 'BOOLEAN', unit: null, quotaPeriod: null },
  { key: 'module.inquiry', name: 'Inquiry management', category: 'Modules', valueType: 'BOOLEAN', unit: null, quotaPeriod: null },
  { key: 'module.costing', name: 'Costing', category: 'Modules', valueType: 'BOOLEAN', unit: null, quotaPeriod: null },
  { key: 'module.quotation', name: 'Quotations', category: 'Modules', valueType: 'BOOLEAN', unit: null, quotaPeriod: null },
  { key: 'module.orders', name: 'Orders', category: 'Modules', valueType: 'BOOLEAN', unit: null, quotaPeriod: null },
  { key: 'module.tna', name: 'T&A and daily follow-up', category: 'Modules', valueType: 'BOOLEAN', unit: null, quotaPeriod: null },
  { key: 'module.samples', name: 'Samples', category: 'Modules', valueType: 'BOOLEAN', unit: null, quotaPeriod: null },
  { key: 'module.materials', name: 'Fabric and trims', category: 'Modules', valueType: 'BOOLEAN', unit: null, quotaPeriod: null },
  { key: 'module.production', name: 'Production', category: 'Modules', valueType: 'BOOLEAN', unit: null, quotaPeriod: null },
  { key: 'module.quality', name: 'Quality', category: 'Modules', valueType: 'BOOLEAN', unit: null, quotaPeriod: null },
  { key: 'module.shipment', name: 'Shipment and documentation', category: 'Modules', valueType: 'BOOLEAN', unit: null, quotaPeriod: null },
  { key: 'module.payments', name: 'Payment follow-up', category: 'Modules', valueType: 'BOOLEAN', unit: null, quotaPeriod: null },
  { key: 'module.reports', name: 'Reports', category: 'Modules', valueType: 'BOOLEAN', unit: null, quotaPeriod: null },
  { key: 'module.notifications', name: 'Notifications', category: 'Modules', valueType: 'BOOLEAN', unit: null, quotaPeriod: null },
  { key: 'module.team', name: 'Team and licence management', category: 'Modules', valueType: 'BOOLEAN', unit: null, quotaPeriod: null },
  { key: 'mode.factory', name: 'Factory merchandising', category: 'Operating modes', valueType: 'BOOLEAN', unit: null, quotaPeriod: null },
  { key: 'mode.buying_house', name: 'Buying-house merchandising', category: 'Operating modes', valueType: 'BOOLEAN', unit: null, quotaPeriod: null },
  { key: 'orders.active.max', name: 'Active orders', category: 'Quotas', valueType: 'QUOTA', unit: 'count', quotaPeriod: null },
  { key: 'storage.gb.max', name: 'Document storage', category: 'Quotas', valueType: 'QUOTA', unit: 'GB', quotaPeriod: null },
  { key: 'notifications.monthly.max', name: 'Monthly notifications', category: 'Quotas', valueType: 'QUOTA', unit: 'count', quotaPeriod: 'MONTHLY' }
];

type PlanSeed = {
  code: string;
  name: string;
  audience: 'INDIVIDUAL' | 'COMPANY';
  description: string;
  isDefaultForSignup: boolean;
  sortOrder: number;
  trialDays: number;
  includedSeats: number;
  minSeats: number;
  maxSeats: number;
  prices: { billingInterval: 'MONTHLY' | 'YEARLY'; currency: string; amount: string }[];
};

export const planSeeds: PlanSeed[] = [
  {
    code: 'individual-trial',
    name: 'Individual Free Trial',
    audience: 'INDIVIDUAL',
    description: 'Private personal workspace. Local UAT fixture: 14-day trial.',
    isDefaultForSignup: true,
    sortOrder: 10,
    trialDays: 14,
    includedSeats: 1,
    minSeats: 1,
    maxSeats: 1,
    prices: [
      { billingInterval: 'MONTHLY', currency: 'USD', amount: '0.0000' },
      { billingInterval: 'YEARLY', currency: 'USD', amount: '0.0000' }
    ]
  },
  {
    code: 'individual-monthly',
    name: 'Individual Monthly',
    audience: 'INDIVIDUAL',
    description: 'Private personal workspace, monthly billing. Local UAT fixture pricing.',
    isDefaultForSignup: false,
    sortOrder: 20,
    trialDays: 0,
    includedSeats: 1,
    minSeats: 1,
    maxSeats: 1,
    prices: [
      { billingInterval: 'MONTHLY', currency: 'USD', amount: '0.0000' },
      { billingInterval: 'YEARLY', currency: 'USD', amount: '0.0000' }
    ]
  },
  {
    code: 'individual-yearly',
    name: 'Individual Yearly',
    audience: 'INDIVIDUAL',
    description: 'Private personal workspace, annual billing. Local UAT fixture pricing.',
    isDefaultForSignup: false,
    sortOrder: 30,
    trialDays: 0,
    includedSeats: 1,
    minSeats: 1,
    maxSeats: 1,
    prices: [
      { billingInterval: 'MONTHLY', currency: 'USD', amount: '0.0000' },
      { billingInterval: 'YEARLY', currency: 'USD', amount: '0.0000' }
    ]
  },
  {
    code: 'corporate-small-team',
    name: 'Corporate Small Team',
    audience: 'COMPANY',
    description: 'Team workspace with 5 included seats. Local UAT fixture: 14-day trial.',
    isDefaultForSignup: true,
    sortOrder: 40,
    trialDays: 14,
    includedSeats: 5,
    minSeats: 1,
    maxSeats: 15,
    prices: [
      { billingInterval: 'MONTHLY', currency: 'USD', amount: '0.0000' },
      { billingInterval: 'YEARLY', currency: 'USD', amount: '0.0000' }
    ]
  },
  {
    code: 'corporate-business',
    name: 'Corporate Business',
    audience: 'COMPANY',
    description: 'Growing company workspace with 20 included seats. Local UAT fixture pricing.',
    isDefaultForSignup: false,
    sortOrder: 50,
    trialDays: 0,
    includedSeats: 20,
    minSeats: 5,
    maxSeats: 100,
    prices: [
      { billingInterval: 'MONTHLY', currency: 'USD', amount: '0.0000' },
      { billingInterval: 'YEARLY', currency: 'USD', amount: '0.0000' }
    ]
  },
  {
    code: 'corporate-enterprise',
    name: 'Corporate Enterprise',
    audience: 'COMPANY',
    description: 'Large company workspace with 50 included seats and configurable extra capacity. Local UAT fixture pricing.',
    isDefaultForSignup: false,
    sortOrder: 60,
    trialDays: 0,
    includedSeats: 50,
    minSeats: 10,
    maxSeats: 500,
    prices: [
      { billingInterval: 'MONTHLY', currency: 'USD', amount: '0.0000' },
      { billingInterval: 'YEARLY', currency: 'USD', amount: '0.0000' }
    ]
  }
];

export function planFeatureState(audience: 'INDIVIDUAL' | 'COMPANY'): Record<string, { enabled: boolean; limitValue: string | null }> {
  const state: Record<string, { enabled: boolean; limitValue: string | null }> = {};
  for (const feature of featureSeeds) {
    if (feature.valueType === 'QUOTA') {
      state[feature.key] = { enabled: true, limitValue: null };
      continue;
    }
    const isTeam = feature.key === 'module.team';
    if (isTeam) {
      state[feature.key] = { enabled: audience === 'COMPANY', limitValue: null };
    } else if (feature.key.startsWith('mode.')) {
      state[feature.key] = { enabled: true, limitValue: null };
    } else {
      state[feature.key] = { enabled: true, limitValue: null };
    }
  }
  return state;
}

// ---------------------------------------------------------------------------
// Subscription state policy (configurable in the database)
// ---------------------------------------------------------------------------

export const accessPolicySeeds: {
  status: 'TRIALING' | 'ACTIVE' | 'PAST_DUE' | 'GRACE' | 'EXPIRED' | 'SUSPENDED' | 'CANCELLED';
  label: string;
  description: string;
  allowRead: boolean;
  allowWrites: boolean;
  allowInvites: boolean;
  allowNewOrders: boolean;
  allowAutomation: boolean;
}[] = [
  {
    status: 'TRIALING',
    label: 'Trial',
    description: 'Trial features and limits apply. Trial-end reminders are configurable.',
    allowRead: true,
    allowWrites: true,
    allowInvites: true,
    allowNewOrders: true,
    allowAutomation: true
  },
  {
    status: 'ACTIVE',
    label: 'Active',
    description: 'Full entitlements for the current plan version.',
    allowRead: true,
    allowWrites: true,
    allowInvites: true,
    allowNewOrders: true,
    allowAutomation: true
  },
  {
    status: 'PAST_DUE',
    label: 'Past due',
    description: 'Payment is past due; access continues inside the configured grace policy.',
    allowRead: true,
    allowWrites: true,
    allowInvites: true,
    allowNewOrders: true,
    allowAutomation: true
  },
  {
    status: 'GRACE',
    label: 'Grace period',
    description: 'Time-boxed continuation. New invitations, orders and automation can be restricted by policy.',
    allowRead: true,
    allowWrites: true,
    allowInvites: false,
    allowNewOrders: false,
    allowAutomation: false
  },
  {
    status: 'EXPIRED',
    label: 'Expired',
    description: 'Read-only and export mode. Data is retained; new invitations, orders and paid writes are blocked.',
    allowRead: true,
    allowWrites: false,
    allowInvites: false,
    allowNewOrders: false,
    allowAutomation: false
  },
  {
    status: 'SUSPENDED',
    label: 'Suspended',
    description: 'Platform suspension. Workspace access is blocked and data is retained.',
    allowRead: false,
    allowWrites: false,
    allowInvites: false,
    allowNewOrders: false,
    allowAutomation: false
  },
  {
    status: 'CANCELLED',
    label: 'Cancelled at period end',
    description: 'Access continues until the current period ends, then the entitlement becomes read-only.',
    allowRead: true,
    allowWrites: true,
    allowInvites: true,
    allowNewOrders: true,
    allowAutomation: true
  }
];

// ---------------------------------------------------------------------------
// Phase 2 workspace reference fixtures (categories and costing templates).
// These contain labels and unit defaults only. No prices or commercial limits
// are seeded here; every amount is entered by the workspace and calculated by
// the server.
// ---------------------------------------------------------------------------

export const productCategorySeeds: { code: string; name: string; description: string }[] = [
  { code: 'WOVEN', name: 'Woven garments', description: 'Shirts, trousers, jackets and woven separates.' },
  { code: 'KNIT', name: 'Knitwear', description: 'T-shirts, polos, sweatshirts and knitted tops.' },
  { code: 'SWEATER', name: 'Sweaters', description: 'Flat-knit and fully fashioned sweaters.' },
  { code: 'OUTERWEAR', name: 'Outerwear', description: 'Padded jackets, coats and technical outerwear.' },
  { code: 'WORKWEAR', name: 'Workwear', description: 'Uniforms, coveralls and protective garments.' },
  { code: 'BAGS_CAPS', name: 'Bags and caps', description: 'Bags, caps and accessories.' }
];

export type CostingTemplateSeed = {
  name: string;
  categoryCode: string | null;
  description: string;
  lines: {
    category: string;
    label: string;
    defaultUnit: string | null;
    isRequired: boolean;
  }[];
};

const baseCostingLines: CostingTemplateSeed['lines'] = [
  { category: 'FABRIC', label: 'Fabric consumption and price', defaultUnit: 'kg', isRequired: true },
  { category: 'TRIMS', label: 'Trims and accessories', defaultUnit: 'set', isRequired: true },
  { category: 'CM', label: 'CM / CMT', defaultUnit: 'pcs', isRequired: true },
  { category: 'PRINTING', label: 'Printing', defaultUnit: 'pcs', isRequired: false },
  { category: 'EMBROIDERY', label: 'Embroidery', defaultUnit: 'pcs', isRequired: false },
  { category: 'WASHING', label: 'Washing', defaultUnit: 'pcs', isRequired: false },
  { category: 'TESTING', label: 'Testing', defaultUnit: 'pcs', isRequired: false },
  { category: 'COMMERCIAL', label: 'Commercial expenses', defaultUnit: 'pcs', isRequired: false },
  { category: 'TRANSPORT', label: 'Transport', defaultUnit: 'pcs', isRequired: false },
  { category: 'PACKAGING', label: 'Polybag and carton', defaultUnit: 'pcs', isRequired: false },
  { category: 'OTHER', label: 'Other expenses', defaultUnit: 'pcs', isRequired: false }
];

function templateLines(category: string, label: string): CostingTemplateSeed['lines'] {
  return [
    { category: 'FABRIC', label, defaultUnit: 'kg', isRequired: true },
    ...baseCostingLines.filter((line) => line.category !== 'FABRIC')
  ];
}

export const costingTemplateSeeds: CostingTemplateSeed[] = [
  {
    name: 'General garment costing',
    categoryCode: null,
    description: 'Default template covering fabric, trims, CM, finishing and overheads.',
    lines: baseCostingLines
  },
  {
    name: 'Woven garment costing',
    categoryCode: 'WOVEN',
    description: 'Woven tops and bottoms with fabric, trims, CM and finishing lines.',
    lines: templateLines('WOVEN', 'Woven fabric consumption and price')
  },
  {
    name: 'Knit garment costing',
    categoryCode: 'KNIT',
    description: 'Knitted garments with yarn/fabric, trims and CM lines.',
    lines: templateLines('KNIT', 'Knit fabric consumption and price')
  },
  {
    name: 'Sweater costing',
    categoryCode: 'SWEATER',
    description: 'Flat-knit sweater costing with yarn, trims and making-up lines.',
    lines: [
      { category: 'FABRIC', label: 'Yarn consumption and price', defaultUnit: 'kg', isRequired: true },
      { category: 'TRIMS', label: 'Labels, buttons and trims', defaultUnit: 'set', isRequired: true },
      { category: 'CM', label: 'Knitting and linking CM', defaultUnit: 'pcs', isRequired: true },
      { category: 'WASHING', label: 'Washing and finishing', defaultUnit: 'pcs', isRequired: false },
      { category: 'TESTING', label: 'Testing', defaultUnit: 'pcs', isRequired: false },
      { category: 'COMMERCIAL', label: 'Commercial expenses', defaultUnit: 'pcs', isRequired: false },
      { category: 'TRANSPORT', label: 'Transport', defaultUnit: 'pcs', isRequired: false },
      { category: 'PACKAGING', label: 'Polybag and carton', defaultUnit: 'pcs', isRequired: false },
      { category: 'OTHER', label: 'Other expenses', defaultUnit: 'pcs', isRequired: false }
    ]
  },
  {
    name: 'Outerwear costing',
    categoryCode: 'OUTERWEAR',
    description: 'Outerwear costing with shell, lining, insulation and trims.',
    lines: [
      { category: 'FABRIC', label: 'Shell and lining fabric', defaultUnit: 'kg', isRequired: true },
      { category: 'TRIMS', label: 'Zips, snaps and trims', defaultUnit: 'set', isRequired: true },
      { category: 'CM', label: 'CM / CMT', defaultUnit: 'pcs', isRequired: true },
      { category: 'PRINTING', label: 'Printing and logo', defaultUnit: 'pcs', isRequired: false },
      { category: 'EMBROIDERY', label: 'Embroidery', defaultUnit: 'pcs', isRequired: false },
      { category: 'TESTING', label: 'Testing', defaultUnit: 'pcs', isRequired: false },
      { category: 'COMMERCIAL', label: 'Commercial expenses', defaultUnit: 'pcs', isRequired: false },
      { category: 'TRANSPORT', label: 'Transport', defaultUnit: 'pcs', isRequired: false },
      { category: 'PACKAGING', label: 'Polybag and carton', defaultUnit: 'pcs', isRequired: false },
      { category: 'OTHER', label: 'Other expenses', defaultUnit: 'pcs', isRequired: false }
    ]
  }
];
