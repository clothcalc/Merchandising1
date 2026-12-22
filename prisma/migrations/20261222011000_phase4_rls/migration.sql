-- GMMS Phase 4 row-level security, append-only history protections and grants.
-- Prerequisite: Phase 1/2/3 RLS helpers, gmms_app role and Phase 4 tables exist.

ALTER TABLE "approval_requests" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "approval_requests" USING (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id)) WITH CHECK (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id));

ALTER TABLE "approval_submissions" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "approval_submissions" USING (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id)) WITH CHECK (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id));

ALTER TABLE "samples" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "samples" USING (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id)) WITH CHECK (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id));

ALTER TABLE "sample_revisions" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "sample_revisions" USING (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id)) WITH CHECK (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id));

ALTER TABLE "lab_dips" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "lab_dips" USING (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id)) WITH CHECK (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id));

ALTER TABLE "lab_dip_rounds" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "lab_dip_rounds" USING (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id)) WITH CHECK (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id));

ALTER TABLE "fabric_bookings" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "fabric_bookings" USING (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id)) WITH CHECK (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id));

ALTER TABLE "fabric_deliveries" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "fabric_deliveries" USING (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id)) WITH CHECK (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id));

ALTER TABLE "trim_bookings" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "trim_bookings" USING (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id)) WITH CHECK (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id));

ALTER TABLE "trim_deliveries" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "trim_deliveries" USING (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id)) WITH CHECK (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id));

ALTER TABLE "workspace_storage_usage" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "workspace_storage_usage" USING (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id)) WITH CHECK (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id));

-- Append-only approval submission history and delivery records.
DROP TRIGGER IF EXISTS "approval_submissions_append_only" ON "approval_submissions";
CREATE TRIGGER "approval_submissions_append_only"
  BEFORE UPDATE OR DELETE ON "approval_submissions"
  FOR EACH ROW EXECUTE FUNCTION public.gmms_block_append_only_mutation();

DROP TRIGGER IF EXISTS "fabric_deliveries_append_only" ON "fabric_deliveries";
CREATE TRIGGER "fabric_deliveries_append_only"
  BEFORE UPDATE OR DELETE ON "fabric_deliveries"
  FOR EACH ROW EXECUTE FUNCTION public.gmms_block_append_only_mutation();

DROP TRIGGER IF EXISTS "trim_deliveries_append_only" ON "trim_deliveries";
CREATE TRIGGER "trim_deliveries_append_only"
  BEFORE UPDATE OR DELETE ON "trim_deliveries"
  FOR EACH ROW EXECUTE FUNCTION public.gmms_block_append_only_mutation();

-- Least-privilege grants for the tenant application role. Business records are
-- updated in place; deliveries and approval submission history are insert-only.
GRANT SELECT, INSERT, UPDATE ON
  "approval_requests",
  "samples",
  "sample_revisions",
  "lab_dips",
  "lab_dip_rounds",
  "fabric_bookings",
  "trim_bookings",
  "workspace_storage_usage"
TO gmms_app;

GRANT SELECT, INSERT ON
  "approval_submissions",
  "fabric_deliveries",
  "trim_deliveries"
TO gmms_app;

REVOKE ALL ON FUNCTION public.gmms_block_append_only_mutation() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.gmms_block_append_only_mutation() TO gmms_app;
