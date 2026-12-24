-- Password hashing moves from the application runtime to PostgreSQL.
--
-- The Cloudflare Workers free plan allows 10 ms of CPU per request, while one
-- pure-JavaScript Argon2id verification costs roughly 115-150 ms. Every sign-in
-- therefore terminated with "Worker exceeded resource limits" (error 1102).
-- bcrypt inside PostgreSQL keeps the same strong, salted, adaptive hashing but
-- the cost is paid by the database instead of the Worker.
--
-- Hashes are standard bcrypt PHC strings ($2a$...), so they stay portable and
-- can be verified by any bcrypt implementation.

CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA public;

-- Hash a password with bcrypt. 12 rounds is the current bcrypt default; the
-- value is documented here rather than exposed as runtime configuration so an
-- environment change cannot silently downgrade stored hashes.
CREATE OR REPLACE FUNCTION public.app_hash_password(raw_password text)
RETURNS text
LANGUAGE sql
VOLATILE
SET search_path = pg_catalog, public
AS $$
  SELECT public.crypt(raw_password, public.gen_salt('bf', 12))
$$;

-- Verify a password against a stored hash. Only bcrypt strings are accepted
-- here; legacy Argon2id hashes are verified by the Node.js runtime and upgraded
-- to bcrypt on the next successful sign-in.
CREATE OR REPLACE FUNCTION public.app_verify_password(stored_hash text, raw_password text)
RETURNS boolean
LANGUAGE sql
VOLATILE
SET search_path = pg_catalog, public
AS $$
  SELECT stored_hash LIKE '$2%'
     AND public.crypt(raw_password, stored_hash) = stored_hash
$$;

COMMENT ON FUNCTION public.app_hash_password(text) IS
  'bcrypt (cost 12) password hashing used by the application';
COMMENT ON FUNCTION public.app_verify_password(text, text) IS
  'bcrypt password verification used by the application';

-- Only the trusted owner role hashes or verifies passwords. The tenant role
-- (gmms_app) never touches the users table password column.
REVOKE ALL ON FUNCTION public.app_hash_password(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.app_verify_password(text, text) FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'gmms_owner') THEN
    GRANT EXECUTE ON FUNCTION public.app_hash_password(text) TO gmms_owner;
    GRANT EXECUTE ON FUNCTION public.app_verify_password(text, text) TO gmms_owner;
  END IF;
END
$$;
