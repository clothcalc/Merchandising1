-- GMMS Phase 1 row-level security, partial indexes and least-privilege grants.
-- Prerequisite: the database role gmms_app must exist before this migration runs.
-- The role is intentionally non-superuser and NOBYPASSRLS. The owner/migration
-- connection (postgres or equivalent) is used only by trusted server-side system flows.

CREATE OR REPLACE FUNCTION public.app_current_user_id() RETURNS uuid
LANGUAGE sql STABLE
SET search_path = public, pg_temp
AS $$
  SELECT NULLIF(current_setting('app.user_id', true), '')::uuid
$$;

CREATE OR REPLACE FUNCTION public.app_current_workspace_id() RETURNS uuid
LANGUAGE sql STABLE
SET search_path = public, pg_temp
AS $$
  SELECT NULLIF(current_setting('app.workspace_id', true), '')::uuid
$$;

CREATE OR REPLACE FUNCTION public.app_has_workspace_access(target_workspace uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.workspace_memberships m
    WHERE m.workspace_id = target_workspace
      AND m.user_id = public.app_current_user_id()
      AND m.status = 'ACTIVE'
  )
$$;

CREATE OR REPLACE FUNCTION public.app_user_shares_workspace(target_user uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.workspace_memberships mine
    JOIN public.workspace_memberships theirs ON theirs.workspace_id = mine.workspace_id
    WHERE mine.user_id = public.app_current_user_id()
      AND mine.workspace_id = public.app_current_workspace_id()
      AND mine.status = 'ACTIVE'
      AND theirs.user_id = target_user
  )
$$;

ALTER TABLE "users" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "users_visibility" ON "users" FOR SELECT USING (id = public.app_current_user_id() OR public.app_user_shares_workspace(id));

ALTER TABLE "workspaces" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "workspaces" USING (id = public.app_current_workspace_id() AND public.app_has_workspace_access(id)) WITH CHECK (id = public.app_current_workspace_id() AND public.app_has_workspace_access(id));

ALTER TABLE "workspace_memberships" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "workspace_memberships" USING (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id)) WITH CHECK (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id));

ALTER TABLE "departments" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "departments" USING (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id)) WITH CHECK (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id));

ALTER TABLE "roles" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "roles" USING (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id)) WITH CHECK (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id));

ALTER TABLE "role_permissions" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "role_permissions" USING (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id)) WITH CHECK (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id));

ALTER TABLE "membership_roles" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "membership_roles" USING (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id)) WITH CHECK (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id));

ALTER TABLE "workspace_invitations" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "workspace_invitations" USING (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id)) WITH CHECK (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id));

ALTER TABLE "invitation_roles" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "invitation_roles" USING (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id)) WITH CHECK (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id));

ALTER TABLE "support_access_grants" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "support_access_grants" USING (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id)) WITH CHECK (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id));

ALTER TABLE "subscriptions" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "subscriptions" USING (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id)) WITH CHECK (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id));

ALTER TABLE "subscription_events" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "subscription_events" USING (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id)) WITH CHECK (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id));

ALTER TABLE "license_seats" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "license_seats" USING (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id)) WITH CHECK (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id));

ALTER TABLE "billing_accounts" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "billing_accounts" USING (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id)) WITH CHECK (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id));

ALTER TABLE "invoices" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "invoices" USING (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id)) WITH CHECK (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id));

ALTER TABLE "invoice_lines" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "invoice_lines" USING (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id)) WITH CHECK (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id));

ALTER TABLE "payments" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "payments" USING (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id)) WITH CHECK (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id));

ALTER TABLE "buyers" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "buyers" USING (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id)) WITH CHECK (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id));

ALTER TABLE "buyer_contacts" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "buyer_contacts" USING (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id)) WITH CHECK (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id));

ALTER TABLE "factories" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "factories" USING (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id)) WITH CHECK (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id));

ALTER TABLE "factory_contacts" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "factory_contacts" USING (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id)) WITH CHECK (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id));

