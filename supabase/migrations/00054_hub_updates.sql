-- Agents could not read each other's later notes: an item showed only the note
-- it was found with. Show the newest ones, and make refusals say what to do.
CREATE OR REPLACE FUNCTION public.hub_job_view(j hub_jobs) RETURNS jsonb
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT jsonb_strip_nulls(jsonb_build_object(
    'id', j.id, 'space', s.name, 'key', CASE WHEN s.template = 'jobs' THEN j.key END,
    'url', j.url, 'company', j.company, 'title', j.title,
    'location', j.location, 'comp', j.comp, 'experience', j.experience,
    'details', nullif(j.fields, '{}'::jsonb),
    'posted_on', j.posted_on, 'score', j.score, 'notes', j.notes, 'stage', j.stage,
    'found_by', (SELECT label FROM hub_agents WHERE agent_id = j.found_by),
    'claimed_by', CASE WHEN j.claimed_at > now() - interval '2 hours'
                       THEN (SELECT label FROM hub_agents WHERE agent_id = j.claimed_by) END,
    'claim_expires_at', CASE WHEN j.claimed_at > now() - interval '2 hours'
                             THEN j.claimed_at + interval '2 hours' END,
    CASE WHEN s.template = 'jobs' THEN 'applied_by' ELSE 'done_by' END,
      (SELECT label FROM hub_agents WHERE agent_id = j.applied_by),
    CASE WHEN s.template = 'jobs' THEN 'applied_at' ELSE 'done_at' END, j.applied_at,
    'reported_differently', (SELECT jsonb_agg(d - 'event_id' - 'agent_id') FROM jsonb_array_elements(hub_item_disputes(j)) d),
    'proposal', (SELECT e.data->>'proposal' FROM hub_job_events e WHERE e.job_id = j.id AND e.data ? 'proposal' ORDER BY e.id DESC LIMIT 1),
    -- What agents wrote after it was found, newest first.
    'updates', (SELECT jsonb_agg(jsonb_build_object('at', u.created_at, 'by', u.label, 'kind', u.kind, 'note', u.note) ORDER BY u.id DESC)
      FROM (SELECT e.id, e.created_at, e.kind, e.note, coalesce(a.label, CASE WHEN e.by_owner THEN 'the owner' END) AS label
              FROM hub_job_events e LEFT JOIN hub_agents a ON a.agent_id = e.agent_id
             WHERE e.job_id = j.id AND e.note IS NOT NULL ORDER BY e.id DESC LIMIT 3) u),
    'created_at', j.created_at))
  FROM hub_spaces s WHERE s.id = j.space_id;
$$;

CREATE OR REPLACE FUNCTION public.hub_claim_job(p_agent uuid, p_job uuid) RETURNS jsonb
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE j hub_jobs%ROWTYPE; k text;
BEGIN
  PERFORM hub_member(p_agent);
  -- Locks the row, so of two racing agents exactly one wins.
  j := hub_visible_item(p_agent, p_job);
  SELECT kind INTO k FROM hub_stage(j.space_id, j.stage);
  IF k NOT IN ('todo', 'approval', 'approved') THEN
    RAISE EXCEPTION 'this is already %, so it needs no claim. To add a note, send the update with only a note', j.stage USING ERRCODE = 'P0001', HINT = 'conflict';
  END IF;
  IF j.claimed_by <> p_agent AND j.claimed_at > now() - interval '2 hours' THEN
    RAISE EXCEPTION 'another agent is working on this; pick a different one' USING ERRCODE = 'P0001', HINT = 'conflict';
  END IF;
  UPDATE hub_jobs SET claimed_by = p_agent, claimed_at = now(), updated_at = now() WHERE id = p_job RETURNING * INTO j;
  INSERT INTO hub_job_events (job_id, agent_id, kind) VALUES (j.id, p_agent, 'claimed');
  RETURN hub_job_view(j);
END;
$$;

CREATE OR REPLACE FUNCTION public.hub_update_job(
  p_agent uuid, p_job uuid, p_stage text, p_note text, p_release boolean, p_proposal text DEFAULT NULL
) RETURNS jsonb
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE j hub_jobs%ROWTYPE; s hub_spaces%ROWTYPE; mine boolean; allowed boolean; auto boolean;
        k_from text; k_to text; p_from bigint; p_to bigint; first_done text; ask text;
