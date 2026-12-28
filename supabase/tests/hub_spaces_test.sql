-- Checks for 00051_hub_spaces.sql. Run it on an empty test database:
--   psql -v ON_ERROR_STOP=1 -f supabase/tests/hub_spaces_test.sql
BEGIN;
INSERT INTO agents (name) VALUES ('t-one'), ('t-two'), ('t-old');
CREATE FUNCTION pg_temp.a(n text) RETURNS uuid LANGUAGE sql AS $$ SELECT id FROM agents WHERE name = n $$;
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
INSERT INTO hub_agents (agent_id, label) VALUES (pg_temp.a('t-one'), 'T One'), (pg_temp.a('t-two'), 'T Two');
CREATE FUNCTION pg_temp.id(x text) RETURNS uuid LANGUAGE sql AS $$ SELECT (v->'item'->>'id')::uuid FROM r WHERE k = x $$;
CREATE TEMP TABLE sp (id uuid);
INSERT INTO sp SELECT hub_owner_create_space('{"name":"T Goa trip","icon":"plane","template":"trip","item_one":"option","item_many":"options",
  "stages":[{"id":"idea","name":"Idea","kind":"todo"},{"id":"ask","name":"Needs approval","kind":"approval"},{"id":"ok","name":"Approved","kind":"approved"},
            {"id":"booked","name":"Booked","kind":"done"},{"id":"paid","name":"Paid","kind":"done"},{"id":"dropped","name":"Dropped","kind":"closed"}],
  "fields":["Dates","Price"]}', 'Trip rules', ARRAY[pg_temp.a('t-one')]);

-- An agent in two spaces has to say which; in one it does not.
SELECT pg_temp.expect(format('SELECT hub_add_item(%L, NULL, ''{"key":"k","title":"x"}'')', pg_temp.a('t-one')), 'which_space');
SELECT pg_temp.ok((hub_pick_space(pg_temp.a('t-two'), NULL)).name = 'Job search', 'only space is assumed');
INSERT INTO r SELECT 'i', hub_add_item(pg_temp.a('t-one'), 't goa TRIP', '{"key":"text:beach","title":"Beach stay","details":{"Price":"4000"}}');
SELECT pg_temp.ok((SELECT v->'item'->>'stage' = 'idea' AND v->'item'->'details'->>'Price' = '4000' FROM r WHERE k = 'i'), 'starts in the first stage');
-- A job still finds the job space by itself, and the same address may be in both.
INSERT INTO r SELECT 'j', hub_submit_job(pg_temp.a('t-one'), '{"key":"t:1","url":"https://t.test/1","company":"T","title":"SDET"}');
INSERT INTO r SELECT 'u', hub_add_item(pg_temp.a('t-one'), 'T Goa trip', '{"key":"t:1","url":"https://t.test/1","title":"Same link"}');
SELECT pg_temp.ok((SELECT (v->>'created')::boolean AND v->'job'->>'space' = 'Job search' FROM r WHERE k = 'j'), 'job in job space');
SELECT pg_temp.ok((SELECT (v->>'created')::boolean FROM r WHERE k = 'u'), 'duplicates are per space');

-- An agent outside the space can neither see nor touch it.
SELECT pg_temp.expect(format('SELECT hub_claim_job(%L,%L)', pg_temp.a('t-two'), pg_temp.id('i')), 'not_found');
SELECT pg_temp.expect(format('SELECT hub_update_job(%L,%L,NULL,''note'',false)', pg_temp.a('t-two'), pg_temp.id('i')), 'not_found');
SELECT pg_temp.expect(format('SELECT hub_find_items(%L,''T Goa trip'',NULL,NULL)', pg_temp.a('t-two')), 'not_found');
SELECT pg_temp.ok(hub_find_items(pg_temp.a('t-two'), NULL, NULL, 'Beach') = '[]', 'search stays inside');
SELECT pg_temp.ok(jsonb_array_length(hub_find_items(pg_temp.a('t-one'), NULL, NULL, 'Beach')) = 1, 'member finds it');
SELECT pg_temp.ok(hub_find_jobs(pg_temp.a('t-one'), NULL, 'Beach') = '[]', 'job search shows only jobs');
SELECT pg_temp.ok(NOT hub_visit(pg_temp.a('t-two'))::text LIKE '%Goa%', 'not told about it');

-- The approval rule holds whatever the stages are called.
SELECT hub_claim_job(pg_temp.a('t-one'), pg_temp.id('i'));
SELECT pg_temp.expect(format('SELECT hub_update_job(%L,%L,''booked'',NULL,false)', pg_temp.a('t-one'), pg_temp.id('i')), 'needs_approval');
SELECT pg_temp.expect(format('SELECT hub_update_job(%L,%L,''paid'',NULL,false)', pg_temp.a('t-one'), pg_temp.id('i')), 'needs_approval');
SELECT pg_temp.expect(format('SELECT hub_update_job(%L,%L,''ok'',NULL,false)', pg_temp.a('t-one'), pg_temp.id('i')), 'forbidden');
SELECT pg_temp.expect(format('SELECT hub_update_job(%L,%L,''applied'',NULL,false)', pg_temp.a('t-one'), pg_temp.id('i')), 'conflict');
SELECT hub_update_job(pg_temp.a('t-one'), pg_temp.id('i'), 'ask', 'cheap', false);
SELECT hub_owner_set_stage(pg_temp.id('i'), 'ok', NULL);
SELECT pg_temp.expect(format('SELECT hub_owner_set_stage(%L,''applied'',NULL)', pg_temp.id('i')), 'conflict');
SELECT hub_claim_job(pg_temp.a('t-one'), pg_temp.id('i'));
SELECT pg_temp.expect(format('SELECT hub_update_job(%L,%L,''paid'',NULL,false)', pg_temp.a('t-one'), pg_temp.id('i')), 'conflict');
SELECT hub_update_job(pg_temp.a('t-one'), pg_temp.id('i'), 'booked', NULL, false);
SELECT hub_update_job(pg_temp.a('t-one'), pg_temp.id('i'), 'paid', NULL, false);
SELECT pg_temp.expect(format('SELECT hub_update_job(%L,%L,''booked'',NULL,false)', pg_temp.a('t-one'), pg_temp.id('i')), 'conflict');
SELECT pg_temp.ok((SELECT applied_by = pg_temp.a('t-one') FROM hub_jobs WHERE id = pg_temp.id('i')), 'who did it is kept');

