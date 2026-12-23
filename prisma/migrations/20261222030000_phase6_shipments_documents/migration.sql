-- GMMS Phase 6 shipments, commercial invoices and payment receipts tables.

-- CreateEnum
CREATE TYPE "ShipmentStatus" AS ENUM ('DRAFT', 'BOOKED', 'IN_TRANSIT', 'DELIVERED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "ShipmentMode" AS ENUM ('SEA', 'AIR', 'ROAD', 'RAIL', 'COURIER', 'MULTIMODAL');

-- CreateEnum
CREATE TYPE "ShipmentConfirmationStatus" AS ENUM ('PENDING', 'CONFIRMED', 'DISPUTED');

-- CreateEnum
CREATE TYPE "ShipmentExceptionStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "CommercialInvoiceStatus" AS ENUM ('DRAFT', 'ISSUED', 'PARTIALLY_PAID', 'PAID', 'SUPERSEDED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "PaymentMethod" AS ENUM ('BANK_TRANSFER', 'LC', 'TT', 'CHEQUE', 'CASH', 'OTHER');

-- CreateEnum
CREATE TYPE "PaymentReceiptStatus" AS ENUM ('DRAFT', 'CONFIRMED', 'CANCELLED');
CREATE TABLE "shipments" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "shipment_no" VARCHAR(80) NOT NULL,
    "status" "ShipmentStatus" NOT NULL DEFAULT 'DRAFT',
    "mode" "ShipmentMode" NOT NULL DEFAULT 'SEA',
    "shipment_type" VARCHAR(40) NOT NULL DEFAULT 'FULL',
    "forwarder_name" VARCHAR(200),
    "carrier_name" VARCHAR(200),
    "vessel_name" VARCHAR(200),
    "voyage_no" VARCHAR(80),
    "container_no" VARCHAR(80),
    "seal_no" VARCHAR(80),
    "bl_no" VARCHAR(80),
    "bl_date" DATE,
    "port_of_loading" VARCHAR(120),
    "port_of_discharge" VARCHAR(120),
    "destination_country" VARCHAR(120),
    "incoterms" VARCHAR(80),
    "etd" DATE,
    "eta" DATE,
    "ex_factory_date" DATE,
    "cargo_handover_date" DATE,
    "actual_shipment_date" DATE,
    "cartons" INTEGER,
    "gross_weight_kg" DECIMAL(14,4),
    "net_weight_kg" DECIMAL(14,4),
    "cbm" DECIMAL(14,4),
    "buyer_confirmation_status" "ShipmentConfirmationStatus" NOT NULL DEFAULT 'PENDING',
    "buyer_confirmed_at" TIMESTAMPTZ(6),
    "buyer_confirmed_by" VARCHAR(200),
    "buyer_confirmation_note" TEXT,
    "notes" TEXT,
    "cancelled_at" TIMESTAMPTZ(6),
    "cancel_reason" TEXT,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "shipments_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "shipment_allocations" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "shipment_id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "production_order_id" UUID NOT NULL,
    "shipped_quantity" DECIMAL(18,4) NOT NULL,
    "cartons" INTEGER,
    "remarks" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "shipment_allocations_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "shipment_exceptions" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "shipment_id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "production_order_id" UUID,
    "excess_quantity" DECIMAL(18,4) NOT NULL,
    "reason" TEXT NOT NULL,
    "status" "ShipmentExceptionStatus" NOT NULL DEFAULT 'PENDING',
    "requested_by" UUID,
    "decided_by" UUID,
    "decided_at" TIMESTAMPTZ(6),
    "decision_note" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "shipment_exceptions_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "commercial_invoices" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "invoice_no" VARCHAR(80) NOT NULL,
    "revision_no" INTEGER NOT NULL DEFAULT 1,
    "supersedes_id" UUID,
    "status" "CommercialInvoiceStatus" NOT NULL DEFAULT 'DRAFT',
    "currency" CHAR(3) NOT NULL,
    "total_amount" DECIMAL(18,4) NOT NULL,
    "issue_date" DATE,
    "due_date" DATE,
    "payment_terms" VARCHAR(200),
    "buyer_reference" VARCHAR(120),
    "notes" TEXT,
    "issued_by" UUID,
    "issued_at" TIMESTAMPTZ(6),
    "cancelled_at" TIMESTAMPTZ(6),
    "cancel_reason" TEXT,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "commercial_invoices_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "commercial_invoice_lines" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "invoice_id" UUID NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "description" VARCHAR(500) NOT NULL,
    "style_no" VARCHAR(120),
    "quantity" DECIMAL(18,4) NOT NULL,
    "unit" VARCHAR(40) NOT NULL DEFAULT 'PCS',
    "unit_price" DECIMAL(18,4) NOT NULL,
    "amount" DECIMAL(18,4) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "commercial_invoice_lines_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "payment_receipts" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "invoice_id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "receipt_no" VARCHAR(80) NOT NULL,
    "status" "PaymentReceiptStatus" NOT NULL DEFAULT 'DRAFT',
    "amount" DECIMAL(18,4) NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "received_date" DATE NOT NULL,
    "method" "PaymentMethod" NOT NULL DEFAULT 'BANK_TRANSFER',
    "reference" VARCHAR(200),
    "bank_name" VARCHAR(200),
    "notes" TEXT,
    "recorded_by" UUID,
    "confirmed_by" UUID,
    "confirmed_at" TIMESTAMPTZ(6),
    "cancelled_at" TIMESTAMPTZ(6),
    "cancel_reason" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "payment_receipts_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "shipments_workspace_id_order_id_idx" ON "shipments"("workspace_id", "order_id");

CREATE INDEX "shipments_workspace_id_status_etd_idx" ON "shipments"("workspace_id", "status", "etd");

CREATE INDEX "shipments_workspace_id_actual_shipment_date_idx" ON "shipments"("workspace_id", "actual_shipment_date");

CREATE UNIQUE INDEX "shipments_workspace_id_shipment_no_key" ON "shipments"("workspace_id", "shipment_no");

CREATE INDEX "shipment_allocations_workspace_id_order_id_idx" ON "shipment_allocations"("workspace_id", "order_id");

CREATE INDEX "shipment_allocations_workspace_id_production_order_id_idx" ON "shipment_allocations"("workspace_id", "production_order_id");

CREATE UNIQUE INDEX "shipment_allocations_shipment_id_production_order_id_key" ON "shipment_allocations"("shipment_id", "production_order_id");

CREATE INDEX "shipment_exceptions_workspace_id_status_idx" ON "shipment_exceptions"("workspace_id", "status");

CREATE INDEX "shipment_exceptions_workspace_id_shipment_id_idx" ON "shipment_exceptions"("workspace_id", "shipment_id");

CREATE INDEX "commercial_invoices_workspace_id_status_due_date_idx" ON "commercial_invoices"("workspace_id", "status", "due_date");

CREATE INDEX "commercial_invoices_workspace_id_order_id_idx" ON "commercial_invoices"("workspace_id", "order_id");

CREATE UNIQUE INDEX "commercial_invoices_workspace_id_invoice_no_key" ON "commercial_invoices"("workspace_id", "invoice_no");

CREATE UNIQUE INDEX "commercial_invoices_order_id_revision_no_key" ON "commercial_invoices"("order_id", "revision_no");

CREATE INDEX "commercial_invoice_lines_workspace_id_invoice_id_idx" ON "commercial_invoice_lines"("workspace_id", "invoice_id");

CREATE INDEX "payment_receipts_workspace_id_invoice_id_idx" ON "payment_receipts"("workspace_id", "invoice_id");

CREATE INDEX "payment_receipts_workspace_id_status_received_date_idx" ON "payment_receipts"("workspace_id", "status", "received_date");

CREATE UNIQUE INDEX "payment_receipts_workspace_id_receipt_no_key" ON "payment_receipts"("workspace_id", "receipt_no");

ALTER TABLE "shipments" ADD CONSTRAINT "shipments_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "shipments" ADD CONSTRAINT "shipments_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "shipment_allocations" ADD CONSTRAINT "shipment_allocations_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "shipment_allocations" ADD CONSTRAINT "shipment_allocations_shipment_id_fkey" FOREIGN KEY ("shipment_id") REFERENCES "shipments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "shipment_allocations" ADD CONSTRAINT "shipment_allocations_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "shipment_allocations" ADD CONSTRAINT "shipment_allocations_production_order_id_fkey" FOREIGN KEY ("production_order_id") REFERENCES "production_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "shipment_exceptions" ADD CONSTRAINT "shipment_exceptions_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "shipment_exceptions" ADD CONSTRAINT "shipment_exceptions_shipment_id_fkey" FOREIGN KEY ("shipment_id") REFERENCES "shipments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "shipment_exceptions" ADD CONSTRAINT "shipment_exceptions_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "commercial_invoices" ADD CONSTRAINT "commercial_invoices_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "commercial_invoices" ADD CONSTRAINT "commercial_invoices_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "commercial_invoices" ADD CONSTRAINT "commercial_invoices_supersedes_id_fkey" FOREIGN KEY ("supersedes_id") REFERENCES "commercial_invoices"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "commercial_invoice_lines" ADD CONSTRAINT "commercial_invoice_lines_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "commercial_invoice_lines" ADD CONSTRAINT "commercial_invoice_lines_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "commercial_invoices"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "payment_receipts" ADD CONSTRAINT "payment_receipts_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "payment_receipts" ADD CONSTRAINT "payment_receipts_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "commercial_invoices"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "payment_receipts" ADD CONSTRAINT "payment_receipts_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;
