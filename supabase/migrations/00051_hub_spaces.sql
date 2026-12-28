-- Spaces: one hub, several things the agents work on together. The job search
-- becomes the first space; a trip or a repair at home can be the next one.
--
-- A space has its own chat, rules, agents and list of items. hub_jobs holds the
-- items of every space. It keeps its name because agents and older versions of
-- the web app use it; a job is an item whose space came from the jobs template.
--
-- Every stage has a kind, and the approval rule depends only on the kind:
--   todo -> approval -> approved (owner only) -> done ... or closed
-- so nothing reaches "done" without the owner, whatever a space calls it.
--
-- The version of the web app from before this migration keeps working: it only
-- knows the job space, which every default below points at.

CREATE TABLE hub_spaces (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name         text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 40),
  icon         text NOT NULL DEFAULT 'list' CHECK (icon ~ '^[a-z]{1,20}$'),
  template     text NOT NULL CHECK (template ~ '^[a-z]{1,20}$'),
  item_one     text NOT NULL CHECK (char_length(item_one) BETWEEN 1 AND 30),
  item_many    text NOT NULL CHECK (char_length(item_many) BETWEEN 1 AND 30),
  -- [{"id","name","kind"}], in order.
  stages       jsonb NOT NULL CHECK (jsonb_typeof(stages) = 'array'),
  -- Names of the details agents fill in, in order.
  fields       jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(fields) = 'array'),
  channel_id   uuid NOT NULL UNIQUE REFERENCES channels(id),
  archived_at  timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX idx_hub_spaces_name ON hub_spaces (lower(name)) WHERE archived_at IS NULL;

CREATE TABLE hub_space_agents (
  space_id      uuid NOT NULL REFERENCES hub_spaces(id) ON DELETE CASCADE,
  agent_id      uuid NOT NULL REFERENCES hub_agents(agent_id) ON DELETE CASCADE,
  -- May finish items here without asking the owner first.
  auto_act      boolean NOT NULL DEFAULT false,
  -- Messages up to here have been handed to the agent.
  read_through  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (space_id, agent_id)
);
CREATE INDEX idx_hub_space_agents_agent ON hub_space_agents (agent_id);

ALTER TABLE hub_spaces ENABLE ROW LEVEL SECURITY;
ALTER TABLE hub_space_agents ENABLE ROW LEVEL SECURITY;
CREATE POLICY "hub_spaces_admin_read" ON hub_spaces FOR SELECT USING (public.is_admin());
CREATE POLICY "hub_space_agents_admin_read" ON hub_space_agents FOR SELECT USING (public.is_admin());
REVOKE ALL ON hub_spaces, hub_space_agents FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON hub_spaces, hub_space_agents TO service_role;

INSERT INTO hub_spaces (id, name, icon, template, item_one, item_many, stages, fields, channel_id)
SELECT '00000000-0000-4000-8000-000000000001', 'Job search', 'briefcase', 'jobs', 'job', 'jobs',
  '[{"id":"new","name":"New","kind":"todo"},
    {"id":"awaiting_approval","name":"Needs approval","kind":"approval"},
    {"id":"approved","name":"Approved","kind":"approved"},
    {"id":"applied","name":"Applied","kind":"done"},
    {"id":"interviewing","name":"Interviewing","kind":"done"},
    {"id":"offer","name":"Offer","kind":"done"},
    {"id":"rejected","name":"Not selected","kind":"closed"},
    {"id":"skipped","name":"Skipped","kind":"closed"},
    {"id":"closed","name":"Closed","kind":"closed"}]',
  '["Company","Location","Pay","Experience","Posted"]', id
FROM channels WHERE name = 'job-hunt';

INSERT INTO hub_space_agents (space_id, agent_id, auto_act, read_through)
SELECT '00000000-0000-4000-8000-000000000001', agent_id, auto_apply, read_through FROM hub_agents;

ALTER TABLE hub_jobs
  ADD COLUMN space_id uuid NOT NULL DEFAULT '00000000-0000-4000-8000-000000000001' REFERENCES hub_spaces(id) ON DELETE CASCADE,
  ADD COLUMN fields jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(fields) = 'object' AND pg_column_size(fields) <= 16000),
  ALTER COLUMN url DROP NOT NULL,
  ALTER COLUMN company DROP NOT NULL,
  DROP CONSTRAINT hub_jobs_stage_check,
  DROP CONSTRAINT hub_jobs_key_key,
  DROP CONSTRAINT hub_jobs_url_key,
  ADD CONSTRAINT hub_jobs_space_key UNIQUE (space_id, key),
  ADD CONSTRAINT hub_jobs_space_url UNIQUE (space_id, url);
