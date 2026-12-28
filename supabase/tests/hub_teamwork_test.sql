-- Checks for 00059_teamwork.sql. Run it on an empty test database.
BEGIN;
INSERT INTO agents (name) VALUES ('t-one'), ('t-two'), ('t-out');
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
CREATE TEMP TABLE sp AS SELECT id, channel_id FROM hub_spaces WHERE template = 'jobs';
INSERT INTO hub_agents (agent_id, label) VALUES (pg_temp.a('t-one'), 'T One'), (pg_temp.a('t-two'), 'T Two'), (pg_temp.a('t-out'), 'T Out');
DELETE FROM hub_space_agents WHERE agent_id = pg_temp.a('t-out');
SELECT hub_submit_job(pg_temp.a('t-one'), '{"company":"Acme","title":"Cook","url":"https://a.test/1","key":"a.test/1","notes":"Long reasons"}');
CREATE TEMP TABLE it AS SELECT id FROM hub_jobs;
CREATE FUNCTION pg_temp.j() RETURNS hub_jobs LANGUAGE sql AS $$ SELECT h FROM hub_jobs h, it WHERE h.id = it.id $$;
CREATE FUNCTION pg_temp.seen(n text, part text) RETURNS jsonb LANGUAGE sql AS $$ SELECT hub_visit(pg_temp.a(n))->'spaces'->0->part $$;
CREATE FUNCTION pg_temp.later(i interval) RETURNS void LANGUAGE sql AS $$
  UPDATE hub_jobs SET claimed_at = claimed_at - i, handed_at = handed_at - i WHERE id = (SELECT id FROM it) $$;

-- Short lines, and everything on request.
SELECT pg_temp.ok(pg_temp.seen('t-two', 'new')->0->>'title' = 'Cook' AND NOT pg_temp.seen('t-two', 'new')->0 ? 'notes', 'one line each');
SELECT pg_temp.ok(hub_read_item(pg_temp.a('t-two'), id)->0->>'notes' = 'Long reasons', 'and the rest when asked') FROM it;
SELECT pg_temp.expect(format('SELECT hub_read_item(%L, %L)', pg_temp.a('t-out'), id), 'not_found') FROM it;

-- Progress needs the claim, extends it, and stays for the next agent.
SELECT pg_temp.expect(format('SELECT hub_progress(%L, %L, ''x'')', pg_temp.a('t-one'), id), 'claim_first') FROM it;
SELECT hub_claim_job(pg_temp.a('t-one'), id) FROM it;
SELECT pg_temp.expect(format('SELECT hub_progress(%L, %L, ''x'')', pg_temp.a('t-two'), id), 'claim_first') FROM it;
SELECT pg_temp.later('110 minutes');
SELECT hub_progress(pg_temp.a('t-one'), id, 'Read the page. Next: compare') FROM it;
SELECT pg_temp.ok((pg_temp.j()).claimed_at = now(), 'more time');
SELECT hub_claim_job(pg_temp.a('t-one'), id) FROM it;
SELECT pg_temp.ok((pg_temp.j()).tries = 1, 'extending is not another try');

-- Handing over.
SELECT pg_temp.expect(format('SELECT hub_hand_over(%L, %L, ''T One'', ''x'')', pg_temp.a('t-two'), id), 'claim_first') FROM it;
SELECT pg_temp.expect(format('SELECT hub_hand_over(%L, %L, ''T Out'', ''x'')', pg_temp.a('t-one'), id), 'not_found') FROM it;
SELECT pg_temp.expect(format('SELECT hub_hand_over(%L, %L, ''T One'', ''x'')', pg_temp.a('t-one'), id), 'not_found') FROM it;
SELECT pg_temp.ok(hub_hand_over(pg_temp.a('t-one'), id, 't two', 'Goal, done, left')->>'wake' = pg_temp.a('t-two')::text, 'handed over') FROM it;
SELECT pg_temp.ok(pg_temp.seen('t-two', 'handed_to_you')->0->'progress'->>'note' = 'Goal, done, left', 'first at its next check-in');
SELECT pg_temp.ok(pg_temp.seen('t-one', 'new') = '[]' AND pg_temp.seen('t-one', 'handed_to_you') = '[]' AND pg_temp.seen('t-two', 'new') = '[]', 'offered to nobody else');
SELECT pg_temp.expect(format('SELECT hub_claim_job(%L, %L)', pg_temp.a('t-one'), id), 'conflict') FROM it;
SELECT pg_temp.later('25 hours');
SELECT pg_temp.ok(jsonb_array_length(pg_temp.seen('t-one', 'new')) = 1 AND pg_temp.seen('t-two', 'handed_to_you') = '[]', 'free again after a day');
UPDATE hub_jobs SET handed_at = now();
SELECT pg_temp.ok(hub_claim_job(pg_temp.a('t-two'), id)->'progress'->>'by' = 'T One', 'it carries on from there') FROM it;
SELECT pg_temp.ok((pg_temp.j()).handed_to IS NULL AND (pg_temp.j()).tries = 2, 'taken');

