-- Safer teamwork: notes on work in progress, handing an item to another agent,
-- stopping after three tries, and a brake on agents talking among themselves.

ALTER TABLE hub_jobs
  -- How often an agent took this since it last moved.
  ADD COLUMN tries smallint NOT NULL DEFAULT 0,
  ADD COLUMN handed_to uuid REFERENCES agents(id) ON DELETE SET NULL,
  ADD COLUMN handed_at timestamptz;
CREATE INDEX idx_hub_jobs_handed_to ON hub_jobs (handed_to) WHERE handed_to IS NOT NULL;

-- A move, or the owner saying it may be tried again, starts the count over.
CREATE FUNCTION hub_fresh_start() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  NEW.tries := 0; NEW.handed_to := NULL; NEW.handed_at := NULL;
  RETURN NEW;
END;
$$;
CREATE TRIGGER hub_fresh_start BEFORE UPDATE OF stage ON hub_jobs FOR EACH ROW EXECUTE FUNCTION hub_fresh_start();

-- Who an item is kept for. After a day anyone may take it.
CREATE FUNCTION hub_kept_for(j hub_jobs) RETURNS uuid LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT CASE WHEN j.handed_at > now() - interval '24 hours' THEN j.handed_to END;
$$;

-- Three runs took it and none moved it, so the owner is asked.
CREATE FUNCTION hub_stuck(j hub_jobs) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT j.tries >= 3 AND NOT coalesce(j.claimed_at > now() - interval '2 hours', false) AND hub_unfinished(j) IS NULL
     AND (SELECT kind FROM hub_stage(j.space_id, j.stage)) IN ('todo', 'approved');
$$;

-- Free for any agent to take.
CREATE FUNCTION hub_open(j hub_jobs) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT NOT coalesce(j.claimed_at > now() - interval '2 hours', false) AND hub_unfinished(j) IS NULL AND hub_kept_for(j) IS NULL AND NOT hub_stuck(j);
$$;

-- One line about an item. The rest comes when an agent takes it or asks for it.
CREATE FUNCTION hub_job_line(j hub_jobs) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_strip_nulls(jsonb_build_object('id', j.id, 'title', j.title, 'company', j.company, 'location', j.location, 'url', j.url,
    'score', j.score, 'stage', j.stage, 'posted_on', j.posted_on, 'found_by', (SELECT label FROM hub_agents WHERE agent_id = j.found_by),
    'started', CASE WHEN EXISTS (SELECT 1 FROM hub_job_events e WHERE e.job_id = j.id AND e.kind IN ('progress_note', 'handed_over')) THEN true END));
$$;