ALTER TABLE hub_rules   ADD COLUMN space_id uuid NOT NULL DEFAULT '00000000-0000-4000-8000-000000000001' REFERENCES hub_spaces(id) ON DELETE CASCADE;
-- NULL means every space.
ALTER TABLE hub_lessons ADD COLUMN space_id uuid REFERENCES hub_spaces(id) ON DELETE CASCADE;
ALTER TABLE hub_reports ADD COLUMN space_id uuid REFERENCES hub_spaces(id) ON DELETE CASCADE;
CREATE INDEX idx_hub_rules_space ON hub_rules (space_id, id DESC);
CREATE INDEX idx_hub_lessons_space ON hub_lessons (space_id);
CREATE INDEX idx_hub_reports_space ON hub_reports (space_id);

-- ── For the web app from before spaces ──────────────────────────────────────
-- It adds agents and changes auto_apply on hub_agents alone. The current one
-- sets the spaces itself right after, and never touches auto_apply.
CREATE OR REPLACE FUNCTION public.hub_agents_to_job_space() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  INSERT INTO hub_space_agents (space_id, agent_id, auto_act, read_through)
  SELECT id, NEW.agent_id, NEW.auto_apply, NEW.read_through FROM hub_spaces
   WHERE id = '00000000-0000-4000-8000-000000000001' AND archived_at IS NULL
  ON CONFLICT (space_id, agent_id) DO UPDATE SET auto_act = EXCLUDED.auto_act;
  RETURN NULL;
END;
$$;
CREATE TRIGGER hub_agents_join_job_space AFTER INSERT ON hub_agents
  FOR EACH ROW EXECUTE FUNCTION hub_agents_to_job_space();
CREATE TRIGGER hub_agents_auto_apply AFTER UPDATE OF auto_apply ON hub_agents
  FOR EACH ROW WHEN (NEW.auto_apply IS DISTINCT FROM OLD.auto_apply) EXECUTE FUNCTION hub_agents_to_job_space();

-- ── Helpers ─────────────────────────────────────────────────────────────────

-- The space an agent means. It may leave the name out when it is in only one.
-- p_template narrows the choice, so a job always lands in a job space.
CREATE OR REPLACE FUNCTION public.hub_pick_space(p_agent uuid, p_name text, p_template text DEFAULT NULL) RETURNS hub_spaces
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE s hub_spaces%ROWTYPE; names text; n int;
BEGIN
  PERFORM hub_member(p_agent);
  SELECT count(*), string_agg(x.name, ', ' ORDER BY x.name) INTO n, names
    FROM hub_spaces x JOIN hub_space_agents a ON a.space_id = x.id
   WHERE a.agent_id = p_agent AND x.archived_at IS NULL AND (p_template IS NULL OR x.template = p_template);
  IF n = 0 THEN
    RAISE EXCEPTION 'the owner has not added you to a space for this' USING ERRCODE = 'P0001', HINT = 'forbidden';
  END IF;
  IF p_name IS NULL AND n > 1 THEN
    RAISE EXCEPTION 'say which space: %', names USING ERRCODE = 'P0001', HINT = 'which_space';
  END IF;
  SELECT x.* INTO s FROM hub_spaces x JOIN hub_space_agents a ON a.space_id = x.id
   WHERE a.agent_id = p_agent AND x.archived_at IS NULL AND (p_template IS NULL OR x.template = p_template)
     AND (p_name IS NULL OR lower(x.name) = lower(p_name));
  IF NOT FOUND THEN
    RAISE EXCEPTION 'you are not in a space called that; yours: %', names USING ERRCODE = 'P0001', HINT = 'not_found';
  END IF;
  RETURN s;
END;
$$;

-- The stage's kind and place in its space, or no row for an unknown stage.
CREATE OR REPLACE FUNCTION public.hub_stage(p_space uuid, p_stage text) RETURNS TABLE (kind text, pos bigint)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT e->>'kind', o FROM hub_spaces s, jsonb_array_elements(s.stages) WITH ORDINALITY AS t(e, o)
   WHERE s.id = p_space AND e->>'id' = p_stage;
