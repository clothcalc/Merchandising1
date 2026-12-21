import type { Prisma } from '@prisma/client';
import { costingTemplateSeeds, productCategorySeeds } from '../../../prisma/seed-data';

type Tx = Prisma.TransactionClient;

/**
 * Creates the default product categories, costing templates and template lines
 * for a workspace. It is called inside trusted workspace provisioning and, for
 * older workspaces, lazily inside a tenant transaction when the catalog is
 * still empty. Existing rows are never overwritten or deleted.
 */
export async function seedWorkspaceWorkflowDefaults(
  tx: Tx,
  workspaceId: string,
  createdBy: string | null
): Promise<void> {
  const existingCategories = await tx.productCategory.count({ where: { workspaceId } });
  let categoryIdsByCode = new Map<string, string>();

  if (existingCategories === 0) {
    for (const seed of productCategorySeeds) {
      const category = await tx.productCategory.create({
        data: {
          workspaceId,
          code: seed.code,
          name: seed.name,
          description: seed.description,
          isSystem: true,
          isActive: true
        }
      });
      categoryIdsByCode.set(seed.code, category.id);
    }
  } else {
    const categories = await tx.productCategory.findMany({
      where: { workspaceId },
      select: { id: true, code: true }
    });
    categoryIdsByCode = new Map(categories.map((category) => [category.code, category.id]));
  }

  const existingTemplates = await tx.costingTemplate.count({ where: { workspaceId } });
  if (existingTemplates > 0) return;

  for (const seed of costingTemplateSeeds) {
    const template = await tx.costingTemplate.create({
      data: {
        workspaceId,
        categoryId: seed.categoryCode ? categoryIdsByCode.get(seed.categoryCode) ?? null : null,
        name: seed.name,
        description: seed.description,
        version: 1,
        isSystem: true,
        isActive: true,
        createdBy
      }
    });
    await tx.costingTemplateLine.createMany({
      data: seed.lines.map((line, index) => ({
        workspaceId,
        templateId: template.id,
        category: line.category,
        label: line.label,
        defaultUnit: line.defaultUnit,
        isRequired: line.isRequired,
        sortOrder: index + 1
      }))
    });
  }
}
