-- GMMS Phase 3 row-level security, append-only protections and least-privilege grants.
-- Prerequisite: Phase 1/2 RLS helpers, gmms_app role and Phase 3 tables exist.

ALTER TABLE "tna_templates" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "tna_templates" USING (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id)) WITH CHECK (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id));

ALTER TABLE "tna_template_lines" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "tna_template_lines" USING (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id)) WITH CHECK (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id));

ALTER TABLE "tna_plans" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "tna_plans" USING (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id)) WITH CHECK (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id));

ALTER TABLE "tna_activities" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "tna_activities" USING (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id)) WITH CHECK (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id));

ALTER TABLE "tna_activity_changes" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "tna_activity_changes" USING (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id)) WITH CHECK (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id));

ALTER TABLE "follow_up_entries" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "follow_up_entries" USING (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id)) WITH CHECK (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id));

ALTER TABLE "notifications" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "notifications" USING (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id)) WITH CHECK (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id));

ALTER TABLE "notification_preferences" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "notification_preferences" USING (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id)) WITH CHECK (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id));

ALTER TABLE "reminder_rules" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "reminder_rules" USING (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id)) WITH CHECK (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id));

ALTER TABLE "notification_deliveries" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "notification_deliveries" USING (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id)) WITH CHECK (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id));

ALTER TABLE "notification_digests" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "notification_digests" USING (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id)) WITH CHECK (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id));

-- Append-only tables: follow-up history and T&A change history must never be
-- overwritten or deleted by the tenant application role.
CREATE OR REPLACE FUNCTION public.gmms_block_append_only_mutation() RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'Table % is append-only; corrections must create a new record.', TG_TABLE_NAME
    USING ERRCODE = '42501';
END;
$$;

DROP TRIGGER IF EXISTS "follow_up_entries_append_only" ON "follow_up_entries";
CREATE TRIGGER "follow_up_entries_append_only"
  BEFORE UPDATE OR DELETE ON "follow_up_entries"
  FOR EACH ROW EXECUTE FUNCTION public.gmms_block_append_only_mutation();

DROP TRIGGER IF EXISTS "tna_activity_changes_append_only" ON "tna_activity_changes";
CREATE TRIGGER "tna_activity_changes_append_only"
  BEFORE UPDATE OR DELETE ON "tna_activity_changes"
  FOR EACH ROW EXECUTE FUNCTION public.gmms_block_append_only_mutation();

-- Least-privilege grants for the tenant application role.
GRANT SELECT, INSERT, UPDATE, DELETE ON
  "tna_templates", "tna_template_lines", "tna_plans", "tna_activities"
TO gmms_app;

-- Immutable history tables: insert and read only.
GRANT SELECT, INSERT ON "tna_activity_changes", "follow_up_entries" TO gmms_app;

-- Notification tables: preferences/rules/deliveries can be updated in place,
-- notifications can be marked read; nothing is deleted by the tenant role.
GRANT SELECT, INSERT, UPDATE ON
  "notifications", "notification_preferences", "reminder_rules", "notification_deliveries", "notification_digests"
TO gmms_app;

REVOKE ALL ON FUNCTION public.gmms_block_append_only_mutation() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.gmms_block_append_only_mutation() TO gmms_app;
