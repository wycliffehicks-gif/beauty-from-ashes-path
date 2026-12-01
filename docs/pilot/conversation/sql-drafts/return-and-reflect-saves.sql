-- Inactive candidate for the private fictional pilot. Apply only inside the disposable test database.
-- The server verifies the user's token and passes its subject, session ID and expiry on every call.
-- The envelope's authenticated additional data binds its owner, record ID and format.
BEGIN;

CREATE SCHEMA bfa_return_reflect;
REVOKE ALL ON SCHEMA bfa_return_reflect FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE bfa_return_reflect.saved_reflections (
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

CREATE FUNCTION bfa_return_reflect.require_access(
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

CREATE FUNCTION public.bfa_rr_save(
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

CREATE FUNCTION public.bfa_rr_list(p_owner uuid, p_session uuid, p_token_expires_at timestamptz)
RETURNS TABLE(record_id uuid, saved_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  PERFORM bfa_return_reflect.require_access(p_owner, p_session, p_token_expires_at);
  RETURN QUERY SELECT r.record_id, r.saved_at FROM bfa_return_reflect.saved_reflections AS r
    WHERE r.owner_id = p_owner AND r.deleted_at IS NULL ORDER BY r.saved_at DESC, r.record_id;
END $$;

CREATE FUNCTION public.bfa_rr_get(p_owner uuid, p_session uuid, p_token_expires_at timestamptz, p_record uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  PERFORM bfa_return_reflect.require_access(p_owner, p_session, p_token_expires_at);
  IF p_record IS NULL THEN RAISE EXCEPTION 'Invalid record' USING ERRCODE = '22023'; END IF;
  RETURN (SELECT envelope FROM bfa_return_reflect.saved_reflections
    WHERE owner_id = p_owner AND record_id = p_record AND deleted_at IS NULL);
END $$;

CREATE FUNCTION public.bfa_rr_delete(p_owner uuid, p_session uuid, p_token_expires_at timestamptz, p_record uuid)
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

REVOKE ALL ON FUNCTION public.bfa_rr_save(uuid,uuid,timestamptz,uuid,text),
  public.bfa_rr_get(uuid,uuid,timestamptz,uuid), public.bfa_rr_list(uuid,uuid,timestamptz),
  public.bfa_rr_delete(uuid,uuid,timestamptz,uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.bfa_rr_save(uuid,uuid,timestamptz,uuid,text),
  public.bfa_rr_get(uuid,uuid,timestamptz,uuid), public.bfa_rr_list(uuid,uuid,timestamptz),
  public.bfa_rr_delete(uuid,uuid,timestamptz,uuid) TO service_role;

COMMIT;
