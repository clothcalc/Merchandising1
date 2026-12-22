-- GMMS Phase 6 row-level security and least-privilege grants.
-- Prerequisite: Phase 1/2/3/4/5 RLS helpers, gmms_app role and Phase 6 tables exist.

ALTER TABLE "shipments" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "shipments" USING (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id)) WITH CHECK (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id));

ALTER TABLE "shipment_allocations" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "shipment_allocations" USING (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id)) WITH CHECK (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id));

ALTER TABLE "shipment_exceptions" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "shipment_exceptions" USING (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id)) WITH CHECK (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id));

ALTER TABLE "commercial_invoices" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "commercial_invoices" USING (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id)) WITH CHECK (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id));

ALTER TABLE "commercial_invoice_lines" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "commercial_invoice_lines" USING (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id)) WITH CHECK (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id));

ALTER TABLE "payment_receipts" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "tenant_isolation" ON "payment_receipts" USING (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id)) WITH CHECK (workspace_id = public.app_current_workspace_id() AND public.app_has_workspace_access(workspace_id));

-- Least-privilege tenant grants: operational records are inserted and updated
-- through services, never deleted by the application role.
GRANT SELECT, INSERT, UPDATE ON
  "shipments",
  "shipment_exceptions",
  "commercial_invoices",
  "payment_receipts"
TO gmms_app;

-- Shipment allocation rows and invoice lines are editable child rows and may be
-- replaced when a shipment or draft invoice is revised; parents are never
-- deleted by the tenant application role.
GRANT SELECT, INSERT, UPDATE, DELETE ON
  "shipment_allocations",
  "commercial_invoice_lines"
TO gmms_app;
