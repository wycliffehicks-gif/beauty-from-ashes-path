-- Private account storage. The migration runner must execute this whole file in one transaction.
-- The service verifies the user's token before passing its subject, session ID and expiry.
-- Serialize installation with any replay. Normal application calls use a different lock.
DO $$ BEGIN PERFORM pg_catalog.pg_advisory_xact_lock(192745, 1); END $$;

CREATE SCHEMA IF NOT EXISTS bfa_return_reflect;
REVOKE ALL ON SCHEMA bfa_return_reflect FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE IF NOT EXISTS bfa_return_reflect.saved_reflections (
  owner_id uuid NOT NULL,
  record_id uuid NOT NULL,
  envelope text,
  saved_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  deleted_at timestamptz,
  PRIMARY KEY (owner_id, record_id),
  CHECK ((envelope IS NULL) = (deleted_at IS NOT NULL))
);
ALTER TABLE bfa_return_reflect.saved_reflections ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE bfa_return_reflect.saved_reflections FROM PUBLIC, anon, authenticated, service_role;

-- Pin the root by UUID. A missing or renamed secret must never silently orphan saved entries.
CREATE TABLE IF NOT EXISTS bfa_return_reflect.key_binding (
  singleton boolean PRIMARY KEY CHECK (singleton),
  vault_id uuid NOT NULL
);
ALTER TABLE bfa_return_reflect.key_binding ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE bfa_return_reflect.key_binding FROM PUBLIC, anon, authenticated, service_role;

DO $provision$
DECLARE
  root_name constant text := 'bfa_return_reflect_root_v1';
  root_id uuid;
BEGIN
  IF EXISTS (SELECT 1 FROM (VALUES ('anon'::name), ('authenticated'::name)) AS client(role_name)
      WHERE has_schema_privilege(role_name, 'vault', 'USAGE')
        AND has_column_privilege(role_name, 'vault.decrypted_secrets', 'decrypted_secret', 'SELECT')) THEN
    RAISE EXCEPTION 'Private reflection key storage is unavailable';
  END IF;
  SELECT b.vault_id INTO root_id FROM bfa_return_reflect.key_binding AS b WHERE b.singleton;
  IF FOUND THEN
    IF NOT EXISTS (SELECT 1 FROM vault.decrypted_secrets AS v WHERE v.id = root_id
        AND v.name = root_name AND v.decrypted_secret ~ '^[0-9a-f]{64}$') THEN
      RAISE EXCEPTION 'Private reflection key binding requires review';
    END IF;
  ELSE
    IF EXISTS (SELECT 1 FROM vault.secrets AS v WHERE v.name = root_name)
        OR EXISTS (SELECT 1 FROM bfa_return_reflect.saved_reflections) THEN
      RAISE EXCEPTION 'Private reflection key binding requires review';
    END IF;
    root_id := vault.create_secret(
      encode(extensions.gen_random_bytes(32), 'hex'), root_name,
      'Private Return and Reflect account storage v1', NULL::uuid);
    INSERT INTO bfa_return_reflect.key_binding (singleton, vault_id) VALUES (true, root_id);
  END IF;
END $provision$;

