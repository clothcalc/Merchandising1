-- GMMS Phase 1 core schema.
-- Generated from the Prisma schema. Apply this migration to a fresh database as the database owner.

CREATE TYPE "WorkspaceType" AS ENUM ('PERSONAL', 'COMPANY');
CREATE TYPE "OperatingMode" AS ENUM ('FACTORY', 'BUYING_HOUSE');
CREATE TYPE "WorkspaceStatus" AS ENUM ('ACTIVE', 'SUSPENDED', 'CLOSED');
CREATE TYPE "MembershipStatus" AS ENUM ('INVITED', 'ACTIVE', 'SUSPENDED', 'REMOVED');
CREATE TYPE "InvitationStatus" AS ENUM ('PENDING', 'ACCEPTED', 'REVOKED', 'EXPIRED');
CREATE TYPE "SeatStatus" AS ENUM ('AVAILABLE', 'RESERVED', 'ASSIGNED', 'REVOKED');
CREATE TYPE "SeatSource" AS ENUM ('PLAN', 'EXTRA', 'SUPPORT');
CREATE TYPE "SubscriptionStatus" AS ENUM ('TRIALING', 'ACTIVE', 'PAST_DUE', 'GRACE', 'EXPIRED', 'SUSPENDED', 'CANCELLED');
CREATE TYPE "BillingInterval" AS ENUM ('MONTHLY', 'YEARLY');
CREATE TYPE "PlanVersionStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'RETIRED');
CREATE TYPE "PlanAudience" AS ENUM ('INDIVIDUAL', 'COMPANY');
CREATE TYPE "FeatureValueType" AS ENUM ('BOOLEAN', 'QUOTA', 'LEVEL');
CREATE TYPE "PlatformRole" AS ENUM ('SUPER_ADMIN', 'SUPPORT_ADMIN');
CREATE TYPE "AuthTokenPurpose" AS ENUM ('EMAIL_VERIFICATION', 'PASSWORD_RESET');
CREATE TYPE "CrmStatus" AS ENUM ('ACTIVE', 'ARCHIVED');
CREATE TYPE "SupplierType" AS ENUM ('FABRIC', 'TRIMS', 'ACCESSORIES', 'PACKAGING', 'SERVICE', 'OTHER');
CREATE TYPE "CommunicationType" AS ENUM ('EMAIL', 'CALL', 'MEETING', 'WHATSAPP', 'OTHER');
CREATE TYPE "CommunicationDirection" AS ENUM ('INBOUND', 'OUTBOUND');
CREATE TYPE "CommunicationTargetType" AS ENUM ('BUYER', 'FACTORY', 'SUPPLIER');
CREATE TYPE "InvoiceStatus" AS ENUM ('DRAFT', 'OPEN', 'PARTIALLY_PAID', 'PAID', 'VOID', 'UNCOLLECTIBLE');
CREATE TYPE "PaymentStatus" AS ENUM ('PENDING', 'SUCCEEDED', 'FAILED', 'REFUNDED');
CREATE TYPE "AuditActorType" AS ENUM ('USER', 'PLATFORM_ADMIN', 'SUPPORT', 'SYSTEM');