-- Three tries, then the owner.
SELECT hub_update_job(pg_temp.a('t-two'), id, NULL, 'The page will not load', true) FROM it;
SELECT pg_temp.ok(hub_owner_unsure() = '[]', 'two tries are fine');
SELECT hub_claim_job(pg_temp.a('t-one'), id) FROM it;
SELECT pg_temp.ok(hub_owner_unsure() = '[]', 'the third is still going');
SELECT pg_temp.later('3 hours');
SELECT pg_temp.ok(hub_owner_unsure()->0->'stuck'->>'note' = 'The page will not load', 'then the owner sees why');
SELECT pg_temp.ok(pg_temp.seen('t-two', 'new') = '[]', 'and agents are not offered it');
SELECT pg_temp.expect(format('SELECT hub_claim_job(%L, %L)', pg_temp.a('t-two'), id), 'conflict') FROM it;
SELECT hub_owner_set_stage(id, 'new', NULL, 'new') FROM it;
SELECT pg_temp.ok((pg_temp.j()).tries = 0 AND hub_owner_unsure() = '[]' AND jsonb_array_length(pg_temp.seen('t-two', 'new')) = 1, 'try again');
SELECT hub_owner_still_stuck(id, 'new', 'new') FROM it;
SELECT pg_temp.ok(hub_owner_unsure()->0->'stuck' IS NOT NULL, 'and undo');
SELECT hub_owner_set_stage(id, 'skipped', NULL, 'new') FROM it;
SELECT pg_temp.ok(hub_owner_unsure() = '[]', 'or no');
SELECT hub_owner_still_stuck(id, 'new', 'skipped') FROM it;
SELECT pg_temp.ok((pg_temp.j()).stage = 'new' AND jsonb_array_length(hub_owner_unsure()) = 1, 'and undo that');
SELECT hub_owner_set_stage(id, 'new', NULL, 'new') FROM it;
SELECT hub_claim_job(pg_temp.a('t-one'), id) FROM it;
SELECT pg_temp.expect(format('SELECT hub_owner_still_stuck(%L, ''new'', ''new'')', id), 'conflict') FROM it;
SELECT hub_update_job(pg_temp.a('t-one'), id, 'awaiting_approval', 'why', false, 'Send it') FROM it;
SELECT pg_temp.ok((pg_temp.j()).tries = 0, 'moving it on starts over');
SELECT hub_owner_set_stage(id, 'approved', NULL) FROM it;
SELECT hub_claim_job(pg_temp.a('t-one'), id) FROM it;
SELECT hub_update_job(pg_temp.a('t-one'), id, NULL, NULL, false, NULL, true) FROM it;
SELECT pg_temp.expect(format('SELECT hub_hand_over(%L, %L, ''T Two'', ''x'')', pg_temp.a('t-one'), id), 'conflict') FROM it;

-- The brake on agents talking. Owner messages and time let it go.
CREATE FUNCTION pg_temp.say(n text) RETURNS uuid LANGUAGE sql AS $$ SELECT hub_say(pg_temp.a(n), channel_id, 'hi') FROM sp $$;
SELECT pg_temp.say(CASE WHEN n % 2 = 0 THEN 't-one' ELSE 't-two' END) FROM generate_series(1, 6) n;
SELECT pg_temp.expect('SELECT pg_temp.say(''t-one'')', 'conflict');
UPDATE messages SET created_at = now() - interval '1 minute';
SELECT pg_temp.expect('SELECT pg_temp.say(''t-two'')', 'conflict');
INSERT INTO messages (channel_id, author_agent_id, content, metadata, created_at) SELECT channel_id, pg_temp.a('t-out'), 'Go on', '{"source":"dashboard"}', now() - interval '1 second' FROM sp;
SELECT pg_temp.say('t-one');
DELETE FROM messages WHERE metadata->>'source' = 'dashboard';
SELECT pg_temp.expect('SELECT pg_temp.say(''t-one'')', 'conflict');
UPDATE messages SET created_at = now() - interval '25 hours';
SELECT pg_temp.say('t-one');

SELECT 'hub teamwork: all checks passed';
ROLLBACK;

-- 00060: the first owner, and only the first.
BEGIN;
DELETE FROM admin_users;
INSERT INTO auth.users (id) VALUES ('77777777-7777-7777-7777-777777777771'), ('77777777-7777-7777-7777-777777777772');
DO $$ BEGIN
  IF NOT hub_first_owner('77777777-7777-7777-7777-777777777771') THEN RAISE EXCEPTION 'failed: the first'; END IF;
  IF hub_first_owner('77777777-7777-7777-7777-777777777772') THEN RAISE EXCEPTION 'failed: the second'; END IF;
  IF (SELECT count(*) FROM admin_users) <> 1 THEN RAISE EXCEPTION 'failed: one owner'; END IF;
END $$;
SELECT 'first owner: all checks passed';
ROLLBACK;