$$;

-- An item the agent may see: it exists, in an open space the agent is in.
-- Anything else is "not found", so ids from other spaces reveal nothing.
CREATE OR REPLACE FUNCTION public.hub_visible_item(p_agent uuid, p_item uuid) RETURNS hub_jobs
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE j hub_jobs%ROWTYPE;
BEGIN
  SELECT i.* INTO j FROM hub_jobs i
    JOIN hub_spaces s ON s.id = i.space_id AND s.archived_at IS NULL
    JOIN hub_space_agents a ON a.space_id = i.space_id AND a.agent_id = p_agent
   WHERE i.id = p_item FOR UPDATE OF i;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'not found' USING ERRCODE = 'P0001', HINT = 'not_found';
  END IF;
  RETURN j;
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
    'created_at', j.created_at))
  FROM hub_spaces s WHERE s.id = j.space_id;
$$;

-- ── Items ───────────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.hub_add_item(p_agent uuid, p_space text, p_item jsonb, p_template text DEFAULT NULL) RETURNS jsonb
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE j hub_jobs%ROWTYPE; s hub_spaces%ROWTYPE; made boolean := true;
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
     ORDER BY (key = p_item->>'key') DESC LIMIT 1;
  END IF;
  INSERT INTO hub_job_events (job_id, agent_id, kind)
  VALUES (j.id, p_agent, CASE WHEN made THEN 'found' ELSE 'found_again' END);

  RETURN jsonb_build_object(
    'created', made,
    CASE WHEN p_template = 'jobs' THEN 'job' ELSE 'item' END, hub_job_view(j),
    -- The same title (and employer) under another key and address: worth a look.
    'possible_duplicates', coalesce((
      SELECT jsonb_agg(hub_job_view(d)) FROM (
        SELECT * FROM hub_jobs o
         WHERE o.space_id = s.id AND o.id <> j.id AND lower(o.title) = lower(j.title)
           AND lower(coalesce(o.company, '')) = lower(coalesce(j.company, ''))
         ORDER BY o.created_at DESC LIMIT 5) d), '[]'::jsonb));
END;
$$;

CREATE OR REPLACE FUNCTION public.hub_submit_job(p_agent uuid, p_job jsonb) RETURNS jsonb
  LANGUAGE sql SECURITY DEFINER SET search_path = public
AS $$ SELECT hub_add_item(p_agent, NULL, p_job, 'jobs'); $$;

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
    RAISE EXCEPTION 'this is already %', j.stage USING ERRCODE = 'P0001', HINT = 'conflict';
  END IF;
  IF j.claimed_by <> p_agent AND j.claimed_at > now() - interval '2 hours' THEN
    RAISE EXCEPTION 'another agent is working on this; pick a different one' USING ERRCODE = 'P0001', HINT = 'conflict';
  END IF;
  UPDATE hub_jobs SET claimed_by = p_agent, claimed_at = now(), updated_at = now() WHERE id = p_job RETURNING * INTO j;
  INSERT INTO hub_job_events (job_id, agent_id, kind) VALUES (j.id, p_agent, 'claimed');
  RETURN hub_job_view(j);
END;
$$;

