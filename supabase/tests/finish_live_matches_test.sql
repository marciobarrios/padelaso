BEGIN;

-- MAR-664: a live match finishes itself when the next match with one of its
-- players starts, or after two hours without a score change.

SELECT plan(14);

INSERT INTO auth.users (id, email) VALUES
  ('10000000-0000-0000-0000-000000000664', 'live-member@example.com'),
  ('10000000-0000-0000-0000-000000000665', 'live-outsider@example.com');

INSERT INTO public.groups (id, name, emoji, invite_code, created_by) VALUES
  ('20000000-0000-0000-0000-000000000664', 'Live group', 'P', 'LIV664', '10000000-0000-0000-0000-000000000664'),
  ('20000000-0000-0000-0000-000000000665', 'Other group', 'P', 'LIV665', '10000000-0000-0000-0000-000000000665');

INSERT INTO public.group_members (group_id, user_id, role) VALUES
  ('20000000-0000-0000-0000-000000000664', '10000000-0000-0000-0000-000000000664', 'member'),
  ('20000000-0000-0000-0000-000000000665', '10000000-0000-0000-0000-000000000665', 'member');

-- Players 1–8 in the live group, 9–12 in the other one.
INSERT INTO public.players (id, name, emoji, group_id, created_by)
SELECT ('50000000-0000-0000-0000-0000000006' || lpad(n::text, 2, '0'))::uuid, 'Player ' || n, 'P',
  CASE WHEN n <= 8 THEN '20000000-0000-0000-0000-000000000664' ELSE '20000000-0000-0000-0000-000000000665' END::uuid,
  CASE WHEN n <= 8 THEN '10000000-0000-0000-0000-000000000664' ELSE '10000000-0000-0000-0000-000000000665' END::uuid
FROM generate_series(1, 12) AS n;

CREATE FUNCTION pg_temp.p(p_n integer) RETURNS uuid
LANGUAGE sql AS $$ SELECT ('50000000-0000-0000-0000-0000000006' || lpad(p_n::text, 2, '0'))::uuid $$;

CREATE FUNCTION pg_temp.m(p_n integer) RETURNS uuid
LANGUAGE sql AS $$ SELECT ('30000000-0000-0000-0000-0000000006' || lpad(p_n::text, 2, '0'))::uuid $$;

CREATE FUNCTION pg_temp.finished(p_n integer) RETURNS timestamptz
LANGUAGE sql AS $$ SELECT finished_at FROM public.matches WHERE id = pg_temp.m(p_n) $$;

-- Live matches as the Watch leaves them: 1 with players 1–4, 2 on another
-- court with players 5–8, 3 in the other group with players 9–12, and 4 with
-- players 1–4 again but started after the next one.
-- Match 4 goes in first: inserting it after match 1 would finish match 1.
INSERT INTO public.matches (id, date, team1, team2, sets, created_by, group_id, finished_at)
VALUES (pg_temp.m(4), now() + interval '1 hour', ARRAY[pg_temp.p(1), pg_temp.p(2)], ARRAY[pg_temp.p(3), pg_temp.p(4)],
  '[{"team1Score": 0, "team2Score": 0}]', '10000000-0000-0000-0000-000000000664', '20000000-0000-0000-0000-000000000664', NULL);

INSERT INTO public.matches (id, date, team1, team2, sets, created_by, group_id, finished_at)
VALUES
  (pg_temp.m(1), now() - interval '30 minutes', ARRAY[pg_temp.p(1), pg_temp.p(2)], ARRAY[pg_temp.p(3), pg_temp.p(4)],
   '[{"team1Score": 6, "team2Score": 4}]', '10000000-0000-0000-0000-000000000664', '20000000-0000-0000-0000-000000000664', NULL),
  (pg_temp.m(2), now() - interval '30 minutes', ARRAY[pg_temp.p(5), pg_temp.p(6)], ARRAY[pg_temp.p(7), pg_temp.p(8)],
   '[{"team1Score": 2, "team2Score": 1}]', '10000000-0000-0000-0000-000000000664', '20000000-0000-0000-0000-000000000664', NULL),
  (pg_temp.m(3), now() - interval '30 minutes', ARRAY[pg_temp.p(9), pg_temp.p(10)], ARRAY[pg_temp.p(11), pg_temp.p(12)],
   '[{"team1Score": 2, "team2Score": 1}]', '10000000-0000-0000-0000-000000000665', '20000000-0000-0000-0000-000000000665', NULL);

SELECT is(
  (SELECT count(*) FROM public.matches WHERE id IN (pg_temp.m(1), pg_temp.m(2), pg_temp.m(3), pg_temp.m(4)) AND finished_at IS NULL),
  4::bigint,
  'live matches stay live while nothing new starts'
);

