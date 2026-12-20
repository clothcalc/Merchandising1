import type { WorkspaceAccess } from '@/lib/auth/access';

export type NavIcon =
  | 'dashboard'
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
  | 'settings';

export type NavItem = { href: string; label: string; icon: NavIcon };
export type NavGroup = { label: string; items: NavItem[] };

export function buildNavigation(workspaceId: string, access: WorkspaceAccess): NavGroup[] {
  const base = '/app/' + workspaceId;
  const permissions = access.permissions;
  const features = access.entitlement.features;
  const groups: NavGroup[] = [{ label: 'Workspace', items: [{ href: base + '/dashboard', label: 'Dashboard', icon: 'dashboard' }] }];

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
      team.push({ href: base + '/team/members', label: 'Members', icon: 'members' });
      team.push({ href: base + '/team/invitations', label: 'Invitations', icon: 'invitations' });
    }
    if (permissions.has('role.read')) team.push({ href: base + '/team/roles', label: 'Roles', icon: 'roles' });
    if (permissions.has('department.read')) team.push({ href: base + '/team/departments', label: 'Departments', icon: 'departments' });
    if (team.length > 0) groups.push({ label: 'Team', items: team });
  }

  const admin: NavItem[] = [];
  if (permissions.has('subscription.read')) admin.push({ href: base + '/billing', label: 'Billing & plan', icon: 'billing' });
  if (permissions.has('audit.read')) admin.push({ href: base + '/audit', label: 'Audit log', icon: 'audit' });
  if (permissions.has('settings.read')) admin.push({ href: base + '/settings', label: 'Settings', icon: 'settings' });
  if (admin.length > 0) groups.push({ label: 'Administration', items: admin });

  return groups;
}
