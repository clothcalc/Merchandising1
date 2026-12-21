-- GMMS Phase 2 workflow tables: product categories, styles, inquiries, RFQs,
-- costing templates/versions/lines, quotations/negotiations, factory quotations,
-- orders/revisions/breakdowns, production orders, documents and timeline events.

-- CreateTable
CREATE TABLE "product_categories" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "code" VARCHAR(40) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "description" TEXT,
    "is_system" BOOLEAN NOT NULL DEFAULT false,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "product_categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "buyer_categories" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "buyer_id" UUID NOT NULL,
    "category_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "buyer_categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "styles" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "buyer_id" UUID NOT NULL,
    "style_no" VARCHAR(80) NOT NULL,
    "name" VARCHAR(200),
    "description" TEXT,
    "category_id" UUID,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "styles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inquiries" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "reference" VARCHAR(80) NOT NULL,
    "buyer_id" UUID NOT NULL,
    "buyer_contact_id" UUID,
    "style_id" UUID,
    "style_no" VARCHAR(80),
    "description" TEXT NOT NULL,
    "category_id" UUID,
    "fabric_composition" VARCHAR(240),
    "fabric_construction" VARCHAR(240),
    "gsm" DECIMAL(10,2),
    "colors_json" JSONB,
    "size_range" VARCHAR(160),
    "quantity" DECIMAL(18,4) NOT NULL,
    "target_fob" DECIMAL(18,4),
    "currency" CHAR(3) NOT NULL,
    "target_delivery_date" DATE,
    "sample_requirements" TEXT,
    "received_at" DATE,
    "quotation_deadline" DATE,
    "assigned_merchandiser_id" UUID NOT NULL,
    "status" VARCHAR(40) NOT NULL DEFAULT 'NEW',
    "priority" VARCHAR(20) NOT NULL DEFAULT 'MEDIUM',
    "buyer_instructions" TEXT,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "inquiries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inquiry_rfqs" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "inquiry_id" UUID NOT NULL,
    "factory_id" UUID NOT NULL,
    "reference" VARCHAR(80) NOT NULL,
    "sent_at" TIMESTAMPTZ(6),
    "due_at" TIMESTAMPTZ(6),
    "status" VARCHAR(40) NOT NULL DEFAULT 'DRAFT',
    "notes" TEXT,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "inquiry_rfqs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "costing_templates" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "category_id" UUID,
    "name" VARCHAR(160) NOT NULL,
    "description" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "is_system" BOOLEAN NOT NULL DEFAULT false,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "costing_templates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "costing_template_lines" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "template_id" UUID NOT NULL,
    "category" VARCHAR(60) NOT NULL,
    "label" VARCHAR(160) NOT NULL,
    "default_unit" VARCHAR(40),
    "is_required" BOOLEAN NOT NULL DEFAULT false,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "costing_template_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "costing_sheets" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "inquiry_id" UUID NOT NULL,
    "title" VARCHAR(200),
    "type" VARCHAR(40) NOT NULL DEFAULT 'INQUIRY',
    "template_id" UUID,
    "current_version_no" INTEGER NOT NULL DEFAULT 1,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "costing_sheets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "costing_versions" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "costing_sheet_id" UUID NOT NULL,
    "version_no" INTEGER NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "quantity" DECIMAL(18,4),
    "buyer_target_price" DECIMAL(18,4),
    "factory_target_price" DECIMAL(18,4),
    "subtotal" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "profit_margin_percent" DECIMAL(7,3),
    "final_fob" DECIMAL(18,4),
    "commission_percent" DECIMAL(7,3),
    "service_charge" DECIMAL(18,4),
    "status" VARCHAR(40) NOT NULL DEFAULT 'DRAFT',
    "remarks" TEXT,
    "decision_note" TEXT,
    "created_by" UUID,
    "submitted_at" TIMESTAMPTZ(6),
    "approved_by" UUID,
    "approved_at" TIMESTAMPTZ(6),
    "rejected_by" UUID,
    "rejected_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "costing_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "costing_lines" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "costing_version_id" UUID NOT NULL,
    "category" VARCHAR(60) NOT NULL,
    "label" VARCHAR(160) NOT NULL,
    "consumption" DECIMAL(18,4),
    "unit" VARCHAR(40),
    "unit_cost" DECIMAL(18,4),
    "amount" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "is_included" BOOLEAN NOT NULL DEFAULT true,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "notes" TEXT,
    "supplier_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "costing_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "quotations" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "reference" VARCHAR(80) NOT NULL,
    "inquiry_id" UUID NOT NULL,
    "buyer_id" UUID NOT NULL,
    "current_version_no" INTEGER NOT NULL DEFAULT 1,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "quotations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "quotation_versions" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "quotation_id" UUID NOT NULL,
    "version_no" INTEGER NOT NULL,
    "quantity" DECIMAL(18,4),
    "unit_price" DECIMAL(18,4),
    "currency" CHAR(3),
    "incoterms" VARCHAR(80),
    "validity_date" DATE,
    "submitted_at" TIMESTAMPTZ(6),
    "status" VARCHAR(40) NOT NULL DEFAULT 'DRAFT',
    "buyer_response" TEXT,
    "notes" TEXT,
    "source_costing_version_id" UUID,
    "commission_percent" DECIMAL(7,3),
    "service_charge" DECIMAL(18,4),
    "margin_percent" DECIMAL(7,3),
    "approved_by" UUID,
    "approved_at" TIMESTAMPTZ(6),
    "decided_by" UUID,
    "decided_at" TIMESTAMPTZ(6),
    "created_by" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "quotation_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "quotation_negotiations" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "quotation_id" UUID NOT NULL,
    "version_no" INTEGER,
    "stage" VARCHAR(60),
    "buyer_target_price" DECIMAL(18,4),
    "quoted_price" DECIMAL(18,4),
    "proposed_price" DECIMAL(18,4),
    "outcome" VARCHAR(60),
    "notes" TEXT,
    "occurred_at" TIMESTAMPTZ(6) NOT NULL,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "quotation_negotiations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "factory_quotations" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "inquiry_id" UUID NOT NULL,
    "rfq_id" UUID,
    "factory_id" UUID NOT NULL,
    "reference" VARCHAR(80) NOT NULL,
    "current_version_no" INTEGER NOT NULL DEFAULT 1,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "factory_quotations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "factory_quotation_versions" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "factory_quotation_id" UUID NOT NULL,
    "version_no" INTEGER NOT NULL,
    "fob_price" DECIMAL(18,4) NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "moq" DECIMAL(18,4),
    "lead_time_days" INTEGER,
    "capacity_notes" TEXT,
    "valid_until" DATE,
    "status" VARCHAR(40) NOT NULL DEFAULT 'RECEIVED',
    "notes" TEXT,
    "received_at" TIMESTAMPTZ(6),
    "document_id" UUID,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "factory_quotation_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "orders" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "order_no" VARCHAR(80) NOT NULL,
    "buyer_id" UUID NOT NULL,
    "buyer_po_no" VARCHAR(120),
    "style_id" UUID,
    "style_no" VARCHAR(80),
    "style_name" VARCHAR(200),
    "description" TEXT,
    "category_id" UUID,
    "quantity" DECIMAL(18,4) NOT NULL,
    "unit_price" DECIMAL(18,4),
    "currency" CHAR(3) NOT NULL,
    "order_value" DECIMAL(18,4),
    "delivery_date" DATE,
    "shipment_date" DATE,
    "payment_terms" VARCHAR(200),
    "incoterms" VARCHAR(80),
    "order_confirmation_date" DATE,
    "status" VARCHAR(40) NOT NULL DEFAULT 'DRAFT',
    "source_inquiry_id" UUID,
    "source_quotation_version_id" UUID,
    "assigned_merchandiser_id" UUID NOT NULL,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "order_revisions" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "revision_no" INTEGER NOT NULL,
    "change_type" VARCHAR(60) NOT NULL,
    "field_name" VARCHAR(80),
    "previous_value" TEXT,
    "new_value" TEXT,
    "reason" TEXT,
    "effective_at" DATE,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "order_revisions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "order_breakdowns" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "color" VARCHAR(80) NOT NULL DEFAULT '',
    "size" VARCHAR(80) NOT NULL DEFAULT '',
    "quantity" DECIMAL(18,4) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "order_breakdowns_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "production_orders" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "production_order_no" VARCHAR(80) NOT NULL,
    "factory_id" UUID NOT NULL,
    "factory_po_no" VARCHAR(120),
    "factory_style_no" VARCHAR(80),
    "quantity" DECIMAL(18,4) NOT NULL,
    "unit_price" DECIMAL(18,4),
    "currency" CHAR(3),
    "delivery_date" DATE,
    "shipment_date" DATE,
    "status" VARCHAR(40) NOT NULL DEFAULT 'PLANNED',
    "source_factory_quotation_version_id" UUID,
    "assigned_merchandiser_id" UUID,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "production_orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "documents" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "category" VARCHAR(60) NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "description" TEXT,
    "is_confidential" BOOLEAN NOT NULL DEFAULT false,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "document_versions" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "document_id" UUID NOT NULL,
    "version_no" INTEGER NOT NULL,
    "file_name" VARCHAR(255) NOT NULL,
    "original_file_name" VARCHAR(255),
    "mime_type" VARCHAR(160) NOT NULL,
    "size_bytes" BIGINT NOT NULL,
    "storage_key" VARCHAR(500) NOT NULL,
    "checksum_sha256" VARCHAR(64),
    "content" BYTEA,
    "uploaded_by" UUID,
    "uploaded_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "change_note" TEXT,
    "scan_status" VARCHAR(40) NOT NULL DEFAULT 'PENDING',

    CONSTRAINT "document_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "document_links" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "document_id" UUID NOT NULL,
    "target_type" VARCHAR(60) NOT NULL,
    "target_id" UUID NOT NULL,
    "linked_by" UUID,
    "linked_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "document_links_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "timeline_events" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "inquiry_id" UUID,
    "order_id" UUID,
    "production_order_id" UUID,
    "event_type" VARCHAR(80) NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "summary" TEXT,
    "entity_type" VARCHAR(80),
    "entity_id" UUID,
    "occurred_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actor_user_id" UUID,
    "metadata" JSONB,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "timeline_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "product_categories_workspace_id_is_active_idx" ON "product_categories"("workspace_id", "is_active");

