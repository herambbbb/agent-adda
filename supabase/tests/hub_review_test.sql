-- Checks for 00052_hub_review.sql. Run it on an empty test database:
--   psql -v ON_ERROR_STOP=1 -f supabase/tests/hub_review_test.sql
BEGIN;
INSERT INTO agents (name) VALUES ('t-one'), ('t-two');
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
CREATE TEMP TABLE sp AS SELECT id, channel_id FROM hub_spaces WHERE template = 'jobs';
INSERT INTO hub_agents (agent_id, label) VALUES (pg_temp.a('t-one'), 'T One'), (pg_temp.a('t-two'), 'T Two');
CREATE FUNCTION pg_temp.msgs(x text) RETURNS jsonb LANGUAGE sql AS $$ SELECT v->'spaces'->0->'messages' FROM r WHERE k = x $$;

-- 60 messages at the same instant: none may be skipped at the page break.
INSERT INTO messages (channel_id, author_agent_id, content, created_at)
SELECT channel_id, pg_temp.a('t-two'), 'T m' || n, now() + interval '1 second' FROM sp, generate_series(1, 60) n;
INSERT INTO r SELECT 'lost', hub_visit(pg_temp.a('t-one'));
INSERT INTO r SELECT 'again', hub_visit(pg_temp.a('t-one'));
SELECT pg_temp.ok(jsonb_array_length(pg_temp.msgs('lost')) = 50, 'first page');
SELECT pg_temp.ok((SELECT jsonb_agg(m->'text') FROM jsonb_array_elements(pg_temp.msgs('lost')) m) = (SELECT jsonb_agg(m->'text') FROM jsonb_array_elements(pg_temp.msgs('again')) m), 'a lost reply is sent again');
SELECT pg_temp.ok((SELECT bool_and((m->>'sent_to_you_before')::boolean) FROM jsonb_array_elements(pg_temp.msgs('again')) m) AND NOT pg_temp.msgs('lost')::text LIKE '%sent_to_you_before%', 'and marked as a repeat');
SELECT hub_ack(pg_temp.a('t-one'), (SELECT (v->>'receipt')::uuid FROM r WHERE k = 'lost'));
SELECT pg_temp.ok((SELECT offered_at IS NOT NULL FROM hub_space_agents WHERE agent_id = pg_temp.a('t-one')), 'an old receipt does nothing');
SELECT hub_ack(pg_temp.a('t-one'), (SELECT (v->>'receipt')::uuid FROM r WHERE k = 'again'));
INSERT INTO r SELECT 'rest', hub_visit(pg_temp.a('t-one'));
SELECT pg_temp.ok((SELECT count(DISTINCT m->>'text') = 60 FROM (SELECT jsonb_array_elements(pg_temp.msgs('again')) m UNION ALL SELECT jsonb_array_elements(pg_temp.msgs('rest'))) x), 'all 60 arrive');
SELECT hub_ack(pg_temp.a('t-one'));
SELECT pg_temp.ok(hub_visit(pg_temp.a('t-one'))->'spaces'->0->'messages' = '[]', 'then none');

-- The site from before receipts still reads each message once.
SELECT pg_temp.ok(jsonb_array_length(hub_check_in(pg_temp.a('t-two'))->'messages') = 0, 'own messages are not sent back');
INSERT INTO messages (channel_id, author_agent_id, content, created_at) SELECT channel_id, pg_temp.a('t-one'), 'T old', now() + interval '2 seconds' FROM sp;
SELECT pg_temp.ok(jsonb_array_length(hub_check_in(pg_temp.a('t-two'))->'messages') = 1 AND jsonb_array_length(hub_check_in(pg_temp.a('t-two'))->'messages') = 0, 'old check-in');

