BEGIN;

SELECT plan(7);

-- Deleting a match, as the web and the phone (MAR-452) do it: a plain
-- DELETE on public.matches. Any member of the match's group may, admin or
-- not; its events go with it. Nobody outside the group may.

INSERT INTO auth.users (id, email)
VALUES
  ('10000000-0000-0000-0000-0000000000d1', 'delete-admin@example.com'),
  ('10000000-0000-0000-0000-0000000000d2', 'delete-member@example.com'),
  ('10000000-0000-0000-0000-0000000000d3', 'delete-outsider@example.com');

INSERT INTO public.groups (id, name, emoji, invite_code, created_by)
VALUES
  ('20000000-0000-0000-0000-0000000000d1', 'Delete group', 'P', 'DLMT01', '10000000-0000-0000-0000-0000000000d1'),
  ('20000000-0000-0000-0000-0000000000d2', 'Outsider group', 'P', 'DLMT02', '10000000-0000-0000-0000-0000000000d3');

INSERT INTO public.group_members (group_id, user_id, role)
VALUES
  ('20000000-0000-0000-0000-0000000000d1', '10000000-0000-0000-0000-0000000000d1', 'admin'),
  ('20000000-0000-0000-0000-0000000000d1', '10000000-0000-0000-0000-0000000000d2', 'member'),
  ('20000000-0000-0000-0000-0000000000d2', '10000000-0000-0000-0000-0000000000d3', 'admin');

INSERT INTO public.players (id, name, emoji, group_id)
VALUES
  ('50000000-0000-0000-0000-0000000000d1', 'Ana', 'A', '20000000-0000-0000-0000-0000000000d1'),
  ('50000000-0000-0000-0000-0000000000d2', 'Pablo', 'P', '20000000-0000-0000-0000-0000000000d1'),
  ('50000000-0000-0000-0000-0000000000d3', 'Lucia', 'L', '20000000-0000-0000-0000-0000000000d1'),
  ('50000000-0000-0000-0000-0000000000d4', 'Marta', 'M', '20000000-0000-0000-0000-0000000000d1');

-- Recorded by the admin, so the member deleting it is neither its creator nor an admin.
INSERT INTO public.matches (id, group_id, created_by, date, team1, team2, sets)
VALUES (
  '60000000-0000-0000-0000-0000000000d1',
  '20000000-0000-0000-0000-0000000000d1',
  '10000000-0000-0000-0000-0000000000d1',
  '2026-12-01T19:00:00Z',
  ARRAY['50000000-0000-0000-0000-0000000000d1', '50000000-0000-0000-0000-0000000000d2']::uuid[],
  ARRAY['50000000-0000-0000-0000-0000000000d3', '50000000-0000-0000-0000-0000000000d4']::uuid[],
  '[{"team1Score": 6, "team2Score": 3}]'
);

INSERT INTO public.match_events (id, match_id, player_id, type, created_by)
VALUES ('70000000-0000-0000-0000-0000000000d1', '60000000-0000-0000-0000-0000000000d1',
        '50000000-0000-0000-0000-0000000000d1', 'ace', '10000000-0000-0000-0000-0000000000d1');

-- Signed out: RLS shows no match, so nothing is deleted.
SET LOCAL ROLE anon;
SELECT is_empty(
  $$DELETE FROM public.matches WHERE id = '60000000-0000-0000-0000-0000000000d1' RETURNING id$$,
  'anon cannot delete a match'
);

-- Another group's member: the match is invisible to them, so nothing is deleted.
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub = '10000000-0000-0000-0000-0000000000d3';
SELECT is_empty(
  $$DELETE FROM public.matches WHERE id = '60000000-0000-0000-0000-0000000000d1' RETURNING id$$,
  'a non-member cannot delete the match'
);

RESET ROLE;
SELECT ok(
  EXISTS (SELECT 1 FROM public.matches WHERE id = '60000000-0000-0000-0000-0000000000d1'),
  'the match survives the non-member''s delete'
);

-- A plain member who didn't record it: deleted, events and all.
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub = '10000000-0000-0000-0000-0000000000d2';
SELECT results_eq(
  $$DELETE FROM public.matches WHERE id = '60000000-0000-0000-0000-0000000000d1' RETURNING id$$,
  $$VALUES ('60000000-0000-0000-0000-0000000000d1'::uuid)$$,
  'a member deletes the match'
);

-- Deleted elsewhere already: deleting again is not an error, and deletes nothing.
SELECT is_empty(
  $$DELETE FROM public.matches WHERE id = '60000000-0000-0000-0000-0000000000d1' RETURNING id$$,
  'deleting a match already gone deletes nothing'
);

RESET ROLE;
SELECT ok(
  NOT EXISTS (SELECT 1 FROM public.matches WHERE id = '60000000-0000-0000-0000-0000000000d1'),
  'the match is gone'
);
SELECT ok(
  NOT EXISTS (SELECT 1 FROM public.match_events WHERE match_id = '60000000-0000-0000-0000-0000000000d1'),
  'its events went with it'
);

SELECT * FROM finish();
ROLLBACK;