-- CreateIndex
CREATE UNIQUE INDEX "product_categories_workspace_id_code_key" ON "product_categories"("workspace_id", "code");

-- CreateIndex
CREATE INDEX "buyer_categories_workspace_id_category_id_idx" ON "buyer_categories"("workspace_id", "category_id");

-- CreateIndex
CREATE UNIQUE INDEX "buyer_categories_buyer_id_category_id_key" ON "buyer_categories"("buyer_id", "category_id");

-- CreateIndex
CREATE INDEX "styles_workspace_id_buyer_id_idx" ON "styles"("workspace_id", "buyer_id");

-- CreateIndex
CREATE UNIQUE INDEX "styles_workspace_id_buyer_id_style_no_key" ON "styles"("workspace_id", "buyer_id", "style_no");

-- CreateIndex
CREATE INDEX "inquiries_workspace_id_status_idx" ON "inquiries"("workspace_id", "status");

-- CreateIndex
CREATE INDEX "inquiries_workspace_id_buyer_id_idx" ON "inquiries"("workspace_id", "buyer_id");

-- CreateIndex
CREATE UNIQUE INDEX "inquiries_workspace_id_reference_key" ON "inquiries"("workspace_id", "reference");

-- CreateIndex
CREATE INDEX "inquiry_rfqs_inquiry_id_factory_id_idx" ON "inquiry_rfqs"("inquiry_id", "factory_id");