CREATE OR REPLACE FUNCTION bfa_return_reflect.require_access(
  p_owner uuid, p_session uuid, p_token_expires_at timestamptz
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  session_expires_at timestamptz;
  admission_expires_at timestamptz;
  checked_at timestamptz;
BEGIN
  IF p_owner IS NULL OR p_session IS NULL OR p_token_expires_at IS NULL
      OR NOT isfinite(p_token_expires_at) THEN
    RAISE EXCEPTION 'Private pilot access required' USING ERRCODE = '42501';
  END IF;
  -- Serialize this owner's operations before sampling expiry. Revocation and
  -- sign-out conflict with the row locks held through the storage transaction.
  PERFORM pg_advisory_xact_lock(hashtextextended(p_owner::text, 192744));
  SELECT s.not_after INTO session_expires_at FROM auth.sessions AS s
    WHERE s.id = p_session AND s.user_id = p_owner FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Private pilot access required' USING ERRCODE = '42501';
  END IF;
  SELECT a.expires_at INTO admission_expires_at FROM public.bfa_p3b_staging_accounts AS a
    WHERE a.user_id = p_owner AND a.admitted FOR SHARE;
  checked_at := clock_timestamp();
  IF admission_expires_at IS NULL OR NOT isfinite(admission_expires_at)
      OR (session_expires_at IS NOT NULL AND NOT isfinite(session_expires_at))
      OR checked_at >= least(session_expires_at, admission_expires_at, p_token_expires_at) THEN
    RAISE EXCEPTION 'Private pilot access required' USING ERRCODE = '42501';
  END IF;
END $$;
REVOKE ALL ON FUNCTION bfa_return_reflect.require_access(uuid,uuid,timestamptz)
  FROM PUBLIC, anon, authenticated, service_role;

-- Only the verified server can derive this owner's key. The Vault root stays in PostgreSQL.
CREATE OR REPLACE FUNCTION public.bfa_rr_owner_key(p_owner uuid, p_session uuid, p_token_expires_at timestamptz)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  root_hex text;
BEGIN
  PERFORM bfa_return_reflect.require_access(p_owner, p_session, p_token_expires_at);
  SELECT v.decrypted_secret INTO root_hex FROM bfa_return_reflect.key_binding AS b
    JOIN vault.decrypted_secrets AS v ON v.id = b.vault_id
    WHERE b.singleton AND v.name = 'bfa_return_reflect_root_v1';
  IF root_hex IS NULL OR root_hex !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'Private reflection key is unavailable';
  END IF;
  RETURN encode(extensions.hmac(
    convert_to('bfa:return-and-reflect:v1:owner:' || p_owner::text, 'UTF8'),
    decode(root_hex, 'hex'), 'sha256'), 'hex');
END $$;

CREATE OR REPLACE FUNCTION public.bfa_rr_save(
  p_owner uuid, p_session uuid, p_token_expires_at timestamptz, p_record uuid, p_envelope text
) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  PERFORM bfa_return_reflect.require_access(p_owner, p_session, p_token_expires_at);
  IF p_record IS NULL OR p_envelope IS NULL OR octet_length(p_envelope) NOT BETWEEN 42 AND 65536
      OR p_envelope !~ '^v1\.[A-Za-z0-9_-]+$' OR (length(p_envelope) - 3) % 4 = 1 THEN
    RAISE EXCEPTION 'Invalid sealed reflection' USING ERRCODE = '22023';
  END IF;
  INSERT INTO bfa_return_reflect.saved_reflections (owner_id, record_id, envelope)
    VALUES (p_owner, p_record, p_envelope) ON CONFLICT (owner_id, record_id) DO NOTHING;
  IF FOUND THEN RETURN true; END IF;
  -- Conflicts never replace content. A tombstone also prevents stale saves resurrecting a deletion.
  RETURN EXISTS (SELECT 1 FROM bfa_return_reflect.saved_reflections
    WHERE owner_id = p_owner AND record_id = p_record AND envelope = p_envelope);
END $$;

CREATE OR REPLACE FUNCTION public.bfa_rr_list(p_owner uuid, p_session uuid, p_token_expires_at timestamptz)
RETURNS TABLE(record_id uuid, saved_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  PERFORM bfa_return_reflect.require_access(p_owner, p_session, p_token_expires_at);
  RETURN QUERY SELECT r.record_id, r.saved_at FROM bfa_return_reflect.saved_reflections AS r
    WHERE r.owner_id = p_owner AND r.deleted_at IS NULL ORDER BY r.saved_at DESC, r.record_id;
END $$;

CREATE OR REPLACE FUNCTION public.bfa_rr_get(p_owner uuid, p_session uuid, p_token_expires_at timestamptz, p_record uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  PERFORM bfa_return_reflect.require_access(p_owner, p_session, p_token_expires_at);
  IF p_record IS NULL THEN RAISE EXCEPTION 'Invalid record' USING ERRCODE = '22023'; END IF;
  RETURN (SELECT envelope FROM bfa_return_reflect.saved_reflections
    WHERE owner_id = p_owner AND record_id = p_record AND deleted_at IS NULL);
END $$;

-- The walkthrough can remember a deleted sample without reading or restoring its content.
CREATE OR REPLACE FUNCTION public.bfa_rr_sample_status(p_owner uuid, p_session uuid, p_token_expires_at timestamptz, p_record uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  PERFORM bfa_return_reflect.require_access(p_owner, p_session, p_token_expires_at);
  IF p_record IS NULL THEN RAISE EXCEPTION 'Invalid record' USING ERRCODE = '22023'; END IF;
  RETURN COALESCE((SELECT CASE WHEN r.deleted_at IS NULL THEN 'present' ELSE 'deleted' END
    FROM bfa_return_reflect.saved_reflections AS r WHERE r.owner_id = p_owner AND r.record_id = p_record), 'absent');
END $$;

CREATE OR REPLACE FUNCTION public.bfa_rr_delete(p_owner uuid, p_session uuid, p_token_expires_at timestamptz, p_record uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  PERFORM bfa_return_reflect.require_access(p_owner, p_session, p_token_expires_at);
  IF p_record IS NULL THEN RAISE EXCEPTION 'Invalid record' USING ERRCODE = '22023'; END IF;
  UPDATE bfa_return_reflect.saved_reflections SET envelope = NULL, deleted_at = clock_timestamp()
    WHERE owner_id = p_owner AND record_id = p_record AND deleted_at IS NULL;
  IF FOUND THEN RETURN true; END IF;
  RETURN EXISTS (SELECT 1 FROM bfa_return_reflect.saved_reflections
    WHERE owner_id = p_owner AND record_id = p_record AND deleted_at IS NOT NULL);
END $$;

REVOKE ALL ON FUNCTION public.bfa_rr_owner_key(uuid,uuid,timestamptz),
  public.bfa_rr_save(uuid,uuid,timestamptz,uuid,text),
  public.bfa_rr_get(uuid,uuid,timestamptz,uuid), public.bfa_rr_list(uuid,uuid,timestamptz),
  public.bfa_rr_sample_status(uuid,uuid,timestamptz,uuid),
  public.bfa_rr_delete(uuid,uuid,timestamptz,uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.bfa_rr_owner_key(uuid,uuid,timestamptz),
  public.bfa_rr_save(uuid,uuid,timestamptz,uuid,text),
  public.bfa_rr_get(uuid,uuid,timestamptz,uuid), public.bfa_rr_list(uuid,uuid,timestamptz),
  public.bfa_rr_sample_status(uuid,uuid,timestamptz,uuid),
  public.bfa_rr_delete(uuid,uuid,timestamptz,uuid) TO service_role;