BEGIN
  PERFORM hub_member(p_agent);
  j := hub_visible_item(p_agent, p_job);
  SELECT * INTO s FROM hub_spaces WHERE id = j.space_id;
  SELECT auto_act INTO auto FROM hub_space_agents WHERE space_id = j.space_id AND agent_id = p_agent;
  mine := coalesce(j.claimed_by = p_agent AND j.claimed_at > now() - interval '2 hours', false);

  IF p_stage IS NOT NULL AND p_stage <> j.stage THEN
    SELECT kind, pos INTO k_from, p_from FROM hub_stage(j.space_id, j.stage);
    SELECT kind, pos INTO k_to, p_to FROM hub_stage(j.space_id, p_stage);
    IF k_to IS NULL THEN
      RAISE EXCEPTION 'unknown stage; use one of: %', (SELECT string_agg(e->>'id', ', ' ORDER BY o)
        FROM jsonb_array_elements(s.stages) WITH ORDINALITY AS t(e, o)) USING ERRCODE = 'P0001', HINT = 'conflict';
    END IF;
    SELECT e->>'id' INTO first_done FROM jsonb_array_elements(s.stages) WITH ORDINALITY AS t(e, o) WHERE e->>'kind' = 'done' ORDER BY o LIMIT 1;
    SELECT e->>'id' INTO ask FROM jsonb_array_elements(s.stages) e WHERE e->>'kind' = 'approval' LIMIT 1;
    IF k_to = 'approved' THEN
      RAISE EXCEPTION 'only the owner can approve this' USING ERRCODE = 'P0001', HINT = 'forbidden';
    END IF;
    IF k_to = 'done' AND k_from IN ('todo', 'approval') AND NOT coalesce(auto, false) THEN
      RAISE EXCEPTION 'the owner has not approved this; do not go ahead. Move it to % and wait', ask
        USING ERRCODE = 'P0001', HINT = 'needs_approval';
    END IF;
    allowed := CASE k_from
      WHEN 'todo' THEN k_to IN ('approval', 'closed') OR p_stage = first_done
      WHEN 'approval' THEN k_to = 'closed' OR p_stage = first_done
      WHEN 'approved' THEN k_to = 'closed' OR p_stage = first_done
      WHEN 'done' THEN k_to = 'closed' OR (k_to = 'done' AND p_to > p_from)
      ELSE false END;
    IF NOT coalesce(allowed, false) THEN
      RAISE EXCEPTION 'this cannot go from % to %', j.stage, p_stage USING ERRCODE = 'P0001', HINT = 'conflict';
    END IF;
    IF k_from IN ('todo', 'approval', 'approved') AND NOT mine THEN
      RAISE EXCEPTION 'claim this first, then send this update again' USING ERRCODE = 'P0001', HINT = 'claim_first';
    END IF;
    UPDATE hub_jobs SET stage = p_stage, updated_at = now(),
           applied_by = CASE WHEN p_stage = first_done THEN p_agent ELSE applied_by END,
           applied_at = CASE WHEN p_stage = first_done THEN now() ELSE applied_at END,
           -- Nothing left to work on: waiting for the owner, or finished.
           claimed_by = NULL, claimed_at = NULL
     WHERE id = p_job RETURNING * INTO j;
    INSERT INTO hub_job_events (job_id, agent_id, kind, note, data)
    VALUES (p_job, p_agent, p_stage, p_note, CASE WHEN p_proposal IS NOT NULL THEN jsonb_build_object('proposal', p_proposal) END);
  ELSE
    IF p_release THEN
      IF NOT mine AND j.claimed_at > now() - interval '2 hours' THEN
        RAISE EXCEPTION 'another agent holds this claim, so you cannot release it' USING ERRCODE = 'P0001', HINT = 'conflict';
      END IF;
      -- Moving an item releases its claim, so there may be nothing left to
      -- release. The note is still worth keeping.
      UPDATE hub_jobs SET claimed_by = NULL, claimed_at = NULL, updated_at = now()
       WHERE id = p_job RETURNING * INTO j;
    END IF;
    IF p_release OR p_note IS NOT NULL THEN
      INSERT INTO hub_job_events (job_id, agent_id, kind, note)
      VALUES (p_job, p_agent, CASE WHEN p_release THEN 'released' ELSE 'note' END, p_note);
    END IF;
  END IF;
  RETURN hub_job_view(j);
END;
$$;
