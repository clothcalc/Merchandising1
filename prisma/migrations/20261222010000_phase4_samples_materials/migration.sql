-- GMMS Phase 4 samples, approvals, lab dips, fabric/trims and storage usage tables.

-- CreateEnum
CREATE TYPE "SampleCategory" AS ENUM ('DEVELOPMENT', 'PROTO', 'FIT', 'SIZE_SET', 'SALESMAN', 'PHOTO', 'PP', 'TOP', 'SHIPMENT', 'REFERENCE');

-- CreateEnum
CREATE TYPE "SampleStatus" AS ENUM ('REQUESTED', 'IN_DEVELOPMENT', 'SUBMITTED', 'APPROVAL_PENDING', 'APPROVED', 'REJECTED', 'REVISION_REQUESTED', 'RESUBMITTED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "ApprovalType" AS ENUM ('PRICE', 'FABRIC', 'LAB_DIP', 'TRIM', 'ARTWORK', 'PRINT', 'EMBROIDERY', 'FIT_SAMPLE', 'SIZE_SET', 'PP_SAMPLE', 'SHIPMENT_SAMPLE', 'OTHER');

-- CreateEnum
CREATE TYPE "ApprovalRequestStatus" AS ENUM ('DRAFT_REQUEST', 'PENDING', 'APPROVED', 'REJECTED', 'WAIVED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "LabDipStatus" AS ENUM ('PENDING', 'SUBMITTED', 'APPROVED', 'REJECTED', 'REVISION_REQUESTED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "LabDipRoundStatus" AS ENUM ('SUBMITTED', 'APPROVED', 'REJECTED', 'REVISION_REQUESTED');

-- CreateEnum
CREATE TYPE "MaterialBookingStatus" AS ENUM ('PLANNED', 'BOOKED', 'IN_PRODUCTION', 'IN_TRANSIT', 'PARTIAL_DELIVERED', 'DELIVERED', 'SHORT', 'CANCELLED');

-- CreateEnum
CREATE TYPE "MaterialProcessStatus" AS ENUM ('NOT_STARTED', 'IN_PROGRESS', 'PASSED', 'FAILED', 'WAIVED');

-- CreateEnum
CREATE TYPE "TrimCategory" AS ENUM ('ZIPPER', 'BUTTON', 'ELASTIC', 'LABEL', 'THREAD', 'POLYBAG', 'CARTON', 'HANGTAG', 'DRAWCORD', 'BUCKLE', 'GUM_TAPE', 'PP_BELT', 'ROPE', 'OTHER');

-- CreateTable
CREATE TABLE "approval_requests" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "approval_no" VARCHAR(80) NOT NULL,
    "order_id" UUID NOT NULL,
    "production_order_id" UUID,
    "sample_id" UUID,
    "sample_revision_id" UUID,
    "lab_dip_id" UUID,
    "lab_dip_round_id" UUID,
    "fabric_booking_id" UUID,
    "trim_booking_id" UUID,
    "type" "ApprovalType" NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "description" TEXT,
    "status" "ApprovalRequestStatus" NOT NULL DEFAULT 'DRAFT_REQUEST',
    "deadline" DATE,
    "submitted_at" TIMESTAMPTZ(6),
    "decided_at" TIMESTAMPTZ(6),
    "buyer_comments" TEXT,
    "rejection_reason" TEXT,
    "responsible_user_id" UUID,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

CONSTRAINT "approval_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "approval_submissions" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "approval_request_id" UUID NOT NULL,
    "revision_no" INTEGER NOT NULL,
    "action" VARCHAR(40) NOT NULL,
    "status" "ApprovalRequestStatus" NOT NULL,
    "deadline" DATE,
    "comments" TEXT,
    "reason" TEXT,
    "actor_user_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

CONSTRAINT "approval_submissions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "samples" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "sample_no" VARCHAR(80) NOT NULL,
    "order_id" UUID NOT NULL,
    "production_order_id" UUID,
    "category" "SampleCategory" NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "responsible_user_id" UUID,
    "status" "SampleStatus" NOT NULL DEFAULT 'REQUESTED',
    "current_revision_no" INTEGER NOT NULL DEFAULT 1,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

CONSTRAINT "samples_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sample_revisions" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "sample_id" UUID NOT NULL,
    "revision_no" INTEGER NOT NULL,
    "status" "SampleStatus" NOT NULL DEFAULT 'REQUESTED',
    "request_date" DATE,
    "due_date" DATE,
    "completion_date" DATE,
    "submission_date" DATE,
    "resubmission_date" DATE,
    "size" VARCHAR(120),
    "quantity" INTEGER,
    "sample_room" VARCHAR(120),
    "courier" VARCHAR(120),
    "tracking_no" VARCHAR(160),
    "buyer_comments" TEXT,
    "rejection_reason" TEXT,
    "revision_reason" TEXT,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

CONSTRAINT "sample_revisions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lab_dips" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "lab_dip_no" VARCHAR(80) NOT NULL,
    "order_id" UUID NOT NULL,
    "production_order_id" UUID,
    "fabric_booking_id" UUID,
    "supplier_id" UUID,
    "color_name" VARCHAR(160) NOT NULL,
    "color_code" VARCHAR(80),
    "target_date" DATE,
    "status" "LabDipStatus" NOT NULL DEFAULT 'PENDING',
    "current_round_no" INTEGER NOT NULL DEFAULT 0,
    "responsible_user_id" UUID,
    "remarks" TEXT,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

CONSTRAINT "lab_dips_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lab_dip_rounds" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "lab_dip_id" UUID NOT NULL,
    "round_no" INTEGER NOT NULL,
    "status" "LabDipRoundStatus" NOT NULL DEFAULT 'SUBMITTED',
    "submitted_date" DATE,
    "buyer_comments" TEXT,
    "rejection_reason" TEXT,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

CONSTRAINT "lab_dip_rounds_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fabric_bookings" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "fabric_booking_no" VARCHAR(80) NOT NULL,
    "order_id" UUID NOT NULL,
    "production_order_id" UUID NOT NULL,
    "supplier_id" UUID,
    "fabric_name" VARCHAR(200) NOT NULL,
    "composition" VARCHAR(200),
    "construction" VARCHAR(200),
    "gsm" DECIMAL(10,2),
    "color" VARCHAR(160),
    "consumption_per_piece" DECIMAL(12,4),
    "required_quantity" DECIMAL(18,4) NOT NULL,
    "unit" VARCHAR(30) NOT NULL,
    "booking_date" DATE,
    "required_in_house_date" DATE,
    "lab_dip_required" BOOLEAN NOT NULL DEFAULT false,
    "bulk_dyeing_status" "MaterialProcessStatus" NOT NULL DEFAULT 'NOT_STARTED',
    "testing_status" "MaterialProcessStatus" NOT NULL DEFAULT 'NOT_STARTED',
    "testing_date" DATE,
    "inspection_status" "MaterialProcessStatus" NOT NULL DEFAULT 'NOT_STARTED',
    "inspection_date" DATE,
    "in_house_date" DATE,
    "status" "MaterialBookingStatus" NOT NULL DEFAULT 'PLANNED',
    "responsible_user_id" UUID,
    "remarks" TEXT,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

CONSTRAINT "fabric_bookings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fabric_deliveries" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "fabric_booking_id" UUID NOT NULL,
    "delivery_date" DATE NOT NULL,
    "received_quantity" DECIMAL(18,4) NOT NULL,
    "accepted_quantity" DECIMAL(18,4) NOT NULL,
    "rejected_quantity" DECIMAL(18,4) NOT NULL,
    "reference_no" VARCHAR(120),
    "rejected_reason" TEXT,
    "remarks" TEXT,
    "recorded_by" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

CONSTRAINT "fabric_deliveries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "trim_bookings" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "trim_booking_no" VARCHAR(80) NOT NULL,
    "order_id" UUID NOT NULL,
    "production_order_id" UUID NOT NULL,
    "supplier_id" UUID,
    "trim_category" "TrimCategory" NOT NULL,
    "item_name" VARCHAR(200) NOT NULL,
    "description" TEXT,
    "required_quantity" DECIMAL(18,4) NOT NULL,
    "unit" VARCHAR(30) NOT NULL,
    "booking_date" DATE,
    "required_in_house_date" DATE,
    "production_status" "MaterialProcessStatus" NOT NULL DEFAULT 'NOT_STARTED',
    "inspection_status" "MaterialProcessStatus" NOT NULL DEFAULT 'NOT_STARTED',
    "inspection_date" DATE,
    "in_house_date" DATE,
    "status" "MaterialBookingStatus" NOT NULL DEFAULT 'PLANNED',
    "responsible_user_id" UUID,
    "remarks" TEXT,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

CONSTRAINT "trim_bookings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "trim_deliveries" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "trim_booking_id" UUID NOT NULL,
    "delivery_date" DATE NOT NULL,
    "received_quantity" DECIMAL(18,4) NOT NULL,
    "accepted_quantity" DECIMAL(18,4) NOT NULL,
    "rejected_quantity" DECIMAL(18,4) NOT NULL,
    "reference_no" VARCHAR(120),
    "rejected_reason" TEXT,
    "remarks" TEXT,
    "recorded_by" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

CONSTRAINT "trim_deliveries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "workspace_storage_usage" (
    "workspace_id" UUID NOT NULL,
    "storage_bytes" BIGINT NOT NULL DEFAULT 0,
    "document_count" INTEGER NOT NULL DEFAULT 0,
    "document_version_count" INTEGER NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

CONSTRAINT "workspace_storage_usage_pkey" PRIMARY KEY ("workspace_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "approval_requests_sample_revision_id_key" ON "approval_requests"("sample_revision_id");

-- CreateIndex
CREATE UNIQUE INDEX "approval_requests_lab_dip_round_id_key" ON "approval_requests"("lab_dip_round_id");

-- CreateIndex
CREATE UNIQUE INDEX "approval_requests_fabric_booking_id_key" ON "approval_requests"("fabric_booking_id");

-- CreateIndex
CREATE UNIQUE INDEX "approval_requests_trim_booking_id_key" ON "approval_requests"("trim_booking_id");

-- CreateIndex
CREATE INDEX "approval_requests_workspace_id_status_deadline_idx" ON "approval_requests"("workspace_id", "status", "deadline");

-- CreateIndex
CREATE INDEX "approval_requests_workspace_id_order_id_idx" ON "approval_requests"("workspace_id", "order_id");

-- CreateIndex
CREATE INDEX "approval_requests_workspace_id_production_order_id_idx" ON "approval_requests"("workspace_id", "production_order_id");

-- CreateIndex
CREATE INDEX "approval_requests_workspace_id_type_idx" ON "approval_requests"("workspace_id", "type");

-- CreateIndex
CREATE UNIQUE INDEX "approval_requests_workspace_id_approval_no_key" ON "approval_requests"("workspace_id", "approval_no");

-- CreateIndex
CREATE INDEX "approval_submissions_workspace_id_approval_request_id_creat_idx" ON "approval_submissions"("workspace_id", "approval_request_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "approval_submissions_approval_request_id_revision_no_key" ON "approval_submissions"("approval_request_id", "revision_no");

-- CreateIndex
CREATE INDEX "samples_workspace_id_status_created_at_idx" ON "samples"("workspace_id", "status", "created_at");

-- CreateIndex
CREATE INDEX "samples_workspace_id_order_id_idx" ON "samples"("workspace_id", "order_id");

-- CreateIndex
CREATE INDEX "samples_workspace_id_production_order_id_idx" ON "samples"("workspace_id", "production_order_id");

-- CreateIndex
CREATE INDEX "samples_workspace_id_category_idx" ON "samples"("workspace_id", "category");

-- CreateIndex
CREATE UNIQUE INDEX "samples_workspace_id_sample_no_key" ON "samples"("workspace_id", "sample_no");

-- CreateIndex
CREATE INDEX "sample_revisions_workspace_id_status_due_date_idx" ON "sample_revisions"("workspace_id", "status", "due_date");

-- CreateIndex
CREATE UNIQUE INDEX "sample_revisions_sample_id_revision_no_key" ON "sample_revisions"("sample_id", "revision_no");

-- CreateIndex
CREATE INDEX "lab_dips_workspace_id_status_target_date_idx" ON "lab_dips"("workspace_id", "status", "target_date");

-- CreateIndex
CREATE INDEX "lab_dips_workspace_id_order_id_idx" ON "lab_dips"("workspace_id", "order_id");

-- CreateIndex
CREATE INDEX "lab_dips_workspace_id_production_order_id_idx" ON "lab_dips"("workspace_id", "production_order_id");

-- CreateIndex
CREATE INDEX "lab_dips_workspace_id_fabric_booking_id_idx" ON "lab_dips"("workspace_id", "fabric_booking_id");

-- CreateIndex
CREATE UNIQUE INDEX "lab_dips_workspace_id_lab_dip_no_key" ON "lab_dips"("workspace_id", "lab_dip_no");

-- CreateIndex
CREATE INDEX "lab_dip_rounds_workspace_id_status_idx" ON "lab_dip_rounds"("workspace_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "lab_dip_rounds_lab_dip_id_round_no_key" ON "lab_dip_rounds"("lab_dip_id", "round_no");

-- CreateIndex
CREATE INDEX "fabric_bookings_workspace_id_status_idx" ON "fabric_bookings"("workspace_id", "status");

-- CreateIndex
CREATE INDEX "fabric_bookings_workspace_id_required_in_house_date_idx" ON "fabric_bookings"("workspace_id", "required_in_house_date");

-- CreateIndex
CREATE INDEX "fabric_bookings_workspace_id_production_order_id_idx" ON "fabric_bookings"("workspace_id", "production_order_id");

-- CreateIndex
CREATE INDEX "fabric_bookings_workspace_id_supplier_id_idx" ON "fabric_bookings"("workspace_id", "supplier_id");

-- CreateIndex
CREATE UNIQUE INDEX "fabric_bookings_workspace_id_fabric_booking_no_key" ON "fabric_bookings"("workspace_id", "fabric_booking_no");

-- CreateIndex
CREATE INDEX "fabric_deliveries_workspace_id_fabric_booking_id_delivery_d_idx" ON "fabric_deliveries"("workspace_id", "fabric_booking_id", "delivery_date");

-- CreateIndex
CREATE INDEX "trim_bookings_workspace_id_status_idx" ON "trim_bookings"("workspace_id", "status");

-- CreateIndex
CREATE INDEX "trim_bookings_workspace_id_required_in_house_date_idx" ON "trim_bookings"("workspace_id", "required_in_house_date");

-- CreateIndex
CREATE INDEX "trim_bookings_workspace_id_production_order_id_idx" ON "trim_bookings"("workspace_id", "production_order_id");

-- CreateIndex
CREATE INDEX "trim_bookings_workspace_id_supplier_id_idx" ON "trim_bookings"("workspace_id", "supplier_id");

-- CreateIndex
CREATE UNIQUE INDEX "trim_bookings_workspace_id_trim_booking_no_key" ON "trim_bookings"("workspace_id", "trim_booking_no");

-- CreateIndex
CREATE INDEX "trim_deliveries_workspace_id_trim_booking_id_delivery_date_idx" ON "trim_deliveries"("workspace_id", "trim_booking_id", "delivery_date");

-- AddForeignKey
ALTER TABLE "approval_requests" ADD CONSTRAINT "approval_requests_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_requests" ADD CONSTRAINT "approval_requests_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_requests" ADD CONSTRAINT "approval_requests_production_order_id_fkey" FOREIGN KEY ("production_order_id") REFERENCES "production_orders"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_requests" ADD CONSTRAINT "approval_requests_sample_id_fkey" FOREIGN KEY ("sample_id") REFERENCES "samples"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_requests" ADD CONSTRAINT "approval_requests_sample_revision_id_fkey" FOREIGN KEY ("sample_revision_id") REFERENCES "sample_revisions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_requests" ADD CONSTRAINT "approval_requests_lab_dip_id_fkey" FOREIGN KEY ("lab_dip_id") REFERENCES "lab_dips"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_requests" ADD CONSTRAINT "approval_requests_lab_dip_round_id_fkey" FOREIGN KEY ("lab_dip_round_id") REFERENCES "lab_dip_rounds"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_requests" ADD CONSTRAINT "approval_requests_fabric_booking_id_fkey" FOREIGN KEY ("fabric_booking_id") REFERENCES "fabric_bookings"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_requests" ADD CONSTRAINT "approval_requests_trim_booking_id_fkey" FOREIGN KEY ("trim_booking_id") REFERENCES "trim_bookings"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_submissions" ADD CONSTRAINT "approval_submissions_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_submissions" ADD CONSTRAINT "approval_submissions_approval_request_id_fkey" FOREIGN KEY ("approval_request_id") REFERENCES "approval_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "samples" ADD CONSTRAINT "samples_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "samples" ADD CONSTRAINT "samples_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "samples" ADD CONSTRAINT "samples_production_order_id_fkey" FOREIGN KEY ("production_order_id") REFERENCES "production_orders"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sample_revisions" ADD CONSTRAINT "sample_revisions_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sample_revisions" ADD CONSTRAINT "sample_revisions_sample_id_fkey" FOREIGN KEY ("sample_id") REFERENCES "samples"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lab_dips" ADD CONSTRAINT "lab_dips_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lab_dips" ADD CONSTRAINT "lab_dips_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lab_dips" ADD CONSTRAINT "lab_dips_production_order_id_fkey" FOREIGN KEY ("production_order_id") REFERENCES "production_orders"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lab_dips" ADD CONSTRAINT "lab_dips_fabric_booking_id_fkey" FOREIGN KEY ("fabric_booking_id") REFERENCES "fabric_bookings"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lab_dips" ADD CONSTRAINT "lab_dips_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "suppliers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lab_dip_rounds" ADD CONSTRAINT "lab_dip_rounds_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lab_dip_rounds" ADD CONSTRAINT "lab_dip_rounds_lab_dip_id_fkey" FOREIGN KEY ("lab_dip_id") REFERENCES "lab_dips"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fabric_bookings" ADD CONSTRAINT "fabric_bookings_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fabric_bookings" ADD CONSTRAINT "fabric_bookings_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fabric_bookings" ADD CONSTRAINT "fabric_bookings_production_order_id_fkey" FOREIGN KEY ("production_order_id") REFERENCES "production_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fabric_bookings" ADD CONSTRAINT "fabric_bookings_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "suppliers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fabric_deliveries" ADD CONSTRAINT "fabric_deliveries_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fabric_deliveries" ADD CONSTRAINT "fabric_deliveries_fabric_booking_id_fkey" FOREIGN KEY ("fabric_booking_id") REFERENCES "fabric_bookings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trim_bookings" ADD CONSTRAINT "trim_bookings_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trim_bookings" ADD CONSTRAINT "trim_bookings_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trim_bookings" ADD CONSTRAINT "trim_bookings_production_order_id_fkey" FOREIGN KEY ("production_order_id") REFERENCES "production_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trim_bookings" ADD CONSTRAINT "trim_bookings_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "suppliers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trim_deliveries" ADD CONSTRAINT "trim_deliveries_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trim_deliveries" ADD CONSTRAINT "trim_deliveries_trim_booking_id_fkey" FOREIGN KEY ("trim_booking_id") REFERENCES "trim_bookings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workspace_storage_usage" ADD CONSTRAINT "workspace_storage_usage_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Backfill storage usage counters from existing document versions.
INSERT INTO "workspace_storage_usage" ("workspace_id", "storage_bytes", "document_count", "document_version_count", "updated_at")
SELECT d."workspace_id",
       COALESCE(SUM(dv."size_bytes"), 0),
       COUNT(DISTINCT d."id"),
       COUNT(dv."id"),
       CURRENT_TIMESTAMP
FROM "documents" d
LEFT JOIN "document_versions" dv ON dv."document_id" = d."id"
GROUP BY d."workspace_id"
ON CONFLICT ("workspace_id") DO UPDATE
SET "storage_bytes" = EXCLUDED."storage_bytes",
    "document_count" = EXCLUDED."document_count",
    "document_version_count" = EXCLUDED."document_version_count",
    "updated_at" = CURRENT_TIMESTAMP;
