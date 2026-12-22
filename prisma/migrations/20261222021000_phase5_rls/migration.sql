-- GMMS Phase 5 row-level security and least-privilege grants.
-- Prerequisite: Phase 1/2/3/4 RLS helpers, gmms_app role and Phase 5 tables exist.

ALTER TABLE "production_plans" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "production_plans" USING (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id)) WITH CHECK (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id));

ALTER TABLE "production_plan_lines" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "production_plan_lines" USING (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id)) WITH CHECK (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id));

ALTER TABLE "production_daily_reports" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "production_daily_reports" USING (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id)) WITH CHECK (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id));

ALTER TABLE "quality_inspections" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "quality_inspections" USING (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id)) WITH CHECK (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id));

ALTER TABLE "quality_defects" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "quality_defects" USING (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id)) WITH CHECK (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id));

-- Least-privilege tenant grants: operational records are inserted and updated
-- through services, never deleted by the application role.
GRANT SELECT, INSERT, UPDATE ON
  "production_plans",
  "production_daily_reports",
  "quality_inspections",
  "quality_defects"
TO gmms_app;

-- Plan lines are editable child configuration rows and may be replaced when a
-- production plan is revised; plans, reports, inspections and defects are
-- never deleted by the tenant application role.
GRANT SELECT, INSERT, UPDATE, DELETE ON "production_plan_lines" TO gmms_app;
