-- GMMS Phase 3 T&A, daily follow-ups and notifications tables.
-- Enums, templates/lines, plans/activities/changes, follow-ups, notifications,
-- preferences, reminder rules, deliveries and digests.

-- CreateEnum
CREATE TYPE "TnaOffsetBasis" AS ENUM ('ORDER_CONFIRMATION', 'SHIPMENT_DATE', 'DELIVERY_DATE');

-- CreateEnum
CREATE TYPE "TnaActivityStatus" AS ENUM ('NOT_STARTED', 'IN_PROGRESS', 'COMPLETED', 'SKIPPED');

-- CreateEnum
CREATE TYPE "TnaPriority" AS ENUM ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL');

-- CreateEnum
CREATE TYPE "TnaApprovalState" AS ENUM ('NOT_REQUIRED', 'PENDING', 'SUBMITTED', 'APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "NotificationSeverity" AS ENUM ('INFO', 'WARNING', 'CRITICAL');

-- CreateEnum
CREATE TYPE "ReminderRuleType" AS ENUM ('TNA_DUE', 'TNA_OVERDUE', 'FOLLOWUP_DUE', 'APPROVAL_DUE', 'ESCALATION', 'DAILY_DIGEST');

-- CreateEnum
CREATE TYPE "NotificationChannel" AS ENUM ('IN_APP', 'EMAIL');

-- CreateEnum
CREATE TYPE "NotificationDeliveryStatus" AS ENUM ('PENDING', 'SENT', 'FAILED', 'SKIPPED');

-- CreateTable
CREATE TABLE "tna_templates" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "category_id" UUID,
    "name" VARCHAR(160) NOT NULL,
    "description" TEXT,
    "is_system" BOOLEAN NOT NULL DEFAULT false,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "tna_templates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tna_template_lines" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "template_id" UUID NOT NULL,
    "code" VARCHAR(80) NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "section" VARCHAR(60) NOT NULL,
    "department" VARCHAR(80) NOT NULL DEFAULT 'MERCHANDISING',
    "offset_days" INTEGER NOT NULL DEFAULT 0,
    "offset_basis" "TnaOffsetBasis" NOT NULL DEFAULT 'SHIPMENT_DATE',
    "duration_days" INTEGER NOT NULL DEFAULT 1,
    "is_critical" BOOLEAN NOT NULL DEFAULT false,
    "requires_buyer_approval" BOOLEAN NOT NULL DEFAULT false,
    "default_priority" "TnaPriority" NOT NULL DEFAULT 'MEDIUM',
    "depends_on_codes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "sort_order" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "tna_template_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tna_plans" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "production_order_id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "template_id" UUID,
    "template_name" VARCHAR(160) NOT NULL,
    "anchor_date" DATE NOT NULL,
    "shipment_date" DATE,
    "delivery_date" DATE,
    "generated_by" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "tna_plans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tna_activities" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "plan_id" UUID NOT NULL,
    "production_order_id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "template_line_id" UUID,
    "code" VARCHAR(80) NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "section" VARCHAR(60) NOT NULL,
    "department" VARCHAR(80) NOT NULL DEFAULT 'MERCHANDISING',
    "sort_order" INTEGER NOT NULL DEFAULT 1,
    "planned_date" DATE,
    "revised_date" DATE,
    "actual_date" DATE,
    "responsible_user_id" UUID,
    "status" "TnaActivityStatus" NOT NULL DEFAULT 'NOT_STARTED',
    "priority" "TnaPriority" NOT NULL DEFAULT 'MEDIUM',
    "is_critical" BOOLEAN NOT NULL DEFAULT false,
    "delay_reason" TEXT,
    "remarks" TEXT,
    "attachment_document_id" UUID,
    "buyer_approval_state" "TnaApprovalState" NOT NULL DEFAULT 'NOT_REQUIRED',
    "depends_on_codes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "duration_days" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "tna_activities_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tna_activity_changes" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "activity_id" UUID NOT NULL,
    "changed_by" UUID,
    "change_type" VARCHAR(60) NOT NULL,
    "before_data" JSONB,
    "after_data" JSONB,
    "note" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tna_activity_changes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "follow_up_entries" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "production_order_id" UUID,
    "buyer_id" UUID,
    "factory_id" UUID,
    "category" VARCHAR(60) NOT NULL,
    "subject" VARCHAR(200) NOT NULL,
    "discussion" TEXT NOT NULL,
    "person_contacted" VARCHAR(200),
    "next_action" TEXT,
    "next_follow_up_date" DATE,
    "responsible_user_id" UUID,
    "attachment_document_id" UUID,
    "occurred_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "supersedes_id" UUID,

    CONSTRAINT "follow_up_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notifications" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "type" VARCHAR(80) NOT NULL,
    "severity" "NotificationSeverity" NOT NULL DEFAULT 'INFO',
    "title" VARCHAR(200) NOT NULL,
    "body" TEXT NOT NULL,
    "entity_type" VARCHAR(80),
    "entity_id" UUID,
    "order_id" UUID,
    "production_order_id" UUID,
    "action_url" TEXT,
    "dedupe_key" VARCHAR(255) NOT NULL,
    "read_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification_preferences" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "in_app_enabled" BOOLEAN NOT NULL DEFAULT true,
    "email_enabled" BOOLEAN NOT NULL DEFAULT false,
    "reminders_enabled" BOOLEAN NOT NULL DEFAULT true,
    "escalations_enabled" BOOLEAN NOT NULL DEFAULT true,
    "daily_digest_enabled" BOOLEAN NOT NULL DEFAULT false,
    "digest_hour" INTEGER NOT NULL DEFAULT 8,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "notification_preferences_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reminder_rules" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "name" VARCHAR(160) NOT NULL,
    "rule_type" "ReminderRuleType" NOT NULL,
    "offset_days" INTEGER NOT NULL DEFAULT 0,
    "in_app_enabled" BOOLEAN NOT NULL DEFAULT true,
    "email_enabled" BOOLEAN NOT NULL DEFAULT false,
    "escalate_to_managers" BOOLEAN NOT NULL DEFAULT false,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "is_system" BOOLEAN NOT NULL DEFAULT false,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "reminder_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification_deliveries" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "rule_id" UUID,
    "channel" "NotificationChannel" NOT NULL DEFAULT 'IN_APP',
    "status" "NotificationDeliveryStatus" NOT NULL DEFAULT 'PENDING',
    "entity_type" VARCHAR(80) NOT NULL,
    "entity_id" UUID NOT NULL,
    "recipient_user_id" UUID NOT NULL,
    "bucket_key" VARCHAR(60) NOT NULL,
    "dedupe_key" VARCHAR(320) NOT NULL,
    "notification_id" UUID,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "error" TEXT,
    "processed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notification_deliveries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification_digests" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "digest_date" DATE NOT NULL,
    "notification_count" INTEGER NOT NULL DEFAULT 0,
    "status" VARCHAR(40) NOT NULL DEFAULT 'SENT',
    "sent_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notification_digests_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "tna_templates_workspace_id_category_id_is_active_idx" ON "tna_templates"("workspace_id", "category_id", "is_active");

-- CreateIndex
CREATE UNIQUE INDEX "tna_templates_workspace_id_name_key" ON "tna_templates"("workspace_id", "name");

-- CreateIndex
CREATE INDEX "tna_template_lines_workspace_id_template_id_idx" ON "tna_template_lines"("workspace_id", "template_id");

-- CreateIndex
CREATE UNIQUE INDEX "tna_template_lines_template_id_code_key" ON "tna_template_lines"("template_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "tna_plans_production_order_id_key" ON "tna_plans"("production_order_id");

-- CreateIndex
CREATE INDEX "tna_plans_workspace_id_order_id_idx" ON "tna_plans"("workspace_id", "order_id");

-- CreateIndex
CREATE INDEX "tna_activities_workspace_id_order_id_sort_order_idx" ON "tna_activities"("workspace_id", "order_id", "sort_order");

-- CreateIndex
CREATE INDEX "tna_activities_workspace_id_production_order_id_idx" ON "tna_activities"("workspace_id", "production_order_id");

-- CreateIndex
CREATE INDEX "tna_activities_workspace_id_status_idx" ON "tna_activities"("workspace_id", "status");

-- CreateIndex
CREATE INDEX "tna_activities_workspace_id_planned_date_idx" ON "tna_activities"("workspace_id", "planned_date");

-- CreateIndex
CREATE UNIQUE INDEX "tna_activities_plan_id_code_key" ON "tna_activities"("plan_id", "code");

-- CreateIndex
CREATE INDEX "tna_activity_changes_workspace_id_activity_id_created_at_idx" ON "tna_activity_changes"("workspace_id", "activity_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "follow_up_entries_supersedes_id_key" ON "follow_up_entries"("supersedes_id");

-- CreateIndex
CREATE INDEX "follow_up_entries_workspace_id_order_id_occurred_at_idx" ON "follow_up_entries"("workspace_id", "order_id", "occurred_at");

-- CreateIndex
CREATE INDEX "follow_up_entries_workspace_id_next_follow_up_date_idx" ON "follow_up_entries"("workspace_id", "next_follow_up_date");

-- CreateIndex
CREATE INDEX "notifications_workspace_id_user_id_read_at_idx" ON "notifications"("workspace_id", "user_id", "read_at");

-- CreateIndex
CREATE INDEX "notifications_workspace_id_created_at_idx" ON "notifications"("workspace_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "notifications_workspace_id_user_id_dedupe_key_key" ON "notifications"("workspace_id", "user_id", "dedupe_key");

-- CreateIndex
CREATE UNIQUE INDEX "notification_preferences_workspace_id_user_id_key" ON "notification_preferences"("workspace_id", "user_id");

-- CreateIndex
CREATE INDEX "reminder_rules_workspace_id_is_active_idx" ON "reminder_rules"("workspace_id", "is_active");

-- CreateIndex
CREATE UNIQUE INDEX "reminder_rules_workspace_id_rule_type_offset_days_name_key" ON "reminder_rules"("workspace_id", "rule_type", "offset_days", "name");

-- CreateIndex
CREATE UNIQUE INDEX "notification_deliveries_dedupe_key_key" ON "notification_deliveries"("dedupe_key");

-- CreateIndex
CREATE UNIQUE INDEX "notification_deliveries_notification_id_key" ON "notification_deliveries"("notification_id");

-- CreateIndex
CREATE INDEX "notification_deliveries_workspace_id_status_created_at_idx" ON "notification_deliveries"("workspace_id", "status", "created_at");

-- CreateIndex
CREATE INDEX "notification_deliveries_workspace_id_entity_type_entity_id_idx" ON "notification_deliveries"("workspace_id", "entity_type", "entity_id");

-- CreateIndex
CREATE UNIQUE INDEX "notification_digests_workspace_id_user_id_digest_date_key" ON "notification_digests"("workspace_id", "user_id", "digest_date");

-- AddForeignKey
ALTER TABLE "tna_templates" ADD CONSTRAINT "tna_templates_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tna_templates" ADD CONSTRAINT "tna_templates_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "product_categories"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tna_template_lines" ADD CONSTRAINT "tna_template_lines_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tna_template_lines" ADD CONSTRAINT "tna_template_lines_template_id_fkey" FOREIGN KEY ("template_id") REFERENCES "tna_templates"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tna_plans" ADD CONSTRAINT "tna_plans_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tna_plans" ADD CONSTRAINT "tna_plans_production_order_id_fkey" FOREIGN KEY ("production_order_id") REFERENCES "production_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tna_plans" ADD CONSTRAINT "tna_plans_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tna_plans" ADD CONSTRAINT "tna_plans_template_id_fkey" FOREIGN KEY ("template_id") REFERENCES "tna_templates"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tna_activities" ADD CONSTRAINT "tna_activities_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tna_activities" ADD CONSTRAINT "tna_activities_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "tna_plans"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tna_activities" ADD CONSTRAINT "tna_activities_production_order_id_fkey" FOREIGN KEY ("production_order_id") REFERENCES "production_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tna_activities" ADD CONSTRAINT "tna_activities_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tna_activity_changes" ADD CONSTRAINT "tna_activity_changes_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tna_activity_changes" ADD CONSTRAINT "tna_activity_changes_activity_id_fkey" FOREIGN KEY ("activity_id") REFERENCES "tna_activities"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "follow_up_entries" ADD CONSTRAINT "follow_up_entries_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "follow_up_entries" ADD CONSTRAINT "follow_up_entries_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "follow_up_entries" ADD CONSTRAINT "follow_up_entries_production_order_id_fkey" FOREIGN KEY ("production_order_id") REFERENCES "production_orders"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "follow_up_entries" ADD CONSTRAINT "follow_up_entries_supersedes_id_fkey" FOREIGN KEY ("supersedes_id") REFERENCES "follow_up_entries"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_preferences" ADD CONSTRAINT "notification_preferences_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reminder_rules" ADD CONSTRAINT "reminder_rules_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_deliveries" ADD CONSTRAINT "notification_deliveries_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_deliveries" ADD CONSTRAINT "notification_deliveries_rule_id_fkey" FOREIGN KEY ("rule_id") REFERENCES "reminder_rules"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_digests" ADD CONSTRAINT "notification_digests_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