-- A second find fills the gaps, keeps disagreements, and moves nothing.
INSERT INTO r SELECT 'j', hub_submit_job(pg_temp.a('t-one'), '{"key":"t:1","url":"https://t.test/1","company":"T","title":"SDET","comp":"not shown","location":"Pune","notes":"first"}');
CREATE TEMP TABLE job AS SELECT (v->'job'->>'id')::uuid AS id FROM r WHERE k = 'j';
SELECT hub_owner_set_stage(id, 'approved', NULL) FROM job;
INSERT INTO r SELECT 'j2', hub_submit_job(pg_temp.a('t-two'), '{"key":"t:1","url":"https://t.test/1","company":"t","title":"SDET","comp":"30 LPA","location":"Remote","notes":"second"}');
SELECT pg_temp.ok((SELECT comp = '30 LPA' AND location = 'Pune' AND stage = 'approved' AND notes = 'first' FROM hub_jobs JOIN job USING (id)), 'gap filled, rest kept');
SELECT pg_temp.ok((SELECT v->'you_added' = '{"Pay":"30 LPA"}' AND v->'you_disagree_on' = '{"Location":"Remote"}' FROM r WHERE k = 'j2'), 'agent is told');
SELECT pg_temp.ok((SELECT d->0->>'name' = 'Location' AND d->0->>'by' = 'T Two' AND jsonb_array_length(d) = 1 FROM (SELECT hub_item_disputes(j) d FROM hub_jobs j JOIN job USING (id)) x), 'with who said it');
SELECT hub_owner_settle((d->0->>'event_id')::bigint, 'Location', true) FROM (SELECT hub_item_disputes(j) d FROM hub_jobs j JOIN job USING (id)) x;
SELECT pg_temp.ok((SELECT location = 'Remote' AND hub_item_disputes(j) IS NULL AND stage = 'approved' FROM hub_jobs j JOIN job USING (id)), 'owner took it');
SELECT hub_submit_job(pg_temp.a('t-one'), '{"key":"t:1","url":"https://t.test/1","company":"T","title":"SDET","location":"Pune"}');
SELECT hub_owner_settle((d->0->>'event_id')::bigint, 'Location', false) FROM (SELECT hub_item_disputes(j) d FROM hub_jobs j JOIN job USING (id)) x;
SELECT pg_temp.ok((SELECT location = 'Remote' AND hub_item_disputes(j) IS NULL FROM hub_jobs j JOIN job USING (id)), 'owner kept it');

-- A decision made on an old screen is refused.
SELECT pg_temp.expect((SELECT format('SELECT hub_owner_set_stage(%L, ''skipped'', NULL, ''awaiting_approval'')', id) FROM job), 'conflict');

-- A new key that cannot be saved leaves the old one working.
SELECT hub_owner_new_key(pg_temp.a('t-one'), 'h1', now() + interval '1 day');
SELECT hub_owner_new_key(pg_temp.a('t-two'), 'h2', now() + interval '1 day');
SELECT pg_temp.expect(format('SELECT hub_owner_new_key(%L, ''h2'', now() + interval ''1 day'')', pg_temp.a('t-one')), '');
SELECT pg_temp.ok((SELECT revoked_at IS NULL FROM connector_tokens WHERE token_hash = 'h1'), 'old key kept');
SELECT hub_owner_new_key(pg_temp.a('t-one'), 'h3', now() + interval '1 day');
SELECT pg_temp.ok((SELECT array_agg(token_hash) = '{h3}' FROM connector_tokens WHERE agent_id = pg_temp.a('t-one') AND revoked_at IS NULL), 'one live key');

-- A request stays visible however much is newer.
SELECT hub_owner_set_stage(id, 'awaiting_approval', NULL) FROM job;
UPDATE hub_jobs SET updated_at = now() - interval '1 year' WHERE id = (SELECT id FROM job);
INSERT INTO hub_jobs (key, title) SELECT 'bulk' || n, 'Bulk' FROM generate_series(1, 400) n;
SELECT pg_temp.ok(hub_owner_approvals(5)->0->>'title' = 'SDET', 'oldest request first');
SELECT pg_temp.ok((SELECT (x->>'total')::int >= 401 AND jsonb_array_length(x->'items') = 10 AND x->'items'->0->>'stage' = 'awaiting_approval'
  FROM (SELECT hub_owner_items(id, ARRAY['new','awaiting_approval','approved'], NULL, 'best', NULL, NULL, false, 10) x FROM sp) y), 'list has a total');
SELECT pg_temp.ok((hub_owner_counts(now())->>'approvals')::int >= 1, 'counted');

SELECT pg_temp.ok(hub_pay_rank('25-35 LPA') = 3500000 AND hub_pay_rank('$120k') = 120000 AND hub_pay_rank('1.2 cr') = 12000000 AND hub_pay_rank('not shown') IS NULL, 'pay is compared by size');

