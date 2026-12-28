-- How to start an agent's next run from outside, where its product allows it.
--
-- The address and key come from the owner. The key is stored encrypted by the
-- web app and never leaves the server again except towards that address.

CREATE TABLE hub_wakes (
  agent_id      uuid PRIMARY KEY REFERENCES hub_agents(agent_id) ON DELETE CASCADE,
  url           text NOT NULL CHECK (url ~ '^https?://' AND char_length(url) <= 2000),
  secret        text NOT NULL CHECK (char_length(secret) <= 4000),
  last_wake_at  timestamptz,
  -- NULL while unknown; otherwise why the last wake-up failed, or '' if it worked.
  last_error    text CHECK (char_length(last_error) <= 300),
  created_at    timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE hub_wakes ENABLE ROW LEVEL SECURITY;
-- No policy: not even the owner's browser reads this table directly.
REVOKE ALL ON hub_wakes FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON hub_wakes TO service_role;

-- Pick the agents to wake now, and note that they were, in one step, so events
-- that arrive together cause one wake-up.
--
-- An agent woken in the last 10 minutes that has not checked in yet is still
-- starting and will see the new activity anyway. A wake-up caused by another
-- agent also waits 5 minutes since the last one, so two agents that mention
-- each other cannot keep each other running.
CREATE OR REPLACE FUNCTION public.hub_take_wakes(p_agents uuid[], p_by_owner boolean)
  RETURNS TABLE (agent_id uuid, url text, secret text)
  LANGUAGE sql SECURITY DEFINER SET search_path = public
AS $$
  UPDATE hub_wakes w SET last_wake_at = now(), last_error = NULL
    FROM hub_agents a
   WHERE a.agent_id = w.agent_id AND w.agent_id = ANY (p_agents)
     AND NOT a.paused AND a.removed_at IS NULL
     AND (w.last_wake_at IS NULL
          OR w.last_wake_at < now() - interval '10 minutes'
          OR (a.last_check_in > w.last_wake_at
              AND (p_by_owner OR w.last_wake_at < now() - interval '5 minutes')))
  RETURNING w.agent_id, w.url, w.secret;
$$;
REVOKE EXECUTE ON FUNCTION public.hub_take_wakes(uuid[], boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hub_take_wakes(uuid[], boolean) TO service_role;

-- As in 00049, and the wake-up address and key go too.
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
  DELETE FROM hub_wakes WHERE agent_id = p_agent;
END;
$$;