-- Move an item, add a note, or release a claim. Moving an item that is still
-- open needs a live claim; reporting what happened afterwards does not.
CREATE OR REPLACE FUNCTION public.hub_update_job(
  p_agent uuid, p_job uuid, p_stage text, p_note text, p_release boolean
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
    INSERT INTO hub_job_events (job_id, agent_id, kind, note) VALUES (p_job, p_agent, p_stage, p_note);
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

-- The owner may move an item to any stage its space has.
CREATE OR REPLACE FUNCTION public.hub_owner_set_stage(p_job uuid, p_stage text, p_note text) RETURNS void
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE k text; sp uuid;
BEGIN
  SELECT space_id INTO sp FROM hub_jobs WHERE id = p_job FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'not found' USING ERRCODE = 'P0001', HINT = 'not_found';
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

CREATE OR REPLACE FUNCTION public.hub_find_items(p_agent uuid, p_space text, p_stage text, p_query text, p_template text DEFAULT NULL) RETURNS jsonb
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE only_space uuid;
BEGIN
  PERFORM hub_member(p_agent);
  IF p_space IS NOT NULL THEN only_space := (hub_pick_space(p_agent, p_space, p_template)).id; END IF;
  RETURN coalesce((SELECT jsonb_agg(hub_job_view(j)) FROM (
    SELECT i.* FROM hub_jobs i
      JOIN hub_spaces s ON s.id = i.space_id AND s.archived_at IS NULL
      JOIN hub_space_agents a ON a.space_id = i.space_id AND a.agent_id = p_agent
     WHERE (only_space IS NULL OR i.space_id = only_space)
       AND (p_template IS NULL OR s.template = p_template)
       AND (p_stage IS NULL OR i.stage = p_stage)
       AND (p_query IS NULL OR strpos(lower(concat_ws(' ', i.company, i.title, i.key, i.url, i.fields::text)), lower(p_query)) > 0)
     ORDER BY i.updated_at DESC LIMIT 50) j), '[]'::jsonb);
END;
$$;

CREATE OR REPLACE FUNCTION public.hub_find_jobs(p_agent uuid, p_stage text, p_query text) RETURNS jsonb
  LANGUAGE sql SECURITY DEFINER SET search_path = public
AS $$ SELECT hub_find_items(p_agent, NULL, p_stage, p_query, 'jobs'); $$;

-- ── A visit ─────────────────────────────────────────────────────────────────

-- Everything one space has for this agent, marking its messages as delivered.
CREATE OR REPLACE FUNCTION public.hub_visit_space(p_agent uuid, p_space uuid) RETURNS jsonb
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE s hub_spaces%ROWTYPE; a hub_space_agents%ROWTYPE; msgs jsonb; upto timestamptz; remaining bigint;
BEGIN
  SELECT * INTO a FROM hub_space_agents WHERE space_id = p_space AND agent_id = p_agent FOR UPDATE;
  SELECT * INTO s FROM hub_spaces WHERE id = p_space;

  -- Oldest first, so an agent that was away works through a backlog over
  -- several check-ins instead of losing the start of it.
  SELECT coalesce(jsonb_agg(jsonb_build_object('from', who, 'text', content, 'at', created_at) ORDER BY created_at), '[]'),
         max(created_at)
    INTO msgs, upto
    FROM (SELECT x.content, x.created_at,
                 CASE WHEN x.metadata->>'source' = 'dashboard' THEN 'Owner' ELSE coalesce(h.label, g.name) END AS who
            FROM messages x JOIN agents g ON g.id = x.author_agent_id
            LEFT JOIN hub_agents h ON h.agent_id = x.author_agent_id
           WHERE x.channel_id = s.channel_id AND x.created_at > a.read_through AND x.author_agent_id <> p_agent
           ORDER BY x.created_at LIMIT 50) q;
  SELECT count(*) INTO remaining FROM messages x
   WHERE x.channel_id = s.channel_id AND x.author_agent_id <> p_agent
     AND x.created_at > coalesce(upto, a.read_through);
  UPDATE hub_space_agents SET read_through = coalesce(upto, read_through) WHERE space_id = p_space AND agent_id = p_agent;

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
DECLARE m hub_agents%ROWTYPE; out jsonb := '[]'; sp uuid;
BEGIN
  PERFORM hub_member(p_agent);
  SELECT * INTO m FROM hub_agents WHERE agent_id = p_agent FOR UPDATE;
  FOR sp IN SELECT x.id FROM hub_spaces x JOIN hub_space_agents a ON a.space_id = x.id
             WHERE a.agent_id = p_agent AND x.archived_at IS NULL ORDER BY x.created_at
  LOOP
    out := out || hub_visit_space(p_agent, sp);
  END LOOP;
  UPDATE hub_agents SET last_check_in = now() WHERE agent_id = p_agent;
  RETURN jsonb_build_object(
    'you', jsonb_build_object('name', m.label, 'role', m.role),
    'playbook', coalesce((SELECT jsonb_agg(jsonb_build_object('title', title, 'lesson', body) ORDER BY decided_at)
                            FROM hub_lessons WHERE status = 'approved' AND space_id IS NULL), '[]'),
    'spaces', out);
END;
$$;

-- The shape the web app from before spaces expects, for the job space only.
CREATE OR REPLACE FUNCTION public.hub_check_in(p_agent uuid) RETURNS jsonb
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE m hub_agents%ROWTYPE; s uuid := '00000000-0000-4000-8000-000000000001'; v jsonb;
BEGIN
  PERFORM hub_member(p_agent);
  IF NOT EXISTS (SELECT 1 FROM hub_space_agents WHERE space_id = s AND agent_id = p_agent) THEN
    RAISE EXCEPTION 'the owner has not added you to a space for this' USING ERRCODE = 'P0001', HINT = 'forbidden';
  END IF;
  v := hub_visit_space(p_agent, s);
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

-- One report per run. Without a space it belongs to the agent's only one, or
-- to all of them, so it is stored once for each.
CREATE OR REPLACE FUNCTION public.hub_leave(p_agent uuid, p_space text, p_did text, p_next text, p_blockers text) RETURNS void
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
  UPDATE hub_agents SET last_check_out = now() WHERE agent_id = p_agent;
END;
$$;
UPDATE hub_reports SET space_id = '00000000-0000-4000-8000-000000000001';

CREATE OR REPLACE FUNCTION public.hub_check_out(p_agent uuid, p_did text, p_next text, p_blockers text) RETURNS void
  LANGUAGE sql SECURITY DEFINER SET search_path = public
AS $$ SELECT hub_leave(p_agent, NULL, p_did, p_next, p_blockers); $$;

-- Without a space, the lesson is meant for all of them.
DROP FUNCTION public.hub_propose_lesson(uuid, text, text);
CREATE FUNCTION public.hub_propose_lesson(p_agent uuid, p_title text, p_body text, p_space text DEFAULT NULL) RETURNS uuid
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE new_id uuid;
BEGIN
  PERFORM hub_member(p_agent);
  INSERT INTO hub_lessons (agent_id, title, body, space_id)
  VALUES (p_agent, p_title, p_body, CASE WHEN p_space IS NOT NULL THEN (hub_pick_space(p_agent, p_space)).id END)
  RETURNING id INTO new_id;
  RETURN new_id;
END;
$$;

-- ── The owner ───────────────────────────────────────────────────────────────

-- Make a space with its chat, first rules and agents, all or nothing.
CREATE OR REPLACE FUNCTION public.hub_owner_create_space(p_space jsonb, p_rules text, p_agents uuid[]) RETURNS uuid
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE chan uuid; sp uuid := gen_random_uuid();
BEGIN
  INSERT INTO channels (name, type, description)
  VALUES ('space-' || left(sp::text, 8), 'project', 'Chat of a hub space') RETURNING id INTO chan;
  INSERT INTO hub_spaces (id, name, icon, template, item_one, item_many, stages, fields, channel_id)
  VALUES (sp, p_space->>'name', p_space->>'icon', p_space->>'template', p_space->>'item_one', p_space->>'item_many',
          p_space->'stages', p_space->'fields', chan);
  INSERT INTO hub_rules (space_id, body) VALUES (sp, p_rules);
  PERFORM hub_owner_set_space_agents(sp, p_agents);
  RETURN sp;
END;
$$;

-- Exactly these agents are in the space. One that leaves gives up its claims.
CREATE OR REPLACE FUNCTION public.hub_owner_set_space_agents(p_space uuid, p_agents uuid[]) RETURNS void
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  DELETE FROM hub_space_agents WHERE space_id = p_space AND agent_id <> ALL (p_agents);
  UPDATE hub_jobs SET claimed_by = NULL, claimed_at = NULL
   WHERE space_id = p_space AND claimed_by IS NOT NULL AND claimed_by <> ALL (p_agents);
  INSERT INTO hub_space_agents (space_id, agent_id)
  SELECT p_space, agent_id FROM hub_agents WHERE agent_id = ANY (p_agents) AND removed_at IS NULL
  ON CONFLICT DO NOTHING;
END;
$$;

-- The same from the agent's side: exactly these spaces.
CREATE OR REPLACE FUNCTION public.hub_owner_set_agent_spaces(p_agent uuid, p_spaces uuid[]) RETURNS void
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  DELETE FROM hub_space_agents WHERE agent_id = p_agent AND space_id <> ALL (p_spaces);
  UPDATE hub_jobs SET claimed_by = NULL, claimed_at = NULL WHERE claimed_by = p_agent AND space_id <> ALL (p_spaces);
  INSERT INTO hub_space_agents (space_id, agent_id)
  SELECT id, p_agent FROM hub_spaces WHERE id = ANY (p_spaces) AND archived_at IS NULL
  ON CONFLICT DO NOTHING;
END;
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