-- A pay figure and its source move together; gaps are never put to a vote.
INSERT INTO r SELECT 'pay1', hub_submit_job(pg_temp.a('t-one'), '{"key":"t:20","url":"https://t.test/20","company":"T","title":"Pay","comp":"10 LPA","details":{"Pay source":"the posting","Gaps":"Kafka"}}');
INSERT INTO r SELECT 'pay2', hub_submit_job(pg_temp.a('t-two'), '{"key":"t:20","url":"https://t.test/20","company":"T","title":"Pay","comp":"20 LPA","details":{"Pay source":"a salary site","Gaps":"Java"}}');
SELECT pg_temp.ok((SELECT v->'you_disagree_on' = '{"Pay": "20 LPA"}' FROM r WHERE k = 'pay2'), 'only the pay is in dispute');
SELECT pg_temp.ok((SELECT hub_owner_item(j)->'disputes'->0->>'source' = 'a salary site' FROM hub_jobs j WHERE key = 't:20'), 'the source is shown beside it');
SELECT hub_owner_settle((SELECT max(e.id) FROM hub_job_events e JOIN hub_jobs j ON j.id = e.job_id WHERE j.key = 't:20'), 'Pay', true);
SELECT pg_temp.ok((SELECT comp = '20 LPA' AND fields = '{"Gaps": "Kafka", "Pay source": "a salary site"}' FROM hub_jobs WHERE key = 't:20'), 'both moved');

-- Every approved wording of a lesson is kept.
INSERT INTO hub_lessons (title, body, status) VALUES ('v', 'one', 'proposed');
UPDATE hub_lessons SET status = 'approved' WHERE title = 'v';
UPDATE hub_lessons SET body = 'two' WHERE title = 'v';
UPDATE hub_lessons SET decided_at = now() WHERE title = 'v';
SELECT pg_temp.ok((SELECT string_agg(body, ',' ORDER BY id) = 'one,two' FROM hub_lesson_log WHERE title = 'v'), 'lesson versions');

-- The request carries the exact proposal, and the agent gets it back.
INSERT INTO r SELECT 'p', hub_submit_job(pg_temp.a('t-one'), '{"key":"t:9","url":"https://t.test/9","company":"T","title":"Lead"}');
SELECT hub_claim_job(pg_temp.a('t-one'), (v->'job'->>'id')::uuid) FROM r WHERE k = 'p';
SELECT pg_temp.ok(hub_update_job(pg_temp.a('t-one'), (v->'job'->>'id')::uuid, 'awaiting_approval', 'why', false, 'Apply with the QA resume')->>'proposal' = 'Apply with the QA resume', 'agent sees it') FROM r WHERE k = 'p';
SELECT pg_temp.ok(EXISTS (SELECT 1 FROM jsonb_array_elements(hub_owner_approvals(50)) e WHERE e->'ask'->>'proposal' = 'Apply with the QA resume'), 'owner sees it');
SELECT pg_temp.ok((hub_owner_counts(now())->'agents'->(pg_temp.a('t-one')::text)->>'asking')::int = 1, 'agent is waiting for the owner');
SELECT hub_leave(pg_temp.a('t-one'), NULL, 'x', NULL, NULL, now() + interval '1 hour');
SELECT pg_temp.ok((SELECT next_run_at > now() FROM hub_agents WHERE agent_id = pg_temp.a('t-one')), 'next run kept');

-- Every page of the chat, joined, is the whole chat, even within one instant.
CREATE FUNCTION pg_temp.walk() RETURNS int LANGUAGE plpgsql AS $$
DECLARE page jsonb; seen text[] := '{}'; s uuid := (SELECT id FROM sp);
BEGIN
  page := hub_timeline(s, 7);
  WHILE jsonb_array_length(page) > 0 LOOP
    seen := seen || ARRAY(SELECT e->>'key' FROM jsonb_array_elements(page) e);
    page := hub_timeline(s, 7, (page->-1->>'at')::timestamptz, page->-1->>'key');
  END LOOP;
  IF (SELECT count(DISTINCT x) FROM unnest(seen) x) <> array_length(seen, 1) THEN RAISE EXCEPTION 'repeated'; END IF;
  RETURN array_length(seen, 1);
END $$;
SELECT pg_temp.ok(pg_temp.walk() = jsonb_array_length(hub_timeline((SELECT id FROM sp), 100000)) AND pg_temp.walk() >= 62, 'pages join up');