-- Another member's Watch is scoring match 1.
INSERT INTO auth.users (id, email) VALUES ('10000000-0000-0000-0000-000000000666', 'live-scorer@example.com');
INSERT INTO public.group_members (group_id, user_id, role)
VALUES ('20000000-0000-0000-0000-000000000664', '10000000-0000-0000-0000-000000000666', 'member');
INSERT INTO public.score_tokens (token, created_by, current_match_id)
VALUES ('next-token-664', '10000000-0000-0000-0000-000000000666', pg_temp.m(1));

-- Rule 1, as a member starting the next match from the app.
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub = '10000000-0000-0000-0000-000000000664';

INSERT INTO public.matches (id, team1, team2, sets, created_by, group_id, finished_at)
VALUES (pg_temp.m(5), ARRAY[pg_temp.p(1), pg_temp.p(3)], ARRAY[pg_temp.p(2), pg_temp.p(4)],
  '[{"team1Score": 0, "team2Score": 0}]', '10000000-0000-0000-0000-000000000664', '20000000-0000-0000-0000-000000000664', NULL);

SELECT is(pg_temp.finished(1), (SELECT date FROM public.matches WHERE id = pg_temp.m(5)),
  'starting the next match with its players finishes a live match, at the new match''s start');
SELECT is(pg_temp.finished(2), NULL, 'a live match on another court with other players stays live');

RESET ROLE;
SELECT is((SELECT current_match_id FROM public.score_tokens WHERE token = 'next-token-664'), NULL,
  'another member''s Watch stops scoring the match the next one finished');
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub = '10000000-0000-0000-0000-000000000664';
SELECT is(pg_temp.finished(4), NULL, 'a live match that starts after the new one stays live');
SELECT is(pg_temp.finished(5), NULL, 'the new match itself stays live');

-- Recording an already finished match leaves live matches alone.
INSERT INTO public.matches (id, team1, team2, sets, created_by, group_id, finished_at)
VALUES (pg_temp.m(6), ARRAY[pg_temp.p(5), pg_temp.p(7)], ARRAY[pg_temp.p(6), pg_temp.p(8)],
  '[{"team1Score": 6, "team2Score": 1}]', '10000000-0000-0000-0000-000000000664', '20000000-0000-0000-0000-000000000664', now());
SELECT is(pg_temp.finished(2), NULL, 'recording a finished match with its players leaves a live match live');

RESET ROLE;

SELECT is(
  (SELECT count(*) FROM public.group_rating_events WHERE match_id = pg_temp.m(1)),
  4::bigint,
  'the match finished by the next one counts for Elo'
);

-- score_changed_at: only score changes move it, and clients can't write it.
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub = '10000000-0000-0000-0000-000000000664';

UPDATE public.matches SET court_number = 2, score_changed_at = now() - interval '1 day' WHERE id = pg_temp.m(2);
SELECT is((SELECT score_changed_at FROM public.matches WHERE id = pg_temp.m(2)), NULL,
  'a change that leaves the score alone keeps score_changed_at, and clients cannot set it');

UPDATE public.matches SET sets = '[{"team1Score": 3, "team2Score": 1}]' WHERE id = pg_temp.m(2);
SELECT is((SELECT score_changed_at FROM public.matches WHERE id = pg_temp.m(2)), now(),
  'a score change records its time');

RESET ROLE;

-- Rule 2: two hours without a score change.
UPDATE public.matches SET created_at = now() - interval '3 hours' WHERE id = pg_temp.m(3);
ALTER TABLE public.matches DISABLE TRIGGER matches_stamp_score_change;
UPDATE public.matches SET score_changed_at = now() - interval '2 hours 5 minutes', created_at = now() - interval '3 hours'
WHERE id = pg_temp.m(2);
UPDATE public.matches SET score_changed_at = now() - interval '1 hour 55 minutes', created_at = now() - interval '3 hours'
WHERE id = pg_temp.m(5);
ALTER TABLE public.matches ENABLE TRIGGER matches_stamp_score_change;

INSERT INTO public.score_tokens (token, created_by, current_match_id)
VALUES ('live-token-664', '10000000-0000-0000-0000-000000000665', pg_temp.m(3));

SELECT is(private.finish_idle_live_matches(), 2, 'the idle job finishes the two live matches idle for over two hours');
SELECT is(
  ARRAY[pg_temp.finished(2), pg_temp.finished(3), pg_temp.finished(5)],
  ARRAY[now() - interval '2 hours 5 minutes', now() - interval '3 hours', NULL],
  'each at its last score change, or its creation when never scored; a match scored recently stays live'
);

SELECT is((SELECT current_match_id FROM public.score_tokens WHERE token = 'live-token-664'), NULL,
  'a Watch pointing at an idle-finished match stops scoring it');

SELECT is(
  (SELECT count(*) FROM cron.job WHERE jobname = 'finish-idle-live-matches' AND schedule = '*/10 * * * *'),
  1::bigint,
  'the idle job runs every 10 minutes'
);

SELECT * FROM finish();
ROLLBACK;
