-- Fixes from a review of the hub: messages survive a lost reply, a second find
-- adds to the first, a new key replaces the old one in one step, decisions check
-- what they decide on, and the owner's page can read everything in pages.

-- 1. Delivery. check_in offers messages; they count as read once the agent shows
--    that the reply reached it. Order is (time, id), so messages sharing a time
--    cannot be skipped.
ALTER TABLE hub_space_agents
  ADD COLUMN read_id    uuid,
  ADD COLUMN offered_at timestamptz,
  ADD COLUMN offered_id uuid,
  ADD COLUMN receipt    uuid;

CREATE FUNCTION public.hub_ack(p_agent uuid, p_receipt uuid DEFAULT NULL) RETURNS void
  LANGUAGE sql SECURITY DEFINER SET search_path = public
AS $$
  UPDATE hub_space_agents
     SET read_through = offered_at, read_id = offered_id, offered_at = NULL, offered_id = NULL, receipt = NULL
   WHERE agent_id = p_agent AND offered_at IS NOT NULL AND (p_receipt IS NULL OR receipt = p_receipt);
$$;

DROP FUNCTION public.hub_visit_space(uuid, uuid);
CREATE FUNCTION public.hub_visit_space(p_agent uuid, p_space uuid, p_receipt uuid) RETURNS jsonb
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
                        WHERE j.space_id = p_space AND j.claimed_by = p_agent AND j.claimed_at > now() - interval '2 hours'), '[]'),
    'approved', coalesce((SELECT jsonb_agg(hub_job_view(j)) FROM (
                  SELECT i.* FROM hub_jobs i, hub_stage(i.space_id, i.stage) k WHERE i.space_id = p_space AND k.kind = 'approved'
                     AND (i.claimed_at IS NULL OR i.claimed_at <= now() - interval '2 hours')
                   ORDER BY i.updated_at LIMIT 20) j), '[]'),
    'new', coalesce((SELECT jsonb_agg(hub_job_view(j)) FROM (
                  SELECT i.* FROM hub_jobs i, hub_stage(i.space_id, i.stage) k WHERE i.space_id = p_space AND k.kind = 'todo'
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

CREATE OR REPLACE FUNCTION public.hub_visit(p_agent uuid) RETURNS jsonb
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE m hub_agents%ROWTYPE; out jsonb := '[]'; sp uuid; r uuid := gen_random_uuid();
BEGIN
  PERFORM hub_member(p_agent);
  SELECT * INTO m FROM hub_agents WHERE agent_id = p_agent FOR UPDATE;
  FOR sp IN SELECT x.id FROM hub_spaces x JOIN hub_space_agents a ON a.space_id = x.id
             WHERE a.agent_id = p_agent AND x.archived_at IS NULL ORDER BY x.created_at
  LOOP
    out := out || hub_visit_space(p_agent, sp, r);
  END LOOP;
  UPDATE hub_agents SET last_check_in = now(), next_run_at = NULL WHERE agent_id = p_agent;
  RETURN jsonb_build_object(
    'you', jsonb_build_object('name', m.label, 'role', m.role),
    'playbook', coalesce((SELECT jsonb_agg(jsonb_build_object('title', title, 'lesson', body) ORDER BY decided_at)
                            FROM hub_lessons WHERE status = 'approved' AND space_id IS NULL), '[]'),
    'receipt', r, 'spaces', out);
END;
$$;

CREATE OR REPLACE FUNCTION public.hub_check_in(p_agent uuid) RETURNS jsonb
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE m hub_agents%ROWTYPE; s uuid := '00000000-0000-4000-8000-000000000001'; v jsonb; r uuid := gen_random_uuid();
BEGIN
  PERFORM hub_member(p_agent);
  IF NOT EXISTS (SELECT 1 FROM hub_space_agents WHERE space_id = s AND agent_id = p_agent) THEN
    RAISE EXCEPTION 'the owner has not added you to a space for this' USING ERRCODE = 'P0001', HINT = 'forbidden';
  END IF;
  v := hub_visit_space(p_agent, s, r);
  -- The older site has no receipts, so for it a message is read once handed over.
  PERFORM hub_ack(p_agent, r);
  UPDATE hub_agents SET last_check_in = now(),
         read_through = (SELECT read_through FROM hub_space_agents WHERE space_id = s AND agent_id = p_agent)
   WHERE agent_id = p_agent RETURNING * INTO m;
  RETURN jsonb_build_object(
    'you', jsonb_build_object('name', m.label, 'role', m.role, 'may_apply_without_approval', v->'may_act_without_approval'),
    'rules', v->'rules',
    'playbook', coalesce((SELECT jsonb_agg(jsonb_build_object('title', title, 'lesson', body) ORDER BY decided_at)
                            FROM hub_lessons WHERE status = 'approved' AND (space_id IS NULL OR space_id = s)), '[]'),
    'team', v->'team', 'messages', v->'messages', 'more_messages', v->'more_messages',
    'your_jobs', v->'yours', 'approved_jobs', v->'approved', 'new_jobs', v->'new', 'recent_reports', v->'recent_reports');
END;
$$;

-- 2. A second find. It fills in what was missing. Where it disagrees, both
--    versions are kept with who said so, and the owner chooses.
ALTER TABLE hub_job_events ADD COLUMN data jsonb;

CREATE FUNCTION public.hub_known(v text) RETURNS text
  LANGUAGE sql IMMUTABLE SET search_path = public
AS $$
  SELECT CASE WHEN lower(btrim(v)) IN ('', '-', 'not shown', 'not listed', 'not specified', 'not disclosed', 'unknown', 'n/a', 'na') THEN NULL ELSE btrim(v) END;
$$;

-- What an item says, by the names people see.
CREATE FUNCTION public.hub_item_facts(j hub_jobs) RETURNS jsonb
  LANGUAGE sql STABLE SET search_path = public
AS $$
  SELECT jsonb_strip_nulls(jsonb_build_object('Title', j.title, 'Link', j.url, 'Company', hub_known(j.company), 'Location', hub_known(j.location),
    'Pay', hub_known(j.comp), 'Experience', hub_known(j.experience), 'Posted', j.posted_on::text, 'Fit', trim_scale(j.score)::text)
    || coalesce((SELECT jsonb_object_agg(k, hub_known(v)) FROM jsonb_each_text(j.fields) AS t(k, v)), '{}'));
$$;

CREATE FUNCTION public.hub_set_fact(p_job uuid, p_name text, p_value text) RETURNS void
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  CASE p_name
    WHEN 'Title' THEN UPDATE hub_jobs SET title = p_value WHERE id = p_job;
    WHEN 'Link' THEN UPDATE hub_jobs SET url = p_value WHERE id = p_job;
    WHEN 'Company' THEN UPDATE hub_jobs SET company = p_value, fields = fields - p_name WHERE id = p_job;
    WHEN 'Location' THEN UPDATE hub_jobs SET location = p_value, fields = fields - p_name WHERE id = p_job;
    WHEN 'Pay' THEN UPDATE hub_jobs SET comp = p_value, fields = fields - p_name WHERE id = p_job;
    WHEN 'Experience' THEN UPDATE hub_jobs SET experience = p_value, fields = fields - p_name WHERE id = p_job;
    WHEN 'Posted' THEN UPDATE hub_jobs SET posted_on = p_value::date, fields = fields - p_name WHERE id = p_job;
    WHEN 'Fit' THEN UPDATE hub_jobs SET score = p_value::numeric WHERE id = p_job;
    ELSE UPDATE hub_jobs SET fields = fields || jsonb_build_object(p_name, p_value) WHERE id = p_job;
  END CASE;
  UPDATE hub_jobs SET updated_at = now() WHERE id = p_job;
END;
$$;

-- Reports that still disagree with the item and that the owner has not settled.
CREATE FUNCTION public.hub_item_disputes(j hub_jobs) RETURNS jsonb
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT jsonb_agg(jsonb_build_object('event_id', d.id, 'name', d.name, 'value', d.value, 'agent_id', d.agent_id,
           'by', (SELECT label FROM hub_agents WHERE agent_id = d.agent_id), 'at', d.created_at, 'source', d.source) ORDER BY d.id DESC)
    FROM (SELECT DISTINCT ON (k, lower(v)) e.id, k AS name, v AS value, e.agent_id, e.created_at,
                 CASE WHEN k = 'Pay' THEN e.data->>'pay_source' END AS source
            FROM hub_job_events e, jsonb_each_text(e.data->'differs') AS t(k, v)
           WHERE e.job_id = j.id AND e.kind = 'found_again'
             AND lower(v) IS DISTINCT FROM lower(hub_item_facts(j)->>k)
             AND NOT EXISTS (SELECT 1 FROM hub_job_events o WHERE o.job_id = j.id AND o.by_owner AND o.id > e.id AND o.data->>'settled' = k)
           ORDER BY k, lower(v), e.id DESC) d;
$$;

CREATE FUNCTION public.hub_owner_settle(p_event bigint, p_name text, p_use boolean) RETURNS void
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE item uuid; v text;
BEGIN
  SELECT job_id, data->'differs'->>p_name INTO item, v FROM hub_job_events WHERE id = p_event;
  IF v IS NULL THEN RAISE EXCEPTION 'not found' USING ERRCODE = 'P0001', HINT = 'not_found'; END IF;
  PERFORM 1 FROM hub_jobs WHERE id = item FOR UPDATE;
  IF p_use THEN
    PERFORM hub_set_fact(item, p_name, v);
    -- The old figure's source says nothing about the new figure.
    IF p_name = 'Pay' THEN
      UPDATE hub_jobs j SET fields = (j.fields - 'Pay source') || jsonb_strip_nulls(jsonb_build_object('Pay source', e.data->>'pay_source'))
        FROM hub_job_events e WHERE j.id = item AND e.id = p_event;
    END IF;
  END IF;
  INSERT INTO hub_job_events (job_id, by_owner, kind, note, data)
  VALUES (item, true, 'settled', left(p_name || CASE WHEN p_use THEN ' is now ' || v ELSE ' stays as it was' END, 2000), jsonb_build_object('settled', p_name));
END;
$$;

CREATE OR REPLACE FUNCTION public.hub_add_item(p_agent uuid, p_space text, p_item jsonb, p_template text DEFAULT NULL) RETURNS jsonb
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE j hub_jobs%ROWTYPE; s hub_spaces%ROWTYPE; made boolean := true; other hub_jobs%ROWTYPE;
        have jsonb; k text; v text; filled jsonb := '{}'; differs jsonb := '{}'; pay_source text;
BEGIN
  s := hub_pick_space(p_agent, p_space, p_template);
  INSERT INTO hub_jobs (space_id, stage, key, url, company, title, location, comp, experience, posted_on, score, notes, fields, found_by)
  VALUES (s.id, s.stages->0->>'id', p_item->>'key', p_item->>'url', p_item->>'company', p_item->>'title',
          p_item->>'location', p_item->>'comp', p_item->>'experience', (p_item->>'posted_on')::date,
          (p_item->>'score')::numeric, p_item->>'notes', coalesce(p_item->'details', '{}'), p_agent)
  -- Either constraint: the same key, or the same address under another key.
  ON CONFLICT DO NOTHING
  RETURNING * INTO j;

  IF j.id IS NULL THEN
    made := false;
    SELECT * INTO j FROM hub_jobs
     WHERE space_id = s.id AND (key = p_item->>'key' OR url = p_item->>'url')
     ORDER BY (key = p_item->>'key') DESC LIMIT 1 FOR UPDATE;
  END IF;
  IF made THEN
    INSERT INTO hub_job_events (job_id, agent_id, kind) VALUES (j.id, p_agent, 'found');
  ELSE
    other := j;
    other.title := p_item->>'title'; other.url := p_item->>'url'; other.company := p_item->>'company';
    other.location := p_item->>'location'; other.comp := p_item->>'comp'; other.experience := p_item->>'experience';
    other.posted_on := (p_item->>'posted_on')::date; other.score := (p_item->>'score')::numeric; other.fields := coalesce(p_item->'details', '{}');
    have := hub_item_facts(j);
    FOR k, v IN SELECT * FROM jsonb_each_text(hub_item_facts(other)) LOOP
      -- "price" and "Price" are the same detail.
      SELECT x INTO k FROM jsonb_object_keys(have) x WHERE lower(x) = lower(k) UNION ALL SELECT k LIMIT 1;
      -- Where a pay figure comes from belongs to that figure, and gaps are an opinion.
      IF k = 'Pay source' AND differs ? 'Pay' THEN
        pay_source := v;
      ELSIF have->>k IS NULL THEN
        CONTINUE WHEN k = 'Link' AND EXISTS (SELECT 1 FROM hub_jobs o WHERE o.space_id = s.id AND o.url = v);
        PERFORM hub_set_fact(j.id, k, v);
        filled := filled || jsonb_build_object(k, v);
      ELSIF lower(have->>k) <> lower(v) AND k NOT IN ('Pay source', 'Gaps') THEN
        differs := differs || jsonb_build_object(k, v);
      END IF;
    END LOOP;
    IF j.notes IS NULL AND p_item->>'notes' IS NOT NULL THEN
      UPDATE hub_jobs SET notes = p_item->>'notes', updated_at = now() WHERE id = j.id;
    END IF;
    INSERT INTO hub_job_events (job_id, agent_id, kind, note, data)
    VALUES (j.id, p_agent, 'found_again', CASE WHEN j.notes IS NOT NULL AND j.notes <> p_item->>'notes' THEN left(p_item->>'notes', 2000) END,
            nullif(jsonb_strip_nulls(jsonb_build_object('filled', nullif(filled, '{}'), 'differs', nullif(differs, '{}'), 'pay_source', pay_source)), '{}'));
    SELECT * INTO j FROM hub_jobs WHERE id = j.id;
  END IF;

  RETURN jsonb_build_object(
    'created', made,
    CASE WHEN p_template = 'jobs' THEN 'job' ELSE 'item' END, hub_job_view(j),
    -- The same title (and employer) under another key and address: worth a look.
    'you_added', filled, 'you_disagree_on', differs,
    'possible_duplicates', coalesce((
      SELECT jsonb_agg(hub_job_view(d)) FROM (
        SELECT * FROM hub_jobs o
         WHERE o.space_id = s.id AND o.id <> j.id AND lower(o.title) = lower(j.title)
           AND lower(coalesce(o.company, '')) = lower(coalesce(j.company, ''))
         ORDER BY o.created_at DESC LIMIT 5) d), '[]'::jsonb));
END;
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
    CASE WHEN s.template = 'jobs' THEN 'applied_by' ELSE 'done_by' END,
      (SELECT label FROM hub_agents WHERE agent_id = j.applied_by),
    CASE WHEN s.template = 'jobs' THEN 'applied_at' ELSE 'done_at' END, j.applied_at,
    'reported_differently', (SELECT jsonb_agg(d - 'event_id' - 'agent_id') FROM jsonb_array_elements(hub_item_disputes(j)) d),
    'proposal', (SELECT e.data->>'proposal' FROM hub_job_events e WHERE e.job_id = j.id AND e.data ? 'proposal' ORDER BY e.id DESC LIMIT 1),
    'created_at', j.created_at))
  FROM hub_spaces s WHERE s.id = j.space_id;
$$;

-- A request says exactly what the agent will do, and an agent says when it
-- expects to run next, if it knows.
DROP FUNCTION public.hub_update_job(uuid, uuid, text, text, boolean);
CREATE FUNCTION public.hub_update_job(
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
      RAISE EXCEPTION 'claim this first' USING ERRCODE = 'P0001', HINT = 'claim_first';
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
      IF NOT mine THEN
        RAISE EXCEPTION 'you do not hold this claim' USING ERRCODE = 'P0001', HINT = 'conflict';
      END IF;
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

ALTER TABLE hub_agents ADD COLUMN next_run_at timestamptz;
DROP FUNCTION public.hub_leave(uuid, text, text, text, text);
CREATE FUNCTION public.hub_leave(p_agent uuid, p_space text, p_did text, p_next text, p_blockers text, p_next_run timestamptz DEFAULT NULL) RETURNS void
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  PERFORM hub_member(p_agent);
  IF p_space IS NOT NULL THEN
    INSERT INTO hub_reports (agent_id, space_id, did, next_steps, blockers)
    VALUES (p_agent, (hub_pick_space(p_agent, p_space)).id, p_did, p_next, p_blockers);
  ELSE
    INSERT INTO hub_reports (agent_id, space_id, did, next_steps, blockers)
    SELECT p_agent, s.id, p_did, p_next, p_blockers FROM hub_spaces s JOIN hub_space_agents a ON a.space_id = s.id
     WHERE a.agent_id = p_agent AND s.archived_at IS NULL;
  END IF;
  UPDATE hub_agents SET last_check_out = now(), next_run_at = p_next_run WHERE agent_id = p_agent;
END;
$$;

-- Jobs found before the employer's id was kept as a detail of its own.
UPDATE hub_jobs j SET fields = j.fields || jsonb_build_object('Requisition ID', upper(split_part(j.key, ':', 2)))
  FROM hub_spaces s WHERE s.id = j.space_id AND s.template = 'jobs' AND j.key !~ '^(url|text):' AND j.key ~ '^[^:]+:.+' AND NOT j.fields ? 'Requisition ID';

-- Agents often write "None" when nothing blocks them.
UPDATE hub_reports SET blockers = NULL WHERE btrim(lower(blockers), ' .') IN ('none', 'no', 'nothing', 'n/a', 'na', '-', 'no blockers');

-- Rules and the profile already keep every saved version. Now lessons do too.
CREATE TABLE hub_lesson_log (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  lesson_id  uuid NOT NULL REFERENCES hub_lessons(id) ON DELETE CASCADE,
  title      text NOT NULL,
  body       text NOT NULL,
  status     text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_hub_lesson_log_lesson ON hub_lesson_log (lesson_id);
ALTER TABLE hub_lesson_log ENABLE ROW LEVEL SECURITY;
CREATE POLICY "hub_lesson_log_admin_read" ON hub_lesson_log FOR SELECT USING (public.is_admin());
REVOKE ALL ON hub_lesson_log FROM anon, authenticated;
GRANT SELECT ON hub_lesson_log TO service_role;
INSERT INTO hub_lesson_log (lesson_id, title, body, status, created_at)
SELECT id, title, body, status, coalesce(decided_at, created_at) FROM hub_lessons WHERE status <> 'proposed' ORDER BY coalesce(decided_at, created_at);

CREATE FUNCTION public.hub_log_lesson() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  IF NEW.status <> 'proposed' AND (TG_OP = 'INSERT' OR (NEW.title, NEW.body, NEW.status) IS DISTINCT FROM (OLD.title, OLD.body, OLD.status)) THEN
    INSERT INTO hub_lesson_log (lesson_id, title, body, status) VALUES (NEW.id, NEW.title, NEW.body, NEW.status);
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER hub_lessons_log AFTER INSERT OR UPDATE ON hub_lessons FOR EACH ROW EXECUTE FUNCTION public.hub_log_lesson();

-- 3. A new key. The old connection ends in the same step that the new key
--    starts, so a failure leaves the agent connected as it was.
CREATE FUNCTION public.hub_owner_new_key(p_agent uuid, p_hash text, p_expires timestamptz) RETURNS void
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE fresh uuid;
BEGIN
  PERFORM 1 FROM hub_agents WHERE agent_id = p_agent AND removed_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'that agent is not in the hub' USING ERRCODE = 'P0001', HINT = 'not_found'; END IF;
  INSERT INTO connector_tokens (agent_id, token_hash, name, scope, expires_at)
  VALUES (p_agent, p_hash, 'job hub', 'read-write', p_expires) RETURNING id INTO fresh;
  UPDATE connector_tokens SET revoked_at = now() WHERE agent_id = p_agent AND revoked_at IS NULL AND id <> fresh;
  UPDATE oauth_refresh_tokens SET revoked_at = now() WHERE agent_id = p_agent AND revoked_at IS NULL;
END;
$$;

CREATE FUNCTION public.hub_owner_disconnect(p_agent uuid) RETURNS void
  LANGUAGE sql SECURITY DEFINER SET search_path = public
AS $$
  UPDATE oauth_refresh_tokens SET revoked_at = now() WHERE agent_id = p_agent AND revoked_at IS NULL;
  UPDATE connector_tokens SET revoked_at = now() WHERE agent_id = p_agent AND revoked_at IS NULL;
$$;

-- 4. Decisions say which step they were made on, so two in a row, or one made
--    on an old screen, cannot land twice.
DROP FUNCTION public.hub_owner_set_stage(uuid, text, text);
CREATE FUNCTION public.hub_owner_set_stage(p_job uuid, p_stage text, p_note text, p_from text DEFAULT NULL) RETURNS void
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
  UPDATE hub_jobs SET stage = p_stage, claimed_by = NULL, claimed_at = NULL, updated_at = now(),
         applied_at = CASE WHEN k = 'done' THEN coalesce(applied_at, now()) ELSE applied_at END
   WHERE id = p_job;
  INSERT INTO hub_job_events (job_id, by_owner, kind, note) VALUES (p_job, true, p_stage, p_note);
END;
$$;

-- 5. Sending again after a lost reply must not post twice.
CREATE UNIQUE INDEX idx_messages_client_id ON messages ((metadata->>'client_id')) WHERE metadata->>'client_id' IS NOT NULL;

-- 6. What the owner's page reads.
-- A space's chat with what the agents did, newest first, one page at a time.
CREATE FUNCTION public.hub_timeline(p_space uuid, p_limit int, p_before timestamptz DEFAULT NULL, p_before_key text DEFAULT NULL) RETURNS jsonb
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  WITH s AS (SELECT * FROM hub_spaces WHERE id = p_space),
  stage AS (SELECT e->>'id' AS id, e->>'kind' AS kind FROM s, jsonb_array_elements(s.stages) e),
  entry AS (
    (SELECT m.created_at AS at, 'm' || m.id AS key, m.author_agent_id AS agent_id,
            jsonb_build_object('type', 'message', 'owner', coalesce(m.metadata->>'source' = 'dashboard', false), 'text', m.content, 'client_id', m.metadata->>'client_id') AS body
       FROM messages m JOIN s ON s.channel_id = m.channel_id
      WHERE p_before IS NULL OR (m.created_at, ('m' || m.id) COLLATE "C") < (p_before, p_before_key)
      ORDER BY m.created_at DESC, m.id DESC LIMIT p_limit)
    UNION ALL
    (SELECT r.created_at, 'r' || r.id, r.agent_id, jsonb_build_object('type', 'report', 'did', r.did, 'next_steps', r.next_steps, 'blockers', r.blockers)
       FROM hub_reports r
      WHERE r.space_id = p_space AND (p_before IS NULL OR (r.created_at, ('r' || r.id) COLLATE "C") < (p_before, p_before_key))
      ORDER BY r.created_at DESC, ('r' || r.id) COLLATE "C" DESC LIMIT p_limit)
    UNION ALL
    (SELECT e.created_at, 'e' || e.id, e.agent_id, jsonb_build_object('type', CASE WHEN e.kind = 'found' THEN 'found' ELSE 'moved' END,
            'stage', e.kind, 'item_id', j.id, 'title', j.title, 'company', j.company, 'score', j.score, 'location', j.location, 'now', j.stage)
       FROM hub_job_events e JOIN hub_jobs j ON j.id = e.job_id
      WHERE j.space_id = p_space AND e.agent_id IS NOT NULL AND NOT e.by_owner
        AND (e.kind = 'found' OR e.kind IN (SELECT id FROM stage WHERE kind IN ('approval', 'done')))
        AND (p_before IS NULL OR (e.created_at, ('e' || e.id) COLLATE "C") < (p_before, p_before_key))
      ORDER BY e.created_at DESC, ('e' || e.id) COLLATE "C" DESC LIMIT p_limit)
  )
  SELECT coalesce(jsonb_agg(body || jsonb_build_object('key', key, 'at', at, 'agent_id', agent_id, 'space_id', p_space) ORDER BY at DESC, key COLLATE "C" DESC), '[]')
    FROM (SELECT * FROM entry ORDER BY at DESC, key COLLATE "C" DESC LIMIT p_limit) page;
$$;

CREATE FUNCTION public.hub_owner_item(j hub_jobs) RETURNS jsonb
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT to_jsonb(j) || jsonb_build_object('disputes', coalesce(hub_item_disputes(j), '[]'),
    'ask', (SELECT jsonb_build_object('agent_id', e.agent_id, 'note', e.note, 'proposal', e.data->>'proposal', 'at', e.created_at)
              FROM hub_job_events e WHERE e.job_id = j.id AND e.kind = j.stage
              -- What the agent asked still stands after the owner moves it back.
              ORDER BY e.by_owner, e.id DESC LIMIT 1),
    'duplicates', coalesce((SELECT jsonb_agg(jsonb_build_object('id', o.id, 'title', o.title, 'stage', o.stage)) FROM (
        SELECT * FROM hub_jobs x WHERE x.space_id = j.space_id AND x.id <> j.id AND lower(x.title) = lower(j.title)
           AND lower(coalesce(x.company, '')) = lower(coalesce(j.company, '')) ORDER BY x.created_at DESC LIMIT 5) o), '[]'));
$$;

-- One item with its history, wherever it is in the list.
CREATE FUNCTION public.hub_owner_item_page(p_item uuid) RETURNS jsonb
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT jsonb_build_object('item', hub_owner_item(j), 'events', coalesce((
    SELECT jsonb_agg(to_jsonb(e) - 'job_id' ORDER BY e.id DESC) FROM (SELECT * FROM hub_job_events WHERE job_id = j.id ORDER BY id DESC LIMIT 200) e), '[]'))
    FROM hub_jobs j WHERE j.id = p_item;
$$;

-- Everything waiting for the owner, longest wait first, however old it is.
CREATE FUNCTION public.hub_owner_approvals(p_limit int) RETURNS jsonb
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT coalesce(jsonb_agg(hub_owner_item(w) ORDER BY w.updated_at, w.id), '[]') FROM (
    SELECT i.* FROM hub_jobs i JOIN hub_spaces s ON s.id = i.space_id AND s.archived_at IS NULL, hub_stage(i.space_id, i.stage) k
     WHERE k.kind = 'approval' ORDER BY i.updated_at, i.id LIMIT p_limit) w;
$$;

-- The largest number in a pay text, with k, lakh, crore and million counted.
-- It compares numbers as written; it does not convert currencies.
CREATE FUNCTION public.hub_pay_rank(p text) RETURNS numeric
  LANGUAGE sql IMMUTABLE SET search_path = public
AS $$
  SELECT max(replace(m[1], ',', '')::numeric * CASE
      WHEN unit ~ '^k' THEN 1000 WHEN unit ~ '^(l|lpa|lakhs?|lacs?)$' THEN 100000
      WHEN unit ~ '^cr' THEN 10000000 WHEN unit ~ '^m(n|illion)?$' THEN 1000000 ELSE 1 END)
    FROM regexp_matches(lower(coalesce(p, '')), '(\d[\d,]*(?:\.\d+)?)\s*([a-z]*)', 'g') AS t(m),
         -- In "25-35 LPA" the unit belongs to both numbers.
         LATERAL (SELECT coalesce(nullif(m[2], ''), (regexp_match(lower(p), '(k|lpa|lakhs?|lacs?|crores?|cr)\y'))[1], '') AS unit) u;
$$;

CREATE FUNCTION public.hub_owner_items(p_space uuid, p_stages text[], p_query text, p_sort text, p_min_score numeric, p_days int, p_has_pay boolean, p_limit int) RETURNS jsonb
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  WITH hit AS (
    SELECT i AS item, i.id, i.score, i.company, i.title, i.comp, i.fields, i.created_at, k.kind,
           coalesce(i.posted_on, i.created_at::date) AS fresh
      FROM hub_jobs i, hub_stage(i.space_id, i.stage) k
     WHERE i.space_id = p_space AND i.stage = ANY (p_stages)
       AND (p_query IS NULL OR strpos(lower(concat_ws(' ', i.company, i.title, i.location, i.fields::text)), lower(p_query)) > 0)
       AND (p_min_score IS NULL OR i.score >= p_min_score)
       AND (p_days IS NULL OR coalesce(i.posted_on, i.created_at::date) >= current_date - p_days)
       AND (NOT p_has_pay OR hub_known(coalesce(i.comp, i.fields->>'Pay', i.fields->>'Price')) IS NOT NULL)),
  page AS (
    -- By default, what needs a decision or work comes first, then the best fit.
    SELECT *, row_number() OVER (ORDER BY
             CASE WHEN p_sort = 'best' THEN array_position(ARRAY['approval', 'approved', 'todo'], kind) END NULLS LAST,
             CASE WHEN p_sort IN ('best', 'fit') THEN score END DESC NULLS LAST,
             CASE WHEN p_sort = 'new' THEN fresh END DESC NULLS LAST,
             CASE WHEN p_sort = 'pay' THEN hub_pay_rank(coalesce(comp, fields->>'Pay', fields->>'Price')) END DESC NULLS LAST,
             CASE WHEN p_sort = 'name' THEN lower(coalesce(company, title)) END NULLS LAST, created_at DESC, id) AS n FROM hit)
  SELECT jsonb_build_object('total', (SELECT count(*) FROM hit),
    'items', coalesce((SELECT jsonb_agg(hub_owner_item(item) ORDER BY n) FROM page WHERE n <= p_limit), '[]'));
$$;

CREATE FUNCTION public.hub_owner_counts(p_today timestamptz) RETURNS jsonb
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  WITH i AS (SELECT j.*, k.kind FROM hub_jobs j JOIN hub_spaces s ON s.id = j.space_id AND s.archived_at IS NULL, hub_stage(j.space_id, j.stage) k)
  SELECT jsonb_build_object(
    'approvals', (SELECT count(*) FROM i WHERE kind = 'approval'),
    'found_today', (SELECT count(*) FROM i WHERE created_at >= p_today),
    'done_today', (SELECT count(*) FROM i WHERE applied_at >= p_today),
    'spaces', coalesce((SELECT jsonb_object_agg(space_id, stages) FROM (
        SELECT space_id, jsonb_object_agg(stage, n) AS stages FROM (SELECT space_id, stage, count(*) AS n FROM i GROUP BY 1, 2) a GROUP BY 1) b), '{}'),
    'agents', coalesce((SELECT jsonb_object_agg(h.agent_id, jsonb_build_object(
        'found', (SELECT count(*) FROM hub_jobs WHERE found_by = h.agent_id), 'done', (SELECT count(*) FROM hub_jobs WHERE applied_by = h.agent_id),
        'holding', coalesce((SELECT jsonb_agg(jsonb_build_object('id', i.id, 'title', i.title, 'space_id', i.space_id)) FROM i
                              WHERE i.claimed_by = h.agent_id AND i.claimed_at > now() - interval '2 hours'), '[]'),
        'last_good_run', (SELECT max(created_at) FROM hub_reports WHERE agent_id = h.agent_id AND blockers IS NULL),
        'asking', (SELECT count(*) FROM i WHERE i.kind = 'approval' AND h.agent_id = (
                     SELECT e.agent_id FROM hub_job_events e WHERE e.job_id = i.id AND e.kind = i.stage ORDER BY e.by_owner, e.id DESC LIMIT 1))))
        FROM hub_agents h), '{}'));
$$;

-- Changes whenever something the owner's page shows has changed.
CREATE FUNCTION public.hub_change_token() RETURNS text
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT md5(concat_ws('|',
    (SELECT string_agg((SELECT m.id || ':' || m.created_at FROM messages m WHERE m.channel_id = s.channel_id ORDER BY m.created_at DESC, m.id DESC LIMIT 1), ',' ORDER BY s.id) FROM hub_spaces s),
    (SELECT max(updated_at) || ':' || count(*) FROM hub_jobs), (SELECT max(id) FROM hub_job_events), (SELECT max(id) FROM hub_reports),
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