CREATE TABLE "users" (
  "id" uuid NOT NULL,
  "email" varchar(320) NOT NULL,
  "email_verified_at" timestamptz(6),
  "name" varchar(160) NOT NULL,
  "password_hash" varchar(255) NOT NULL,
  "phone" varchar(40),
  "avatar_url" text,
  "locale" varchar(12) NOT NULL DEFAULT 'en',
  "timezone" varchar(64) NOT NULL DEFAULT 'UTC',
  "is_active" boolean NOT NULL DEFAULT TRUE,
  "last_login_at" timestamptz(6),
  "created_at" timestamptz(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz(6) NOT NULL,
  PRIMARY KEY ("id"),
  CONSTRAINT "users_email_key" UNIQUE ("email")
);

CREATE TABLE "sessions" (
  "id" uuid NOT NULL,
  "user_id" uuid NOT NULL,
  "session_token_hash" varchar(64) NOT NULL,
  "expires_at" timestamptz(6) NOT NULL,
  "revoked_at" timestamptz(6),
  "ip_address" varchar(64),
  "user_agent" text,
  "last_seen_at" timestamptz(6),
  "created_at" timestamptz(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("id"),
  CONSTRAINT "sessions_session_token_hash_key" UNIQUE ("session_token_hash")
);

CREATE TABLE "verification_tokens" (
  "id" uuid NOT NULL,
  "user_id" uuid NOT NULL,
  "identifier" varchar(320) NOT NULL,
  "purpose" "AuthTokenPurpose" NOT NULL,
  "token_hash" varchar(64) NOT NULL,
  "expires_at" timestamptz(6) NOT NULL,
  "consumed_at" timestamptz(6),
  "created_at" timestamptz(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("id"),
  CONSTRAINT "verification_tokens_token_hash_key" UNIQUE ("token_hash")
);

CREATE TABLE "login_attempts" (
  "id" uuid NOT NULL,
  "email_normalized" varchar(320) NOT NULL,
  "ip_address" varchar(64) NOT NULL,
  "succeeded" boolean NOT NULL DEFAULT FALSE,
  "created_at" timestamptz(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("id")
);

CREATE TABLE "mail_outbox" (
  "id" uuid NOT NULL,
  "to_email" varchar(320) NOT NULL,
  "subject" varchar(300) NOT NULL,
  "text_body" text NOT NULL,
  "html_body" text,
  "category" varchar(64) NOT NULL,
  "created_at" timestamptz(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("id")
);

CREATE TABLE "platform_role_assignments" (
  "id" uuid NOT NULL,
  "user_id" uuid NOT NULL,
  "role" "PlatformRole" NOT NULL,
  "is_active" boolean NOT NULL DEFAULT TRUE,
  "granted_by" uuid,
  "granted_at" timestamptz(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "revoked_at" timestamptz(6),
  PRIMARY KEY ("id"),
  CONSTRAINT "platform_role_assignments_user_id_role_key" UNIQUE ("user_id", "role")
);

CREATE TABLE "workspaces" (
  "id" uuid NOT NULL,
  "type" "WorkspaceType" NOT NULL,
  "mode" "OperatingMode" NOT NULL,
  "name" varchar(200) NOT NULL,
  "legal_name" varchar(200),
  "slug" varchar(120) NOT NULL,
  "country_code" char(2),
  "base_currency" char(3) NOT NULL DEFAULT 'USD',
  "timezone" varchar(64) NOT NULL DEFAULT 'UTC',
  "status" "WorkspaceStatus" NOT NULL DEFAULT 'ACTIVE',
  "billing_email" varchar(320),
  "owner_user_id" uuid,
  "created_by" uuid NOT NULL,
  "created_at" timestamptz(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz(6) NOT NULL,
  PRIMARY KEY ("id"),
  CONSTRAINT "workspaces_slug_key" UNIQUE ("slug")
);

CREATE TABLE "departments" (
  "id" uuid NOT NULL,
  "workspace_id" uuid NOT NULL,
  "name" varchar(120) NOT NULL,
  "code" varchar(40) NOT NULL,
  "parent_id" uuid,
  "is_active" boolean NOT NULL DEFAULT TRUE,
  "created_at" timestamptz(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz(6) NOT NULL,
  PRIMARY KEY ("id"),
  CONSTRAINT "departments_workspace_id_code_key" UNIQUE ("workspace_id", "code")
);

CREATE TABLE "workspace_memberships" (
  "id" uuid NOT NULL,
  "workspace_id" uuid NOT NULL,
  "user_id" uuid NOT NULL,
  "status" "MembershipStatus" NOT NULL DEFAULT 'INVITED',
  "employee_code" varchar(40),
  "primary_department_id" uuid,
  "invited_by" uuid,
  "joined_at" timestamptz(6),
  "suspended_at" timestamptz(6),
  "removed_at" timestamptz(6),
  "created_at" timestamptz(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz(6) NOT NULL,
  PRIMARY KEY ("id"),
  CONSTRAINT "workspace_memberships_workspace_id_user_id_key" UNIQUE ("workspace_id", "user_id")
);

CREATE TABLE "roles" (
  "id" uuid NOT NULL,
  "workspace_id" uuid NOT NULL,
  "key" varchar(80) NOT NULL,
  "name" varchar(120) NOT NULL,
  "description" text,
  "is_system" boolean NOT NULL DEFAULT FALSE,
  "is_editable" boolean NOT NULL DEFAULT TRUE,
  "archived_at" timestamptz(6),
  "created_by" uuid,
  "created_at" timestamptz(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz(6) NOT NULL,
  PRIMARY KEY ("id"),
  CONSTRAINT "roles_workspace_id_key_key" UNIQUE ("workspace_id", "key")
);

CREATE TABLE "permissions" (
  "key" varchar(100) NOT NULL,
  "name" varchar(160) NOT NULL,
  "description" text,
  "resource" varchar(80) NOT NULL,
  "action" varchar(80) NOT NULL,
  "created_at" timestamptz(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz(6) NOT NULL,
  PRIMARY KEY ("key")
);

CREATE TABLE "role_permissions" (
  "id" uuid NOT NULL,
  "workspace_id" uuid NOT NULL,
  "role_id" uuid NOT NULL,
  "permission_key" varchar(100) NOT NULL,
  "created_at" timestamptz(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("id"),
  CONSTRAINT "role_permissions_role_id_permission_key_key" UNIQUE ("role_id", "permission_key")
);

CREATE TABLE "membership_roles" (
  "id" uuid NOT NULL,
  "workspace_id" uuid NOT NULL,
  "membership_id" uuid NOT NULL,
  "role_id" uuid NOT NULL,
  "created_by" uuid,
  "created_at" timestamptz(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("id"),
  CONSTRAINT "membership_roles_membership_id_role_id_key" UNIQUE ("membership_id", "role_id")
);

CREATE TABLE "workspace_invitations" (
  "id" uuid NOT NULL,
  "workspace_id" uuid NOT NULL,
  "email" varchar(320) NOT NULL,
  "status" "InvitationStatus" NOT NULL DEFAULT 'PENDING',
  "token_hash" varchar(64) NOT NULL,
  "invited_by" uuid NOT NULL,
  "department_id" uuid,
  "seat_id" uuid,
  "note" text,
  "expires_at" timestamptz(6) NOT NULL,
  "accepted_at" timestamptz(6),
  "accepted_by_user_id" uuid,
  "revoked_at" timestamptz(6),
  "created_at" timestamptz(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz(6) NOT NULL,
  PRIMARY KEY ("id"),
  CONSTRAINT "workspace_invitations_token_hash_key" UNIQUE ("token_hash")
);

CREATE TABLE "invitation_roles" (
  "id" uuid NOT NULL,
  "workspace_id" uuid NOT NULL,
  "invitation_id" uuid NOT NULL,
  "role_id" uuid NOT NULL,
  "created_at" timestamptz(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("id"),
  CONSTRAINT "invitation_roles_invitation_id_role_id_key" UNIQUE ("invitation_id", "role_id")
);

CREATE TABLE "support_access_grants" (
  "id" uuid NOT NULL,
  "support_user_id" uuid NOT NULL,
  "workspace_id" uuid NOT NULL,
  "permissions_json" jsonb NOT NULL,
  "reason" text NOT NULL,
  "approved_by" uuid NOT NULL,
  "starts_at" timestamptz(6) NOT NULL,
  "expires_at" timestamptz(6) NOT NULL,
  "revoked_at" timestamptz(6),
  "last_accessed_at" timestamptz(6),
  "created_at" timestamptz(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("id")
);

CREATE TABLE "plans" (
  "id" uuid NOT NULL,
  "code" varchar(64) NOT NULL,
  "name" varchar(120) NOT NULL,
  "audience" "PlanAudience" NOT NULL,
  "description" text,
  "is_active" boolean NOT NULL DEFAULT TRUE,
  "is_public" boolean NOT NULL DEFAULT TRUE,
  "is_default_for_signup" boolean NOT NULL DEFAULT FALSE,
  "sort_order" integer NOT NULL DEFAULT 0,
  "created_by" uuid,
  "created_at" timestamptz(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz(6) NOT NULL,
  PRIMARY KEY ("id"),
  CONSTRAINT "plans_code_key" UNIQUE ("code")
);

CREATE TABLE "plan_versions" (
  "id" uuid NOT NULL,
  "plan_id" uuid NOT NULL,
  "version_no" integer NOT NULL,
  "label" varchar(160),
  "status" "PlanVersionStatus" NOT NULL DEFAULT 'DRAFT',
  "trial_days" integer NOT NULL DEFAULT 0,
  "included_seats" integer NOT NULL DEFAULT 1,
  "min_seats" integer NOT NULL DEFAULT 1,
  "max_seats" integer,
  "created_by" uuid,
  "created_at" timestamptz(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "published_at" timestamptz(6),
  PRIMARY KEY ("id"),
  CONSTRAINT "plan_versions_plan_id_version_no_key" UNIQUE ("plan_id", "version_no")
);

CREATE TABLE "features" (
  "key" varchar(100) NOT NULL,
  "name" varchar(160) NOT NULL,
  "description" text,
  "category" varchar(80) NOT NULL,
  "value_type" "FeatureValueType" NOT NULL,
  "unit" varchar(40),
  "quota_period" varchar(40),
  "created_at" timestamptz(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz(6) NOT NULL,
  PRIMARY KEY ("key")
);

CREATE TABLE "plan_features" (
  "id" uuid NOT NULL,
  "plan_version_id" uuid NOT NULL,
  "feature_key" varchar(100) NOT NULL,
  "enabled" boolean NOT NULL DEFAULT FALSE,
  "limit_value" decimal(18,4),
  PRIMARY KEY ("id"),
  CONSTRAINT "plan_features_plan_version_id_feature_key_key" UNIQUE ("plan_version_id", "feature_key")
);

CREATE TABLE "plan_prices" (
  "id" uuid NOT NULL,
  "plan_version_id" uuid NOT NULL,
  "billing_interval" "BillingInterval" NOT NULL,
  "currency" char(3) NOT NULL,
  "amount" decimal(18,4) NOT NULL,
  "is_active" boolean NOT NULL DEFAULT TRUE,
  "effective_from" timestamptz(6),
  "effective_to" timestamptz(6),
  "created_at" timestamptz(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz(6) NOT NULL,
  PRIMARY KEY ("id"),
  CONSTRAINT "plan_prices_plan_version_id_billing_interval_currency_key" UNIQUE ("plan_version_id", "billing_interval", "currency")
);

CREATE TABLE "subscriptions" (
  "id" uuid NOT NULL,
  "workspace_id" uuid NOT NULL,
  "plan_version_id" uuid NOT NULL,
  "current_plan_price_id" uuid,
  "status" "SubscriptionStatus" NOT NULL,
  "billing_interval" "BillingInterval" NOT NULL,
  "currency" char(3) NOT NULL,
  "seat_quantity" integer NOT NULL DEFAULT 1,
  "auto_renew" boolean NOT NULL DEFAULT FALSE,
  "current_period_start" timestamptz(6),
  "current_period_end" timestamptz(6),
  "trial_start" timestamptz(6),
  "trial_end" timestamptz(6),
  "grace_ends_at" timestamptz(6),
  "cancel_at_period_end" boolean NOT NULL DEFAULT FALSE,
  "cancelled_at" timestamptz(6),
  "ended_at" timestamptz(6),
  "created_at" timestamptz(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz(6) NOT NULL,
  PRIMARY KEY ("id")
);

CREATE TABLE "subscription_events" (
  "id" uuid NOT NULL,
  "subscription_id" uuid NOT NULL,
  "workspace_id" uuid NOT NULL,
  "event_type" varchar(80) NOT NULL,
  "from_status" "SubscriptionStatus",
  "to_status" "SubscriptionStatus",
  "effective_at" timestamptz(6),
  "actor_user_id" uuid,
  "reason" text,
  "metadata" jsonb,
  "created_at" timestamptz(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("id")
);

CREATE TABLE "license_seats" (
  "id" uuid NOT NULL,
  "subscription_id" uuid NOT NULL,
  "workspace_id" uuid NOT NULL,
  "status" "SeatStatus" NOT NULL DEFAULT 'AVAILABLE',
  "source" "SeatSource" NOT NULL DEFAULT 'PLAN',
  "assigned_membership_id" uuid,
  "assigned_at" timestamptz(6),
  "assigned_by" uuid,
  "revoked_at" timestamptz(6),
  "created_at" timestamptz(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("id"),
  CONSTRAINT "license_seats_assigned_membership_id_key" UNIQUE ("assigned_membership_id")
);

CREATE TABLE "subscription_access_policies" (
  "status" "SubscriptionStatus" NOT NULL,
  "label" varchar(80) NOT NULL,
  "description" text NOT NULL,
  "allow_read" boolean NOT NULL DEFAULT TRUE,
  "allow_writes" boolean NOT NULL DEFAULT FALSE,
  "allow_invites" boolean NOT NULL DEFAULT FALSE,
  "allow_new_orders" boolean NOT NULL DEFAULT FALSE,
  "allow_automation" boolean NOT NULL DEFAULT FALSE,
  "updated_at" timestamptz(6) NOT NULL,
  PRIMARY KEY ("status")
);

CREATE TABLE "billing_accounts" (
  "id" uuid NOT NULL,
  "workspace_id" uuid NOT NULL,
  "legal_name" varchar(200) NOT NULL,
  "billing_email" varchar(320) NOT NULL,
  "address_line1" varchar(200),
  "address_line2" varchar(200),
  "city" varchar(120),
  "state_region" varchar(120),
  "postal_code" varchar(32),
  "country_code" char(2),
  "currency" char(3) NOT NULL,
  "tax_id" varchar(80),
  "created_at" timestamptz(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz(6) NOT NULL,
  PRIMARY KEY ("id"),
  CONSTRAINT "billing_accounts_workspace_id_key" UNIQUE ("workspace_id")
);

CREATE TABLE "invoices" (
  "id" uuid NOT NULL,
  "workspace_id" uuid NOT NULL,
  "subscription_id" uuid NOT NULL,
  "invoice_number" varchar(80) NOT NULL,
  "status" "InvoiceStatus" NOT NULL DEFAULT 'DRAFT',
  "currency" char(3) NOT NULL,
  "subtotal" decimal(18,4) NOT NULL DEFAULT 0,
  "discount_total" decimal(18,4) NOT NULL DEFAULT 0,
  "tax_total" decimal(18,4) NOT NULL DEFAULT 0,
  "total" decimal(18,4) NOT NULL DEFAULT 0,
  "amount_paid" decimal(18,4) NOT NULL DEFAULT 0,
  "amount_due" decimal(18,4) NOT NULL DEFAULT 0,
  "base_currency" char(3) NOT NULL DEFAULT 'USD',
  "base_total" decimal(20,4),
  "fx_rate" decimal(18,8),
  "billing_snapshot" jsonb,
  "issued_at" timestamptz(6),
  "due_at" timestamptz(6),
  "paid_at" timestamptz(6),
  "period_start" timestamptz(6),
  "period_end" timestamptz(6),
  "created_at" timestamptz(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz(6) NOT NULL,
  PRIMARY KEY ("id"),
  CONSTRAINT "invoices_invoice_number_key" UNIQUE ("invoice_number")
);

CREATE TABLE "invoice_lines" (
  "id" uuid NOT NULL,
  "workspace_id" uuid NOT NULL,
  "invoice_id" uuid NOT NULL,
  "description" text NOT NULL,
  "quantity" decimal(18,4) NOT NULL DEFAULT 1,
  "unit_amount" decimal(18,4) NOT NULL,
  "amount" decimal(18,4) NOT NULL,
  "metadata" jsonb,
  "created_at" timestamptz(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("id")
);

CREATE TABLE "payments" (
  "id" uuid NOT NULL,
  "invoice_id" uuid NOT NULL,
  "workspace_id" uuid NOT NULL,
  "provider" varchar(40) NOT NULL,
  "provider_payment_id" varchar(160),
  "status" "PaymentStatus" NOT NULL DEFAULT 'PENDING',
  "amount" decimal(18,4) NOT NULL,
  "currency" char(3) NOT NULL,
  "base_amount" decimal(20,4),
  "base_currency" char(3) NOT NULL DEFAULT 'USD',
  "fx_rate" decimal(18,8),
  "paid_at" timestamptz(6),
  "metadata" jsonb,
  "created_at" timestamptz(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("id"),
  CONSTRAINT "payments_provider_provider_payment_id_key" UNIQUE ("provider", "provider_payment_id")
);

CREATE TABLE "buyers" (
  "id" uuid NOT NULL,
  "workspace_id" uuid NOT NULL,
  "code" varchar(40) NOT NULL,
  "name" varchar(200) NOT NULL,
  "country_code" char(2),
  "address" text,
  "website" varchar(300),
  "payment_terms" varchar(200),
  "incoterms" varchar(80),
  "instructions" text,
  "status" "CrmStatus" NOT NULL DEFAULT 'ACTIVE',
  "created_by" uuid,
  "created_at" timestamptz(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz(6) NOT NULL,
  PRIMARY KEY ("id"),
  CONSTRAINT "buyers_workspace_id_code_key" UNIQUE ("workspace_id", "code")
);

CREATE TABLE "buyer_contacts" (
  "id" uuid NOT NULL,
  "workspace_id" uuid NOT NULL,
  "buyer_id" uuid NOT NULL,
  "name" varchar(160) NOT NULL,
  "title" varchar(120),
  "email" varchar(320),
  "phone" varchar(60),
  "is_primary" boolean NOT NULL DEFAULT FALSE,
  "notes" text,
  "is_active" boolean NOT NULL DEFAULT TRUE,
  "created_at" timestamptz(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz(6) NOT NULL,
  PRIMARY KEY ("id")
);

CREATE TABLE "factories" (
  "id" uuid NOT NULL,
  "workspace_id" uuid NOT NULL,
  "code" varchar(40) NOT NULL,
  "name" varchar(200) NOT NULL,
  "country_code" char(2),
  "address" text,
  "capacity_notes" text,
  "monthly_capacity" integer,
  "specialization" text,
  "audit_status" varchar(80),
  "compliance_status" varchar(80),
  "payment_terms" varchar(200),
  "notes" text,
  "is_own_factory" boolean NOT NULL DEFAULT FALSE,
  "status" "CrmStatus" NOT NULL DEFAULT 'ACTIVE',
  "created_by" uuid,
  "created_at" timestamptz(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz(6) NOT NULL,
  PRIMARY KEY ("id"),
  CONSTRAINT "factories_workspace_id_code_key" UNIQUE ("workspace_id", "code")
);

CREATE TABLE "factory_contacts" (
  "id" uuid NOT NULL,
  "workspace_id" uuid NOT NULL,
  "factory_id" uuid NOT NULL,
  "name" varchar(160) NOT NULL,
  "role_type" varchar(80),
  "title" varchar(120),
  "email" varchar(320),
  "phone" varchar(60),
  "is_primary" boolean NOT NULL DEFAULT FALSE,
  "notes" text,
  "is_active" boolean NOT NULL DEFAULT TRUE,
  "created_at" timestamptz(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz(6) NOT NULL,
  PRIMARY KEY ("id")
);

CREATE TABLE "suppliers" (
  "id" uuid NOT NULL,
  "workspace_id" uuid NOT NULL,
  "code" varchar(40) NOT NULL,
  "name" varchar(200) NOT NULL,
  "type" "SupplierType" NOT NULL,
  "country_code" char(2),
  "address" text,
  "payment_terms" varchar(200),
  "notes" text,
  "status" "CrmStatus" NOT NULL DEFAULT 'ACTIVE',
  "created_by" uuid,
  "created_at" timestamptz(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz(6) NOT NULL,
  PRIMARY KEY ("id"),
  CONSTRAINT "suppliers_workspace_id_code_key" UNIQUE ("workspace_id", "code")
);

CREATE TABLE "supplier_contacts" (
  "id" uuid NOT NULL,
  "workspace_id" uuid NOT NULL,
  "supplier_id" uuid NOT NULL,
  "name" varchar(160) NOT NULL,
  "title" varchar(120),
  "email" varchar(320),
  "phone" varchar(60),
  "is_primary" boolean NOT NULL DEFAULT FALSE,
  "notes" text,
  "is_active" boolean NOT NULL DEFAULT TRUE,
  "created_at" timestamptz(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz(6) NOT NULL,
  PRIMARY KEY ("id")
);

CREATE TABLE "communications" (
  "id" uuid NOT NULL,
  "workspace_id" uuid NOT NULL,
  "type" "CommunicationType" NOT NULL,
  "direction" "CommunicationDirection",
  "occurred_at" timestamptz(6) NOT NULL,
  "subject" varchar(240),
  "summary" text,
  "decision" text,
  "pending_action" text,
  "next_follow_up_at" timestamptz(6),
  "archived_at" timestamptz(6),
  "created_by" uuid,
  "created_at" timestamptz(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" timestamptz(6) NOT NULL,
  PRIMARY KEY ("id")
);

CREATE TABLE "communication_links" (
  "id" uuid NOT NULL,
  "workspace_id" uuid NOT NULL,
  "communication_id" uuid NOT NULL,
  "target_type" "CommunicationTargetType" NOT NULL,
  "target_id" uuid NOT NULL,
  "created_at" timestamptz(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("id"),
  CONSTRAINT "communication_links_communication_id_target_type_target_id_key" UNIQUE ("communication_id", "target_type", "target_id")
);

CREATE TABLE "audit_logs" (
  "id" uuid NOT NULL,
  "workspace_id" uuid,
  "actor_user_id" uuid,
  "actor_type" "AuditActorType" NOT NULL,
  "action" varchar(120) NOT NULL,
  "entity_type" varchar(80) NOT NULL,
  "entity_id" uuid,
  "before_data" jsonb,
  "after_data" jsonb,
  "ip_address" varchar(64),
  "user_agent" text,
  "request_id" varchar(80),
  "created_at" timestamptz(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("id")
);

CREATE TABLE "number_sequences" (
  "id" uuid NOT NULL,
  "workspace_id" uuid NOT NULL,
  "key" varchar(80) NOT NULL,
  "next_value" integer NOT NULL DEFAULT 1,
  "updated_at" timestamptz(6) NOT NULL,
  PRIMARY KEY ("id"),
  CONSTRAINT "number_sequences_workspace_id_key_key" UNIQUE ("workspace_id", "key")
);

CREATE INDEX "sessions_user_id_revoked_at_idx" ON "sessions" ("user_id", "revoked_at");
CREATE INDEX "verification_tokens_user_id_purpose_created_at_idx" ON "verification_tokens" ("user_id", "purpose", "created_at");
CREATE INDEX "login_attempts_email_normalized_created_at_idx" ON "login_attempts" ("email_normalized", "created_at");
CREATE INDEX "login_attempts_ip_address_created_at_idx" ON "login_attempts" ("ip_address", "created_at");
CREATE INDEX "mail_outbox_created_at_idx" ON "mail_outbox" ("created_at");
CREATE INDEX "workspaces_type_status_idx" ON "workspaces" ("type", "status");
CREATE INDEX "workspaces_owner_user_id_idx" ON "workspaces" ("owner_user_id");
CREATE INDEX "departments_workspace_id_is_active_idx" ON "departments" ("workspace_id", "is_active");
CREATE INDEX "workspace_memberships_user_id_status_idx" ON "workspace_memberships" ("user_id", "status");
CREATE INDEX "workspace_memberships_workspace_id_status_idx" ON "workspace_memberships" ("workspace_id", "status");
CREATE INDEX "roles_workspace_id_archived_at_idx" ON "roles" ("workspace_id", "archived_at");
CREATE INDEX "role_permissions_workspace_id_permission_key_idx" ON "role_permissions" ("workspace_id", "permission_key");
CREATE INDEX "membership_roles_workspace_id_role_id_idx" ON "membership_roles" ("workspace_id", "role_id");
CREATE INDEX "workspace_invitations_workspace_id_status_idx" ON "workspace_invitations" ("workspace_id", "status");
CREATE INDEX "workspace_invitations_email_status_idx" ON "workspace_invitations" ("email", "status");
CREATE INDEX "workspace_invitations_expires_at_idx" ON "workspace_invitations" ("expires_at");
CREATE INDEX "invitation_roles_workspace_id_role_id_idx" ON "invitation_roles" ("workspace_id", "role_id");
CREATE INDEX "support_access_grants_support_user_id_expires_at_idx" ON "support_access_grants" ("support_user_id", "expires_at");
CREATE INDEX "support_access_grants_workspace_id_expires_at_idx" ON "support_access_grants" ("workspace_id", "expires_at");
CREATE INDEX "plans_audience_is_active_idx" ON "plans" ("audience", "is_active");
CREATE INDEX "plan_versions_plan_id_status_idx" ON "plan_versions" ("plan_id", "status");
CREATE INDEX "subscriptions_workspace_id_status_idx" ON "subscriptions" ("workspace_id", "status");
CREATE INDEX "subscriptions_current_period_end_idx" ON "subscriptions" ("current_period_end");
CREATE INDEX "subscription_events_subscription_id_created_at_idx" ON "subscription_events" ("subscription_id", "created_at");
CREATE INDEX "subscription_events_workspace_id_created_at_idx" ON "subscription_events" ("workspace_id", "created_at");
CREATE INDEX "license_seats_subscription_id_status_idx" ON "license_seats" ("subscription_id", "status");
CREATE INDEX "license_seats_workspace_id_status_idx" ON "license_seats" ("workspace_id", "status");
CREATE INDEX "invoices_workspace_id_status_idx" ON "invoices" ("workspace_id", "status");
CREATE INDEX "invoices_subscription_id_status_idx" ON "invoices" ("subscription_id", "status");
CREATE INDEX "invoice_lines_invoice_id_idx" ON "invoice_lines" ("invoice_id");
CREATE INDEX "payments_invoice_id_status_idx" ON "payments" ("invoice_id", "status");
CREATE INDEX "buyers_workspace_id_name_idx" ON "buyers" ("workspace_id", "name");
CREATE INDEX "buyers_workspace_id_status_idx" ON "buyers" ("workspace_id", "status");
CREATE INDEX "buyer_contacts_workspace_id_buyer_id_idx" ON "buyer_contacts" ("workspace_id", "buyer_id");
CREATE INDEX "factories_workspace_id_name_idx" ON "factories" ("workspace_id", "name");
CREATE INDEX "factories_workspace_id_status_idx" ON "factories" ("workspace_id", "status");
CREATE INDEX "factory_contacts_workspace_id_factory_id_idx" ON "factory_contacts" ("workspace_id", "factory_id");
CREATE INDEX "suppliers_workspace_id_name_idx" ON "suppliers" ("workspace_id", "name");
CREATE INDEX "suppliers_workspace_id_status_idx" ON "suppliers" ("workspace_id", "status");
CREATE INDEX "supplier_contacts_workspace_id_supplier_id_idx" ON "supplier_contacts" ("workspace_id", "supplier_id");
CREATE INDEX "communications_workspace_id_occurred_at_idx" ON "communications" ("workspace_id", "occurred_at");
CREATE INDEX "communications_workspace_id_archived_at_idx" ON "communications" ("workspace_id", "archived_at");
CREATE INDEX "communication_links_workspace_id_target_type_target_id_idx" ON "communication_links" ("workspace_id", "target_type", "target_id");
CREATE INDEX "audit_logs_workspace_id_created_at_idx" ON "audit_logs" ("workspace_id", "created_at");
CREATE INDEX "audit_logs_entity_type_entity_id_idx" ON "audit_logs" ("entity_type", "entity_id");

ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE CASCADE;
ALTER TABLE "verification_tokens" ADD CONSTRAINT "verification_tokens_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE CASCADE;
ALTER TABLE "platform_role_assignments" ADD CONSTRAINT "platform_role_assignments_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE CASCADE;
ALTER TABLE "workspaces" ADD CONSTRAINT "workspaces_owner_user_id_fkey" FOREIGN KEY ("owner_user_id") REFERENCES "users" ("id") ON DELETE NO ACTION;
ALTER TABLE "departments" ADD CONSTRAINT "departments_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces" ("id") ON DELETE NO ACTION;
ALTER TABLE "departments" ADD CONSTRAINT "departments_parent_id_fkey" FOREIGN KEY ("parent_id") REFERENCES "departments" ("id") ON DELETE NO ACTION;
ALTER TABLE "workspace_memberships" ADD CONSTRAINT "workspace_memberships_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces" ("id") ON DELETE NO ACTION;
ALTER TABLE "workspace_memberships" ADD CONSTRAINT "workspace_memberships_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE NO ACTION;
ALTER TABLE "workspace_memberships" ADD CONSTRAINT "workspace_memberships_primary_department_id_fkey" FOREIGN KEY ("primary_department_id") REFERENCES "departments" ("id") ON DELETE NO ACTION;
ALTER TABLE "roles" ADD CONSTRAINT "roles_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces" ("id") ON DELETE NO ACTION;
ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "roles" ("id") ON DELETE CASCADE;
ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_permission_key_fkey" FOREIGN KEY ("permission_key") REFERENCES "permissions" ("key") ON DELETE NO ACTION;
ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces" ("id") ON DELETE NO ACTION;
ALTER TABLE "membership_roles" ADD CONSTRAINT "membership_roles_membership_id_fkey" FOREIGN KEY ("membership_id") REFERENCES "workspace_memberships" ("id") ON DELETE CASCADE;
ALTER TABLE "membership_roles" ADD CONSTRAINT "membership_roles_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "roles" ("id") ON DELETE CASCADE;
ALTER TABLE "workspace_invitations" ADD CONSTRAINT "workspace_invitations_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces" ("id") ON DELETE NO ACTION;
ALTER TABLE "workspace_invitations" ADD CONSTRAINT "workspace_invitations_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "departments" ("id") ON DELETE NO ACTION;
ALTER TABLE "workspace_invitations" ADD CONSTRAINT "workspace_invitations_seat_id_fkey" FOREIGN KEY ("seat_id") REFERENCES "license_seats" ("id") ON DELETE NO ACTION;
ALTER TABLE "invitation_roles" ADD CONSTRAINT "invitation_roles_invitation_id_fkey" FOREIGN KEY ("invitation_id") REFERENCES "workspace_invitations" ("id") ON DELETE CASCADE;
ALTER TABLE "invitation_roles" ADD CONSTRAINT "invitation_roles_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "roles" ("id") ON DELETE CASCADE;
ALTER TABLE "support_access_grants" ADD CONSTRAINT "support_access_grants_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces" ("id") ON DELETE NO ACTION;
ALTER TABLE "plan_versions" ADD CONSTRAINT "plan_versions_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "plans" ("id") ON DELETE NO ACTION;
ALTER TABLE "plan_features" ADD CONSTRAINT "plan_features_plan_version_id_fkey" FOREIGN KEY ("plan_version_id") REFERENCES "plan_versions" ("id") ON DELETE CASCADE;
ALTER TABLE "plan_features" ADD CONSTRAINT "plan_features_feature_key_fkey" FOREIGN KEY ("feature_key") REFERENCES "features" ("key") ON DELETE NO ACTION;
ALTER TABLE "plan_prices" ADD CONSTRAINT "plan_prices_plan_version_id_fkey" FOREIGN KEY ("plan_version_id") REFERENCES "plan_versions" ("id") ON DELETE NO ACTION;
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces" ("id") ON DELETE NO ACTION;
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_plan_version_id_fkey" FOREIGN KEY ("plan_version_id") REFERENCES "plan_versions" ("id") ON DELETE NO ACTION;
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_current_plan_price_id_fkey" FOREIGN KEY ("current_plan_price_id") REFERENCES "plan_prices" ("id") ON DELETE NO ACTION;
ALTER TABLE "subscription_events" ADD CONSTRAINT "subscription_events_subscription_id_fkey" FOREIGN KEY ("subscription_id") REFERENCES "subscriptions" ("id") ON DELETE NO ACTION;
ALTER TABLE "subscription_events" ADD CONSTRAINT "subscription_events_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces" ("id") ON DELETE NO ACTION;
ALTER TABLE "license_seats" ADD CONSTRAINT "license_seats_subscription_id_fkey" FOREIGN KEY ("subscription_id") REFERENCES "subscriptions" ("id") ON DELETE NO ACTION;
ALTER TABLE "license_seats" ADD CONSTRAINT "license_seats_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces" ("id") ON DELETE NO ACTION;
ALTER TABLE "license_seats" ADD CONSTRAINT "license_seats_assigned_membership_id_fkey" FOREIGN KEY ("assigned_membership_id") REFERENCES "workspace_memberships" ("id") ON DELETE NO ACTION;
ALTER TABLE "billing_accounts" ADD CONSTRAINT "billing_accounts_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces" ("id") ON DELETE NO ACTION;
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces" ("id") ON DELETE NO ACTION;
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_subscription_id_fkey" FOREIGN KEY ("subscription_id") REFERENCES "subscriptions" ("id") ON DELETE NO ACTION;
ALTER TABLE "invoice_lines" ADD CONSTRAINT "invoice_lines_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces" ("id") ON DELETE NO ACTION;
ALTER TABLE "invoice_lines" ADD CONSTRAINT "invoice_lines_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "invoices" ("id") ON DELETE CASCADE;
ALTER TABLE "payments" ADD CONSTRAINT "payments_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "invoices" ("id") ON DELETE NO ACTION;
ALTER TABLE "payments" ADD CONSTRAINT "payments_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces" ("id") ON DELETE NO ACTION;
ALTER TABLE "buyers" ADD CONSTRAINT "buyers_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces" ("id") ON DELETE NO ACTION;
ALTER TABLE "buyer_contacts" ADD CONSTRAINT "buyer_contacts_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces" ("id") ON DELETE NO ACTION;
ALTER TABLE "buyer_contacts" ADD CONSTRAINT "buyer_contacts_buyer_id_fkey" FOREIGN KEY ("buyer_id") REFERENCES "buyers" ("id") ON DELETE NO ACTION;
ALTER TABLE "factories" ADD CONSTRAINT "factories_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces" ("id") ON DELETE NO ACTION;
ALTER TABLE "factory_contacts" ADD CONSTRAINT "factory_contacts_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces" ("id") ON DELETE NO ACTION;
ALTER TABLE "factory_contacts" ADD CONSTRAINT "factory_contacts_factory_id_fkey" FOREIGN KEY ("factory_id") REFERENCES "factories" ("id") ON DELETE NO ACTION;
ALTER TABLE "suppliers" ADD CONSTRAINT "suppliers_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces" ("id") ON DELETE NO ACTION;
ALTER TABLE "supplier_contacts" ADD CONSTRAINT "supplier_contacts_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces" ("id") ON DELETE NO ACTION;
ALTER TABLE "supplier_contacts" ADD CONSTRAINT "supplier_contacts_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "suppliers" ("id") ON DELETE NO ACTION;
ALTER TABLE "communications" ADD CONSTRAINT "communications_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces" ("id") ON DELETE NO ACTION;
ALTER TABLE "communication_links" ADD CONSTRAINT "communication_links_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces" ("id") ON DELETE NO ACTION;
ALTER TABLE "communication_links" ADD CONSTRAINT "communication_links_communication_id_fkey" FOREIGN KEY ("communication_id") REFERENCES "communications" ("id") ON DELETE CASCADE;
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces" ("id") ON DELETE NO ACTION;
ALTER TABLE "number_sequences" ADD CONSTRAINT "number_sequences_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces" ("id") ON DELETE NO ACTION;
