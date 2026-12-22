-- GMMS Phase 5 production plans/reports and quality inspections/defects tables.

-- CreateEnum
CREATE TYPE "ProductionSection" AS ENUM ('CUTTING', 'SEWING', 'FINISHING', 'PACKING');

-- CreateEnum
CREATE TYPE "ProductionPlanStatus" AS ENUM ('DRAFT', 'ACTIVE', 'ON_HOLD', 'COMPLETED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "ProductionReportStatus" AS ENUM ('OPEN', 'CLOSED');

-- CreateEnum
CREATE TYPE "QualityInspectionType" AS ENUM ('FABRIC', 'TRIMS', 'INLINE', 'MIDLINE', 'FINAL', 'OTHER');

-- CreateEnum
CREATE TYPE "QualityInspectionStatus" AS ENUM ('SCHEDULED', 'PASS', 'FAIL', 'PENDING_REINSPECTION', 'CANCELLED');

-- CreateEnum
CREATE TYPE "DefectSeverity" AS ENUM ('MINOR', 'MAJOR', 'CRITICAL');

-- CreateEnum
CREATE TYPE "DefectStatus" AS ENUM ('OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED', 'CANCELLED');

-- CreateTable
CREATE TABLE "production_plans" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "production_order_id" UUID NOT NULL,
    "plan_no" VARCHAR(80) NOT NULL,
    "planned_start_date" DATE,
    "planned_ship_date" DATE,
    "status" "ProductionPlanStatus" NOT NULL DEFAULT 'DRAFT',
    "notes" TEXT,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

CONSTRAINT "production_plans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "production_plan_lines" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "plan_id" UUID NOT NULL,
    "section" "ProductionSection" NOT NULL,
    "line_name" VARCHAR(120) NOT NULL,
    "planned_quantity" DECIMAL(18,4) NOT NULL,
    "target_efficiency_percent" DECIMAL(6,2),
    "planned_start_date" DATE,
    "planned_end_date" DATE,
    "remarks" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

CONSTRAINT "production_plan_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "production_daily_reports" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "plan_id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "production_order_id" UUID NOT NULL,
    "report_no" VARCHAR(80) NOT NULL,
    "report_date" DATE NOT NULL,
    "section" "ProductionSection" NOT NULL,
    "line_name" VARCHAR(120),
    "plan_quantity" DECIMAL(18,4) NOT NULL,
    "actual_quantity" DECIMAL(18,4) NOT NULL,
    "manpower" INTEGER,
    "working_minutes" INTEGER NOT NULL DEFAULT 480,
    "downtime_minutes" INTEGER NOT NULL DEFAULT 0,
    "delay_reason" TEXT,
    "remarks" TEXT,
    "status" "ProductionReportStatus" NOT NULL DEFAULT 'OPEN',
    "reported_by" UUID,
    "closed_by" UUID,
    "closed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

CONSTRAINT "production_daily_reports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "quality_inspections" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "inspection_no" VARCHAR(80) NOT NULL,
    "order_id" UUID NOT NULL,
    "production_order_id" UUID NOT NULL,
    "fabric_booking_id" UUID,
    "trim_booking_id" UUID,
    "type" "QualityInspectionType" NOT NULL,
    "status" "QualityInspectionStatus" NOT NULL DEFAULT 'SCHEDULED',
    "scheduled_date" DATE,
    "inspection_date" DATE,
    "lot_quantity" DECIMAL(18,4),
    "inspection_quantity" DECIMAL(18,4),
    "sample_size" INTEGER,
    "aql_standard" VARCHAR(80),
    "inspector_name" VARCHAR(160),
    "inspection_company" VARCHAR(200),
    "result" TEXT,
    "remarks" TEXT,
    "report_document_id" UUID,
    "reinspection_of_id" UUID,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

CONSTRAINT "quality_inspections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "quality_defects" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "inspection_id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "production_order_id" UUID NOT NULL,
    "code" VARCHAR(60) NOT NULL,
    "description" TEXT NOT NULL,
    "severity" "DefectSeverity" NOT NULL DEFAULT 'MAJOR',
    "quantity" INTEGER,
    "root_cause" TEXT,
    "corrective_action" TEXT NOT NULL,
    "responsible_user_id" UUID,
    "responsible_party" VARCHAR(200),
    "due_date" DATE NOT NULL,
    "status" "DefectStatus" NOT NULL DEFAULT 'OPEN',
    "re_inspection_date" DATE,
    "evidence_document_id" UUID,
    "closed_by" UUID,
    "closed_at" TIMESTAMPTZ(6),
    "created_by" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

CONSTRAINT "quality_defects_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "production_plans_production_order_id_key" ON "production_plans"("production_order_id");

-- CreateIndex
CREATE INDEX "production_plans_workspace_id_status_idx" ON "production_plans"("workspace_id", "status");

-- CreateIndex
CREATE INDEX "production_plans_workspace_id_order_id_idx" ON "production_plans"("workspace_id", "order_id");

-- CreateIndex
CREATE UNIQUE INDEX "production_plans_workspace_id_plan_no_key" ON "production_plans"("workspace_id", "plan_no");

-- CreateIndex
CREATE INDEX "production_plan_lines_workspace_id_section_idx" ON "production_plan_lines"("workspace_id", "section");

-- CreateIndex
CREATE UNIQUE INDEX "production_plan_lines_plan_id_section_line_name_key" ON "production_plan_lines"("plan_id", "section", "line_name");

-- CreateIndex
CREATE INDEX "production_daily_reports_workspace_id_production_order_id_r_idx" ON "production_daily_reports"("workspace_id", "production_order_id", "report_date");

-- CreateIndex
CREATE INDEX "production_daily_reports_workspace_id_report_date_section_idx" ON "production_daily_reports"("workspace_id", "report_date", "section");

-- CreateIndex
CREATE UNIQUE INDEX "production_daily_reports_workspace_id_report_no_key" ON "production_daily_reports"("workspace_id", "report_no");

-- CreateIndex
CREATE INDEX "quality_inspections_workspace_id_status_scheduled_date_idx" ON "quality_inspections"("workspace_id", "status", "scheduled_date");

-- CreateIndex
CREATE INDEX "quality_inspections_workspace_id_type_idx" ON "quality_inspections"("workspace_id", "type");

-- CreateIndex
CREATE INDEX "quality_inspections_workspace_id_production_order_id_inspec_idx" ON "quality_inspections"("workspace_id", "production_order_id", "inspection_date");

-- CreateIndex
CREATE UNIQUE INDEX "quality_inspections_workspace_id_inspection_no_key" ON "quality_inspections"("workspace_id", "inspection_no");

-- CreateIndex
CREATE INDEX "quality_defects_workspace_id_status_due_date_idx" ON "quality_defects"("workspace_id", "status", "due_date");

-- CreateIndex
CREATE INDEX "quality_defects_workspace_id_production_order_id_idx" ON "quality_defects"("workspace_id", "production_order_id");

-- CreateIndex
CREATE UNIQUE INDEX "quality_defects_inspection_id_code_key" ON "quality_defects"("inspection_id", "code");

-- AddForeignKey
ALTER TABLE "production_plans" ADD CONSTRAINT "production_plans_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "production_plans" ADD CONSTRAINT "production_plans_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "production_plans" ADD CONSTRAINT "production_plans_production_order_id_fkey" FOREIGN KEY ("production_order_id") REFERENCES "production_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "production_plan_lines" ADD CONSTRAINT "production_plan_lines_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "production_plan_lines" ADD CONSTRAINT "production_plan_lines_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "production_plans"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "production_daily_reports" ADD CONSTRAINT "production_daily_reports_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "production_daily_reports" ADD CONSTRAINT "production_daily_reports_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "production_plans"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "production_daily_reports" ADD CONSTRAINT "production_daily_reports_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "production_daily_reports" ADD CONSTRAINT "production_daily_reports_production_order_id_fkey" FOREIGN KEY ("production_order_id") REFERENCES "production_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quality_inspections" ADD CONSTRAINT "quality_inspections_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quality_inspections" ADD CONSTRAINT "quality_inspections_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quality_inspections" ADD CONSTRAINT "quality_inspections_production_order_id_fkey" FOREIGN KEY ("production_order_id") REFERENCES "production_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quality_inspections" ADD CONSTRAINT "quality_inspections_fabric_booking_id_fkey" FOREIGN KEY ("fabric_booking_id") REFERENCES "fabric_bookings"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quality_inspections" ADD CONSTRAINT "quality_inspections_trim_booking_id_fkey" FOREIGN KEY ("trim_booking_id") REFERENCES "trim_bookings"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quality_inspections" ADD CONSTRAINT "quality_inspections_reinspection_of_id_fkey" FOREIGN KEY ("reinspection_of_id") REFERENCES "quality_inspections"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quality_defects" ADD CONSTRAINT "quality_defects_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quality_defects" ADD CONSTRAINT "quality_defects_inspection_id_fkey" FOREIGN KEY ("inspection_id") REFERENCES "quality_inspections"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quality_defects" ADD CONSTRAINT "quality_defects_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quality_defects" ADD CONSTRAINT "quality_defects_production_order_id_fkey" FOREIGN KEY ("production_order_id") REFERENCES "production_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;
