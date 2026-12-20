import 'server-only';
import type { WorkspaceAccess } from '../auth/access';
import { canAccess } from '../auth/access';
import { listBuyerOptions } from './buyers';
import { listFactoryOptions } from './factories';
import { listSupplierOptions } from './suppliers';

export type CommunicationTargetGroup = {
  label: string;
  options: Array<{ value: string; label: string; description?: string }>;
};

export async function loadCommunicationTargetGroups(access: WorkspaceAccess): Promise<CommunicationTargetGroup[]> {
  const groups: CommunicationTargetGroup[] = [];
  if (canAccess(access, { permission: 'buyer.read', feature: 'module.crm', mode: 'read' })) {
    const buyers = await listBuyerOptions(access.userId, access.workspace.id);
    if (buyers.length > 0) {
      groups.push({
        label: 'Buyers',
        options: buyers.map((buyer) => ({ value: 'BUYER:' + buyer.id, label: buyer.name, description: buyer.code }))
      });
    }
  }
  if (canAccess(access, { permission: 'factory.read', feature: 'module.crm', mode: 'read' })) {
    const factories = await listFactoryOptions(access.userId, access.workspace.id);
    if (factories.length > 0) {
      groups.push({
        label: 'Factories',
        options: factories.map((factory) => ({ value: 'FACTORY:' + factory.id, label: factory.name, description: factory.code }))
      });
    }
  }
  if (canAccess(access, { permission: 'supplier.read', feature: 'module.crm', mode: 'read' })) {
    const suppliers = await listSupplierOptions(access.userId, access.workspace.id);
    if (suppliers.length > 0) {
      groups.push({
        label: 'Suppliers',
        options: suppliers.map((supplier) => ({ value: 'SUPPLIER:' + supplier.id, label: supplier.name, description: supplier.code }))
      });
    }
  }
  return groups;
}
