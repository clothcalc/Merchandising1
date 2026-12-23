-- GMMS Phase 8 row-level security and least-privilege grants.
-- Prerequisite: Phase 1 RLS helpers, gmms_app role and Phase 8 tables exist.

ALTER TABLE "checkout_sessions" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "checkout_sessions" USING (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id)) WITH CHECK (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id));

ALTER TABLE "manual_transfers" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "manual_transfers" USING (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id)) WITH CHECK (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id));

-- Payment history is never deleted by the application role.
GRANT SELECT, INSERT, UPDATE ON "checkout_sessions", "manual_transfers" TO gmms_app;

-- Gateway configuration is platform-owned reference data, readable by the
-- tenant role like plans/features, writable only through platform services.
GRANT SELECT ON "payment_gateway_configs" TO gmms_app;

-- webhook_events is a platform inbox processed with the system client; no
-- tenant role grants are issued.
REVOKE ALL ON "webhook_events" FROM gmms_app;
