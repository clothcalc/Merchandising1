import type { Prisma } from 'gmms-prisma-sqlite';
import { serializeStringList } from '../db/json-fields';
import {
  costingTemplateSeeds,
  productCategorySeeds,
  reminderRuleSeeds,
  tnaTemplateSeeds
} from '../../../prisma/seed-data';

type Tx = Prisma.TransactionClient;

async function seedCategoriesIfEmpty(
  tx: Tx,
  workspaceId: string
): Promise<Map<string, string>> {
  const existingCategories = await tx.productCategory.count({ where: { workspaceId } });
  if (existingCategories === 0) {
    for (const seed of productCategorySeeds) {
      await tx.productCategory.create({
        data: {
          workspaceId,
          code: seed.code,
          name: seed.name,
          description: seed.description,
          isSystem: true,
          isActive: true
        }
      });
    }
  }
  const categories = await tx.productCategory.findMany({
    where: { workspaceId },
    select: { id: true, code: true }
  });
  return new Map(categories.map((category) => [category.code, category.id]));
}

/**
 * Seeds T&A templates and their 29 standard activity lines for a workspace.
 * Existing templates are never overwritten; this is safe to call lazily for
 * workspaces created before Phase 3.
 */
export async function seedTnaDefaults(
  tx: Tx,
  workspaceId: string,
  createdBy: string | null
): Promise<void> {
  const existing = await tx.tnaTemplate.count({ where: { workspaceId } });
  if (existing > 0) return;
  const categoryIdsByCode = await seedCategoriesIfEmpty(tx, workspaceId);
  for (const seed of tnaTemplateSeeds) {
    const template = await tx.tnaTemplate.create({
      data: {
        workspaceId,
        categoryId: seed.categoryCode ? categoryIdsByCode.get(seed.categoryCode) ?? null : null,
        name: seed.name,
        description: seed.description,
        isSystem: true,
        isActive: true,
        createdBy
      }
    });
    await tx.tnaTemplateLine.createMany({
      data: seed.lines.map((line, index) => ({
        workspaceId,
        templateId: template.id,
        code: line.code,
        name: line.name,
        section: line.section,
        department: line.department,
        offsetDays: line.offsetDays,
        offsetBasis: line.offsetBasis,
        durationDays: line.durationDays,
        isCritical: line.isCritical,
        requiresBuyerApproval: line.requiresBuyerApproval,
        defaultPriority: line.defaultPriority,
        dependsOnCodes: serializeStringList(line.dependsOnCodes),
        sortOrder: index + 1
      }))
    });
  }
}

/**
 * Seeds default reminder rules for a workspace without overwriting any rules
 * the workspace has configured. Scheduler runs are idempotent through unique
 * delivery keys rather than by mutating these rules.
 */
export async function seedNotificationDefaults(
  tx: Tx,
  workspaceId: string,
  createdBy: string | null
): Promise<void> {
  const existing = await tx.reminderRule.count({ where: { workspaceId } });
  if (existing > 0) return;
  await tx.reminderRule.createMany({
    data: reminderRuleSeeds.map((rule) => ({
      workspaceId,
      name: rule.name,
      ruleType: rule.ruleType,
      offsetDays: rule.offsetDays,
      inAppEnabled: rule.inAppEnabled,
      emailEnabled: rule.emailEnabled,
      escalateToManagers: rule.escalateToManagers,
      isActive: true,
      isSystem: true,
      createdBy
    }))
  });
}

/**
 * Creates the default product categories, costing templates, T&A templates and
 * reminder rules for a workspace. It is called inside trusted workspace
 * provisioning and, for older workspaces, lazily inside a tenant transaction
 * when a module's defaults are still empty. Existing rows are never overwritten
 * or deleted.
 */
export async function seedWorkspaceWorkflowDefaults(
  tx: Tx,
  workspaceId: string,
  createdBy: string | null
): Promise<void> {
  const categoryIdsByCode = await seedCategoriesIfEmpty(tx, workspaceId);

  const existingTemplates = await tx.costingTemplate.count({ where: { workspaceId } });
  if (existingTemplates === 0) {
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

  await seedTnaDefaults(tx, workspaceId, createdBy);
  await seedNotificationDefaults(tx, workspaceId, createdBy);
}
