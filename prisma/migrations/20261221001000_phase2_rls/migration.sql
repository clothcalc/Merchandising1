-- GMMS Phase 2 row-level security and least-privilege grants for workflow tables.
-- Prerequisite: the Phase 1 RLS helper functions and gmms_app role exist.

ALTER TABLE "product_categories" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "product_categories" USING (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id)) WITH CHECK (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id));

ALTER TABLE "buyer_categories" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "buyer_categories" USING (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id)) WITH CHECK (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id));

ALTER TABLE "styles" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "styles" USING (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id)) WITH CHECK (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id));

ALTER TABLE "inquiries" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "inquiries" USING (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id)) WITH CHECK (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id));

ALTER TABLE "inquiry_rfqs" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "inquiry_rfqs" USING (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id)) WITH CHECK (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id));

ALTER TABLE "costing_templates" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "costing_templates" USING (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id)) WITH CHECK (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id));

ALTER TABLE "costing_template_lines" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "costing_template_lines" USING (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id)) WITH CHECK (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id));

ALTER TABLE "costing_sheets" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "costing_sheets" USING (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id)) WITH CHECK (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id));

ALTER TABLE "costing_versions" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "costing_versions" USING (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id)) WITH CHECK (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id));

ALTER TABLE "costing_lines" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "costing_lines" USING (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id)) WITH CHECK (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id));

ALTER TABLE "quotations" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "quotations" USING (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id)) WITH CHECK (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id));

ALTER TABLE "quotation_versions" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "quotation_versions" USING (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id)) WITH CHECK (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id));

ALTER TABLE "quotation_negotiations" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "quotation_negotiations" USING (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id)) WITH CHECK (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id));

ALTER TABLE "factory_quotations" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "factory_quotations" USING (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id)) WITH CHECK (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id));

ALTER TABLE "factory_quotation_versions" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "factory_quotation_versions" USING (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id)) WITH CHECK (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id));

ALTER TABLE "orders" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "orders" USING (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id)) WITH CHECK (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id));

ALTER TABLE "order_revisions" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "order_revisions" USING (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id)) WITH CHECK (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id));

ALTER TABLE "order_breakdowns" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "order_breakdowns" USING (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id)) WITH CHECK (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id));

ALTER TABLE "production_orders" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "production_orders" USING (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id)) WITH CHECK (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id));

ALTER TABLE "documents" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "documents" USING (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id)) WITH CHECK (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id));

ALTER TABLE "document_versions" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "document_versions" USING (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id)) WITH CHECK (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id));

ALTER TABLE "document_links" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "document_links" USING (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id)) WITH CHECK (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id));

ALTER TABLE "timeline_events" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "timeline_events" USING (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id)) WITH CHECK (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id));

-- Least-privilege grants for the tenant application role.
GRANT SELECT, INSERT, UPDATE, DELETE ON
  "product_categories", "buyer_categories", "styles", "inquiries", "inquiry_rfqs",
  "costing_templates", "costing_template_lines", "costing_sheets", "costing_versions", "costing_lines",
  "quotations", "quotation_versions", "factory_quotations", "factory_quotation_versions",
  "orders", "order_breakdowns", "production_orders", "documents", "document_links"
TO gmms_app;

-- Append-only history tables.
GRANT SELECT, INSERT ON "quotation_negotiations", "order_revisions", "document_versions", "timeline_events" TO gmms_app;
