-- CreateTable
CREATE TABLE "users" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "email" TEXT NOT NULL,
    "email_verified_at" DATETIME,
    "name" TEXT NOT NULL,
    "password_hash" TEXT NOT NULL,
    "phone" TEXT,
    "avatar_url" TEXT,
    "locale" TEXT NOT NULL DEFAULT 'en',
    "timezone" TEXT NOT NULL DEFAULT 'UTC',
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "last_login_at" DATETIME,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "sessions" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "user_id" TEXT NOT NULL,
    "session_token_hash" TEXT NOT NULL,
    "expires_at" DATETIME NOT NULL,
    "revoked_at" DATETIME,
    "ip_address" TEXT,
    "user_agent" TEXT,
    "last_seen_at" DATETIME,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "verification_tokens" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "user_id" TEXT NOT NULL,
    "identifier" TEXT NOT NULL,
    "purpose" TEXT NOT NULL,
    "token_hash" TEXT NOT NULL,
    "expires_at" DATETIME NOT NULL,
    "consumed_at" DATETIME,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "verification_tokens_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "login_attempts" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "email_normalized" TEXT NOT NULL,
    "ip_address" TEXT NOT NULL,
    "succeeded" BOOLEAN NOT NULL DEFAULT false,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "mail_outbox" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "to_email" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "text_body" TEXT NOT NULL,
    "html_body" TEXT,
    "category" TEXT NOT NULL,
    "reply_to" TEXT,
    "status" TEXT NOT NULL DEFAULT 'QUEUED',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "last_error" TEXT,
    "next_attempt_at" DATETIME,
    "sent_at" DATETIME,
    "provider" TEXT,
    "provider_message_id" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "platform_role_assignments" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "user_id" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "granted_by" TEXT,
    "granted_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revoked_at" DATETIME,
    CONSTRAINT "platform_role_assignments_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "workspaces" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "type" TEXT NOT NULL,
    "mode" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "legal_name" TEXT,
    "slug" TEXT NOT NULL,
    "country_code" TEXT,
    "base_currency" TEXT NOT NULL DEFAULT 'USD',
    "timezone" TEXT NOT NULL DEFAULT 'UTC',
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "billing_email" TEXT,
    "owner_user_id" TEXT,
    "created_by" TEXT NOT NULL,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "workspaces_owner_user_id_fkey" FOREIGN KEY ("owner_user_id") REFERENCES "users" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "departments" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspace_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "code" TEXT NOT NULL COLLATE NOCASE,
    "parent_id" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "departments_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "departments_parent_id_fkey" FOREIGN KEY ("parent_id") REFERENCES "departments" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "workspace_memberships" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspace_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'INVITED',
    "employee_code" TEXT,
    "primary_department_id" TEXT,
    "invited_by" TEXT,
    "joined_at" DATETIME,
    "suspended_at" DATETIME,
    "removed_at" DATETIME,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "workspace_memberships_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "workspace_memberships_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "workspace_memberships_primary_department_id_fkey" FOREIGN KEY ("primary_department_id") REFERENCES "departments" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "roles" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspace_id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL COLLATE NOCASE,
    "description" TEXT,
    "is_system" BOOLEAN NOT NULL DEFAULT false,
    "is_editable" BOOLEAN NOT NULL DEFAULT true,
    "archived_at" DATETIME,
    "created_by" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "roles_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "permissions" (
    "key" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "resource" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "role_permissions" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspace_id" TEXT NOT NULL,
    "role_id" TEXT NOT NULL,
    "permission_key" TEXT NOT NULL,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "role_permissions_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "roles" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "role_permissions_permission_key_fkey" FOREIGN KEY ("permission_key") REFERENCES "permissions" ("key") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "role_permissions_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "membership_roles" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspace_id" TEXT NOT NULL,
    "membership_id" TEXT NOT NULL,
    "role_id" TEXT NOT NULL,
    "created_by" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "membership_roles_membership_id_fkey" FOREIGN KEY ("membership_id") REFERENCES "workspace_memberships" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "membership_roles_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "roles" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "workspace_invitations" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspace_id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "token_hash" TEXT NOT NULL,
    "invited_by" TEXT NOT NULL,
    "department_id" TEXT,
    "seat_id" TEXT,
    "note" TEXT,
    "expires_at" DATETIME NOT NULL,
    "accepted_at" DATETIME,
    "accepted_by_user_id" TEXT,
    "revoked_at" DATETIME,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "workspace_invitations_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "workspace_invitations_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "departments" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "workspace_invitations_seat_id_fkey" FOREIGN KEY ("seat_id") REFERENCES "license_seats" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "invitation_roles" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspace_id" TEXT NOT NULL,
    "invitation_id" TEXT NOT NULL,
    "role_id" TEXT NOT NULL,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "invitation_roles_invitation_id_fkey" FOREIGN KEY ("invitation_id") REFERENCES "workspace_invitations" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "invitation_roles_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "roles" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "support_access_grants" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "support_user_id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "permissions_json" JSONB NOT NULL,
    "reason" TEXT NOT NULL,
    "approved_by" TEXT NOT NULL,
    "starts_at" DATETIME NOT NULL,
    "expires_at" DATETIME NOT NULL,
    "revoked_at" DATETIME,
    "last_accessed_at" DATETIME,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "support_access_grants_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "plans" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "audience" TEXT NOT NULL,
    "description" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "is_public" BOOLEAN NOT NULL DEFAULT true,
    "is_default_for_signup" BOOLEAN NOT NULL DEFAULT false,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_by" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "plan_versions" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "plan_id" TEXT NOT NULL,
    "version_no" INTEGER NOT NULL,
    "label" TEXT,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "trial_days" INTEGER NOT NULL DEFAULT 0,
    "included_seats" INTEGER NOT NULL DEFAULT 1,
    "min_seats" INTEGER NOT NULL DEFAULT 1,
    "max_seats" INTEGER,
    "created_by" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "published_at" DATETIME,
    CONSTRAINT "plan_versions_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "plans" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "features" (
    "key" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "category" TEXT NOT NULL,
    "value_type" TEXT NOT NULL,
    "unit" TEXT,
    "quota_period" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "plan_features" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "plan_version_id" TEXT NOT NULL,
    "feature_key" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "limit_value" DECIMAL,
    CONSTRAINT "plan_features_plan_version_id_fkey" FOREIGN KEY ("plan_version_id") REFERENCES "plan_versions" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "plan_features_feature_key_fkey" FOREIGN KEY ("feature_key") REFERENCES "features" ("key") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "plan_prices" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "plan_version_id" TEXT NOT NULL,
    "billing_interval" TEXT NOT NULL,
    "currency" TEXT NOT NULL,
    "amount" DECIMAL NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "effective_from" DATETIME,
    "effective_to" DATETIME,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "plan_prices_plan_version_id_fkey" FOREIGN KEY ("plan_version_id") REFERENCES "plan_versions" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "subscriptions" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspace_id" TEXT NOT NULL,
    "plan_version_id" TEXT NOT NULL,
    "current_plan_price_id" TEXT,
    "status" TEXT NOT NULL,
    "billing_interval" TEXT NOT NULL,
    "currency" TEXT NOT NULL,
    "seat_quantity" INTEGER NOT NULL DEFAULT 1,
    "auto_renew" BOOLEAN NOT NULL DEFAULT false,
    "current_period_start" DATETIME,
    "current_period_end" DATETIME,
    "trial_start" DATETIME,
    "trial_end" DATETIME,
    "grace_ends_at" DATETIME,
    "cancel_at_period_end" BOOLEAN NOT NULL DEFAULT false,
    "scheduled_plan_version_id" TEXT,
    "cancelled_at" DATETIME,
    "ended_at" DATETIME,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "subscriptions_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "subscriptions_plan_version_id_fkey" FOREIGN KEY ("plan_version_id") REFERENCES "plan_versions" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "subscriptions_current_plan_price_id_fkey" FOREIGN KEY ("current_plan_price_id") REFERENCES "plan_prices" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "subscription_events" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "subscription_id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "event_type" TEXT NOT NULL,
    "from_status" TEXT,
    "to_status" TEXT,
    "effective_at" DATETIME,
    "actor_user_id" TEXT,
    "reason" TEXT,
    "metadata" JSONB,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "subscription_events_subscription_id_fkey" FOREIGN KEY ("subscription_id") REFERENCES "subscriptions" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "subscription_events_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "license_seats" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "subscription_id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'AVAILABLE',
    "source" TEXT NOT NULL DEFAULT 'PLAN',
    "assigned_membership_id" TEXT,
    "assigned_at" DATETIME,
    "assigned_by" TEXT,
    "revoked_at" DATETIME,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "license_seats_subscription_id_fkey" FOREIGN KEY ("subscription_id") REFERENCES "subscriptions" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "license_seats_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "license_seats_assigned_membership_id_fkey" FOREIGN KEY ("assigned_membership_id") REFERENCES "workspace_memberships" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "subscription_access_policies" (
    "status" TEXT NOT NULL PRIMARY KEY,
    "label" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "allow_read" BOOLEAN NOT NULL DEFAULT true,
    "allow_writes" BOOLEAN NOT NULL DEFAULT false,
    "allow_invites" BOOLEAN NOT NULL DEFAULT false,
    "allow_new_orders" BOOLEAN NOT NULL DEFAULT false,
    "allow_automation" BOOLEAN NOT NULL DEFAULT false,
    "updated_at" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "billing_accounts" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspace_id" TEXT NOT NULL,
    "legal_name" TEXT NOT NULL,
    "billing_email" TEXT NOT NULL,
    "address_line1" TEXT,
    "address_line2" TEXT,
    "city" TEXT,
    "state_region" TEXT,
    "postal_code" TEXT,
    "country_code" TEXT,
    "currency" TEXT NOT NULL,
    "tax_id" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "billing_accounts_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "invoices" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspace_id" TEXT NOT NULL,
    "subscription_id" TEXT NOT NULL,
    "invoice_number" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "currency" TEXT NOT NULL,
    "subtotal" DECIMAL NOT NULL DEFAULT 0,
    "discount_total" DECIMAL NOT NULL DEFAULT 0,
    "tax_total" DECIMAL NOT NULL DEFAULT 0,
    "total" DECIMAL NOT NULL DEFAULT 0,
    "amount_paid" DECIMAL NOT NULL DEFAULT 0,
    "amount_due" DECIMAL NOT NULL DEFAULT 0,
    "base_currency" TEXT NOT NULL DEFAULT 'USD',
    "base_total" DECIMAL,
    "fx_rate" DECIMAL,
    "billing_snapshot" JSONB,
    "issued_at" DATETIME,
    "due_at" DATETIME,
    "paid_at" DATETIME,
    "period_start" DATETIME,
    "period_end" DATETIME,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "invoices_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "invoices_subscription_id_fkey" FOREIGN KEY ("subscription_id") REFERENCES "subscriptions" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "invoice_lines" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspace_id" TEXT NOT NULL,
    "invoice_id" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "quantity" DECIMAL NOT NULL DEFAULT 1,
    "unit_amount" DECIMAL NOT NULL,
    "amount" DECIMAL NOT NULL,
    "metadata" JSONB,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "invoice_lines_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "invoice_lines_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "invoices" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "payments" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "invoice_id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "provider_payment_id" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "amount" DECIMAL NOT NULL,
    "currency" TEXT NOT NULL,
    "base_amount" DECIMAL,
    "base_currency" TEXT NOT NULL DEFAULT 'USD',
    "fx_rate" DECIMAL,
    "paid_at" DATETIME,
    "metadata" JSONB,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "payments_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "invoices" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "payments_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "buyers" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspace_id" TEXT NOT NULL,
    "code" TEXT NOT NULL COLLATE NOCASE,
    "name" TEXT NOT NULL COLLATE NOCASE,
    "country_code" TEXT,
    "address" TEXT,
    "website" TEXT,
    "payment_terms" TEXT,
    "incoterms" TEXT,
    "instructions" TEXT,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "created_by" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "buyers_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "buyer_contacts" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspace_id" TEXT NOT NULL,
    "buyer_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "title" TEXT,
    "email" TEXT COLLATE NOCASE,
    "phone" TEXT,
    "is_primary" BOOLEAN NOT NULL DEFAULT false,
    "notes" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "buyer_contacts_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "buyer_contacts_buyer_id_fkey" FOREIGN KEY ("buyer_id") REFERENCES "buyers" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "factories" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspace_id" TEXT NOT NULL,
    "code" TEXT NOT NULL COLLATE NOCASE,
    "name" TEXT NOT NULL COLLATE NOCASE,
    "country_code" TEXT,
    "address" TEXT,
    "capacity_notes" TEXT,
    "monthly_capacity" INTEGER,
    "specialization" TEXT,
    "audit_status" TEXT,
    "compliance_status" TEXT,
    "payment_terms" TEXT,
    "notes" TEXT,
    "is_own_factory" BOOLEAN NOT NULL DEFAULT false,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "created_by" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "factories_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "factory_contacts" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspace_id" TEXT NOT NULL,
    "factory_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "role_type" TEXT,
    "title" TEXT,
    "email" TEXT COLLATE NOCASE,
    "phone" TEXT,
    "is_primary" BOOLEAN NOT NULL DEFAULT false,
    "notes" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "factory_contacts_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "factory_contacts_factory_id_fkey" FOREIGN KEY ("factory_id") REFERENCES "factories" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "suppliers" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspace_id" TEXT NOT NULL,
    "code" TEXT NOT NULL COLLATE NOCASE,
    "name" TEXT NOT NULL COLLATE NOCASE,
    "type" TEXT NOT NULL,
    "country_code" TEXT,
    "address" TEXT,
    "payment_terms" TEXT,
    "notes" TEXT,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "created_by" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "suppliers_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "supplier_contacts" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspace_id" TEXT NOT NULL,
    "supplier_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "title" TEXT,
    "email" TEXT COLLATE NOCASE,
    "phone" TEXT,
    "is_primary" BOOLEAN NOT NULL DEFAULT false,
    "notes" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "supplier_contacts_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "supplier_contacts_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "suppliers" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "communications" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspace_id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "direction" TEXT,
    "occurred_at" DATETIME NOT NULL,
    "subject" TEXT,
    "summary" TEXT,
    "decision" TEXT,
    "pending_action" TEXT,
    "next_follow_up_at" DATETIME,
    "archived_at" DATETIME,
    "created_by" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "communications_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "communication_links" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspace_id" TEXT NOT NULL,
    "communication_id" TEXT NOT NULL,
    "target_type" TEXT NOT NULL,
    "target_id" TEXT NOT NULL,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "communication_links_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "communication_links_communication_id_fkey" FOREIGN KEY ("communication_id") REFERENCES "communications" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspace_id" TEXT,
    "actor_user_id" TEXT,
    "actor_type" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "entity_type" TEXT NOT NULL,
    "entity_id" TEXT,
    "before_data" JSONB,
    "after_data" JSONB,
    "ip_address" TEXT,
    "user_agent" TEXT,
    "request_id" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "audit_logs_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "number_sequences" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspace_id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "next_value" INTEGER NOT NULL DEFAULT 1,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "number_sequences_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "product_categories" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspace_id" TEXT NOT NULL,
    "code" TEXT NOT NULL COLLATE NOCASE,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "is_system" BOOLEAN NOT NULL DEFAULT false,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "product_categories_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "buyer_categories" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspace_id" TEXT NOT NULL,
    "buyer_id" TEXT NOT NULL,
    "category_id" TEXT NOT NULL,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "buyer_categories_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "buyer_categories_buyer_id_fkey" FOREIGN KEY ("buyer_id") REFERENCES "buyers" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "buyer_categories_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "product_categories" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "styles" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspace_id" TEXT NOT NULL,
    "buyer_id" TEXT NOT NULL,
    "style_no" TEXT NOT NULL COLLATE NOCASE,
    "name" TEXT,
    "description" TEXT,
    "category_id" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_by" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "styles_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "styles_buyer_id_fkey" FOREIGN KEY ("buyer_id") REFERENCES "buyers" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "styles_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "product_categories" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "inquiries" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspace_id" TEXT NOT NULL,
    "reference" TEXT NOT NULL COLLATE NOCASE,
    "buyer_id" TEXT NOT NULL,
    "buyer_contact_id" TEXT,
    "style_id" TEXT,
    "style_no" TEXT,
    "description" TEXT NOT NULL,
    "category_id" TEXT,
    "fabric_composition" TEXT,
    "fabric_construction" TEXT,
    "gsm" DECIMAL,
    "colors_json" JSONB,
    "size_range" TEXT,
    "quantity" DECIMAL NOT NULL,
    "target_fob" DECIMAL,
    "currency" TEXT NOT NULL,
    "target_delivery_date" DATETIME,
    "sample_requirements" TEXT,
    "received_at" DATETIME,
    "quotation_deadline" DATETIME,
    "assigned_merchandiser_id" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'NEW',
    "priority" TEXT NOT NULL DEFAULT 'MEDIUM',
    "buyer_instructions" TEXT,
    "created_by" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "inquiries_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "inquiries_buyer_id_fkey" FOREIGN KEY ("buyer_id") REFERENCES "buyers" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "inquiries_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "product_categories" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "inquiries_style_id_fkey" FOREIGN KEY ("style_id") REFERENCES "styles" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "inquiry_rfqs" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspace_id" TEXT NOT NULL,
    "inquiry_id" TEXT NOT NULL,
    "factory_id" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "sent_at" DATETIME,
    "due_at" DATETIME,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "notes" TEXT,
    "created_by" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "inquiry_rfqs_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "inquiry_rfqs_inquiry_id_fkey" FOREIGN KEY ("inquiry_id") REFERENCES "inquiries" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "inquiry_rfqs_factory_id_fkey" FOREIGN KEY ("factory_id") REFERENCES "factories" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "costing_templates" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspace_id" TEXT NOT NULL,
    "category_id" TEXT,
    "name" TEXT NOT NULL COLLATE NOCASE,
    "description" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "is_system" BOOLEAN NOT NULL DEFAULT false,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_by" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "costing_templates_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "costing_templates_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "product_categories" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "costing_template_lines" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspace_id" TEXT NOT NULL,
    "template_id" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "default_unit" TEXT,
    "is_required" BOOLEAN NOT NULL DEFAULT false,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "costing_template_lines_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "costing_template_lines_template_id_fkey" FOREIGN KEY ("template_id") REFERENCES "costing_templates" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "costing_sheets" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspace_id" TEXT NOT NULL,
    "inquiry_id" TEXT NOT NULL,
    "title" TEXT,
    "type" TEXT NOT NULL DEFAULT 'INQUIRY',
    "template_id" TEXT,
    "current_version_no" INTEGER NOT NULL DEFAULT 1,
    "created_by" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "costing_sheets_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "costing_sheets_inquiry_id_fkey" FOREIGN KEY ("inquiry_id") REFERENCES "inquiries" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "costing_sheets_template_id_fkey" FOREIGN KEY ("template_id") REFERENCES "costing_templates" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "costing_versions" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspace_id" TEXT NOT NULL,
    "costing_sheet_id" TEXT NOT NULL,
    "version_no" INTEGER NOT NULL,
    "currency" TEXT NOT NULL,
    "quantity" DECIMAL,
    "buyer_target_price" DECIMAL,
    "factory_target_price" DECIMAL,
    "subtotal" DECIMAL NOT NULL DEFAULT 0,
    "profit_margin_percent" DECIMAL,
    "final_fob" DECIMAL,
    "commission_percent" DECIMAL,
    "service_charge" DECIMAL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "remarks" TEXT,
    "decision_note" TEXT,
    "created_by" TEXT,
    "submitted_at" DATETIME,
    "approved_by" TEXT,
    "approved_at" DATETIME,
    "rejected_by" TEXT,
    "rejected_at" DATETIME,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "costing_versions_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "costing_versions_costing_sheet_id_fkey" FOREIGN KEY ("costing_sheet_id") REFERENCES "costing_sheets" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "costing_lines" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspace_id" TEXT NOT NULL,
    "costing_version_id" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "consumption" DECIMAL,
    "unit" TEXT,
    "unit_cost" DECIMAL,
    "amount" DECIMAL NOT NULL DEFAULT 0,
    "is_included" BOOLEAN NOT NULL DEFAULT true,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "notes" TEXT,
    "supplier_id" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "costing_lines_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "costing_lines_costing_version_id_fkey" FOREIGN KEY ("costing_version_id") REFERENCES "costing_versions" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "quotations" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspace_id" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "inquiry_id" TEXT NOT NULL,
    "buyer_id" TEXT NOT NULL,
    "current_version_no" INTEGER NOT NULL DEFAULT 1,
    "created_by" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "quotations_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "quotations_inquiry_id_fkey" FOREIGN KEY ("inquiry_id") REFERENCES "inquiries" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "quotations_buyer_id_fkey" FOREIGN KEY ("buyer_id") REFERENCES "buyers" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "quotation_versions" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspace_id" TEXT NOT NULL,
    "quotation_id" TEXT NOT NULL,
    "version_no" INTEGER NOT NULL,
    "quantity" DECIMAL,
    "unit_price" DECIMAL,
    "currency" TEXT,
    "incoterms" TEXT,
    "validity_date" DATETIME,
    "submitted_at" DATETIME,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "buyer_response" TEXT,
    "notes" TEXT,
    "source_costing_version_id" TEXT,
    "commission_percent" DECIMAL,
    "service_charge" DECIMAL,
    "margin_percent" DECIMAL,
    "approved_by" TEXT,
    "approved_at" DATETIME,
    "decided_by" TEXT,
    "decided_at" DATETIME,
    "created_by" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "quotation_versions_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "quotation_versions_quotation_id_fkey" FOREIGN KEY ("quotation_id") REFERENCES "quotations" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "quotation_versions_source_costing_version_id_fkey" FOREIGN KEY ("source_costing_version_id") REFERENCES "costing_versions" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "quotation_negotiations" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspace_id" TEXT NOT NULL,
    "quotation_id" TEXT NOT NULL,
    "version_no" INTEGER,
    "stage" TEXT,
    "buyer_target_price" DECIMAL,
    "quoted_price" DECIMAL,
    "proposed_price" DECIMAL,
    "outcome" TEXT,
    "notes" TEXT,
    "occurred_at" DATETIME NOT NULL,
    "created_by" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "quotation_negotiations_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "quotation_negotiations_quotation_id_fkey" FOREIGN KEY ("quotation_id") REFERENCES "quotations" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "factory_quotations" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspace_id" TEXT NOT NULL,
    "inquiry_id" TEXT NOT NULL,
    "rfq_id" TEXT,
    "factory_id" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "current_version_no" INTEGER NOT NULL DEFAULT 1,
    "created_by" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "factory_quotations_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "factory_quotations_inquiry_id_fkey" FOREIGN KEY ("inquiry_id") REFERENCES "inquiries" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "factory_quotations_rfq_id_fkey" FOREIGN KEY ("rfq_id") REFERENCES "inquiry_rfqs" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "factory_quotations_factory_id_fkey" FOREIGN KEY ("factory_id") REFERENCES "factories" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "factory_quotation_versions" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspace_id" TEXT NOT NULL,
    "factory_quotation_id" TEXT NOT NULL,
    "version_no" INTEGER NOT NULL,
    "fob_price" DECIMAL NOT NULL,
    "currency" TEXT NOT NULL,
    "moq" DECIMAL,
    "lead_time_days" INTEGER,
    "capacity_notes" TEXT,
    "valid_until" DATETIME,
    "status" TEXT NOT NULL DEFAULT 'RECEIVED',
    "notes" TEXT,
    "received_at" DATETIME,
    "document_id" TEXT,
    "created_by" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "factory_quotation_versions_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "factory_quotation_versions_factory_quotation_id_fkey" FOREIGN KEY ("factory_quotation_id") REFERENCES "factory_quotations" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "orders" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspace_id" TEXT NOT NULL,
    "order_no" TEXT NOT NULL,
    "buyer_id" TEXT NOT NULL,
    "buyer_po_no" TEXT,
    "style_id" TEXT,
    "style_no" TEXT,
    "style_name" TEXT,
    "description" TEXT,
    "category_id" TEXT,
    "quantity" DECIMAL NOT NULL,
    "unit_price" DECIMAL,
    "currency" TEXT NOT NULL,
    "order_value" DECIMAL,
    "delivery_date" DATETIME,
    "shipment_date" DATETIME,
    "payment_terms" TEXT,
    "incoterms" TEXT,
    "order_confirmation_date" DATETIME,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "source_inquiry_id" TEXT,
    "source_quotation_version_id" TEXT,
    "assigned_merchandiser_id" TEXT NOT NULL,
    "created_by" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "orders_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "orders_buyer_id_fkey" FOREIGN KEY ("buyer_id") REFERENCES "buyers" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "orders_style_id_fkey" FOREIGN KEY ("style_id") REFERENCES "styles" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "orders_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "product_categories" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "orders_source_quotation_version_id_fkey" FOREIGN KEY ("source_quotation_version_id") REFERENCES "quotation_versions" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "order_revisions" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspace_id" TEXT NOT NULL,
    "order_id" TEXT NOT NULL,
    "revision_no" INTEGER NOT NULL,
    "change_type" TEXT NOT NULL,
    "field_name" TEXT,
    "previous_value" TEXT,
    "new_value" TEXT,
    "reason" TEXT,
    "effective_at" DATETIME,
    "created_by" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "order_revisions_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "order_revisions_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "order_breakdowns" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspace_id" TEXT NOT NULL,
    "order_id" TEXT NOT NULL,
    "color" TEXT NOT NULL DEFAULT '',
    "size" TEXT NOT NULL DEFAULT '',
    "quantity" DECIMAL NOT NULL,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "order_breakdowns_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "order_breakdowns_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "production_orders" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspace_id" TEXT NOT NULL,
    "order_id" TEXT NOT NULL,
    "production_order_no" TEXT NOT NULL,
    "factory_id" TEXT NOT NULL,
    "factory_po_no" TEXT,
    "factory_style_no" TEXT,
    "quantity" DECIMAL NOT NULL,
    "unit_price" DECIMAL,
    "currency" TEXT,
    "delivery_date" DATETIME,
    "shipment_date" DATETIME,
    "status" TEXT NOT NULL DEFAULT 'PLANNED',
    "source_factory_quotation_version_id" TEXT,
    "assigned_merchandiser_id" TEXT,
    "created_by" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "production_orders_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "production_orders_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "production_orders_factory_id_fkey" FOREIGN KEY ("factory_id") REFERENCES "factories" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "production_orders_source_factory_quotation_version_id_fkey" FOREIGN KEY ("source_factory_quotation_version_id") REFERENCES "factory_quotation_versions" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "documents" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspace_id" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "is_confidential" BOOLEAN NOT NULL DEFAULT false,
    "created_by" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "documents_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "document_versions" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspace_id" TEXT NOT NULL,
    "document_id" TEXT NOT NULL,
    "version_no" INTEGER NOT NULL,
    "file_name" TEXT NOT NULL,
    "original_file_name" TEXT,
    "mime_type" TEXT NOT NULL,
    "size_bytes" BIGINT NOT NULL,
    "storage_key" TEXT NOT NULL,
    "checksum_sha256" TEXT,
    "content" BLOB,
    "uploaded_by" TEXT,
    "uploaded_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "change_note" TEXT,
    "scan_status" TEXT NOT NULL DEFAULT 'PENDING',
    CONSTRAINT "document_versions_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "document_versions_document_id_fkey" FOREIGN KEY ("document_id") REFERENCES "documents" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "document_links" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspace_id" TEXT NOT NULL,
    "document_id" TEXT NOT NULL,
    "target_type" TEXT NOT NULL,
    "target_id" TEXT NOT NULL,
    "linked_by" TEXT,
    "linked_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "document_links_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "document_links_document_id_fkey" FOREIGN KEY ("document_id") REFERENCES "documents" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "timeline_events" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspace_id" TEXT NOT NULL,
    "inquiry_id" TEXT,
    "order_id" TEXT,
    "production_order_id" TEXT,
    "event_type" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "summary" TEXT,
    "entity_type" TEXT,
    "entity_id" TEXT,
    "occurred_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actor_user_id" TEXT,
    "metadata" JSONB,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "timeline_events_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "tna_templates" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspace_id" TEXT NOT NULL,
    "category_id" TEXT,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "is_system" BOOLEAN NOT NULL DEFAULT false,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_by" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "tna_templates_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "tna_templates_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "product_categories" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "tna_template_lines" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspace_id" TEXT NOT NULL,
    "template_id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "section" TEXT NOT NULL,
    "department" TEXT NOT NULL DEFAULT 'MERCHANDISING',
    "offset_days" INTEGER NOT NULL DEFAULT 0,
    "offset_basis" TEXT NOT NULL DEFAULT 'SHIPMENT_DATE',
    "duration_days" INTEGER NOT NULL DEFAULT 1,
    "is_critical" BOOLEAN NOT NULL DEFAULT false,
    "requires_buyer_approval" BOOLEAN NOT NULL DEFAULT false,
    "default_priority" TEXT NOT NULL DEFAULT 'MEDIUM',
    "depends_on_codes" TEXT NOT NULL DEFAULT '[]',
    "sort_order" INTEGER NOT NULL DEFAULT 1,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "tna_template_lines_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "tna_template_lines_template_id_fkey" FOREIGN KEY ("template_id") REFERENCES "tna_templates" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "tna_plans" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspace_id" TEXT NOT NULL,
    "production_order_id" TEXT NOT NULL,
    "order_id" TEXT NOT NULL,
    "template_id" TEXT,
    "template_name" TEXT NOT NULL,
    "anchor_date" DATETIME NOT NULL,
    "shipment_date" DATETIME,
    "delivery_date" DATETIME,
    "generated_by" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "tna_plans_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "tna_plans_production_order_id_fkey" FOREIGN KEY ("production_order_id") REFERENCES "production_orders" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "tna_plans_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "tna_plans_template_id_fkey" FOREIGN KEY ("template_id") REFERENCES "tna_templates" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "tna_activities" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspace_id" TEXT NOT NULL,
    "plan_id" TEXT NOT NULL,
    "production_order_id" TEXT NOT NULL,
    "order_id" TEXT NOT NULL,
    "template_line_id" TEXT,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "section" TEXT NOT NULL,
    "department" TEXT NOT NULL DEFAULT 'MERCHANDISING',
    "sort_order" INTEGER NOT NULL DEFAULT 1,
    "planned_date" DATETIME,
    "revised_date" DATETIME,
    "actual_date" DATETIME,
    "responsible_user_id" TEXT,
    "status" TEXT NOT NULL DEFAULT 'NOT_STARTED',
    "priority" TEXT NOT NULL DEFAULT 'MEDIUM',
    "is_critical" BOOLEAN NOT NULL DEFAULT false,
    "delay_reason" TEXT,
    "remarks" TEXT,
    "attachment_document_id" TEXT,
    "buyer_approval_state" TEXT NOT NULL DEFAULT 'NOT_REQUIRED',
    "depends_on_codes" TEXT NOT NULL DEFAULT '[]',
    "duration_days" INTEGER NOT NULL DEFAULT 1,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "tna_activities_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "tna_activities_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "tna_plans" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "tna_activities_production_order_id_fkey" FOREIGN KEY ("production_order_id") REFERENCES "production_orders" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "tna_activities_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "tna_activity_changes" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspace_id" TEXT NOT NULL,
    "activity_id" TEXT NOT NULL,
    "changed_by" TEXT,
    "change_type" TEXT NOT NULL,
    "before_data" JSONB,
    "after_data" JSONB,
    "note" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "tna_activity_changes_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "tna_activity_changes_activity_id_fkey" FOREIGN KEY ("activity_id") REFERENCES "tna_activities" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "follow_up_entries" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspace_id" TEXT NOT NULL,
    "order_id" TEXT NOT NULL,
    "production_order_id" TEXT,
    "buyer_id" TEXT,
    "factory_id" TEXT,
    "category" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "discussion" TEXT NOT NULL,
    "person_contacted" TEXT,
    "next_action" TEXT,
    "next_follow_up_date" DATETIME,
    "responsible_user_id" TEXT,
    "attachment_document_id" TEXT,
    "occurred_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "supersedes_id" TEXT,
    CONSTRAINT "follow_up_entries_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "follow_up_entries_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "follow_up_entries_production_order_id_fkey" FOREIGN KEY ("production_order_id") REFERENCES "production_orders" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "follow_up_entries_supersedes_id_fkey" FOREIGN KEY ("supersedes_id") REFERENCES "follow_up_entries" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "notifications" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspace_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "severity" TEXT NOT NULL DEFAULT 'INFO',
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "entity_type" TEXT,
    "entity_id" TEXT,
    "order_id" TEXT,
    "production_order_id" TEXT,
    "action_url" TEXT,
    "dedupe_key" TEXT NOT NULL,
    "read_at" DATETIME,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "notifications_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "notification_preferences" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspace_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "in_app_enabled" BOOLEAN NOT NULL DEFAULT true,
    "email_enabled" BOOLEAN NOT NULL DEFAULT false,
    "whatsapp_enabled" BOOLEAN NOT NULL DEFAULT false,
    "reminders_enabled" BOOLEAN NOT NULL DEFAULT true,
    "escalations_enabled" BOOLEAN NOT NULL DEFAULT true,
    "daily_digest_enabled" BOOLEAN NOT NULL DEFAULT false,
    "digest_hour" INTEGER NOT NULL DEFAULT 8,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "notification_preferences_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "reminder_rules" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspace_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "rule_type" TEXT NOT NULL,
    "offset_days" INTEGER NOT NULL DEFAULT 0,
    "in_app_enabled" BOOLEAN NOT NULL DEFAULT true,
    "email_enabled" BOOLEAN NOT NULL DEFAULT false,
    "whatsapp_enabled" BOOLEAN NOT NULL DEFAULT false,
    "escalate_to_managers" BOOLEAN NOT NULL DEFAULT false,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "is_system" BOOLEAN NOT NULL DEFAULT false,
    "created_by" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "reminder_rules_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "notification_deliveries" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspace_id" TEXT NOT NULL,
    "rule_id" TEXT,
    "channel" TEXT NOT NULL DEFAULT 'IN_APP',
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "entity_type" TEXT NOT NULL,
    "entity_id" TEXT NOT NULL,
    "recipient_user_id" TEXT NOT NULL,
    "bucket_key" TEXT NOT NULL,
    "dedupe_key" TEXT NOT NULL,
    "notification_id" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "error" TEXT,
    "payload" JSONB,
    "next_attempt_at" DATETIME,
    "processed_at" DATETIME,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "notification_deliveries_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "notification_deliveries_rule_id_fkey" FOREIGN KEY ("rule_id") REFERENCES "reminder_rules" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "notification_digests" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspace_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "digest_date" DATETIME NOT NULL,
    "notification_count" INTEGER NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'SENT',
    "sent_at" DATETIME,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "notification_digests_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "approval_requests" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspace_id" TEXT NOT NULL,
    "approval_no" TEXT NOT NULL,
    "order_id" TEXT NOT NULL,
    "production_order_id" TEXT,
    "sample_id" TEXT,
    "sample_revision_id" TEXT,
    "lab_dip_id" TEXT,
    "lab_dip_round_id" TEXT,
    "fabric_booking_id" TEXT,
    "trim_booking_id" TEXT,
    "type" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "status" TEXT NOT NULL DEFAULT 'DRAFT_REQUEST',
    "deadline" DATETIME,
    "submitted_at" DATETIME,
    "decided_at" DATETIME,
    "buyer_comments" TEXT,
    "rejection_reason" TEXT,
    "responsible_user_id" TEXT,
    "created_by" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "approval_requests_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "approval_requests_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "approval_requests_production_order_id_fkey" FOREIGN KEY ("production_order_id") REFERENCES "production_orders" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "approval_requests_sample_id_fkey" FOREIGN KEY ("sample_id") REFERENCES "samples" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "approval_requests_sample_revision_id_fkey" FOREIGN KEY ("sample_revision_id") REFERENCES "sample_revisions" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "approval_requests_lab_dip_id_fkey" FOREIGN KEY ("lab_dip_id") REFERENCES "lab_dips" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "approval_requests_lab_dip_round_id_fkey" FOREIGN KEY ("lab_dip_round_id") REFERENCES "lab_dip_rounds" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "approval_requests_fabric_booking_id_fkey" FOREIGN KEY ("fabric_booking_id") REFERENCES "fabric_bookings" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "approval_requests_trim_booking_id_fkey" FOREIGN KEY ("trim_booking_id") REFERENCES "trim_bookings" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "approval_submissions" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspace_id" TEXT NOT NULL,
    "approval_request_id" TEXT NOT NULL,
    "revision_no" INTEGER NOT NULL,
    "action" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "deadline" DATETIME,
    "comments" TEXT,
    "reason" TEXT,
    "actor_user_id" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "approval_submissions_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "approval_submissions_approval_request_id_fkey" FOREIGN KEY ("approval_request_id") REFERENCES "approval_requests" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "samples" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspace_id" TEXT NOT NULL,
    "sample_no" TEXT NOT NULL,
    "order_id" TEXT NOT NULL,
    "production_order_id" TEXT,
    "category" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "responsible_user_id" TEXT,
    "status" TEXT NOT NULL DEFAULT 'REQUESTED',
    "current_revision_no" INTEGER NOT NULL DEFAULT 1,
    "created_by" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "samples_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "samples_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "samples_production_order_id_fkey" FOREIGN KEY ("production_order_id") REFERENCES "production_orders" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "sample_revisions" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspace_id" TEXT NOT NULL,
    "sample_id" TEXT NOT NULL,
    "revision_no" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'REQUESTED',
    "request_date" DATETIME,
    "due_date" DATETIME,
    "completion_date" DATETIME,
    "submission_date" DATETIME,
    "resubmission_date" DATETIME,
    "size" TEXT,
    "quantity" INTEGER,
    "sample_room" TEXT,
    "courier" TEXT,
    "tracking_no" TEXT,
    "buyer_comments" TEXT,
    "rejection_reason" TEXT,
    "revision_reason" TEXT,
    "created_by" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "sample_revisions_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "sample_revisions_sample_id_fkey" FOREIGN KEY ("sample_id") REFERENCES "samples" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "lab_dips" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspace_id" TEXT NOT NULL,
    "lab_dip_no" TEXT NOT NULL,
    "order_id" TEXT NOT NULL,
    "production_order_id" TEXT,
    "fabric_booking_id" TEXT,
    "supplier_id" TEXT,
    "color_name" TEXT NOT NULL,
    "color_code" TEXT,
    "target_date" DATETIME,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "current_round_no" INTEGER NOT NULL DEFAULT 0,
    "responsible_user_id" TEXT,
    "remarks" TEXT,
    "created_by" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "lab_dips_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "lab_dips_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "lab_dips_production_order_id_fkey" FOREIGN KEY ("production_order_id") REFERENCES "production_orders" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "lab_dips_fabric_booking_id_fkey" FOREIGN KEY ("fabric_booking_id") REFERENCES "fabric_bookings" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "lab_dips_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "suppliers" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "lab_dip_rounds" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspace_id" TEXT NOT NULL,
    "lab_dip_id" TEXT NOT NULL,
    "round_no" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'SUBMITTED',
    "submitted_date" DATETIME,
    "buyer_comments" TEXT,
    "rejection_reason" TEXT,
    "created_by" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "lab_dip_rounds_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "lab_dip_rounds_lab_dip_id_fkey" FOREIGN KEY ("lab_dip_id") REFERENCES "lab_dips" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "fabric_bookings" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspace_id" TEXT NOT NULL,
    "fabric_booking_no" TEXT NOT NULL,
    "order_id" TEXT NOT NULL,
    "production_order_id" TEXT NOT NULL,
    "supplier_id" TEXT,
    "fabric_name" TEXT NOT NULL,
    "composition" TEXT,
    "construction" TEXT,
    "gsm" DECIMAL,
    "color" TEXT,
    "consumption_per_piece" DECIMAL,
    "required_quantity" DECIMAL NOT NULL,
    "unit" TEXT NOT NULL,
    "booking_date" DATETIME,
    "required_in_house_date" DATETIME,
    "lab_dip_required" BOOLEAN NOT NULL DEFAULT false,
    "bulk_dyeing_status" TEXT NOT NULL DEFAULT 'NOT_STARTED',
    "testing_status" TEXT NOT NULL DEFAULT 'NOT_STARTED',
    "testing_date" DATETIME,
    "inspection_status" TEXT NOT NULL DEFAULT 'NOT_STARTED',
    "inspection_date" DATETIME,
    "in_house_date" DATETIME,
    "status" TEXT NOT NULL DEFAULT 'PLANNED',
    "responsible_user_id" TEXT,
    "remarks" TEXT,
    "created_by" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "fabric_bookings_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "fabric_bookings_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "fabric_bookings_production_order_id_fkey" FOREIGN KEY ("production_order_id") REFERENCES "production_orders" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "fabric_bookings_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "suppliers" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "fabric_deliveries" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspace_id" TEXT NOT NULL,
    "fabric_booking_id" TEXT NOT NULL,
    "delivery_date" DATETIME NOT NULL,
    "received_quantity" DECIMAL NOT NULL,
    "accepted_quantity" DECIMAL NOT NULL,
    "rejected_quantity" DECIMAL NOT NULL,
    "reference_no" TEXT,
    "rejected_reason" TEXT,
    "remarks" TEXT,
    "recorded_by" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "fabric_deliveries_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "fabric_deliveries_fabric_booking_id_fkey" FOREIGN KEY ("fabric_booking_id") REFERENCES "fabric_bookings" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "trim_bookings" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspace_id" TEXT NOT NULL,
    "trim_booking_no" TEXT NOT NULL,
    "order_id" TEXT NOT NULL,
    "production_order_id" TEXT NOT NULL,
    "supplier_id" TEXT,
    "trim_category" TEXT NOT NULL,
    "item_name" TEXT NOT NULL,
    "description" TEXT,
    "required_quantity" DECIMAL NOT NULL,
    "unit" TEXT NOT NULL,
    "booking_date" DATETIME,
    "required_in_house_date" DATETIME,
    "production_status" TEXT NOT NULL DEFAULT 'NOT_STARTED',
    "inspection_status" TEXT NOT NULL DEFAULT 'NOT_STARTED',
    "inspection_date" DATETIME,
    "in_house_date" DATETIME,
    "status" TEXT NOT NULL DEFAULT 'PLANNED',
    "responsible_user_id" TEXT,
    "remarks" TEXT,
    "created_by" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "trim_bookings_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "trim_bookings_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "trim_bookings_production_order_id_fkey" FOREIGN KEY ("production_order_id") REFERENCES "production_orders" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "trim_bookings_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "suppliers" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "trim_deliveries" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspace_id" TEXT NOT NULL,
    "trim_booking_id" TEXT NOT NULL,
    "delivery_date" DATETIME NOT NULL,
    "received_quantity" DECIMAL NOT NULL,
    "accepted_quantity" DECIMAL NOT NULL,
    "rejected_quantity" DECIMAL NOT NULL,
    "reference_no" TEXT,
    "rejected_reason" TEXT,
    "remarks" TEXT,
    "recorded_by" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "trim_deliveries_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "trim_deliveries_trim_booking_id_fkey" FOREIGN KEY ("trim_booking_id") REFERENCES "trim_bookings" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "workspace_storage_usage" (
    "workspace_id" TEXT NOT NULL PRIMARY KEY,
    "storage_bytes" BIGINT NOT NULL DEFAULT 0,
    "document_count" INTEGER NOT NULL DEFAULT 0,
    "document_version_count" INTEGER NOT NULL DEFAULT 0,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "workspace_storage_usage_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "production_plans" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspace_id" TEXT NOT NULL,
    "order_id" TEXT NOT NULL,
    "production_order_id" TEXT NOT NULL,
    "plan_no" TEXT NOT NULL,
    "planned_start_date" DATETIME,
    "planned_ship_date" DATETIME,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "notes" TEXT,
    "created_by" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "production_plans_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "production_plans_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "production_plans_production_order_id_fkey" FOREIGN KEY ("production_order_id") REFERENCES "production_orders" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "production_plan_lines" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspace_id" TEXT NOT NULL,
    "plan_id" TEXT NOT NULL,
    "section" TEXT NOT NULL,
    "line_name" TEXT NOT NULL,
    "planned_quantity" DECIMAL NOT NULL,
    "target_efficiency_percent" DECIMAL,
    "planned_start_date" DATETIME,
    "planned_end_date" DATETIME,
    "remarks" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "production_plan_lines_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "production_plan_lines_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "production_plans" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "production_daily_reports" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspace_id" TEXT NOT NULL,
    "plan_id" TEXT NOT NULL,
    "order_id" TEXT NOT NULL,
    "production_order_id" TEXT NOT NULL,
    "report_no" TEXT NOT NULL,
    "report_date" DATETIME NOT NULL,
    "section" TEXT NOT NULL,
    "line_name" TEXT,
    "plan_quantity" DECIMAL NOT NULL,
    "actual_quantity" DECIMAL NOT NULL,
    "manpower" INTEGER,
    "working_minutes" INTEGER NOT NULL DEFAULT 480,
    "downtime_minutes" INTEGER NOT NULL DEFAULT 0,
    "delay_reason" TEXT,
    "remarks" TEXT,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "reported_by" TEXT,
    "closed_by" TEXT,
    "closed_at" DATETIME,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "production_daily_reports_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "production_daily_reports_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "production_plans" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "production_daily_reports_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "production_daily_reports_production_order_id_fkey" FOREIGN KEY ("production_order_id") REFERENCES "production_orders" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "quality_inspections" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspace_id" TEXT NOT NULL,
    "inspection_no" TEXT NOT NULL,
    "order_id" TEXT NOT NULL,
    "production_order_id" TEXT NOT NULL,
    "fabric_booking_id" TEXT,
    "trim_booking_id" TEXT,
    "type" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'SCHEDULED',
    "scheduled_date" DATETIME,
    "inspection_date" DATETIME,
    "lot_quantity" DECIMAL,
    "inspection_quantity" DECIMAL,
    "sample_size" INTEGER,
    "aql_standard" TEXT,
    "inspector_name" TEXT,
    "inspection_company" TEXT,
    "result" TEXT,
    "remarks" TEXT,
    "report_document_id" TEXT,
    "reinspection_of_id" TEXT,
    "created_by" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "quality_inspections_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "quality_inspections_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "quality_inspections_production_order_id_fkey" FOREIGN KEY ("production_order_id") REFERENCES "production_orders" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "quality_inspections_fabric_booking_id_fkey" FOREIGN KEY ("fabric_booking_id") REFERENCES "fabric_bookings" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "quality_inspections_trim_booking_id_fkey" FOREIGN KEY ("trim_booking_id") REFERENCES "trim_bookings" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "quality_inspections_reinspection_of_id_fkey" FOREIGN KEY ("reinspection_of_id") REFERENCES "quality_inspections" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "quality_defects" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspace_id" TEXT NOT NULL,
    "inspection_id" TEXT NOT NULL,
    "order_id" TEXT NOT NULL,
    "production_order_id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "severity" TEXT NOT NULL DEFAULT 'MAJOR',
    "quantity" INTEGER,
    "root_cause" TEXT,
    "corrective_action" TEXT NOT NULL,
    "responsible_user_id" TEXT,
    "responsible_party" TEXT,
    "due_date" DATETIME NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "re_inspection_date" DATETIME,
    "evidence_document_id" TEXT,
    "closed_by" TEXT,
    "closed_at" DATETIME,
    "created_by" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "quality_defects_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "quality_defects_inspection_id_fkey" FOREIGN KEY ("inspection_id") REFERENCES "quality_inspections" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "quality_defects_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "quality_defects_production_order_id_fkey" FOREIGN KEY ("production_order_id") REFERENCES "production_orders" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "shipments" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspace_id" TEXT NOT NULL,
    "order_id" TEXT NOT NULL,
    "shipment_no" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "mode" TEXT NOT NULL DEFAULT 'SEA',
    "shipment_type" TEXT NOT NULL DEFAULT 'FULL',
    "forwarder_name" TEXT,
    "carrier_name" TEXT,
    "vessel_name" TEXT,
    "voyage_no" TEXT,
    "container_no" TEXT,
    "seal_no" TEXT,
    "bl_no" TEXT,
    "bl_date" DATETIME,
    "port_of_loading" TEXT,
    "port_of_discharge" TEXT,
    "destination_country" TEXT,
    "incoterms" TEXT,
    "etd" DATETIME,
    "eta" DATETIME,
    "ex_factory_date" DATETIME,
    "cargo_handover_date" DATETIME,
    "actual_shipment_date" DATETIME,
    "cartons" INTEGER,
    "gross_weight_kg" DECIMAL,
    "net_weight_kg" DECIMAL,
    "cbm" DECIMAL,
    "buyer_confirmation_status" TEXT NOT NULL DEFAULT 'PENDING',
    "buyer_confirmed_at" DATETIME,
    "buyer_confirmed_by" TEXT,
    "buyer_confirmation_note" TEXT,
    "notes" TEXT,
    "cancelled_at" DATETIME,
    "cancel_reason" TEXT,
    "created_by" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "shipments_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "shipments_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "shipment_allocations" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspace_id" TEXT NOT NULL,
    "shipment_id" TEXT NOT NULL,
    "order_id" TEXT NOT NULL,
    "production_order_id" TEXT NOT NULL,
    "shipped_quantity" DECIMAL NOT NULL,
    "cartons" INTEGER,
    "remarks" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "shipment_allocations_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "shipment_allocations_shipment_id_fkey" FOREIGN KEY ("shipment_id") REFERENCES "shipments" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "shipment_allocations_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "shipment_allocations_production_order_id_fkey" FOREIGN KEY ("production_order_id") REFERENCES "production_orders" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "shipment_exceptions" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspace_id" TEXT NOT NULL,
    "shipment_id" TEXT NOT NULL,
    "order_id" TEXT NOT NULL,
    "production_order_id" TEXT,
    "excess_quantity" DECIMAL NOT NULL,
    "reason" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "requested_by" TEXT,
    "decided_by" TEXT,
    "decided_at" DATETIME,
    "decision_note" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "shipment_exceptions_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "shipment_exceptions_shipment_id_fkey" FOREIGN KEY ("shipment_id") REFERENCES "shipments" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "shipment_exceptions_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "commercial_invoices" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspace_id" TEXT NOT NULL,
    "order_id" TEXT NOT NULL,
    "invoice_no" TEXT NOT NULL,
    "revision_no" INTEGER NOT NULL DEFAULT 1,
    "supersedes_id" TEXT,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "currency" TEXT NOT NULL,
    "total_amount" DECIMAL NOT NULL,
    "issue_date" DATETIME,
    "due_date" DATETIME,
    "payment_terms" TEXT,
    "buyer_reference" TEXT,
    "notes" TEXT,
    "issued_by" TEXT,
    "issued_at" DATETIME,
    "cancelled_at" DATETIME,
    "cancel_reason" TEXT,
    "created_by" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "commercial_invoices_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "commercial_invoices_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "commercial_invoices_supersedes_id_fkey" FOREIGN KEY ("supersedes_id") REFERENCES "commercial_invoices" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "commercial_invoice_lines" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspace_id" TEXT NOT NULL,
    "invoice_id" TEXT NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "description" TEXT NOT NULL,
    "style_no" TEXT,
    "quantity" DECIMAL NOT NULL,
    "unit" TEXT NOT NULL DEFAULT 'PCS',
    "unit_price" DECIMAL NOT NULL,
    "amount" DECIMAL NOT NULL,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "commercial_invoice_lines_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "commercial_invoice_lines_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "commercial_invoices" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "payment_receipts" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspace_id" TEXT NOT NULL,
    "invoice_id" TEXT NOT NULL,
    "order_id" TEXT NOT NULL,
    "receipt_no" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "amount" DECIMAL NOT NULL,
    "currency" TEXT NOT NULL,
    "received_date" DATETIME NOT NULL,
    "method" TEXT NOT NULL DEFAULT 'BANK_TRANSFER',
    "reference" TEXT,
    "bank_name" TEXT,
    "notes" TEXT,
    "recorded_by" TEXT,
    "confirmed_by" TEXT,
    "confirmed_at" DATETIME,
    "cancelled_at" DATETIME,
    "cancel_reason" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "payment_receipts_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "payment_receipts_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "commercial_invoices" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "payment_receipts_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "payment_gateway_configs" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "provider" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "mode" TEXT NOT NULL DEFAULT 'SANDBOX',
    "countries" TEXT NOT NULL DEFAULT '[]',
    "currencies" TEXT NOT NULL DEFAULT '[]',
    "priority" INTEGER NOT NULL DEFAULT 100,
    "instructions" TEXT,
    "config" JSONB,
    "updated_by" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "checkout_sessions" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspace_id" TEXT NOT NULL,
    "invoice_id" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "amount" DECIMAL NOT NULL,
    "currency" TEXT NOT NULL,
    "checkout_url" TEXT,
    "provider_ref" TEXT,
    "metadata" JSONB,
    "expires_at" DATETIME,
    "created_by" TEXT,
    "completed_at" DATETIME,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "webhook_events" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "provider" TEXT NOT NULL,
    "event_id" TEXT NOT NULL,
    "event_type" TEXT,
    "status" TEXT NOT NULL DEFAULT 'RECEIVED',
    "payload" JSONB,
    "error" TEXT,
    "processed_at" DATETIME,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "manual_transfers" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "workspace_id" TEXT NOT NULL,
    "invoice_id" TEXT NOT NULL,
    "amount" DECIMAL NOT NULL,
    "currency" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "bank_reference" TEXT,
    "sender_name" TEXT,
    "paid_at" DATETIME,
    "proof_note" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "submitted_by" TEXT,
    "verified_by" TEXT,
    "verified_at" DATETIME,
    "decision_note" TEXT,
    "payment_id" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE UNIQUE INDEX "sessions_session_token_hash_key" ON "sessions"("session_token_hash");

