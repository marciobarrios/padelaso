BEGIN;

SELECT plan(5);

-- Deleting a group, as the web and the phone (MAR-397) do it: a plain DELETE
-- on public.groups. Only its admins may; its players, matches and events go
-- with it. A member, an outsider and anon delete nothing.

INSERT INTO auth.users (id, email)
VALUES
  ('10000000-0000-0000-0000-0000000003a1', 'delete-group-admin@example.com'),
  ('10000000-0000-0000-0000-0000000003a2', 'delete-group-member@example.com'),
  ('10000000-0000-0000-0000-0000000003a3', 'delete-group-outsider@example.com');

INSERT INTO public.groups (id, name, emoji, invite_code, created_by)
VALUES ('20000000-0000-0000-0000-0000000003a1', 'Doomed group', 'P', 'DLGR01', '10000000-0000-0000-0000-0000000003a1');

INSERT INTO public.group_members (group_id, user_id, role)
VALUES
  ('20000000-0000-0000-0000-0000000003a1', '10000000-0000-0000-0000-0000000003a1', 'admin'),
  ('20000000-0000-0000-0000-0000000003a1', '10000000-0000-0000-0000-0000000003a2', 'member');

INSERT INTO public.players (id, name, emoji, group_id)
VALUES
  ('50000000-0000-0000-0000-0000000003a1', 'Ana', 'A', '20000000-0000-0000-0000-0000000003a1'),
  ('50000000-0000-0000-0000-0000000003a2', 'Pablo', 'P', '20000000-0000-0000-0000-0000000003a1'),
  ('50000000-0000-0000-0000-0000000003a3', 'Lucia', 'L', '20000000-0000-0000-0000-0000000003a1'),
  ('50000000-0000-0000-0000-0000000003a4', 'Marta', 'M', '20000000-0000-0000-0000-0000000003a1');

INSERT INTO public.matches (id, group_id, created_by, date, team1, team2, sets)
VALUES (
  '60000000-0000-0000-0000-0000000003a1',
  '20000000-0000-0000-0000-0000000003a1',
  '10000000-0000-0000-0000-0000000003a1',
  '2026-12-01T19:00:00Z',
  ARRAY['50000000-0000-0000-0000-0000000003a1', '50000000-0000-0000-0000-0000000003a2']::uuid[],
  ARRAY['50000000-0000-0000-0000-0000000003a3', '50000000-0000-0000-0000-0000000003a4']::uuid[],
  '[{"team1Score": 6, "team2Score": 3}]'
);

INSERT INTO public.match_events (id, match_id, player_id, type, created_by)
VALUES ('70000000-0000-0000-0000-0000000003a1', '60000000-0000-0000-0000-0000000003a1',
        '50000000-0000-0000-0000-0000000003a1', 'ace', '10000000-0000-0000-0000-0000000003a1');

SET LOCAL ROLE anon;
SELECT is_empty(
  $$DELETE FROM public.groups WHERE id = '20000000-0000-0000-0000-0000000003a1' RETURNING id$$,
  'anon cannot delete a group'
);

SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub = '10000000-0000-0000-0000-0000000003a3';
SELECT is_empty(
  $$DELETE FROM public.groups WHERE id = '20000000-0000-0000-0000-0000000003a1' RETURNING id$$,
  'a non-member cannot delete the group'
);

SET LOCAL request.jwt.claim.sub = '10000000-0000-0000-0000-0000000003a2';
SELECT is_empty(
  $$DELETE FROM public.groups WHERE id = '20000000-0000-0000-0000-0000000003a1' RETURNING id$$,
  'a plain member cannot delete the group'
);

-- The admin: deleted, though it has players, a match and an event.
SET LOCAL request.jwt.claim.sub = '10000000-0000-0000-0000-0000000003a1';
SELECT results_eq(
  $$DELETE FROM public.groups WHERE id = '20000000-0000-0000-0000-0000000003a1' RETURNING id$$,
  $$VALUES ('20000000-0000-0000-0000-0000000003a1'::uuid)$$,
  'an admin deletes the group with its players and matches'
);

RESET ROLE;
SELECT ok(
  NOT EXISTS (SELECT 1 FROM public.players WHERE group_id = '20000000-0000-0000-0000-0000000003a1')
  AND NOT EXISTS (SELECT 1 FROM public.matches WHERE group_id = '20000000-0000-0000-0000-0000000003a1')
  AND NOT EXISTS (SELECT 1 FROM public.match_events WHERE id = '70000000-0000-0000-0000-0000000003a1'),
  'its players, matches and events went with it'
);

SELECT * FROM finish();
ROLLBACK;
