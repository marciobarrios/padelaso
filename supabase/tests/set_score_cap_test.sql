BEGIN;

-- MAR-259: no write path stores a set score above 99, the cap that
-- MAX_SET_SCORE in packages/domain/src/matches.ts and create_match/update_match
-- already apply.

SELECT plan(7);

-- A command against the match's current revision.
CREATE FUNCTION pg_temp.command(p_command_id text, p_sequence integer, p_fields jsonb)
RETURNS jsonb
LANGUAGE sql
AS $function$
  SELECT jsonb_build_object(
    'version', 1,
    'matchId', '30000000-0000-0000-0000-000000000259',
    'sessionId', '40000000-0000-0000-0000-000000000259',
    'commandId', p_command_id,
    'clientId', 'watch-cap',
    'sequence', p_sequence,
    'expectedRevision', (public.native_match_snapshot('30000000-0000-0000-0000-000000000259') ->> 'revision')::bigint,
    'createdAt', to_char((clock_timestamp() - interval '1 second') AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
    'expiresAt', to_char((clock_timestamp() + interval '1 hour') AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
  ) || p_fields;
$function$;

INSERT INTO auth.users (id, email)
VALUES ('10000000-0000-0000-0000-000000000259', 'cap-scorer@example.com');

INSERT INTO public.groups (id, name, emoji, invite_code, created_by)
VALUES ('20000000-0000-0000-0000-000000000259', 'Cap group', 'P', 'CAP259', '10000000-0000-0000-0000-000000000259');

INSERT INTO public.group_members (group_id, user_id, role)
VALUES ('20000000-0000-0000-0000-000000000259', '10000000-0000-0000-0000-000000000259', 'member');

INSERT INTO public.matches (id, team1, team2, sets, created_by, group_id)
VALUES (
  '30000000-0000-0000-0000-000000000259', ARRAY[]::uuid[], ARRAY[]::uuid[],
  '[{"team1Score": 99, "team2Score": 0}]',
  '10000000-0000-0000-0000-000000000259', '20000000-0000-0000-0000-000000000259'
);

UPDATE native_private.match_state
SET session_id = '40000000-0000-0000-0000-000000000259', set_ids = ARRAY['set-1']
WHERE match_id = '30000000-0000-0000-0000-000000000259';

SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub = '10000000-0000-0000-0000-000000000259';

-- Web scorekeeper and Apple Watch (through /api/score).
SELECT throws_ok(
  $$ SELECT public.increment_match_score('30000000-0000-0000-0000-000000000259', 1, 1) $$,
  '22003',
  'Set scores go up to 99',
  'the score increment stops at 99'
);

-- Native scoring commands.
SELECT is(
  public.native_apply_command(pg_temp.command(
    'a0000000-0000-0000-0000-000000000259', 1,
    '{"kind": "score.delta", "setId": "set-1", "team": 1, "delta": 1}'
  )) - 'occurredAt' - 'commandId' - 'retryAfterMs' - 'canonicalRevision',
  '{"version": 1, "code": "INVALID_REQUEST", "message": "Set scores go up to 99"}'::jsonb,
  'a native score delta stops at 99'
);

SELECT is(
  public.native_apply_command(pg_temp.command(
    'a0000000-0000-0000-0000-000000000260', 1,
    '{"kind": "score.correct", "setId": "set-1", "score": {"team1Score": 100, "team2Score": 0}}'
  )) ->> 'code',
  'INVALID_REQUEST',
  'a native score correction above 99 is rejected'
);

-- Direct table writes (web match recording and editing).
SELECT throws_ok(
  $$ UPDATE public.matches SET sets = '[{"team1Score": 6, "team2Score": 100}]'
     WHERE id = '30000000-0000-0000-0000-000000000259' $$,
  '23514',
  NULL,
  'an edit cannot store a set score above 99'
);

SELECT throws_ok(
  $$ INSERT INTO public.matches (team1, team2, sets, created_by, group_id)
     VALUES (ARRAY[]::uuid[], ARRAY[]::uuid[], '[{"team1Score": 2147483647, "team2Score": 0}]',
       '10000000-0000-0000-0000-000000000259', '20000000-0000-0000-0000-000000000259') $$,
  '23514',
  NULL,
  'a new match cannot store a set score above 99'
);

SELECT lives_ok(
  $$ UPDATE public.matches SET sets = '[{"team1Score": 99, "team2Score": 99}, {"team1Score": 6, "team2Score": 4}]'
     WHERE id = '30000000-0000-0000-0000-000000000259' $$,
  'scores up to 99 are stored'
);

SELECT is(
  (SELECT sets FROM public.matches WHERE id = '30000000-0000-0000-0000-000000000259'),
  '[{"team1Score": 99, "team2Score": 99}, {"team1Score": 6, "team2Score": 4}]'::jsonb,
  'rejected writes left no score above 99'
);

SELECT * FROM finish();
ROLLBACK;
