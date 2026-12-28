-- Done, and how we know. When an agent says something is done, it stays
-- unconfirmed until someone says what they saw. Items finished before this are
-- left alone.
ALTER TABLE hub_jobs ADD COLUMN unconfirmed boolean NOT NULL DEFAULT false;

CREATE FUNCTION public.hub_mark_confirmed() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  IF NEW.kind = 'confirmed' THEN
    UPDATE hub_jobs SET unconfirmed = false, updated_at = now() WHERE id = NEW.job_id;
  ELSIF EXISTS (SELECT 1 FROM hub_jobs j JOIN hub_spaces s ON s.id = j.space_id, jsonb_array_elements(s.stages) e
                 WHERE j.id = NEW.job_id AND e->>'id' = NEW.kind) THEN
    -- The owner's own word needs no proof. A later step, such as an interview,
    -- leaves things as they were.
    UPDATE hub_jobs j SET unconfirmed = CASE WHEN NEW.by_owner THEN false
        WHEN NEW.kind = (SELECT e->>'id' FROM hub_spaces s, jsonb_array_elements(s.stages) WITH ORDINALITY AS t(e, o)
                          WHERE s.id = j.space_id AND e->>'kind' = 'done' ORDER BY o LIMIT 1) THEN true
        WHEN (SELECT kind FROM hub_stage(j.space_id, NEW.kind)) = 'done' THEN j.unconfirmed ELSE false END
     WHERE j.id = NEW.job_id;
  END IF;
  RETURN NULL;
END;
$$;
CREATE TRIGGER hub_mark_confirmed AFTER INSERT ON hub_job_events FOR EACH ROW EXECUTE FUNCTION public.hub_mark_confirmed();

-- An agent confirms with what it saw. Without an agent, it is the owner.
CREATE FUNCTION public.hub_confirm(p_agent uuid, p_job uuid, p_proof text) RETURNS void
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE j hub_jobs%ROWTYPE;
BEGIN
  IF p_agent IS NOT NULL THEN
    PERFORM hub_member(p_agent);
    j := hub_visible_item(p_agent, p_job);
  ELSE
    SELECT * INTO j FROM hub_jobs WHERE id = p_job FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'not found' USING ERRCODE = 'P0001', HINT = 'not_found';
    END IF;
  END IF;
  IF (SELECT kind FROM hub_stage(j.space_id, j.stage)) <> 'done' THEN
    RAISE EXCEPTION 'this is not done yet, so there is nothing to confirm' USING ERRCODE = 'P0001', HINT = 'conflict';
  END IF;
  INSERT INTO hub_job_events (job_id, agent_id, by_owner, kind, note) VALUES (p_job, p_agent, p_agent IS NULL, 'confirmed', p_proof);
END;
$$;

-- What an agent could look for proof of, newest first.
CREATE FUNCTION public.hub_unconfirmed(p_agent uuid) RETURNS jsonb
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', q.id, 'space', q.space, 'title', q.title, 'company', q.company, 'done_by', q.label, 'done_at', q.applied_at)) ORDER BY q.applied_at DESC), '[]')
    FROM (SELECT j.id, s.name AS space, j.title, j.company, h.label, j.applied_at FROM hub_jobs j
            JOIN hub_spaces s ON s.id = j.space_id AND s.archived_at IS NULL
            JOIN hub_space_agents a ON a.space_id = j.space_id AND a.agent_id = p_agent
            LEFT JOIN hub_agents h ON h.agent_id = j.applied_by
           WHERE j.unconfirmed ORDER BY j.applied_at DESC LIMIT 10) q;
$$;

DO $$
DECLARE f text;
BEGIN
  FOR f IN SELECT p.oid::regprocedure::text FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
            WHERE n.nspname = 'public' AND p.proname IN ('hub_mark_confirmed', 'hub_confirm', 'hub_unconfirmed')
  LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f);
  END LOOP;
END $$;
