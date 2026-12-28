-- Never do it twice. An agent says when it is about to do something that cannot
-- be undone. If it then goes quiet, nobody else is offered the item: it may
-- already have been done, and only the owner can say.
ALTER TABLE hub_jobs
  ADD COLUMN acting_by uuid REFERENCES agents(id) ON DELETE SET NULL,
  ADD COLUMN acting_at timestamptz;

-- The agent that may have done this without saying so. An approved item is
-- claimed in order to act on it, so a claim on one that ran out counts too, for
-- agents that do not say when they are about to act.
CREATE FUNCTION public.hub_unfinished(j hub_jobs) RETURNS uuid
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT CASE WHEN j.claimed_at > now() - interval '2 hours' THEN NULL
              WHEN j.acting_by IS NOT NULL THEN j.acting_by
              WHEN j.claimed_by IS NOT NULL AND (SELECT kind FROM hub_stage(j.space_id, j.stage)) = 'approved' THEN j.claimed_by END;
$$;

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
    'about_to_act_since', j.acting_at,
    'may_already_be_done', CASE WHEN j.acting_by IS NOT NULL OR hub_unfinished(j) IS NOT NULL THEN true END,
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

CREATE OR REPLACE FUNCTION public.hub_visit_space(p_agent uuid, p_space uuid, p_receipt uuid) RETURNS jsonb
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE s hub_spaces%ROWTYPE; a hub_space_agents%ROWTYPE; msgs jsonb; upto timestamptz; upto_id uuid; seen uuid; remaining bigint;
BEGIN
  SELECT * INTO a FROM hub_space_agents WHERE space_id = p_space AND agent_id = p_agent FOR UPDATE;
  SELECT * INTO s FROM hub_spaces WHERE id = p_space;

  -- Oldest first, so an agent that was away works through a backlog over
  -- several check-ins instead of losing the start of it.
  -- Rows from before read_id existed had read everything at that moment.
  seen := coalesce(a.read_id, 'ffffffff-ffff-ffff-ffff-ffffffffffff');
  SELECT coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('from', who, 'text', content, 'at', created_at,
           'sent_to_you_before', CASE WHEN (created_at, id) <= (a.offered_at, a.offered_id) THEN true END)) ORDER BY created_at, id), '[]'),
         (array_agg(created_at ORDER BY created_at DESC, id DESC))[1], (array_agg(id ORDER BY created_at DESC, id DESC))[1]
    INTO msgs, upto, upto_id
    FROM (SELECT x.id, x.content, x.created_at,
                 CASE WHEN x.metadata->>'source' = 'dashboard' THEN 'Owner' ELSE coalesce(h.label, g.name) END AS who
            FROM messages x JOIN agents g ON g.id = x.author_agent_id
            LEFT JOIN hub_agents h ON h.agent_id = x.author_agent_id
           WHERE x.channel_id = s.channel_id AND (x.created_at, x.id) > (a.read_through, seen) AND x.author_agent_id <> p_agent
           ORDER BY x.created_at, x.id LIMIT 50) q;
  SELECT count(*) INTO remaining FROM messages x
   WHERE x.channel_id = s.channel_id AND x.author_agent_id <> p_agent
     AND (x.created_at, x.id) > (coalesce(upto, a.read_through), coalesce(upto_id, seen));
  UPDATE hub_space_agents SET offered_at = upto, offered_id = upto_id, receipt = CASE WHEN upto IS NOT NULL THEN p_receipt END
   WHERE space_id = p_space AND agent_id = p_agent;

  RETURN jsonb_build_object(
    'space', s.name, 'items_are', s.item_many, 'stages', s.stages, 'details_to_fill_in', s.fields,
    'may_act_without_approval', a.auto_act,
    'rules', (SELECT body FROM hub_rules WHERE space_id = p_space ORDER BY id DESC LIMIT 1),
    'playbook', coalesce((SELECT jsonb_agg(jsonb_build_object('title', title, 'lesson', body) ORDER BY decided_at)
                            FROM hub_lessons WHERE status = 'approved' AND space_id = p_space), '[]'),
    'team', coalesce((SELECT jsonb_agg(jsonb_build_object('name', h.label, 'role', h.role, 'last_seen', h.last_check_in) ORDER BY h.label)
                        FROM hub_agents h JOIN hub_space_agents x ON x.agent_id = h.agent_id AND x.space_id = p_space
                       WHERE h.agent_id <> p_agent AND NOT h.paused AND h.removed_at IS NULL), '[]'),
    'messages', msgs, 'more_messages', remaining,
    'yours', coalesce((SELECT jsonb_agg(hub_job_view(j) ORDER BY j.claimed_at) FROM hub_jobs j
                        WHERE j.space_id = p_space AND 
                          -- What it left unfinished comes back too, so it can check and say.
                          ((j.claimed_by = p_agent AND j.claimed_at > now() - interval '2 hours') OR j.acting_by = p_agent OR hub_unfinished(j) = p_agent)), '[]'),
    'approved', coalesce((SELECT jsonb_agg(hub_job_view(j)) FROM (
                  SELECT i.* FROM hub_jobs i, hub_stage(i.space_id, i.stage) k WHERE i.space_id = p_space AND k.kind = 'approved' AND hub_unfinished(i) IS NULL
                     AND (i.claimed_at IS NULL OR i.claimed_at <= now() - interval '2 hours')
                   ORDER BY i.updated_at LIMIT 20) j), '[]'),
    'new', coalesce((SELECT jsonb_agg(hub_job_view(j)) FROM (
                  SELECT i.* FROM hub_jobs i, hub_stage(i.space_id, i.stage) k WHERE i.space_id = p_space AND k.kind = 'todo' AND hub_unfinished(i) IS NULL
                     AND (i.claimed_at IS NULL OR i.claimed_at <= now() - interval '2 hours')
                   ORDER BY i.score DESC NULLS LAST, i.created_at DESC LIMIT 20) j), '[]'),
    'recent_reports', coalesce((SELECT jsonb_agg(jsonb_build_object('from', h.label, 'did', r.did,
                          'next', r.next_steps, 'blockers', r.blockers, 'at', r.created_at) ORDER BY r.created_at DESC)
                        FROM (SELECT DISTINCT ON (agent_id) * FROM hub_reports
                               WHERE created_at > now() - interval '24 hours' AND agent_id <> p_agent
                                 AND space_id = p_space
                               ORDER BY agent_id, created_at DESC) r
                        JOIN hub_agents h ON h.agent_id = r.agent_id), '[]'));
