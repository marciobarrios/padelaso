BEGIN;

-- MAR-269: matches.results_corrected_at records when a finished match's
-- teams, score or date were last edited. Only the trigger writes it.

SELECT plan(12);

INSERT INTO auth.users (id, email) VALUES
  ('10000000-0000-0000-0000-000000000269', 'corrected-member@example.com'),
  ('10000000-0000-0000-0000-000000000270', 'corrected-outsider@example.com');

INSERT INTO public.groups (id, name, emoji, invite_code, created_by)
VALUES ('20000000-0000-0000-0000-000000000269', 'Corrected group', 'P', 'COR269', '10000000-0000-0000-0000-000000000269');

INSERT INTO public.group_members (group_id, user_id, role)
VALUES ('20000000-0000-0000-0000-000000000269', '10000000-0000-0000-0000-000000000269', 'member');

INSERT INTO public.players (id, name, emoji, group_id, created_by)
SELECT ('50000000-0000-0000-0000-00000000026' || n)::uuid, 'Player ' || n, 'P',
  '20000000-0000-0000-0000-000000000269', '10000000-0000-0000-0000-000000000269'
FROM generate_series(1, 5) AS n;

-- Four finished matches (one per edited field, one left alone), one live,
-- and one finished at 0-0 (it doesn't count yet).
-- The insert tries to set the column: it still starts at null.
INSERT INTO public.matches (id, team1, team2, sets, created_by, group_id, finished_at, results_corrected_at)
SELECT ('30000000-0000-0000-0000-00000000026' || n)::uuid,
  ARRAY['50000000-0000-0000-0000-000000000261', '50000000-0000-0000-0000-000000000262']::uuid[],
  ARRAY['50000000-0000-0000-0000-000000000263', '50000000-0000-0000-0000-000000000264']::uuid[],
  CASE WHEN n = 6 THEN '[{"team1Score": 0, "team2Score": 0}]' ELSE '[{"team1Score": 6, "team2Score": 4}]' END::jsonb,
  '10000000-0000-0000-0000-000000000269', '20000000-0000-0000-0000-000000000269',
  CASE WHEN n = 5 THEN NULL ELSE now() END,
  now()
FROM generate_series(1, 6) AS n;

CREATE FUNCTION pg_temp.corrected(p_n integer) RETURNS timestamptz
LANGUAGE sql AS $$
  SELECT results_corrected_at FROM public.matches
  WHERE id = ('30000000-0000-0000-0000-00000000026' || p_n)::uuid;
$$;

SELECT is(
  (SELECT count(*) FROM public.matches
   WHERE group_id = '20000000-0000-0000-0000-000000000269' AND results_corrected_at IS NOT NULL),
  0::bigint,
  'a new match has no correction time, even when the insert sets one'
);

SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub = '10000000-0000-0000-0000-000000000269';

-- Live scoring, then finishing the live match.
UPDATE public.matches SET sets = '[{"team1Score": 3, "team2Score": 2}]'
WHERE id = '30000000-0000-0000-0000-000000000265';
SELECT is(pg_temp.corrected(5), NULL, 'live scoring is not a correction');

UPDATE public.matches SET sets = '[{"team1Score": 6, "team2Score": 2}]', finished_at = now()
WHERE id = '30000000-0000-0000-0000-000000000265';
SELECT is(pg_temp.corrected(5), NULL, 'finishing a live match is not a correction');

-- A match finished at 0-0 counts only once its first score is entered.
UPDATE public.matches SET sets = '[{"team1Score": 6, "team2Score": 3}]'
WHERE id = '30000000-0000-0000-0000-000000000266';
SELECT is(pg_temp.corrected(6), NULL, 'entering the first score of a 0-0 match is not a correction');

-- Edits that leave the result alone, and a client writing the column.
UPDATE public.matches SET court_number = 3, results_corrected_at = now()
WHERE id = '30000000-0000-0000-0000-000000000264';
SELECT is(pg_temp.corrected(4), NULL, 'a court change is not a correction, and clients cannot set the time');

UPDATE public.matches SET sets = sets
WHERE id = '30000000-0000-0000-0000-000000000264';
SELECT is(pg_temp.corrected(4), NULL, 'saving the same result is not a correction');

-- Score, date and teams of a finished match.
UPDATE public.matches SET sets = '[{"team1Score": 4, "team2Score": 6}]'
WHERE id = '30000000-0000-0000-0000-000000000261';
SELECT is(pg_temp.corrected(1), now(), 'a score edit records the correction time');

UPDATE public.matches SET date = date - interval '1 day'
WHERE id = '30000000-0000-0000-0000-000000000262';
SELECT is(pg_temp.corrected(2), now(), 'a date edit records the correction time');

UPDATE public.matches
SET team2 = ARRAY['50000000-0000-0000-0000-000000000263', '50000000-0000-0000-0000-000000000265']::uuid[]
WHERE id = '30000000-0000-0000-0000-000000000263';
SELECT is(pg_temp.corrected(3), now(), 'a team edit records the correction time');

UPDATE public.matches SET court_number = 1
WHERE id = '30000000-0000-0000-0000-000000000261';
SELECT is(pg_temp.corrected(1), now(), 'a later edit that leaves the result alone keeps the correction time');

-- A non-member can neither see nor change the match.
SET LOCAL request.jwt.claim.sub = '10000000-0000-0000-0000-000000000270';
SELECT is_empty(
  $$ SELECT results_corrected_at FROM public.matches WHERE id = '30000000-0000-0000-0000-000000000261' $$,
  'a non-member cannot read when a match was corrected'
);
UPDATE public.matches SET sets = '[{"team1Score": 0, "team2Score": 6}]'
WHERE id = '30000000-0000-0000-0000-000000000264';
RESET ROLE;
SELECT is(pg_temp.corrected(4), NULL, 'a non-member cannot edit a match into a correction');

SELECT * FROM finish();
ROLLBACK;
