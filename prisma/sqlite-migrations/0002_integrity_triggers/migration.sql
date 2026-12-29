-- GMMS SQLite/D1 integrity protections.
--
-- PostgreSQL enforced these rules with row level security, table privileges
-- and BEFORE UPDATE/DELETE triggers. SQLite has no roles or RLS (D1 connects as
-- the database owner), so the same historic-record protections are enforced
-- with SQLite triggers:
--
--   * Append-only tables reject UPDATE and DELETE. Corrections must create a
--     new record, matching gmms_block_append_only_mutation() on PostgreSQL.
--   * Delete-protected operational records may be inserted and updated, but
--     DELETE is rejected. Their editable child rows (plan lines, shipment
--     allocations, invoice lines) remain deletable.

-- ============================================================================
-- Append-only tables: UPDATE and DELETE are blocked.
-- ============================================================================

CREATE TRIGGER "follow_up_entries_append_only_update"
BEFORE UPDATE ON "follow_up_entries"
FOR EACH ROW
BEGIN
  SELECT RAISE(ABORT, 'Table follow_up_entries is append-only; corrections must create a new record.');
END;

CREATE TRIGGER "follow_up_entries_append_only_delete"
BEFORE DELETE ON "follow_up_entries"
FOR EACH ROW
BEGIN
  SELECT RAISE(ABORT, 'Table follow_up_entries is append-only; corrections must create a new record.');
END;

CREATE TRIGGER "tna_activity_changes_append_only_update"
BEFORE UPDATE ON "tna_activity_changes"
FOR EACH ROW
BEGIN
  SELECT RAISE(ABORT, 'Table tna_activity_changes is append-only; corrections must create a new record.');
END;

CREATE TRIGGER "tna_activity_changes_append_only_delete"
BEFORE DELETE ON "tna_activity_changes"
FOR EACH ROW
BEGIN
  SELECT RAISE(ABORT, 'Table tna_activity_changes is append-only; corrections must create a new record.');
END;

CREATE TRIGGER "approval_submissions_append_only_update"
BEFORE UPDATE ON "approval_submissions"
FOR EACH ROW
BEGIN
  SELECT RAISE(ABORT, 'Table approval_submissions is append-only; corrections must create a new record.');
END;

CREATE TRIGGER "approval_submissions_append_only_delete"
BEFORE DELETE ON "approval_submissions"
FOR EACH ROW
BEGIN
  SELECT RAISE(ABORT, 'Table approval_submissions is append-only; corrections must create a new record.');
END;

CREATE TRIGGER "fabric_deliveries_append_only_update"
BEFORE UPDATE ON "fabric_deliveries"
FOR EACH ROW
BEGIN
  SELECT RAISE(ABORT, 'Table fabric_deliveries is append-only; corrections must create a new record.');
END;

CREATE TRIGGER "fabric_deliveries_append_only_delete"
BEFORE DELETE ON "fabric_deliveries"
FOR EACH ROW
BEGIN
  SELECT RAISE(ABORT, 'Table fabric_deliveries is append-only; corrections must create a new record.');
END;

CREATE TRIGGER "trim_deliveries_append_only_update"
BEFORE UPDATE ON "trim_deliveries"
FOR EACH ROW
BEGIN
  SELECT RAISE(ABORT, 'Table trim_deliveries is append-only; corrections must create a new record.');
END;

CREATE TRIGGER "trim_deliveries_append_only_delete"
BEFORE DELETE ON "trim_deliveries"
FOR EACH ROW
BEGIN
  SELECT RAISE(ABORT, 'Table trim_deliveries is append-only; corrections must create a new record.');
END;

-- ============================================================================
-- Delete-protected tables: records may be inserted and updated, never deleted.
-- ============================================================================

CREATE TRIGGER "production_plans_delete_protected"
BEFORE DELETE ON "production_plans"
FOR EACH ROW
BEGIN
  SELECT RAISE(ABORT, 'Table production_plans is delete-protected; records cannot be deleted.');
END;

CREATE TRIGGER "production_daily_reports_delete_protected"
BEFORE DELETE ON "production_daily_reports"
FOR EACH ROW
BEGIN
  SELECT RAISE(ABORT, 'Table production_daily_reports is delete-protected; records cannot be deleted.');
END;

CREATE TRIGGER "quality_inspections_delete_protected"
BEFORE DELETE ON "quality_inspections"
FOR EACH ROW
BEGIN
  SELECT RAISE(ABORT, 'Table quality_inspections is delete-protected; records cannot be deleted.');
END;

CREATE TRIGGER "quality_defects_delete_protected"
BEFORE DELETE ON "quality_defects"
FOR EACH ROW
BEGIN
  SELECT RAISE(ABORT, 'Table quality_defects is delete-protected; records cannot be deleted.');
END;

CREATE TRIGGER "shipments_delete_protected"
BEFORE DELETE ON "shipments"
FOR EACH ROW
BEGIN
  SELECT RAISE(ABORT, 'Table shipments is delete-protected; records cannot be deleted.');
END;

CREATE TRIGGER "shipment_exceptions_delete_protected"
BEFORE DELETE ON "shipment_exceptions"
FOR EACH ROW
BEGIN
  SELECT RAISE(ABORT, 'Table shipment_exceptions is delete-protected; records cannot be deleted.');
END;

CREATE TRIGGER "commercial_invoices_delete_protected"
BEFORE DELETE ON "commercial_invoices"
FOR EACH ROW
BEGIN
  SELECT RAISE(ABORT, 'Table commercial_invoices is delete-protected; records cannot be deleted.');
END;

CREATE TRIGGER "payment_receipts_delete_protected"
BEFORE DELETE ON "payment_receipts"
FOR EACH ROW
BEGIN
  SELECT RAISE(ABORT, 'Table payment_receipts is delete-protected; records cannot be deleted.');
END;
