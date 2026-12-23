-- GMMS Phase 8: email delivery tracking, notification retries/WhatsApp,
-- payment gateways, checkout sessions, webhook inbox and manual transfers.

-- ---------------------------------------------------------------------------
-- Email outbox delivery tracking (provider-agnostic dispatcher + retries)
-- ---------------------------------------------------------------------------
ALTER TABLE "mail_outbox" ADD COLUMN "reply_to" VARCHAR(320);
ALTER TABLE "mail_outbox" ADD COLUMN "status" VARCHAR(20) NOT NULL DEFAULT 'QUEUED';
ALTER TABLE "mail_outbox" ADD COLUMN "attempts" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "mail_outbox" ADD COLUMN "last_error" TEXT;
ALTER TABLE "mail_outbox" ADD COLUMN "next_attempt_at" TIMESTAMPTZ(6);
ALTER TABLE "mail_outbox" ADD COLUMN "sent_at" TIMESTAMPTZ(6);
ALTER TABLE "mail_outbox" ADD COLUMN "provider" VARCHAR(40);
ALTER TABLE "mail_outbox" ADD COLUMN "provider_message_id" VARCHAR(200);
CREATE INDEX "mail_outbox_status_next_attempt_idx" ON "mail_outbox"("status", "next_attempt_at");

-- ---------------------------------------------------------------------------
-- Notification channels: optional WhatsApp adapter and delivery retries
-- ---------------------------------------------------------------------------
ALTER TYPE "NotificationChannel" ADD VALUE IF NOT EXISTS 'WHATSAPP';
ALTER TABLE "notification_preferences" ADD COLUMN "whatsapp_enabled" BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE "reminder_rules" ADD COLUMN "whatsapp_enabled" BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE "notification_deliveries" ADD COLUMN "next_attempt_at" TIMESTAMPTZ(6);
ALTER TABLE "notification_deliveries" ADD COLUMN "payload" JSONB;
CREATE INDEX "notification_deliveries_status_next_attempt_idx" ON "notification_deliveries"("status", "next_attempt_at");

-- ---------------------------------------------------------------------------
-- Subscription plan changes (immediate upgrades, period-end downgrades)
-- ---------------------------------------------------------------------------
ALTER TABLE "subscriptions" ADD COLUMN "scheduled_plan_version_id" UUID;
ALTER TABLE "subscriptions"
  ADD CONSTRAINT "subscriptions_scheduled_plan_version_id_fkey"
  FOREIGN KEY ("scheduled_plan_version_id") REFERENCES "plan_versions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------
-- Payment gateway configuration, checkout sessions, webhook inbox, transfers
-- ---------------------------------------------------------------------------
CREATE TYPE "PaymentGatewayMode" AS ENUM ('SANDBOX', 'LIVE');
CREATE TYPE "CheckoutSessionStatus" AS ENUM ('PENDING', 'COMPLETED', 'FAILED', 'EXPIRED', 'CANCELLED');
CREATE TYPE "ManualTransferStatus" AS ENUM ('PENDING', 'VERIFIED', 'REJECTED');
CREATE TYPE "WebhookEventStatus" AS ENUM ('RECEIVED', 'PROCESSED', 'IGNORED', 'FAILED');

CREATE TABLE "payment_gateway_configs" (
    "id" UUID NOT NULL,
    "provider" VARCHAR(40) NOT NULL,
    "label" VARCHAR(120) NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT FALSE,
    "mode" "PaymentGatewayMode" NOT NULL DEFAULT 'SANDBOX',
    "countries" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "currencies" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "priority" INTEGER NOT NULL DEFAULT 100,
    "instructions" TEXT,
    "config" JSONB,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "payment_gateway_configs_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "payment_gateway_configs_provider_key" UNIQUE ("provider")
);

CREATE TABLE "checkout_sessions" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "invoice_id" UUID NOT NULL,
    "provider" VARCHAR(40) NOT NULL,
    "reference" VARCHAR(80) NOT NULL,
    "status" "CheckoutSessionStatus" NOT NULL DEFAULT 'PENDING',
    "amount" DECIMAL(18,4) NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "checkout_url" TEXT,
    "provider_ref" VARCHAR(200),
    "metadata" JSONB,
    "expires_at" TIMESTAMPTZ(6),
    "created_by" UUID,
    "completed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "checkout_sessions_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "checkout_sessions_reference_key" UNIQUE ("reference"),
    CONSTRAINT "checkout_sessions_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "checkout_sessions_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "checkout_sessions_workspace_id_invoice_id_status_idx" ON "checkout_sessions"("workspace_id", "invoice_id", "status");
CREATE INDEX "checkout_sessions_workspace_id_created_at_idx" ON "checkout_sessions"("workspace_id", "created_at");

CREATE TABLE "webhook_events" (
    "id" UUID NOT NULL,
    "provider" VARCHAR(40) NOT NULL,
    "event_id" VARCHAR(200) NOT NULL,
    "event_type" VARCHAR(80),
    "status" "WebhookEventStatus" NOT NULL DEFAULT 'RECEIVED',
    "payload" JSONB,
    "error" TEXT,
    "processed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "webhook_events_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "webhook_events_provider_event_id_key" UNIQUE ("provider", "event_id")
);
CREATE INDEX "webhook_events_provider_created_at_idx" ON "webhook_events"("provider", "created_at");

CREATE TABLE "manual_transfers" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "invoice_id" UUID NOT NULL,
    "amount" DECIMAL(18,4) NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "reference" VARCHAR(120) NOT NULL,
    "bank_reference" VARCHAR(200),
    "sender_name" VARCHAR(200),
    "paid_at" DATE,
    "proof_note" TEXT,
    "status" "ManualTransferStatus" NOT NULL DEFAULT 'PENDING',
    "submitted_by" UUID,
    "verified_by" UUID,
    "verified_at" TIMESTAMPTZ(6),
    "decision_note" TEXT,
    "payment_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "manual_transfers_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "manual_transfers_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "manual_transfers_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "manual_transfers_workspace_id_invoice_id_status_idx" ON "manual_transfers"("workspace_id", "invoice_id", "status");
CREATE INDEX "manual_transfers_workspace_id_status_created_at_idx" ON "manual_transfers"("workspace_id", "status", "created_at");
