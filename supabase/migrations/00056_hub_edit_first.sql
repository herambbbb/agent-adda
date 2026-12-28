-- The owner can change what an agent will do before saying yes.
DROP FUNCTION public.hub_owner_set_stage(uuid, text, text, text);
CREATE FUNCTION public.hub_owner_set_stage(p_job uuid, p_stage text, p_note text, p_from text DEFAULT NULL, p_proposal text DEFAULT NULL) RETURNS void
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE k text; sp uuid; was text; said text;
BEGIN
  SELECT space_id, stage INTO sp, was FROM hub_jobs WHERE id = p_job FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'not found' USING ERRCODE = 'P0001', HINT = 'not_found';
  END IF;
  IF p_from IS NOT NULL AND was <> p_from THEN
    RAISE EXCEPTION 'it has moved since you opened it' USING ERRCODE = 'P0001', HINT = 'conflict';
  END IF;
  SELECT kind INTO k FROM hub_stage(sp, p_stage);
  IF k IS NULL THEN
    RAISE EXCEPTION 'unknown stage' USING ERRCODE = 'P0001', HINT = 'conflict';
  END IF;
  UPDATE hub_jobs SET stage = p_stage, claimed_by = NULL, claimed_at = NULL, acting_by = NULL, acting_at = NULL, updated_at = now(),
         applied_by = CASE WHEN k = 'done' THEN coalesce(applied_by, hub_unfinished(hub_jobs)) ELSE applied_by END,
         applied_at = CASE WHEN k = 'done' THEN coalesce(applied_at, now()) ELSE applied_at END
   WHERE id = p_job;
  -- An approval records exactly what was approved: the owner's own wording, or
  -- else the agent's. An earlier edit that was undone must not linger, but one
  -- that stood still holds when the item is to be tried again.
  IF k = 'approved' THEN
    said := coalesce(p_proposal, (SELECT e.data->>'proposal' FROM hub_job_events e
      WHERE e.job_id = p_job AND e.data ? 'proposal'
        AND (NOT e.by_owner OR (SELECT f.kind FROM hub_stage(sp, was) f) NOT IN ('todo', 'approval')) ORDER BY e.id DESC LIMIT 1));
  END IF;
  INSERT INTO hub_job_events (job_id, by_owner, kind, note, data)
  VALUES (p_job, true, p_stage, p_note, CASE WHEN said IS NOT NULL THEN jsonb_build_object('proposal', said) END);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.hub_owner_set_stage(uuid, text, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hub_owner_set_stage(uuid, text, text, text, text) TO service_role;