-- CreateIndex
CREATE INDEX "sessions_user_id_revoked_at_idx" ON "sessions"("user_id", "revoked_at");

-- CreateIndex
CREATE UNIQUE INDEX "verification_tokens_token_hash_key" ON "verification_tokens"("token_hash");

-- CreateIndex
CREATE INDEX "verification_tokens_user_id_purpose_created_at_idx" ON "verification_tokens"("user_id", "purpose", "created_at");

-- CreateIndex
CREATE INDEX "login_attempts_email_normalized_created_at_idx" ON "login_attempts"("email_normalized", "created_at");

-- CreateIndex
CREATE INDEX "login_attempts_ip_address_created_at_idx" ON "login_attempts"("ip_address", "created_at");

-- CreateIndex
CREATE INDEX "mail_outbox_created_at_idx" ON "mail_outbox"("created_at");

-- CreateIndex
CREATE INDEX "mail_outbox_status_next_attempt_at_idx" ON "mail_outbox"("status", "next_attempt_at");

-- CreateIndex
CREATE UNIQUE INDEX "platform_role_assignments_user_id_role_key" ON "platform_role_assignments"("user_id", "role");

-- CreateIndex
CREATE UNIQUE INDEX "workspaces_slug_key" ON "workspaces"("slug");

-- CreateIndex
CREATE INDEX "workspaces_type_status_idx" ON "workspaces"("type", "status");