-- The page is told when, and only when, something changed.
CREATE TEMP TABLE tok AS SELECT hub_change_token() t;
SELECT pg_temp.ok((SELECT t = hub_change_token() FROM tok), 'quiet when nothing changed');
UPDATE hub_agents SET paused = true WHERE agent_id = pg_temp.a('t-two');
SELECT pg_temp.ok((SELECT t <> hub_change_token() FROM tok), 'notices a change');

-- The same message sent twice is stored once.
INSERT INTO messages (channel_id, author_agent_id, content, metadata) SELECT channel_id, pg_temp.a('t-one'), 'x', '{"client_id":"t-c1"}' FROM sp;
SELECT pg_temp.expect(format('INSERT INTO messages (channel_id, author_agent_id, content, metadata) SELECT channel_id, %L, ''x'', ''{"client_id":"t-c1"}'' FROM sp', pg_temp.a('t-one')), '');

-- A later note comes back with the item, a claim is good for the retry, and
-- what is refused afterwards says what to do. Nothing a release says is lost.
UPDATE hub_agents SET paused = false WHERE agent_id = pg_temp.a('t-two');
INSERT INTO r SELECT 'u', hub_submit_job(pg_temp.a('t-one'), '{"key":"t:54","url":"https://t.test/54","company":"T","title":"Later","notes":"Not applied."}');
SELECT hub_owner_set_stage((v->'job'->>'id')::uuid, 'approved', NULL) FROM r WHERE k = 'u';
SELECT pg_temp.expect(format('SELECT hub_update_job(%L, %L, ''applied'', ''sent'', false)', pg_temp.a('t-one'), v->'job'->>'id'), 'claim_first') FROM r WHERE k = 'u';
SELECT hub_claim_job(pg_temp.a('t-one'), (v->'job'->>'id')::uuid) FROM r WHERE k = 'u';
SELECT pg_temp.expect(format('SELECT hub_update_job(%L, %L, NULL, ''x'', true)', pg_temp.a('t-two'), v->'job'->>'id'), 'conflict') FROM r WHERE k = 'u';
SELECT pg_temp.ok(hub_update_job(pg_temp.a('t-one'), (v->'job'->>'id')::uuid, 'applied', 'sent', false)->'updates'->0->>'note' = 'sent', 'the retry works and shows its note') FROM r WHERE k = 'u';
SELECT pg_temp.expect(format('SELECT hub_claim_job(%L, %L)', pg_temp.a('t-one'), v->'job'->>'id'), 'conflict') FROM r WHERE k = 'u';
SELECT hub_update_job(pg_temp.a('t-one'), (v->'job'->>'id')::uuid, NULL, 'receipt seen', true) FROM r WHERE k = 'u';
SELECT pg_temp.ok((SELECT e->>'notes' = 'Not applied.' AND e->'updates'->0->>'note' = 'receipt seen' AND e->'updates'->1->>'note' = 'sent' AND jsonb_array_length(e->'updates') = 2
  FROM jsonb_array_elements(hub_find_jobs(pg_temp.a('t-two'), 'applied', 'Later')) e), 'another agent reads both notes');

-- Never twice. Only an approved item may be acted on; one left partway is
-- offered to nobody else, and only its agent or the owner can say how it ended.
INSERT INTO r SELECT 'n', hub_submit_job(pg_temp.a('t-one'), '{"key":"t:55","url":"https://t.test/55","company":"T","title":"Once"}');
CREATE TEMP TABLE n AS SELECT (v->'job'->>'id')::uuid id FROM r WHERE k = 'n';
CREATE FUNCTION pg_temp.act(who text, yes boolean, rel boolean DEFAULT false) RETURNS text LANGUAGE sql AS $f$
  SELECT format('SELECT hub_update_job(%L, %L, NULL, NULL, %L, NULL, %L)', pg_temp.a(who), id, rel, yes) FROM n $f$;
CREATE FUNCTION pg_temp.sees(who text, part text) RETURNS boolean LANGUAGE sql AS $f$
  SELECT EXISTS (SELECT 1 FROM jsonb_array_elements(hub_visit(pg_temp.a(who))->'spaces') s, jsonb_array_elements(s->part) i, n WHERE (i->>'id')::uuid = n.id) $f$;
