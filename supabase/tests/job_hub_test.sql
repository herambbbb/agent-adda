-- Checks for 00045_job_hub.sql. Run it on an empty test database:
--   psql -v ON_ERROR_STOP=1 -f supabase/tests/job_hub_test.sql
BEGIN;
INSERT INTO agents (name) VALUES ('t-grok'), ('t-muse'), ('t-out');
CREATE FUNCTION pg_temp.a(n text) RETURNS uuid LANGUAGE sql AS $$ SELECT id FROM agents WHERE name = n $$;
INSERT INTO hub_agents (agent_id, label, read_through) VALUES
  (pg_temp.a('t-grok'), 'T Grok', now() - interval '1 day'), (pg_temp.a('t-muse'), 'T Muse', now() - interval '1 day');
CREATE FUNCTION pg_temp.expect(sql text, want text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE got text;
BEGIN
  BEGIN EXECUTE sql;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS got = PG_EXCEPTION_HINT;
    IF got IS DISTINCT FROM want THEN RAISE EXCEPTION 'wanted %, got % (%)', want, got, SQLERRM; END IF;
    RETURN;
  END;
  RAISE EXCEPTION 'should have failed with %: %', want, sql;
END $$;
CREATE FUNCTION pg_temp.ok(c boolean, what text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF c IS NOT TRUE THEN RAISE EXCEPTION 'failed: %', what; END IF; END $$;
CREATE TEMP TABLE r (k text PRIMARY KEY, v jsonb);

INSERT INTO r SELECT 'a', hub_submit_job(pg_temp.a('t-grok'), '{"key":"acme:1","url":"https://acme.test/1","company":"Acme","title":"SDET"}');
INSERT INTO r SELECT 'b', hub_submit_job(pg_temp.a('t-muse'), '{"key":"acme:1","url":"https://acme.test/other","company":"Acme","title":"SDET"}');
INSERT INTO r SELECT 'c', hub_submit_job(pg_temp.a('t-muse'), '{"key":"acme:x","url":"https://acme.test/1","company":"Acme","title":"SDET"}');
INSERT INTO r SELECT 'd', hub_submit_job(pg_temp.a('t-muse'), '{"key":"acme:2","url":"https://acme.test/2","company":"ACME","title":"sdet"}');
SELECT pg_temp.ok((SELECT (v->>'created')::boolean FROM r WHERE k='a'), 'first submit creates');
SELECT pg_temp.ok((SELECT NOT (v->>'created')::boolean FROM r WHERE k='b'), 'same key is a duplicate');
SELECT pg_temp.ok((SELECT NOT (v->>'created')::boolean FROM r WHERE k='c'), 'same address is a duplicate');
SELECT pg_temp.ok((SELECT jsonb_array_length(v->'possible_duplicates') = 1 FROM r WHERE k='d'), 'same company and title flagged');
CREATE FUNCTION pg_temp.j(x text) RETURNS uuid LANGUAGE sql AS $$ SELECT (v->'job'->>'id')::uuid FROM r WHERE k = x $$;

SELECT pg_temp.expect(format('SELECT hub_submit_job(%L, ''{}'')', pg_temp.a('t-out')), 'forbidden');
SELECT pg_temp.expect(format('SELECT hub_check_in(%L)', pg_temp.a('t-out')), 'forbidden');
SELECT pg_temp.expect(format('SELECT hub_update_job(%L,%L,''awaiting_approval'',null,false)', pg_temp.a('t-grok'), pg_temp.j('a')), 'claim_first');
SELECT hub_claim_job(pg_temp.a('t-grok'), pg_temp.j('a'));
SELECT pg_temp.expect(format('SELECT hub_claim_job(%L,%L)', pg_temp.a('t-muse'), pg_temp.j('a')), 'conflict');
SELECT pg_temp.expect(format('SELECT hub_update_job(%L,%L,''applied'',null,false)', pg_temp.a('t-grok'), pg_temp.j('a')), 'needs_approval');
SELECT pg_temp.expect(format('SELECT hub_update_job(%L,%L,''approved'',null,false)', pg_temp.a('t-grok'), pg_temp.j('a')), 'forbidden');
SELECT hub_update_job(pg_temp.a('t-grok'), pg_temp.j('a'), 'awaiting_approval', 'good fit', false);
SELECT hub_claim_job(pg_temp.a('t-muse'), pg_temp.j('a'));
SELECT pg_temp.expect(format('SELECT hub_update_job(%L,%L,''applied'',null,false)', pg_temp.a('t-muse'), pg_temp.j('a')), 'needs_approval');
SELECT hub_owner_set_stage(pg_temp.j('a'), 'approved', null);
SELECT pg_temp.ok(jsonb_array_length(hub_check_in(pg_temp.a('t-grok'))->'approved_jobs') = 1, 'approved job offered');
SELECT hub_claim_job(pg_temp.a('t-grok'), pg_temp.j('a'));
SELECT hub_update_job(pg_temp.a('t-grok'), pg_temp.j('a'), 'applied', 'careers site', false);
SELECT pg_temp.ok((SELECT applied_by = pg_temp.a('t-grok') FROM hub_jobs WHERE id = pg_temp.j('a')), 'applied_by kept');
SELECT pg_temp.expect(format('SELECT hub_claim_job(%L,%L)', pg_temp.a('t-muse'), pg_temp.j('a')), 'conflict');
SELECT hub_update_job(pg_temp.a('t-muse'), pg_temp.j('a'), 'interviewing', 'email', false);

-- A lapsed claim can be taken, and the old holder can no longer act on it.
SELECT hub_claim_job(pg_temp.a('t-grok'), pg_temp.j('d'));
UPDATE hub_jobs SET claimed_at = now() - interval '3 hours' WHERE id = pg_temp.j('d');
SELECT pg_temp.expect(format('SELECT hub_update_job(%L,%L,''skipped'',null,false)', pg_temp.a('t-grok'), pg_temp.j('d')), 'claim_first');
SELECT hub_claim_job(pg_temp.a('t-muse'), pg_temp.j('d'));
UPDATE hub_agents SET auto_apply = true WHERE agent_id = pg_temp.a('t-muse');
SELECT hub_update_job(pg_temp.a('t-muse'), pg_temp.j('d'), 'applied', null, false);

-- Messages: each is delivered once, never your own, and a backlog is not lost.
INSERT INTO messages (channel_id, author_agent_id, content, created_at)
SELECT (SELECT id FROM channels WHERE name='job-hunt'), pg_temp.a('t-muse'), 'm' || g, now() - interval '1 hour' + g * interval '1 second'
  FROM generate_series(1, 60) g;
INSERT INTO r SELECT 'in1', hub_check_in(pg_temp.a('t-grok'));
INSERT INTO r SELECT 'in2', hub_check_in(pg_temp.a('t-grok'));
SELECT pg_temp.ok((SELECT jsonb_array_length(v->'messages') = 50 AND v->>'more_messages' = '10' AND v->'messages'->0->>'text' = 'm1' FROM r WHERE k='in1'), 'first 50, oldest first');
SELECT pg_temp.ok((SELECT jsonb_array_length(v->'messages') = 10 AND v->>'more_messages' = '0' FROM r WHERE k='in2'), 'then the rest');
SELECT pg_temp.ok(jsonb_array_length(hub_check_in(pg_temp.a('t-muse'))->'messages') = 0, 'own messages are not echoed');

-- Lessons reach agents only once approved.
SELECT hub_propose_lesson(pg_temp.a('t-muse'), 'Tip', 'Check the id');
SELECT pg_temp.ok(jsonb_array_length(hub_check_in(pg_temp.a('t-grok'))->'playbook') = 0, 'proposal is not in the playbook');
UPDATE hub_lessons SET status = 'approved', decided_at = now() WHERE title = 'Tip';
SELECT pg_temp.ok(jsonb_array_length(hub_check_in(pg_temp.a('t-grok'))->'playbook') = 1, 'approved lesson is');
SELECT hub_check_out(pg_temp.a('t-muse'), 'scanned', null, null);
SELECT pg_temp.ok(jsonb_array_length(hub_check_in(pg_temp.a('t-grok'))->'recent_reports') = 1, 'report reaches the others');
UPDATE hub_agents SET paused = true WHERE agent_id = pg_temp.a('t-grok');
SELECT pg_temp.expect(format('SELECT hub_check_in(%L)', pg_temp.a('t-grok')), 'paused');

-- No direct access for browser roles.
SELECT pg_temp.ok(NOT has_function_privilege('anon', 'hub_check_in(uuid)', 'execute')
  AND NOT has_function_privilege('authenticated', 'hub_owner_set_stage(uuid,text,text,text,text)', 'execute'), 'functions are server-only');
SELECT 'job hub: all checks passed' AS result;
ROLLBACK;