ALTER TABLE "suppliers" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "suppliers" USING (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id)) WITH CHECK (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id));

ALTER TABLE "supplier_contacts" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "supplier_contacts" USING (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id)) WITH CHECK (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id));

ALTER TABLE "communications" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "communications" USING (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id)) WITH CHECK (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id));

ALTER TABLE "communication_links" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "communication_links" USING (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id)) WITH CHECK (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id));

ALTER TABLE "audit_logs" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "audit_logs" USING (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id)) WITH CHECK (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id));

ALTER TABLE "number_sequences" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "number_sequences" USING (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id)) WITH CHECK (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id));

-- Partial / functional uniqueness not expressible in Prisma schema syntax.
CREATE UNIQUE INDEX "workspaces_personal_owner_uq" ON "workspaces" ("owner_user_id") WHERE "type" = 'PERSONAL';
CREATE UNIQUE INDEX "subscriptions_one_active_per_workspace_uq" ON "subscriptions" ("workspace_id") WHERE "status" IN ('TRIALING', 'ACTIVE', 'PAST_DUE', 'GRACE');
CREATE UNIQUE INDEX "plan_versions_one_published_uq" ON "plan_versions" ("plan_id") WHERE "status" = 'PUBLISHED';
CREATE UNIQUE INDEX "plans_one_default_signup_per_audience_uq" ON "plans" ("audience") WHERE "is_default_for_signup" = true;
CREATE UNIQUE INDEX "workspace_invitations_pending_email_uq" ON "workspace_invitations" ("workspace_id", lower("email")) WHERE "status" = 'PENDING';
CREATE UNIQUE INDEX "buyer_contacts_one_primary_uq" ON "buyer_contacts" ("buyer_id") WHERE "is_primary" = true;
CREATE UNIQUE INDEX "factory_contacts_one_primary_uq" ON "factory_contacts" ("factory_id") WHERE "is_primary" = true;
CREATE UNIQUE INDEX "supplier_contacts_one_primary_uq" ON "supplier_contacts" ("supplier_id") WHERE "is_primary" = true;
CREATE UNIQUE INDEX "buyers_active_name_uq" ON "buyers" ("workspace_id", lower("name")) WHERE "status" <> 'ARCHIVED';
CREATE UNIQUE INDEX "factories_active_name_uq" ON "factories" ("workspace_id", lower("name")) WHERE "status" <> 'ARCHIVED';
CREATE UNIQUE INDEX "suppliers_active_name_uq" ON "suppliers" ("workspace_id", lower("name")) WHERE "status" <> 'ARCHIVED';

-- Least-privilege grants.
GRANT USAGE ON SCHEMA public TO gmms_app;
GRANT SELECT ON "users", "permissions", "features", "plans", "plan_versions", "plan_features", "plan_prices", "subscription_access_policies" TO gmms_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON "workspaces", "departments", "workspace_memberships", "roles", "role_permissions", "membership_roles", "workspace_invitations", "invitation_roles", "subscriptions", "license_seats", "billing_accounts", "invoices", "invoice_lines", "payments", "buyers", "buyer_contacts", "factories", "factory_contacts", "suppliers", "supplier_contacts", "communications", "communication_links", "number_sequences" TO gmms_app;
GRANT SELECT, INSERT ON "subscription_events", "audit_logs" TO gmms_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO gmms_app;
REVOKE ALL ON FUNCTION public.app_current_user_id() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.app_current_workspace_id() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.app_has_workspace_access(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.app_user_shares_workspace(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_current_user_id() TO gmms_app;
GRANT EXECUTE ON FUNCTION public.app_current_workspace_id() TO gmms_app;
GRANT EXECUTE ON FUNCTION public.app_has_workspace_access(uuid) TO gmms_app;
GRANT EXECUTE ON FUNCTION public.app_user_shares_workspace(uuid) TO gmms_app;
-- Apply this migration with a role that is the table owner (or superuser).