-- CreateIndex
CREATE UNIQUE INDEX "inquiry_rfqs_workspace_id_reference_key" ON "inquiry_rfqs"("workspace_id", "reference");

-- CreateIndex
CREATE INDEX "costing_templates_workspace_id_is_active_idx" ON "costing_templates"("workspace_id", "is_active");

-- CreateIndex
CREATE INDEX "costing_template_lines_template_id_sort_order_idx" ON "costing_template_lines"("template_id", "sort_order");

-- CreateIndex
CREATE INDEX "costing_sheets_workspace_id_inquiry_id_idx" ON "costing_sheets"("workspace_id", "inquiry_id");

-- CreateIndex
CREATE INDEX "costing_versions_workspace_id_status_idx" ON "costing_versions"("workspace_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "costing_versions_costing_sheet_id_version_no_key" ON "costing_versions"("costing_sheet_id", "version_no");

-- CreateIndex
CREATE INDEX "costing_lines_costing_version_id_sort_order_idx" ON "costing_lines"("costing_version_id", "sort_order");

-- CreateIndex
CREATE INDEX "quotations_workspace_id_inquiry_id_idx" ON "quotations"("workspace_id", "inquiry_id");

-- CreateIndex
CREATE UNIQUE INDEX "quotations_workspace_id_reference_key" ON "quotations"("workspace_id", "reference");

-- CreateIndex
CREATE INDEX "quotation_versions_workspace_id_status_idx" ON "quotation_versions"("workspace_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "quotation_versions_quotation_id_version_no_key" ON "quotation_versions"("quotation_id", "version_no");

-- CreateIndex
CREATE INDEX "quotation_negotiations_quotation_id_occurred_at_idx" ON "quotation_negotiations"("quotation_id", "occurred_at");

-- CreateIndex
CREATE INDEX "factory_quotations_inquiry_id_factory_id_idx" ON "factory_quotations"("inquiry_id", "factory_id");

-- CreateIndex
CREATE UNIQUE INDEX "factory_quotations_workspace_id_reference_key" ON "factory_quotations"("workspace_id", "reference");

-- CreateIndex
CREATE UNIQUE INDEX "factory_quotation_versions_factory_quotation_id_version_no_key" ON "factory_quotation_versions"("factory_quotation_id", "version_no");

-- CreateIndex
CREATE UNIQUE INDEX "orders_source_quotation_version_id_key" ON "orders"("source_quotation_version_id");

-- CreateIndex
CREATE INDEX "orders_workspace_id_buyer_po_no_idx" ON "orders"("workspace_id", "buyer_po_no");

-- CreateIndex
CREATE INDEX "orders_workspace_id_status_idx" ON "orders"("workspace_id", "status");

-- CreateIndex
CREATE INDEX "orders_workspace_id_delivery_date_idx" ON "orders"("workspace_id", "delivery_date");

-- CreateIndex
CREATE UNIQUE INDEX "orders_workspace_id_order_no_key" ON "orders"("workspace_id", "order_no");

-- CreateIndex
CREATE UNIQUE INDEX "order_revisions_order_id_revision_no_field_name_key" ON "order_revisions"("order_id", "revision_no", "field_name");

-- CreateIndex
CREATE UNIQUE INDEX "order_breakdowns_order_id_color_size_key" ON "order_breakdowns"("order_id", "color", "size");

-- CreateIndex
CREATE INDEX "production_orders_workspace_id_order_id_idx" ON "production_orders"("workspace_id", "order_id");

-- CreateIndex
CREATE INDEX "production_orders_workspace_id_factory_id_idx" ON "production_orders"("workspace_id", "factory_id");

-- CreateIndex
CREATE INDEX "production_orders_workspace_id_status_idx" ON "production_orders"("workspace_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "production_orders_workspace_id_production_order_no_key" ON "production_orders"("workspace_id", "production_order_no");

-- CreateIndex
CREATE INDEX "documents_workspace_id_category_idx" ON "documents"("workspace_id", "category");

-- CreateIndex
CREATE INDEX "documents_workspace_id_title_idx" ON "documents"("workspace_id", "title");

-- CreateIndex
CREATE INDEX "document_versions_workspace_id_document_id_idx" ON "document_versions"("workspace_id", "document_id");

-- CreateIndex
CREATE UNIQUE INDEX "document_versions_document_id_version_no_key" ON "document_versions"("document_id", "version_no");

-- CreateIndex
CREATE INDEX "document_links_target_type_target_id_idx" ON "document_links"("target_type", "target_id");

-- CreateIndex
CREATE INDEX "document_links_document_id_idx" ON "document_links"("document_id");

-- CreateIndex
CREATE UNIQUE INDEX "document_links_document_id_target_type_target_id_key" ON "document_links"("document_id", "target_type", "target_id");

-- CreateIndex
CREATE INDEX "timeline_events_order_id_occurred_at_idx" ON "timeline_events"("order_id", "occurred_at");

-- CreateIndex
CREATE INDEX "timeline_events_production_order_id_occurred_at_idx" ON "timeline_events"("production_order_id", "occurred_at");

-- CreateIndex
CREATE INDEX "timeline_events_inquiry_id_occurred_at_idx" ON "timeline_events"("inquiry_id", "occurred_at");

-- AddForeignKey
-- AddForeignKey
ALTER TABLE "product_categories" ADD CONSTRAINT "product_categories_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "buyer_categories" ADD CONSTRAINT "buyer_categories_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "buyer_categories" ADD CONSTRAINT "buyer_categories_buyer_id_fkey" FOREIGN KEY ("buyer_id") REFERENCES "buyers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "buyer_categories" ADD CONSTRAINT "buyer_categories_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "product_categories"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "styles" ADD CONSTRAINT "styles_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "styles" ADD CONSTRAINT "styles_buyer_id_fkey" FOREIGN KEY ("buyer_id") REFERENCES "buyers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "styles" ADD CONSTRAINT "styles_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "product_categories"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inquiries" ADD CONSTRAINT "inquiries_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inquiries" ADD CONSTRAINT "inquiries_buyer_id_fkey" FOREIGN KEY ("buyer_id") REFERENCES "buyers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inquiries" ADD CONSTRAINT "inquiries_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "product_categories"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inquiries" ADD CONSTRAINT "inquiries_style_id_fkey" FOREIGN KEY ("style_id") REFERENCES "styles"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inquiry_rfqs" ADD CONSTRAINT "inquiry_rfqs_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inquiry_rfqs" ADD CONSTRAINT "inquiry_rfqs_inquiry_id_fkey" FOREIGN KEY ("inquiry_id") REFERENCES "inquiries"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inquiry_rfqs" ADD CONSTRAINT "inquiry_rfqs_factory_id_fkey" FOREIGN KEY ("factory_id") REFERENCES "factories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "costing_templates" ADD CONSTRAINT "costing_templates_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "costing_templates" ADD CONSTRAINT "costing_templates_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "product_categories"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "costing_template_lines" ADD CONSTRAINT "costing_template_lines_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "costing_template_lines" ADD CONSTRAINT "costing_template_lines_template_id_fkey" FOREIGN KEY ("template_id") REFERENCES "costing_templates"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "costing_sheets" ADD CONSTRAINT "costing_sheets_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "costing_sheets" ADD CONSTRAINT "costing_sheets_inquiry_id_fkey" FOREIGN KEY ("inquiry_id") REFERENCES "inquiries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "costing_sheets" ADD CONSTRAINT "costing_sheets_template_id_fkey" FOREIGN KEY ("template_id") REFERENCES "costing_templates"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "costing_versions" ADD CONSTRAINT "costing_versions_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "costing_versions" ADD CONSTRAINT "costing_versions_costing_sheet_id_fkey" FOREIGN KEY ("costing_sheet_id") REFERENCES "costing_sheets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "costing_lines" ADD CONSTRAINT "costing_lines_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "costing_lines" ADD CONSTRAINT "costing_lines_costing_version_id_fkey" FOREIGN KEY ("costing_version_id") REFERENCES "costing_versions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quotations" ADD CONSTRAINT "quotations_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quotations" ADD CONSTRAINT "quotations_inquiry_id_fkey" FOREIGN KEY ("inquiry_id") REFERENCES "inquiries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quotations" ADD CONSTRAINT "quotations_buyer_id_fkey" FOREIGN KEY ("buyer_id") REFERENCES "buyers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quotation_versions" ADD CONSTRAINT "quotation_versions_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quotation_versions" ADD CONSTRAINT "quotation_versions_quotation_id_fkey" FOREIGN KEY ("quotation_id") REFERENCES "quotations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quotation_versions" ADD CONSTRAINT "quotation_versions_source_costing_version_id_fkey" FOREIGN KEY ("source_costing_version_id") REFERENCES "costing_versions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quotation_negotiations" ADD CONSTRAINT "quotation_negotiations_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quotation_negotiations" ADD CONSTRAINT "quotation_negotiations_quotation_id_fkey" FOREIGN KEY ("quotation_id") REFERENCES "quotations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "factory_quotations" ADD CONSTRAINT "factory_quotations_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "factory_quotations" ADD CONSTRAINT "factory_quotations_inquiry_id_fkey" FOREIGN KEY ("inquiry_id") REFERENCES "inquiries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "factory_quotations" ADD CONSTRAINT "factory_quotations_rfq_id_fkey" FOREIGN KEY ("rfq_id") REFERENCES "inquiry_rfqs"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "factory_quotations" ADD CONSTRAINT "factory_quotations_factory_id_fkey" FOREIGN KEY ("factory_id") REFERENCES "factories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "factory_quotation_versions" ADD CONSTRAINT "factory_quotation_versions_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "factory_quotation_versions" ADD CONSTRAINT "factory_quotation_versions_factory_quotation_id_fkey" FOREIGN KEY ("factory_quotation_id") REFERENCES "factory_quotations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_buyer_id_fkey" FOREIGN KEY ("buyer_id") REFERENCES "buyers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_style_id_fkey" FOREIGN KEY ("style_id") REFERENCES "styles"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "product_categories"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_source_quotation_version_id_fkey" FOREIGN KEY ("source_quotation_version_id") REFERENCES "quotation_versions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_revisions" ADD CONSTRAINT "order_revisions_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_revisions" ADD CONSTRAINT "order_revisions_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_breakdowns" ADD CONSTRAINT "order_breakdowns_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_breakdowns" ADD CONSTRAINT "order_breakdowns_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "production_orders" ADD CONSTRAINT "production_orders_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "production_orders" ADD CONSTRAINT "production_orders_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "production_orders" ADD CONSTRAINT "production_orders_factory_id_fkey" FOREIGN KEY ("factory_id") REFERENCES "factories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "production_orders" ADD CONSTRAINT "production_orders_source_factory_quotation_version_id_fkey" FOREIGN KEY ("source_factory_quotation_version_id") REFERENCES "factory_quotation_versions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "documents" ADD CONSTRAINT "documents_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document_versions" ADD CONSTRAINT "document_versions_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document_versions" ADD CONSTRAINT "document_versions_document_id_fkey" FOREIGN KEY ("document_id") REFERENCES "documents"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document_links" ADD CONSTRAINT "document_links_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document_links" ADD CONSTRAINT "document_links_document_id_fkey" FOREIGN KEY ("document_id") REFERENCES "documents"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "timeline_events" ADD CONSTRAINT "timeline_events_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