-- Acting without approval is granted per space.
UPDATE hub_space_agents SET auto_act = true WHERE agent_id = pg_temp.a('t-one') AND space_id <> (SELECT id FROM sp);
SELECT hub_claim_job(pg_temp.a('t-one'), pg_temp.id('u'));
SELECT pg_temp.expect(format('SELECT hub_update_job(%L,%L,''booked'',NULL,false)', pg_temp.a('t-one'), pg_temp.id('u')), 'needs_approval');

-- Rules, lessons and messages reach only their own space.
INSERT INTO hub_lessons (title, body, status, space_id) VALUES ('T all', 'x', 'approved', NULL), ('T trip', 'x', 'approved', (SELECT id FROM sp));
INSERT INTO messages (channel_id, author_agent_id, content, created_at)
SELECT channel_id, pg_temp.a('t-two'), 'T trip talk', now() + interval '1 second' FROM hub_spaces WHERE id = (SELECT id FROM sp);
INSERT INTO r SELECT 'v', hub_visit(pg_temp.a('t-one'));
CREATE FUNCTION pg_temp.s(n text) RETURNS jsonb LANGUAGE sql AS $$ SELECT e FROM r, jsonb_array_elements(v->'spaces') e WHERE k = 'v' AND e->>'space' = n $$;
SELECT pg_temp.ok(pg_temp.s('T Goa trip')->>'rules' = 'Trip rules' AND pg_temp.s('Job search')->>'rules' <> 'Trip rules', 'own rules');
SELECT pg_temp.ok((SELECT v->'playbook' @> '[{"title":"T all"}]' AND NOT v->'playbook' @> '[{"title":"T trip"}]' FROM r WHERE k = 'v'), 'general lessons once');
SELECT pg_temp.ok(pg_temp.s('T Goa trip')->'playbook' @> '[{"title":"T trip"}]', 'space lesson in its space');
SELECT pg_temp.ok(pg_temp.s('T Goa trip')->'messages' @> '[{"text":"T trip talk"}]' AND NOT pg_temp.s('Job search')::text LIKE '%trip talk%', 'own chat');
SELECT hub_ack(pg_temp.a('t-one'));
SELECT pg_temp.ok(hub_visit(pg_temp.a('t-one'))->'spaces'->1->'messages' = '[]', 'delivered once');

-- A report without a space goes to each of the agent's spaces.
SELECT hub_leave(pg_temp.a('t-one'), NULL, 'T did', NULL, NULL);
SELECT hub_leave(pg_temp.a('t-one'), 'T Goa trip', 'T trip only', NULL, NULL);
SELECT pg_temp.ok((SELECT count(*) = 2 FROM hub_reports WHERE did = 'T did') AND (SELECT count(*) = 1 FROM hub_reports WHERE did = 'T trip only'), 'reports');

-- Leaving a space gives up the claims in it; archiving hides it.
SELECT hub_owner_set_space_agents((SELECT id FROM sp), ARRAY[pg_temp.a('t-two')]);
SELECT pg_temp.ok((SELECT claimed_by IS NULL FROM hub_jobs WHERE id = pg_temp.id('u')), 'claim given up');
SELECT hub_claim_job(pg_temp.a('t-two'), pg_temp.id('u'));
UPDATE hub_spaces SET archived_at = now() WHERE id = (SELECT id FROM sp);
SELECT pg_temp.expect(format('SELECT hub_claim_job(%L,%L)', pg_temp.a('t-two'), pg_temp.id('u')), 'not_found');
SELECT pg_temp.ok(NOT hub_visit(pg_temp.a('t-two'))::text LIKE '%Goa%', 'archived space is quiet');
SELECT hub_owner_set_agent_spaces(pg_temp.a('t-two'), '{}');
SELECT pg_temp.expect(format('SELECT hub_submit_job(%L, ''{}'')', pg_temp.a('t-two')), 'forbidden');
SELECT pg_temp.ok(hub_visit(pg_temp.a('t-two'))->'spaces' = '[]', 'no spaces is not an error');

-- The web app from before spaces: adds an agent, then allows and forbids it.
INSERT INTO hub_agents (agent_id, label) VALUES (pg_temp.a('t-old'), 'T Old');
UPDATE hub_agents SET auto_apply = true WHERE agent_id = pg_temp.a('t-old');
SELECT pg_temp.ok((hub_check_in(pg_temp.a('t-old'))->'you'->>'may_apply_without_approval')::boolean, 'old switch on');
UPDATE hub_agents SET auto_apply = false WHERE agent_id = pg_temp.a('t-old');
SELECT pg_temp.ok(NOT (hub_check_in(pg_temp.a('t-old'))->'you'->>'may_apply_without_approval')::boolean, 'old switch off');

SELECT 'hub spaces: all checks passed';
ROLLBACK;