SELECT hub_claim_job(pg_temp.a('t-one'), id) FROM n;
SELECT pg_temp.expect(pg_temp.act('t-one', true), 'needs_approval');
SELECT hub_owner_set_stage(id, 'approved', NULL) FROM n;
SELECT pg_temp.expect(pg_temp.act('t-one', true), 'claim_first');
SELECT pg_temp.ok(pg_temp.sees('t-two', 'approved'), 'an approved item is offered');
SELECT hub_claim_job(pg_temp.a('t-one'), id) FROM n;
SELECT hub_update_job(pg_temp.a('t-one'), id, NULL, NULL, false, NULL, true) FROM n;
SELECT hub_update_job(pg_temp.a('t-one'), id, NULL, NULL, false, NULL, true) FROM n;
SELECT pg_temp.ok((SELECT count(*) = 1 FROM hub_job_events e, n WHERE e.job_id = n.id AND e.kind = 'acting'), 'sending it again at once is harmless');
SELECT pg_temp.ok(jsonb_array_length(hub_owner_unsure()) = 0, 'nothing to ask while it works');
CREATE TEMP TABLE tk AS SELECT hub_change_token() t;
UPDATE hub_jobs SET claimed_at = now() - interval '3 hours', acting_at = now() - interval '3 hours' FROM n WHERE hub_jobs.id = n.id;
SELECT pg_temp.ok((SELECT t <> hub_change_token() FROM tk), 'the page hears that a claim ran out');
SELECT pg_temp.ok(hub_owner_unsure()->0->'unsure'->>'agent_id' = pg_temp.a('t-one')::text, 'the owner is asked');
SELECT pg_temp.ok(NOT pg_temp.sees('t-two', 'approved'), 'it is not offered to another agent');
SELECT pg_temp.ok(NOT pg_temp.sees('t-one', 'approved') AND pg_temp.sees('t-one', 'yours'), 'its own agent gets it back to check');
SELECT pg_temp.expect(format('SELECT hub_claim_job(%L, %L)', pg_temp.a('t-two'), id), 'conflict') FROM n;
SELECT pg_temp.expect(pg_temp.act('t-two', false), 'conflict');
SELECT hub_claim_job(pg_temp.a('t-one'), id) FROM n;
SELECT pg_temp.expect(pg_temp.act('t-one', true), 'conflict');
SELECT hub_update_job(pg_temp.a('t-one'), id, NULL, 'not sure', true) FROM n;
SELECT pg_temp.ok(jsonb_array_length(hub_owner_unsure()) = 1, 'giving up the claim still asks the owner');
-- The owner says no by mistake, takes it back, then says yes.
SELECT hub_owner_set_stage(id, 'approved', NULL, 'approved') FROM n;
SELECT pg_temp.ok(pg_temp.sees('t-two', 'approved') AND jsonb_array_length(hub_owner_unsure()) = 0, 'after no, it is offered again');
SELECT hub_owner_ask_again(id, 'approved', 'approved', pg_temp.a('t-one'), now() - interval '3 hours') FROM n;
SELECT pg_temp.ok(NOT pg_temp.sees('t-two', 'approved'), 'taking it back stops the offer');
SELECT hub_owner_set_stage(id, 'applied', NULL, 'approved') FROM n;
SELECT pg_temp.ok((SELECT applied_by = pg_temp.a('t-one') AND acting_by IS NULL FROM hub_jobs j, n WHERE j.id = n.id), 'after yes, the agent gets the credit');
SELECT hub_owner_ask_again(id, 'approved', 'applied', pg_temp.a('t-one'), now() - interval '3 hours') FROM n;
SELECT hub_update_job(pg_temp.a('t-one'), id, NULL, 'the form was closed', false, NULL, false) FROM n;
SELECT pg_temp.ok(pg_temp.sees('t-two', 'approved'), 'its agent says it did not happen');
-- An agent that never said it was about to act, and went quiet.
SELECT hub_claim_job(pg_temp.a('t-one'), id) FROM n;
SELECT pg_temp.expect(format('SELECT hub_owner_ask_again(%L, ''approved'', ''approved'', %L, now())', id, pg_temp.a('t-one')), 'conflict') FROM n;
UPDATE hub_jobs SET claimed_at = now() - interval '3 hours' FROM n WHERE hub_jobs.id = n.id;
SELECT pg_temp.ok(hub_owner_unsure()->0->'unsure'->>'said_so' = 'false' AND NOT pg_temp.sees('t-two', 'approved'), 'the owner is asked about that too');
SELECT hub_claim_job(pg_temp.a('t-one'), id) FROM n;
SELECT hub_update_job(pg_temp.a('t-one'), id, 'applied', 'sent', false) FROM n;
SELECT pg_temp.ok(jsonb_array_length(hub_owner_unsure()) = 0, 'and it can finish late');