-- CreateIndex
CREATE INDEX "workspaces_owner_user_id_idx" ON "workspaces"("owner_user_id");

-- CreateIndex
CREATE INDEX "departments_workspace_id_is_active_idx" ON "departments"("workspace_id", "is_active");

-- CreateIndex
CREATE UNIQUE INDEX "departments_workspace_id_code_key" ON "departments"("workspace_id", "code");

-- CreateIndex
CREATE INDEX "workspace_memberships_user_id_status_idx" ON "workspace_memberships"("user_id", "status");

-- CreateIndex
CREATE INDEX "workspace_memberships_workspace_id_status_idx" ON "workspace_memberships"("workspace_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "workspace_memberships_workspace_id_user_id_key" ON "workspace_memberships"("workspace_id", "user_id");

-- CreateIndex
CREATE INDEX "roles_workspace_id_archived_at_idx" ON "roles"("workspace_id", "archived_at");

-- CreateIndex
CREATE UNIQUE INDEX "roles_workspace_id_key_key" ON "roles"("workspace_id", "key");

-- CreateIndex
CREATE INDEX "role_permissions_workspace_id_permission_key_idx" ON "role_permissions"("workspace_id", "permission_key");

-- CreateIndex
CREATE UNIQUE INDEX "role_permissions_role_id_permission_key_key" ON "role_permissions"("role_id", "permission_key");

-- CreateIndex
CREATE INDEX "membership_roles_workspace_id_role_id_idx" ON "membership_roles"("workspace_id", "role_id");

-- CreateIndex
CREATE UNIQUE INDEX "membership_roles_membership_id_role_id_key" ON "membership_roles"("membership_id", "role_id");

-- CreateIndex
CREATE UNIQUE INDEX "workspace_invitations_token_hash_key" ON "workspace_invitations"("token_hash");

-- CreateIndex
CREATE INDEX "workspace_invitations_workspace_id_status_idx" ON "workspace_invitations"("workspace_id", "status");

-- CreateIndex
CREATE INDEX "workspace_invitations_email_status_idx" ON "workspace_invitations"("email", "status");

-- CreateIndex
CREATE INDEX "workspace_invitations_expires_at_idx" ON "workspace_invitations"("expires_at");

-- CreateIndex
CREATE INDEX "invitation_roles_workspace_id_role_id_idx" ON "invitation_roles"("workspace_id", "role_id");

-- CreateIndex
CREATE UNIQUE INDEX "invitation_roles_invitation_id_role_id_key" ON "invitation_roles"("invitation_id", "role_id");

-- CreateIndex
CREATE INDEX "support_access_grants_support_user_id_expires_at_idx" ON "support_access_grants"("support_user_id", "expires_at");

-- CreateIndex
CREATE INDEX "support_access_grants_workspace_id_expires_at_idx" ON "support_access_grants"("workspace_id", "expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "plans_code_key" ON "plans"("code");

-- CreateIndex
CREATE INDEX "plans_audience_is_active_idx" ON "plans"("audience", "is_active");

-- CreateIndex
CREATE INDEX "plan_versions_plan_id_status_idx" ON "plan_versions"("plan_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "plan_versions_plan_id_version_no_key" ON "plan_versions"("plan_id", "version_no");

-- CreateIndex
CREATE UNIQUE INDEX "plan_features_plan_version_id_feature_key_key" ON "plan_features"("plan_version_id", "feature_key");

-- CreateIndex
CREATE UNIQUE INDEX "plan_prices_plan_version_id_billing_interval_currency_key" ON "plan_prices"("plan_version_id", "billing_interval", "currency");

-- CreateIndex
CREATE INDEX "subscriptions_workspace_id_status_idx" ON "subscriptions"("workspace_id", "status");

-- CreateIndex
CREATE INDEX "subscriptions_current_period_end_idx" ON "subscriptions"("current_period_end");

-- CreateIndex
CREATE INDEX "subscription_events_subscription_id_created_at_idx" ON "subscription_events"("subscription_id", "created_at");

-- CreateIndex
CREATE INDEX "subscription_events_workspace_id_created_at_idx" ON "subscription_events"("workspace_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "license_seats_assigned_membership_id_key" ON "license_seats"("assigned_membership_id");

-- CreateIndex
CREATE INDEX "license_seats_subscription_id_status_idx" ON "license_seats"("subscription_id", "status");

-- CreateIndex
CREATE INDEX "license_seats_workspace_id_status_idx" ON "license_seats"("workspace_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "billing_accounts_workspace_id_key" ON "billing_accounts"("workspace_id");

-- CreateIndex
CREATE UNIQUE INDEX "invoices_invoice_number_key" ON "invoices"("invoice_number");

-- CreateIndex
CREATE INDEX "invoices_workspace_id_status_idx" ON "invoices"("workspace_id", "status");

-- CreateIndex
CREATE INDEX "invoices_subscription_id_status_idx" ON "invoices"("subscription_id", "status");

-- CreateIndex
CREATE INDEX "invoice_lines_invoice_id_idx" ON "invoice_lines"("invoice_id");

-- CreateIndex
CREATE INDEX "payments_invoice_id_status_idx" ON "payments"("invoice_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "payments_provider_provider_payment_id_key" ON "payments"("provider", "provider_payment_id");

-- CreateIndex
CREATE INDEX "buyers_workspace_id_name_idx" ON "buyers"("workspace_id", "name");

-- CreateIndex
CREATE INDEX "buyers_workspace_id_status_idx" ON "buyers"("workspace_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "buyers_workspace_id_code_key" ON "buyers"("workspace_id", "code");

-- CreateIndex
CREATE INDEX "buyer_contacts_workspace_id_buyer_id_idx" ON "buyer_contacts"("workspace_id", "buyer_id");

-- CreateIndex
CREATE INDEX "factories_workspace_id_name_idx" ON "factories"("workspace_id", "name");

-- CreateIndex
CREATE INDEX "factories_workspace_id_status_idx" ON "factories"("workspace_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "factories_workspace_id_code_key" ON "factories"("workspace_id", "code");

-- CreateIndex
CREATE INDEX "factory_contacts_workspace_id_factory_id_idx" ON "factory_contacts"("workspace_id", "factory_id");

-- CreateIndex
CREATE INDEX "suppliers_workspace_id_name_idx" ON "suppliers"("workspace_id", "name");

-- CreateIndex
CREATE INDEX "suppliers_workspace_id_status_idx" ON "suppliers"("workspace_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "suppliers_workspace_id_code_key" ON "suppliers"("workspace_id", "code");

-- CreateIndex
CREATE INDEX "supplier_contacts_workspace_id_supplier_id_idx" ON "supplier_contacts"("workspace_id", "supplier_id");

-- CreateIndex
CREATE INDEX "communications_workspace_id_occurred_at_idx" ON "communications"("workspace_id", "occurred_at");

-- CreateIndex
CREATE INDEX "communications_workspace_id_archived_at_idx" ON "communications"("workspace_id", "archived_at");

-- CreateIndex
CREATE INDEX "communication_links_workspace_id_target_type_target_id_idx" ON "communication_links"("workspace_id", "target_type", "target_id");

-- CreateIndex
CREATE UNIQUE INDEX "communication_links_communication_id_target_type_target_id_key" ON "communication_links"("communication_id", "target_type", "target_id");

-- CreateIndex
CREATE INDEX "audit_logs_workspace_id_created_at_idx" ON "audit_logs"("workspace_id", "created_at");

-- CreateIndex
CREATE INDEX "audit_logs_entity_type_entity_id_idx" ON "audit_logs"("entity_type", "entity_id");

-- CreateIndex
CREATE UNIQUE INDEX "number_sequences_workspace_id_key_key" ON "number_sequences"("workspace_id", "key");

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
CREATE INDEX "approval_submissions_workspace_id_approval_request_id_created_at_idx" ON "approval_submissions"("workspace_id", "approval_request_id", "created_at");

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
CREATE INDEX "fabric_deliveries_workspace_id_fabric_booking_id_delivery_date_idx" ON "fabric_deliveries"("workspace_id", "fabric_booking_id", "delivery_date");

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
CREATE INDEX "production_daily_reports_workspace_id_production_order_id_report_date_idx" ON "production_daily_reports"("workspace_id", "production_order_id", "report_date");

-- CreateIndex
CREATE INDEX "production_daily_reports_workspace_id_report_date_section_idx" ON "production_daily_reports"("workspace_id", "report_date", "section");

-- CreateIndex
CREATE UNIQUE INDEX "production_daily_reports_workspace_id_report_no_key" ON "production_daily_reports"("workspace_id", "report_no");

-- CreateIndex
CREATE INDEX "quality_inspections_workspace_id_status_scheduled_date_idx" ON "quality_inspections"("workspace_id", "status", "scheduled_date");

-- CreateIndex
CREATE INDEX "quality_inspections_workspace_id_type_idx" ON "quality_inspections"("workspace_id", "type");

-- CreateIndex
CREATE INDEX "quality_inspections_workspace_id_production_order_id_inspection_date_idx" ON "quality_inspections"("workspace_id", "production_order_id", "inspection_date");

-- CreateIndex
CREATE UNIQUE INDEX "quality_inspections_workspace_id_inspection_no_key" ON "quality_inspections"("workspace_id", "inspection_no");

-- CreateIndex
CREATE INDEX "quality_defects_workspace_id_status_due_date_idx" ON "quality_defects"("workspace_id", "status", "due_date");

-- CreateIndex
CREATE INDEX "quality_defects_workspace_id_production_order_id_idx" ON "quality_defects"("workspace_id", "production_order_id");

-- CreateIndex
CREATE UNIQUE INDEX "quality_defects_inspection_id_code_key" ON "quality_defects"("inspection_id", "code");

-- CreateIndex
CREATE INDEX "shipments_workspace_id_order_id_idx" ON "shipments"("workspace_id", "order_id");

-- CreateIndex
CREATE INDEX "shipments_workspace_id_status_etd_idx" ON "shipments"("workspace_id", "status", "etd");

-- CreateIndex
CREATE INDEX "shipments_workspace_id_actual_shipment_date_idx" ON "shipments"("workspace_id", "actual_shipment_date");

-- CreateIndex
CREATE UNIQUE INDEX "shipments_workspace_id_shipment_no_key" ON "shipments"("workspace_id", "shipment_no");

-- CreateIndex
CREATE INDEX "shipment_allocations_workspace_id_order_id_idx" ON "shipment_allocations"("workspace_id", "order_id");

-- CreateIndex
CREATE INDEX "shipment_allocations_workspace_id_production_order_id_idx" ON "shipment_allocations"("workspace_id", "production_order_id");

-- CreateIndex
CREATE UNIQUE INDEX "shipment_allocations_shipment_id_production_order_id_key" ON "shipment_allocations"("shipment_id", "production_order_id");

-- CreateIndex
CREATE INDEX "shipment_exceptions_workspace_id_status_idx" ON "shipment_exceptions"("workspace_id", "status");

-- CreateIndex
CREATE INDEX "shipment_exceptions_workspace_id_shipment_id_idx" ON "shipment_exceptions"("workspace_id", "shipment_id");

-- CreateIndex
CREATE INDEX "commercial_invoices_workspace_id_status_due_date_idx" ON "commercial_invoices"("workspace_id", "status", "due_date");

-- CreateIndex
CREATE INDEX "commercial_invoices_workspace_id_order_id_idx" ON "commercial_invoices"("workspace_id", "order_id");

-- CreateIndex
CREATE UNIQUE INDEX "commercial_invoices_workspace_id_invoice_no_key" ON "commercial_invoices"("workspace_id", "invoice_no");

-- CreateIndex
CREATE UNIQUE INDEX "commercial_invoices_order_id_revision_no_key" ON "commercial_invoices"("order_id", "revision_no");

-- CreateIndex
CREATE INDEX "commercial_invoice_lines_workspace_id_invoice_id_idx" ON "commercial_invoice_lines"("workspace_id", "invoice_id");

-- CreateIndex
CREATE INDEX "payment_receipts_workspace_id_invoice_id_idx" ON "payment_receipts"("workspace_id", "invoice_id");

-- CreateIndex
CREATE INDEX "payment_receipts_workspace_id_status_received_date_idx" ON "payment_receipts"("workspace_id", "status", "received_date");

-- CreateIndex
CREATE UNIQUE INDEX "payment_receipts_workspace_id_receipt_no_key" ON "payment_receipts"("workspace_id", "receipt_no");

-- CreateIndex
CREATE UNIQUE INDEX "payment_gateway_configs_provider_key" ON "payment_gateway_configs"("provider");

-- CreateIndex
CREATE UNIQUE INDEX "checkout_sessions_reference_key" ON "checkout_sessions"("reference");

-- CreateIndex
CREATE INDEX "checkout_sessions_workspace_id_invoice_id_status_idx" ON "checkout_sessions"("workspace_id", "invoice_id", "status");

-- CreateIndex
CREATE INDEX "checkout_sessions_workspace_id_created_at_idx" ON "checkout_sessions"("workspace_id", "created_at");

-- CreateIndex
CREATE INDEX "webhook_events_provider_created_at_idx" ON "webhook_events"("provider", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "webhook_events_provider_event_id_key" ON "webhook_events"("provider", "event_id");

-- CreateIndex
CREATE INDEX "manual_transfers_workspace_id_invoice_id_status_idx" ON "manual_transfers"("workspace_id", "invoice_id", "status");

-- CreateIndex
CREATE INDEX "manual_transfers_workspace_id_status_created_at_idx" ON "manual_transfers"("workspace_id", "status", "created_at");