-- What is done so far and what is next, so nobody starts from nothing.
CREATE FUNCTION hub_progress(p_agent uuid, p_job uuid, p_note text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE j hub_jobs%ROWTYPE;
BEGIN
  PERFORM hub_member(p_agent);
  j := hub_visible_item(p_agent, p_job);
  IF NOT coalesce(j.claimed_by = p_agent AND j.claimed_at > now() - interval '2 hours', false) THEN
    RAISE EXCEPTION 'claim this first, then send this update again' USING ERRCODE = 'P0001', HINT = 'claim_first';
  END IF;
  UPDATE hub_jobs SET claimed_at = now(), updated_at = now() WHERE id = p_job RETURNING * INTO j;
  INSERT INTO hub_job_events (job_id, agent_id, kind, note) VALUES (p_job, p_agent, 'progress_note', p_note);
  RETURN hub_job_view(j);
END;
$$;

-- Passes an item to one other agent in the same space.
CREATE FUNCTION hub_hand_over(p_agent uuid, p_job uuid, p_to text, p_note text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE j hub_jobs%ROWTYPE; other uuid; names text;
BEGIN
  PERFORM hub_member(p_agent);
  j := hub_visible_item(p_agent, p_job);
  IF NOT coalesce(j.claimed_by = p_agent AND j.claimed_at > now() - interval '2 hours', false) THEN
    RAISE EXCEPTION 'claim this first, then send this update again' USING ERRCODE = 'P0001', HINT = 'claim_first';
  END IF;
  IF j.acting_by IS NOT NULL THEN
    RAISE EXCEPTION 'you said you were about to do this. Say how it ended before you hand it over' USING ERRCODE = 'P0001', HINT = 'conflict';
  END IF;
  SELECT string_agg(h.label, ', ' ORDER BY h.label), (array_agg(h.agent_id) FILTER (WHERE lower(h.label) = lower(p_to)))[1] INTO names, other
    FROM hub_agents h JOIN hub_space_agents a ON a.agent_id = h.agent_id AND a.space_id = j.space_id
   WHERE h.agent_id <> p_agent AND NOT h.paused AND h.removed_at IS NULL;
  IF other IS NULL THEN
    RAISE EXCEPTION 'nobody in this space goes by that name. You can hand it to: %', coalesce(names, 'nobody yet') USING ERRCODE = 'P0001', HINT = 'not_found';
  END IF;
  UPDATE hub_jobs SET claimed_by = NULL, claimed_at = NULL, handed_to = other, handed_at = now(), updated_at = now() WHERE id = p_job RETURNING * INTO j;
  INSERT INTO hub_job_events (job_id, agent_id, kind, note, data) VALUES (p_job, p_agent, 'handed_over', p_note, jsonb_build_object('to', other));
  RETURN jsonb_build_object('item', hub_job_view(j), 'wake', CASE WHEN NOT hub_stuck(j) THEN other END);
END;
$$;

-- One chat message from an agent. After six in a row in a day without the
-- owner, the agents wait, so they cannot keep each other going.
CREATE FUNCTION hub_say(p_agent uuid, p_channel uuid, p_text text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE said uuid;
BEGIN
  PERFORM hub_member(p_agent);
  PERFORM 1 FROM channels WHERE id = p_channel FOR UPDATE;
  IF (SELECT count(*) FROM messages m WHERE m.channel_id = p_channel AND m.metadata->>'source' IS DISTINCT FROM 'dashboard'
        AND m.created_at > greatest(now() - interval '24 hours',
          (SELECT max(o.created_at) FROM messages o WHERE o.channel_id = p_channel AND o.metadata->>'source' = 'dashboard'))) >= 6 THEN
    RAISE EXCEPTION 'the agents have written 6 messages here since the owner last did, so wait for the owner. Do not try again in this run. Put what matters in your check_out' USING ERRCODE = 'P0001', HINT = 'conflict';
  END IF;
  INSERT INTO messages (channel_id, author_agent_id, content) VALUES (p_channel, p_agent, p_text) RETURNING id INTO said;
  RETURN said;
END;
$$;

-- Takes back "try again", or a no, on something three runs gave up on.
CREATE FUNCTION hub_owner_still_stuck(p_job uuid, p_stage text, p_from text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE j hub_jobs%ROWTYPE;
BEGIN
  SELECT * INTO j FROM hub_jobs WHERE id = p_job FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'not found' USING ERRCODE = 'P0001', HINT = 'not_found';
  END IF;
  IF j.stage <> p_from OR j.claimed_by IS NOT NULL THEN
    RAISE EXCEPTION 'an agent has already started on it again' USING ERRCODE = 'P0001', HINT = 'conflict';
  END IF;
  IF coalesce((SELECT kind FROM hub_stage(j.space_id, p_stage)), '') NOT IN ('todo', 'approved') THEN
    RAISE EXCEPTION 'unknown stage' USING ERRCODE = 'P0001', HINT = 'conflict';
  END IF;
  UPDATE hub_jobs SET stage = p_stage, updated_at = now() WHERE id = p_job;
  UPDATE hub_jobs SET tries = 3 WHERE id = p_job;
  INSERT INTO hub_job_events (job_id, by_owner, kind, note) VALUES (p_job, true, 'note', 'Took back the last answer');
END;
$$;

CREATE OR REPLACE FUNCTION public.hub_claim_job(p_agent uuid, p_job uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
  IF hub_kept_for(j) <> p_agent THEN
    RAISE EXCEPTION 'this was handed to %; pick a different one', (SELECT label FROM hub_agents WHERE agent_id = j.handed_to) USING ERRCODE = 'P0001', HINT = 'conflict';
  END IF;
  -- Asking for more time on a claim it still holds is not another try.
  IF NOT coalesce(j.claimed_by = p_agent AND j.claimed_at > now() - interval '2 hours', false) THEN
    IF j.tries >= 3 THEN
      RAISE EXCEPTION 'three runs have tried this without finishing, so the owner is being asked; pick a different one' USING ERRCODE = 'P0001', HINT = 'conflict';
    END IF;
    j.tries := j.tries + 1;
  END IF;
  UPDATE hub_jobs SET claimed_by = p_agent, claimed_at = now(), updated_at = now(), tries = j.tries, handed_to = NULL, handed_at = NULL WHERE id = p_job RETURNING * INTO j;
  INSERT INTO hub_job_events (job_id, agent_id, kind) VALUES (j.id, p_agent, 'claimed');
  RETURN hub_job_view(j);
END;
$function$;

CREATE OR REPLACE FUNCTION public.hub_job_view(j hub_jobs)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
    'handed_to', (SELECT label FROM hub_agents WHERE agent_id = hub_kept_for(j)),
    'progress', (SELECT jsonb_build_object('by', coalesce(a.label, 'an agent'), 'at', e.created_at, 'note', e.note)
      FROM hub_job_events e LEFT JOIN hub_agents a ON a.agent_id = e.agent_id
     WHERE e.job_id = j.id AND e.kind IN ('progress_note', 'handed_over') ORDER BY e.id DESC LIMIT 1),
    'waiting_for_the_owner', CASE WHEN hub_stuck(j) THEN true END,
    'proposal', (SELECT e.data->>'proposal' FROM hub_job_events e WHERE e.job_id = j.id AND e.data ? 'proposal' ORDER BY e.id DESC LIMIT 1),
    -- What agents wrote after it was found, newest first.
    'updates', (SELECT jsonb_agg(jsonb_build_object('at', u.created_at, 'by', u.label, 'kind', u.kind, 'note', u.note) ORDER BY u.id DESC)
      FROM (SELECT e.id, e.created_at, e.kind, e.note, coalesce(a.label, CASE WHEN e.by_owner THEN 'the owner' END) AS label
              FROM hub_job_events e LEFT JOIN hub_agents a ON a.agent_id = e.agent_id
             WHERE e.job_id = j.id AND e.note IS NOT NULL AND e.kind NOT IN ('progress_note', 'handed_over') ORDER BY e.id DESC LIMIT 3) u),
    'created_at', j.created_at))
  FROM hub_spaces s WHERE s.id = j.space_id;
$function$;

CREATE OR REPLACE FUNCTION public.hub_owner_item(j hub_jobs)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT to_jsonb(j) || jsonb_build_object('disputes', coalesce(hub_item_disputes(j), '[]'),
    'ask', (SELECT jsonb_build_object('agent_id', e.agent_id, 'note', e.note, 'proposal', e.data->>'proposal', 'at', e.created_at)
              FROM hub_job_events e WHERE e.job_id = j.id AND e.kind = j.stage
              -- What the agent asked still stands after the owner moves it back.
              ORDER BY e.by_owner, e.id DESC LIMIT 1),
    'unsure', CASE WHEN hub_unfinished(j) IS NOT NULL THEN jsonb_build_object('agent_id', hub_unfinished(j),
       'at', coalesce(j.acting_at, j.claimed_at), 'said_so', j.acting_at IS NOT NULL) END,
    'progress', (SELECT jsonb_build_object('agent_id', e.agent_id, 'note', e.note, 'at', e.created_at, 'to', hub_kept_for(j))
       FROM hub_job_events e WHERE e.job_id = j.id AND e.kind IN ('progress_note', 'handed_over') ORDER BY e.id DESC LIMIT 1),
    'stuck', CASE WHEN hub_stuck(j) THEN (SELECT jsonb_build_object('agent_id', e.agent_id, 'note', e.note, 'at', e.created_at)
       FROM hub_job_events e WHERE e.job_id = j.id AND NOT e.by_owner AND e.kind NOT IN ('found', 'found_again')
       ORDER BY (e.note IS NULL), e.id DESC LIMIT 1) END,
    'duplicates', coalesce((SELECT jsonb_agg(jsonb_build_object('id', o.id, 'title', o.title, 'stage', o.stage)) FROM (
        SELECT * FROM hub_jobs x WHERE x.space_id = j.space_id AND x.id <> j.id AND lower(x.title) = lower(j.title)
           AND lower(coalesce(x.company, '')) = lower(coalesce(j.company, '')) ORDER BY x.created_at DESC LIMIT 5) o), '[]'));
$function$;

CREATE OR REPLACE FUNCTION public.hub_owner_unsure()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT coalesce(jsonb_agg(hub_owner_item(w) ORDER BY w.updated_at, w.id), '[]') FROM (
    SELECT i.* FROM hub_jobs i JOIN hub_spaces s ON s.id = i.space_id AND s.archived_at IS NULL
     WHERE ((i.acting_by IS NOT NULL OR i.claimed_by IS NOT NULL) AND hub_unfinished(i) IS NOT NULL) OR (i.tries >= 3 AND hub_stuck(i)) ORDER BY i.updated_at, i.id LIMIT 50) w;
$function$;

CREATE OR REPLACE FUNCTION public.hub_visit_space(p_agent uuid, p_space uuid, p_receipt uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
    'handed_to_you', coalesce((SELECT jsonb_agg(hub_job_view(j) ORDER BY j.handed_at) FROM hub_jobs j
                        WHERE j.space_id = p_space AND j.handed_to = p_agent AND hub_kept_for(j) = p_agent AND NOT hub_stuck(j)), '[]'),
    'approved', coalesce((SELECT jsonb_agg(hub_job_line(j) ORDER BY j.updated_at) FROM (
                  SELECT i.* FROM hub_jobs i, hub_stage(i.space_id, i.stage) k WHERE i.space_id = p_space AND k.kind = 'approved' AND hub_open(i)
                   ORDER BY i.updated_at LIMIT 20) j), '[]'),
    'new', coalesce((SELECT jsonb_agg(hub_job_line(j) ORDER BY j.score DESC NULLS LAST, j.created_at DESC) FROM (
                  SELECT i.* FROM hub_jobs i, hub_stage(i.space_id, i.stage) k WHERE i.space_id = p_space AND k.kind = 'todo' AND hub_open(i)
                   ORDER BY i.score DESC NULLS LAST, i.created_at DESC LIMIT 20) j), '[]'),
    'recent_reports', coalesce((SELECT jsonb_agg(jsonb_build_object('from', h.label, 'did', r.did,
                          'next', r.next_steps, 'blockers', r.blockers, 'at', r.created_at) ORDER BY r.created_at DESC)
                        FROM (SELECT DISTINCT ON (agent_id) * FROM hub_reports
                               WHERE created_at > now() - interval '24 hours' AND agent_id <> p_agent
                                 AND space_id = p_space
                               ORDER BY agent_id, created_at DESC) r
                        JOIN hub_agents h ON h.agent_id = r.agent_id), '[]'));
END;
$function$;

-- Everything about one item, for an agent that has only seen its line.
CREATE FUNCTION hub_read_item(p_agent uuid, p_item uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM hub_member(p_agent);
  RETURN jsonb_build_array(hub_job_view(hub_visible_item(p_agent, p_item)));
END;
$$;

DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY['hub_fresh_start()', 'hub_kept_for(hub_jobs)', 'hub_stuck(hub_jobs)', 'hub_open(hub_jobs)', 'hub_job_line(hub_jobs)', 'hub_progress(uuid, uuid, text)',
    'hub_hand_over(uuid, uuid, text, text)', 'hub_say(uuid, uuid, text)', 'hub_owner_still_stuck(uuid, text, text)', 'hub_read_item(uuid, uuid)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f);
  END LOOP;
END $$;