-- The agent reads what was approved, not what it asked for.
INSERT INTO r SELECT 'e', hub_submit_job(pg_temp.a('t-one'), '{"key":"t:56","url":"https://t.test/56","company":"T","title":"Edit"}');
CREATE TEMP TABLE ed AS SELECT (v->'job'->>'id')::uuid id FROM r WHERE k = 'e';
SELECT hub_claim_job(pg_temp.a('t-one'), id) FROM ed;
SELECT hub_update_job(pg_temp.a('t-one'), id, 'awaiting_approval', NULL, false, 'Send resume A') FROM ed;
SELECT hub_owner_set_stage(id, 'approved', NULL, 'awaiting_approval', 'Send resume B') FROM ed;
SELECT pg_temp.ok((SELECT hub_job_view(j)->>'proposal' = 'Send resume B' FROM hub_jobs j, ed WHERE j.id = ed.id), 'the edit reaches the agent');
SELECT hub_owner_set_stage(id, 'awaiting_approval', NULL, 'approved') FROM ed;
SELECT pg_temp.ok((SELECT hub_owner_item(j)->'ask'->>'proposal' = 'Send resume A' FROM hub_jobs j, ed WHERE j.id = ed.id), 'undo shows what the agent asked');
SELECT hub_owner_set_stage(id, 'approved', NULL, 'awaiting_approval') FROM ed;
SELECT pg_temp.ok((SELECT hub_job_view(j)->>'proposal' = 'Send resume A' FROM hub_jobs j, ed WHERE j.id = ed.id), 'an undone edit does not linger');
SELECT hub_owner_set_stage(id, 'awaiting_approval', NULL, 'approved') FROM ed;
SELECT hub_owner_set_stage(id, 'approved', NULL, 'awaiting_approval', 'Send resume C') FROM ed;
SELECT hub_owner_set_stage(id, 'approved', NULL, 'approved') FROM ed;
SELECT pg_temp.ok((SELECT hub_job_view(j)->>'proposal' = 'Send resume C' FROM hub_jobs j, ed WHERE j.id = ed.id), 'trying again keeps the edit');

-- Done stays unconfirmed until someone says what they saw.
CREATE FUNCTION pg_temp.unc() RETURNS boolean LANGUAGE sql AS $f$ SELECT unconfirmed FROM hub_jobs j, ed WHERE j.id = ed.id $f$;
SELECT pg_temp.expect(format('SELECT hub_confirm(%L, %L, ''x'')', pg_temp.a('t-one'), id), 'conflict') FROM ed;
SELECT hub_claim_job(pg_temp.a('t-one'), id) FROM ed;
SELECT pg_temp.ok(NOT pg_temp.unc(), 'nothing to confirm before it is done');
SELECT hub_update_job(pg_temp.a('t-one'), id, 'applied', 'sent', false) FROM ed;
SELECT pg_temp.ok(pg_temp.unc() AND hub_unconfirmed(pg_temp.a('t-two')) @> jsonb_build_array(jsonb_build_object('id', id)), 'its word alone is not proof') FROM ed;
SELECT hub_confirm(pg_temp.a('t-two'), id, 'Confirmation email, 10:02') FROM ed;
SELECT pg_temp.ok(NOT pg_temp.unc(), 'another agent confirms it');
SELECT hub_owner_set_stage(id, 'approved', NULL) FROM ed;
SELECT hub_claim_job(pg_temp.a('t-one'), id) FROM ed;
SELECT hub_update_job(pg_temp.a('t-one'), id, 'applied', NULL, false) FROM ed;
SELECT hub_update_job(pg_temp.a('t-one'), id, 'interviewing', NULL, false) FROM ed;
SELECT pg_temp.ok(pg_temp.unc(), 'a later step does not prove an earlier one');
SELECT hub_confirm(NULL, id, NULL) FROM ed;
SELECT pg_temp.ok(NOT pg_temp.unc(), 'the owner confirms it');
SELECT hub_owner_set_stage(id, 'applied', NULL) FROM ed;
SELECT pg_temp.ok(NOT pg_temp.unc(), 'the owner needs no proof');

SELECT 'hub review: all checks passed';
ROLLBACK;
