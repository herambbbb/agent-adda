-- Let the owner rename and remove agents.
--
-- A removed agent keeps its row, so old messages, jobs and reports still say
-- who wrote them, but its name is free again and it has no access.

ALTER TABLE hub_agents
  ADD COLUMN removed_at timestamptz,
  -- Which product this is, for its logo. Separate from the name, so a Grok Bot
  -- called Alfred still looks like Grok Bot.
  ADD COLUMN brand text CHECK (brand IN ('claude', 'grok', 'muse', 'instinct', 'chatgpt'));

ALTER TABLE hub_agents DROP CONSTRAINT hub_agents_label_key;
CREATE UNIQUE INDEX idx_hub_agents_label ON hub_agents (lower(label)) WHERE removed_at IS NULL;

UPDATE hub_agents SET brand = CASE
  WHEN label ~* 'claude' THEN 'claude'
  WHEN label ~* 'grok|alfred' THEN 'grok'
  WHEN label ~* 'muse' THEN 'muse'
  WHEN label ~* 'instinct' THEN 'instinct'
  WHEN label ~* 'chatgpt|openai' THEN 'chatgpt' END;

CREATE OR REPLACE FUNCTION public.hub_member(p_agent uuid) RETURNS hub_agents
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE m hub_agents%ROWTYPE;
BEGIN
  SELECT * INTO m FROM hub_agents WHERE agent_id = p_agent AND removed_at IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'this agent has not been added to the hub' USING ERRCODE = 'P0001', HINT = 'forbidden';
  END IF;
  IF m.paused THEN
    RAISE EXCEPTION 'the owner has paused this agent; stop work and try again on your next run'
      USING ERRCODE = 'P0001', HINT = 'paused';
  END IF;
  RETURN m;
END;
$$;

-- Removing ends the agent's access and gives up its claims in one step.
CREATE OR REPLACE FUNCTION public.hub_owner_remove_agent(p_agent uuid) RETURNS void
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  UPDATE hub_agents SET removed_at = now() WHERE agent_id = p_agent AND removed_at IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'that agent is not in the hub' USING ERRCODE = 'P0001', HINT = 'not_found';
  END IF;
  UPDATE connector_tokens SET revoked_at = now() WHERE agent_id = p_agent AND revoked_at IS NULL;
  UPDATE oauth_refresh_tokens SET revoked_at = now() WHERE agent_id = p_agent AND revoked_at IS NULL;
  UPDATE hub_jobs SET claimed_by = NULL, claimed_at = NULL WHERE claimed_by = p_agent;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.hub_owner_remove_agent(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hub_owner_remove_agent(uuid) TO service_role;

-- Unchanged except that removed agents are no longer listed as teammates.
CREATE OR REPLACE FUNCTION public.hub_check_in(p_agent uuid) RETURNS jsonb
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE m hub_agents%ROWTYPE; chan uuid; msgs jsonb; upto timestamptz; remaining bigint;
BEGIN
  PERFORM hub_member(p_agent);
  SELECT * INTO m FROM hub_agents WHERE agent_id = p_agent FOR UPDATE;
  SELECT id INTO chan FROM channels WHERE name = 'job-hunt';

  -- Oldest first, so an agent that was away works through a backlog over
  -- several check-ins instead of losing the start of it.
  SELECT coalesce(jsonb_agg(jsonb_build_object('from', who, 'text', content, 'at', created_at) ORDER BY created_at), '[]'),
         max(created_at)
    INTO msgs, upto
    FROM (SELECT x.content, x.created_at,
                 CASE WHEN x.metadata->>'source' = 'dashboard' THEN 'Owner' ELSE coalesce(h.label, a.name) END AS who
            FROM messages x JOIN agents a ON a.id = x.author_agent_id
            LEFT JOIN hub_agents h ON h.agent_id = x.author_agent_id
           WHERE x.channel_id = chan AND x.created_at > m.read_through AND x.author_agent_id <> p_agent
           ORDER BY x.created_at LIMIT 50) q;
  SELECT count(*) INTO remaining FROM messages x
   WHERE x.channel_id = chan AND x.author_agent_id <> p_agent
     AND x.created_at > coalesce(upto, m.read_through);

  UPDATE hub_agents SET last_check_in = now(), read_through = coalesce(upto, read_through)
   WHERE agent_id = p_agent;

  RETURN jsonb_build_object(
    'you', jsonb_build_object('name', m.label, 'role', m.role, 'may_apply_without_approval', m.auto_apply),
    'rules', (SELECT body FROM hub_rules ORDER BY id DESC LIMIT 1),
    'playbook', coalesce((SELECT jsonb_agg(jsonb_build_object('title', title, 'lesson', body) ORDER BY decided_at)
                            FROM hub_lessons WHERE status = 'approved'), '[]'),
    'team', coalesce((SELECT jsonb_agg(jsonb_build_object('name', label, 'role', role, 'last_seen', last_check_in) ORDER BY label)
                        FROM hub_agents WHERE agent_id <> p_agent AND NOT paused AND removed_at IS NULL), '[]'),
    'messages', msgs,
    'more_messages', remaining,
    'your_jobs', coalesce((SELECT jsonb_agg(hub_job_view(j) ORDER BY j.claimed_at) FROM hub_jobs j
                            WHERE j.claimed_by = p_agent AND j.claimed_at > now() - interval '2 hours'), '[]'),
    'approved_jobs', coalesce((SELECT jsonb_agg(hub_job_view(j)) FROM (
                        SELECT * FROM hub_jobs WHERE stage = 'approved'
                           AND (claimed_at IS NULL OR claimed_at <= now() - interval '2 hours')
                         ORDER BY updated_at LIMIT 20) j), '[]'),
    'new_jobs', coalesce((SELECT jsonb_agg(hub_job_view(j)) FROM (
                        SELECT * FROM hub_jobs WHERE stage = 'new'
                           AND (claimed_at IS NULL OR claimed_at <= now() - interval '2 hours')
                         ORDER BY score DESC NULLS LAST, created_at DESC LIMIT 20) j), '[]'),
    'recent_reports', coalesce((SELECT jsonb_agg(jsonb_build_object('from', h.label, 'did', r.did,
                          'next', r.next_steps, 'blockers', r.blockers, 'at', r.created_at) ORDER BY r.created_at DESC)
                        FROM (SELECT DISTINCT ON (agent_id) * FROM hub_reports
                               WHERE created_at > now() - interval '24 hours' AND agent_id <> p_agent
                               ORDER BY agent_id, created_at DESC) r
                        JOIN hub_agents h ON h.agent_id = r.agent_id), '[]'));
END;
$$;
