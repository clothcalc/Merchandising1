import type { WorkspaceAccess } from '@/lib/auth/access';

export type NavIcon =
  | 'dashboard'
  | 'inquiries'
  | 'calculators'
  | 'fob_costing'
  | 'costing'
  | 'quotations'
  | 'orders'
  | 'production'
  | 'tna'
  | 'followups'
  | 'samples'
  | 'materials'
  | 'approvals'
  | 'production_monitor'
  | 'quality'
  | 'shipment'
  | 'invoices'
  | 'payments'
  | 'risk'
  | 'templates'
  | 'catalog'
  | 'buyers'
  | 'factories'
  | 'suppliers'
  | 'communications'
  | 'members'
  | 'invitations'
  | 'roles'
  | 'departments'
  | 'billing'
  | 'audit'
  | 'settings'
  | 'notifications';

export type NavItem = { href: string; label: string; icon: NavIcon };
export type NavGroup = { label: string; items: NavItem[] };

export function buildNavigation(workspaceId: string, access: WorkspaceAccess): NavGroup[] {
  const base = '/app/' + workspaceId;
  const permissions = access.permissions;
  const features = access.entitlement.features;
  const groups: NavGroup[] = [{ label: 'Workspace', items: [{ href: base + '/dashboard', label: 'Dashboard', icon: 'dashboard' }] }];

  if (features['module.notifications']?.enabled && permissions.has('notification.read')) {
    groups[0].items.push({ href: base + '/notifications', label: 'Notifications', icon: 'notifications' });
  }

  const merchandising: NavItem[] = [
    { href: base + '/calculators', label: 'Merchandising tools', icon: 'calculators' },
    { href: base + '/fob-costing', label: 'FOB costing sheet', icon: 'fob_costing' }
  ];
  if (features['module.inquiry']?.enabled && permissions.has('inquiry.read')) {
    merchandising.push({ href: base + '/inquiries', label: 'Inquiries', icon: 'inquiries' });
  }
  if (features['module.costing']?.enabled && permissions.has('costing.read')) {
    merchandising.push({ href: base + '/costing', label: 'Costing', icon: 'costing' });
  }
  if (features['module.quotation']?.enabled && permissions.has('quotation.read')) {
    merchandising.push({ href: base + '/quotations', label: 'Quotations', icon: 'quotations' });
  }
  if (features['module.orders']?.enabled && permissions.has('order.read')) {
    merchandising.push({ href: base + '/orders', label: 'Orders', icon: 'orders' });
  }
  if (features['module.orders']?.enabled && permissions.has('production_order.read')) {
    merchandising.push({ href: base + '/production-orders', label: 'Production orders', icon: 'production' });
  }
  if (features['module.tna']?.enabled && permissions.has('tna.read')) {
    merchandising.push({ href: base + '/tna', label: 'T&A board', icon: 'tna' });
  }
  if (features['module.tna']?.enabled && permissions.has('followup.read')) {
    merchandising.push({ href: base + '/follow-ups', label: 'Daily follow-up', icon: 'followups' });
  }
  if (features['module.samples']?.enabled && permissions.has('sample.read')) {
    merchandising.push({ href: base + '/samples', label: 'Samples', icon: 'samples' });
  }
  if (
    features['module.materials']?.enabled &&
    (permissions.has('fabric_booking.read') || permissions.has('trim_booking.read') || permissions.has('lab_dip.read'))
  ) {
    merchandising.push({ href: base + '/materials', label: 'Materials', icon: 'materials' });
  }
  if (
    permissions.has('approval.read') &&
    (features['module.samples']?.enabled || features['module.materials']?.enabled || features['module.orders']?.enabled)
  ) {
    merchandising.push({ href: base + '/approvals', label: 'Buyer approvals', icon: 'approvals' });
  }
  if (features['module.production']?.enabled && permissions.has('production_report.read')) {
    merchandising.push({ href: base + '/production', label: 'Production', icon: 'production_monitor' });
  }
  if (
    features['module.quality']?.enabled &&
    (permissions.has('quality_inspection.read') || permissions.has('defect.read'))
  ) {
    merchandising.push({ href: base + '/quality', label: 'Quality', icon: 'quality' });
  }
  if (features['module.shipment']?.enabled && permissions.has('shipment.read')) {
    merchandising.push({ href: base + '/shipments', label: 'Shipments', icon: 'shipment' });
  }
  if (features['module.shipment']?.enabled && permissions.has('commercial_invoice.read')) {
    merchandising.push({ href: base + '/invoices', label: 'Commercial invoices', icon: 'invoices' });
  }
  if (features['module.payments']?.enabled && permissions.has('payment_receipt.read')) {
    merchandising.push({ href: base + '/payments', label: 'Payments', icon: 'payments' });
  }
  if (
    permissions.has('order.read') &&
    (features['module.tna']?.enabled ||
      features['module.production']?.enabled ||
      features['module.quality']?.enabled ||
      features['module.shipment']?.enabled ||
      features['module.payments']?.enabled)
  ) {
    merchandising.push({ href: base + '/risk', label: 'Order risk', icon: 'risk' });
  }
  if (features['module.tna']?.enabled && permissions.has('tna.read')) {
    merchandising.push({ href: base + '/templates', label: 'T&A templates', icon: 'templates' });
  }
  if (
    (features['module.inquiry']?.enabled && permissions.has('inquiry.read')) ||
    (features['module.costing']?.enabled && permissions.has('costing.read'))
  ) {
    merchandising.push({ href: base + '/catalog', label: 'Catalog & templates', icon: 'catalog' });
  }
  if (merchandising.length > 0) groups.push({ label: 'Merchandising', items: merchandising });

  const crm: NavItem[] = [];
  if (features['module.crm']?.enabled) {
    if (permissions.has('buyer.read')) crm.push({ href: base + '/crm/buyers', label: 'Buyers', icon: 'buyers' });
    if (permissions.has('factory.read')) crm.push({ href: base + '/crm/factories', label: 'Factories', icon: 'factories' });
    if (permissions.has('supplier.read')) crm.push({ href: base + '/crm/suppliers', label: 'Suppliers', icon: 'suppliers' });
    if (permissions.has('communication.read')) crm.push({ href: base + '/communications', label: 'Communications', icon: 'communications' });
  }
  if (crm.length > 0) groups.push({ label: 'Relationships', items: crm });

  if (access.workspace.type === 'COMPANY' && features['module.team']?.enabled) {
    const team: NavItem[] = [];
    if (permissions.has('team.read')) {
      team.push({ href: base + '/members', label: 'Members', icon: 'members' });
      team.push({ href: base + '/invitations', label: 'Invitations', icon: 'invitations' });
    }
    if (permissions.has('role.read')) team.push({ href: base + '/roles', label: 'Roles', icon: 'roles' });
    if (permissions.has('department.read')) team.push({ href: base + '/departments', label: 'Departments', icon: 'departments' });
    if (team.length > 0) groups.push({ label: 'Team', items: team });
  }

  const admin: NavItem[] = [];
  if (permissions.has('subscription.read')) admin.push({ href: base + '/billing', label: 'Billing & plan', icon: 'billing' });
  if (permissions.has('audit.read')) admin.push({ href: base + '/audit', label: 'Audit log', icon: 'audit' });
  if (permissions.has('settings.read')) admin.push({ href: base + '/settings', label: 'Settings', icon: 'settings' });
  if (admin.length > 0) groups.push({ label: 'Administration', items: admin });

  return groups;
}