END;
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
  IF hub_unfinished(j) <> p_agent THEN
    RAISE EXCEPTION 'another agent may already have done this, so the owner is being asked; pick a different one' USING ERRCODE = 'P0001', HINT = 'conflict';
  END IF;
  UPDATE hub_jobs SET claimed_by = p_agent, claimed_at = now(), updated_at = now() WHERE id = p_job RETURNING * INTO j;
  INSERT INTO hub_job_events (job_id, agent_id, kind) VALUES (j.id, p_agent, 'claimed');
  RETURN hub_job_view(j);
END;
$$;

DROP FUNCTION public.hub_update_job(uuid, uuid, text, text, boolean, text);
CREATE FUNCTION public.hub_update_job(
  p_agent uuid, p_job uuid, p_stage text, p_note text, p_release boolean, p_proposal text DEFAULT NULL, p_acting boolean DEFAULT NULL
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

  IF p_acting THEN
    SELECT kind INTO k_from FROM hub_stage(j.space_id, j.stage);
    IF k_from NOT IN ('todo', 'approval', 'approved') THEN
      RAISE EXCEPTION 'this is already %, so do not do it again', j.stage USING ERRCODE = 'P0001', HINT = 'conflict';
    END IF;
    IF k_from <> 'approved' AND NOT coalesce(auto, false) THEN
      RAISE EXCEPTION 'the owner has not approved this; do not go ahead' USING ERRCODE = 'P0001', HINT = 'needs_approval';
    END IF;
    IF NOT mine THEN
      RAISE EXCEPTION 'claim this first, then send this update again' USING ERRCODE = 'P0001', HINT = 'claim_first';
    END IF;
    -- The same request sent again after a lost reply is fine. Later, it is a
    -- new run that does not know how the last one ended.
    IF j.acting_at < now() - interval '2 minutes' THEN
      RAISE EXCEPTION 'you already said you were about to do this, at %. Check whether it was done. If it was, move it to the done stage. If you are sure it was not, send about_to_act false first', to_char(j.acting_at AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI "UTC"')
        USING ERRCODE = 'P0001', HINT = 'conflict';
    END IF;
    IF j.acting_at IS NULL THEN
      UPDATE hub_jobs SET acting_by = p_agent, acting_at = now(), claimed_at = now(), updated_at = now() WHERE id = p_job RETURNING * INTO j;
      INSERT INTO hub_job_events (job_id, agent_id, kind, note) VALUES (p_job, p_agent, 'acting', p_note);
    END IF;
    RETURN hub_job_view(j);
  END IF;
  IF NOT p_acting THEN
    IF coalesce(j.acting_by, hub_unfinished(j)) IS DISTINCT FROM p_agent THEN
      RAISE EXCEPTION 'you did not say you were about to do this' USING ERRCODE = 'P0001', HINT = 'conflict';
    END IF;
    UPDATE hub_jobs SET acting_by = NULL, acting_at = NULL, updated_at = now(),
           claimed_by = CASE WHEN mine AND NOT p_release THEN claimed_by END, claimed_at = CASE WHEN mine AND NOT p_release THEN claimed_at END
     WHERE id = p_job RETURNING * INTO j;
    INSERT INTO hub_job_events (job_id, agent_id, kind, note) VALUES (p_job, p_agent, 'not_done', p_note);
    RETURN hub_job_view(j);
  END IF;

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
    IF k_from IN ('todo', 'approval', 'approved') AND NOT mine
       -- Saying how it ended needs no new claim.
       AND j.acting_by IS DISTINCT FROM p_agent THEN
      RAISE EXCEPTION 'claim this first, then send this update again' USING ERRCODE = 'P0001', HINT = 'claim_first';
    END IF;
    UPDATE hub_jobs SET stage = p_stage, updated_at = now(),
           applied_by = CASE WHEN p_stage = first_done THEN p_agent ELSE applied_by END,
           applied_at = CASE WHEN p_stage = first_done THEN now() ELSE applied_at END,
           -- Nothing left to work on: waiting for the owner, or finished.
           claimed_by = NULL, claimed_at = NULL, acting_by = NULL, acting_at = NULL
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

CREATE OR REPLACE FUNCTION public.hub_owner_set_stage(p_job uuid, p_stage text, p_note text, p_from text DEFAULT NULL) RETURNS void
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE k text; sp uuid; was text;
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
  INSERT INTO hub_job_events (job_id, by_owner, kind, note) VALUES (p_job, true, p_stage, p_note);
END;
$$;

-- Takes back an answer about an item that may have been done, so an answer
-- given by mistake cannot have it done twice.
CREATE FUNCTION public.hub_owner_ask_again(p_job uuid, p_stage text, p_from text, p_agent uuid, p_at timestamptz) RETURNS void
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE j hub_jobs%ROWTYPE;
BEGIN
  SELECT * INTO j FROM hub_jobs WHERE id = p_job FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'not found' USING ERRCODE = 'P0001', HINT = 'not_found';
  END IF;
  IF j.stage <> p_from OR j.claimed_by IS NOT NULL OR j.acting_by IS NOT NULL THEN
    RAISE EXCEPTION 'an agent has already started on it again' USING ERRCODE = 'P0001', HINT = 'conflict';
  END IF;
  IF (SELECT kind FROM hub_stage(j.space_id, p_stage)) IS DISTINCT FROM 'approved' AND (SELECT kind FROM hub_stage(j.space_id, p_stage)) IS DISTINCT FROM 'todo' THEN
    RAISE EXCEPTION 'unknown stage' USING ERRCODE = 'P0001', HINT = 'conflict';
  END IF;
  UPDATE hub_jobs SET stage = p_stage, acting_by = p_agent, acting_at = p_at, updated_at = now(),
         applied_by = CASE WHEN p_from <> p_stage THEN NULL ELSE applied_by END, applied_at = CASE WHEN p_from <> p_stage THEN NULL ELSE applied_at END
   WHERE id = p_job;
  INSERT INTO hub_job_events (job_id, by_owner, kind, note) VALUES (p_job, true, 'note', 'Took back the last answer');
END;
$$;

CREATE OR REPLACE FUNCTION public.hub_owner_item(j hub_jobs) RETURNS jsonb
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT to_jsonb(j) || jsonb_build_object('disputes', coalesce(hub_item_disputes(j), '[]'),
    'ask', (SELECT jsonb_build_object('agent_id', e.agent_id, 'note', e.note, 'proposal', e.data->>'proposal', 'at', e.created_at)
              FROM hub_job_events e WHERE e.job_id = j.id AND e.kind = j.stage
              -- What the agent asked still stands after the owner moves it back.
              ORDER BY e.by_owner, e.id DESC LIMIT 1),
    'unsure', CASE WHEN hub_unfinished(j) IS NOT NULL THEN jsonb_build_object('agent_id', hub_unfinished(j),
       'at', coalesce(j.acting_at, j.claimed_at), 'said_so', j.acting_at IS NOT NULL) END,
    'duplicates', coalesce((SELECT jsonb_agg(jsonb_build_object('id', o.id, 'title', o.title, 'stage', o.stage)) FROM (
        SELECT * FROM hub_jobs x WHERE x.space_id = j.space_id AND x.id <> j.id AND lower(x.title) = lower(j.title)
           AND lower(coalesce(x.company, '')) = lower(coalesce(j.company, '')) ORDER BY x.created_at DESC LIMIT 5) o), '[]'));
$$;

-- What may have been done without anyone saying so, longest wait first.
CREATE FUNCTION public.hub_owner_unsure() RETURNS jsonb
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT coalesce(jsonb_agg(hub_owner_item(w) ORDER BY w.updated_at, w.id), '[]') FROM (
    SELECT i.* FROM hub_jobs i JOIN hub_spaces s ON s.id = i.space_id AND s.archived_at IS NULL
     WHERE (i.acting_by IS NOT NULL OR i.claimed_by IS NOT NULL) AND hub_unfinished(i) IS NOT NULL ORDER BY i.updated_at, i.id LIMIT 50) w;
$$;

CREATE OR REPLACE FUNCTION public.hub_change_token() RETURNS text
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT md5(concat_ws('|',
    (SELECT string_agg((SELECT m.id || ':' || m.created_at FROM messages m WHERE m.channel_id = s.channel_id ORDER BY m.created_at DESC, m.id DESC LIMIT 1), ',' ORDER BY s.id) FROM hub_spaces s),
    (SELECT max(updated_at) || ':' || count(*) FROM hub_jobs), (SELECT max(id) FROM hub_job_events), (SELECT max(id) FROM hub_reports),
    -- A claim runs out without anything being written.
    (SELECT count(*) FROM hub_jobs i WHERE (i.acting_by IS NOT NULL OR i.claimed_by IS NOT NULL) AND hub_unfinished(i) IS NOT NULL),
    (SELECT max(id) FROM hub_rules), (SELECT max(id) FROM hub_profile),
    (SELECT max(t.last_used_at) FROM connector_tokens t JOIN hub_agents h ON h.agent_id = t.agent_id),
    (SELECT string_agg(l::text, ',' ORDER BY l.id) FROM hub_lessons l),
    (SELECT string_agg(a::text, ',' ORDER BY a.agent_id) FROM hub_agents a),
    (SELECT string_agg(s::text, ',' ORDER BY s.id) FROM hub_spaces s),
    (SELECT string_agg(x::text, ',' ORDER BY x.space_id, x.agent_id) FROM hub_space_agents x),
    (SELECT string_agg(w::text, ',' ORDER BY w.agent_id) FROM hub_wakes w),
    (SELECT string_agg(t.id::text, ',' ORDER BY t.id) FROM connector_tokens t WHERE t.revoked_at IS NULL AND t.expires_at > now()),
    (SELECT string_agg(t.id::text, ',' ORDER BY t.id) FROM oauth_refresh_tokens t WHERE t.revoked_at IS NULL AND t.consumed_at IS NULL AND t.expires_at > now())));
$$;

DO $$
DECLARE f text;
BEGIN
  FOR f IN SELECT p.oid::regprocedure::text FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
            WHERE n.nspname = 'public' AND p.proname LIKE 'hub\_%'
  LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f);
  END LOOP;
END $$;
