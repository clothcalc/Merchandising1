import type { CrmTargetType } from './shared';

export type CrmEntityKey = 'buyers' | 'factories' | 'suppliers';
export type CrmResource = 'buyer' | 'factory' | 'supplier';

export type CrmEntityConfig = {
  key: CrmEntityKey;
  resource: CrmResource;
  targetType: CrmTargetType;
  singular: string;
  plural: string;
  basePath: string;
};

const ENTITIES: Record<CrmEntityKey, CrmEntityConfig> = {
  buyers: {
    key: 'buyers',
    resource: 'buyer',
    targetType: 'BUYER',
    singular: 'Buyer',
    plural: 'Buyers',
    basePath: '/crm/buyers'
  },
  factories: {
    key: 'factories',
    resource: 'factory',
    targetType: 'FACTORY',
    singular: 'Factory',
    plural: 'Factories',
    basePath: '/crm/factories'
  },
  suppliers: {
    key: 'suppliers',
    resource: 'supplier',
    targetType: 'SUPPLIER',
    singular: 'Supplier',
    plural: 'Suppliers',
    basePath: '/crm/suppliers'
  }
};

export function getCrmEntityConfig(entityKey: string): CrmEntityConfig | null {
  if (entityKey === 'buyers' || entityKey === 'factories' || entityKey === 'suppliers') {
    return ENTITIES[entityKey];
  }
  return null;
}

export function getCrmEntityConfigByTargetType(targetType: CrmTargetType): CrmEntityConfig {
  switch (targetType) {
    case 'BUYER':
      return ENTITIES.buyers;
    case 'FACTORY':
      return ENTITIES.factories;
    default:
      return ENTITIES.suppliers;
  }
}
