BEGIN;

SELECT plan(31);

-- ------------------------------------------------------------
-- Fixtures. Leaver (…4091) is:
--   * the only member of Solo,
--   * the only admin of Shared, with Early (joined first) and Late,
--   * one of two admins of CoAdmin, with Other admin.
-- ------------------------------------------------------------
INSERT INTO auth.users (id, email)
VALUES
  ('10000000-0000-0000-0000-000000004091', 'leaver@example.com'),
  ('10000000-0000-0000-0000-000000004092', 'early@example.com'),
  ('10000000-0000-0000-0000-000000004093', 'late@example.com'),
  ('10000000-0000-0000-0000-000000004094', 'other-admin@example.com');

INSERT INTO public.groups (id, name, emoji, invite_code, created_by)
VALUES
  ('20000000-0000-0000-0000-000000004091', 'Solo', 'S', 'DELAC1', '10000000-0000-0000-0000-000000004091'),
  ('20000000-0000-0000-0000-000000004092', 'Shared', 'S', 'DELAC2', '10000000-0000-0000-0000-000000004091'),
  ('20000000-0000-0000-0000-000000004093', 'CoAdmin', 'C', 'DELAC3', '10000000-0000-0000-0000-000000004094');

INSERT INTO public.group_members (group_id, user_id, role, joined_at)
VALUES
  ('20000000-0000-0000-0000-000000004091', '10000000-0000-0000-0000-000000004091', 'admin', '2026-01-01'),
  ('20000000-0000-0000-0000-000000004092', '10000000-0000-0000-0000-000000004091', 'admin', '2026-01-01'),
  ('20000000-0000-0000-0000-000000004092', '10000000-0000-0000-0000-000000004093', 'member', '2026-03-01'),
  ('20000000-0000-0000-0000-000000004092', '10000000-0000-0000-0000-000000004092', 'member', '2026-02-01'),
  ('20000000-0000-0000-0000-000000004093', '10000000-0000-0000-0000-000000004094', 'admin', '2026-01-01'),
  ('20000000-0000-0000-0000-000000004093', '10000000-0000-0000-0000-000000004091', 'admin', '2026-02-01'),
  ('20000000-0000-0000-0000-000000004093', '10000000-0000-0000-0000-000000004093', 'member', '2026-03-01');

INSERT INTO public.players (id, name, emoji, group_id, user_id, created_by)
VALUES
  ('50000000-0000-0000-0000-000000004091', 'Solo A', 'A', '20000000-0000-0000-0000-000000004091', '10000000-0000-0000-0000-000000004091', '10000000-0000-0000-0000-000000004091'),
  ('50000000-0000-0000-0000-000000004092', 'Solo B', 'B', '20000000-0000-0000-0000-000000004091', NULL, '10000000-0000-0000-0000-000000004091'),
  ('50000000-0000-0000-0000-000000004093', 'Solo C', 'C', '20000000-0000-0000-0000-000000004091', NULL, '10000000-0000-0000-0000-000000004091'),
  ('50000000-0000-0000-0000-000000004094', 'Solo D', 'D', '20000000-0000-0000-0000-000000004091', NULL, '10000000-0000-0000-0000-000000004091'),
  ('50000000-0000-0000-0000-000000004095', 'Leaver', 'L', '20000000-0000-0000-0000-000000004092', '10000000-0000-0000-0000-000000004091', '10000000-0000-0000-0000-000000004091'),
  ('50000000-0000-0000-0000-000000004096', 'Early', 'E', '20000000-0000-0000-0000-000000004092', '10000000-0000-0000-0000-000000004092', '10000000-0000-0000-0000-000000004091'),
  ('50000000-0000-0000-0000-000000004097', 'Late', 'T', '20000000-0000-0000-0000-000000004092', '10000000-0000-0000-0000-000000004093', '10000000-0000-0000-0000-000000004091'),
  ('50000000-0000-0000-0000-000000004098', 'Guest', 'G', '20000000-0000-0000-0000-000000004092', NULL, '10000000-0000-0000-0000-000000004091');

INSERT INTO public.matches (id, group_id, created_by, team1, team2, sets)
VALUES
  ('60000000-0000-0000-0000-000000004091', '20000000-0000-0000-0000-000000004091', '10000000-0000-0000-0000-000000004091',
   ARRAY['50000000-0000-0000-0000-000000004091', '50000000-0000-0000-0000-000000004092']::uuid[],
   ARRAY['50000000-0000-0000-0000-000000004093', '50000000-0000-0000-0000-000000004094']::uuid[],
   '[{"team1Score": 6, "team2Score": 3}]'),
  ('60000000-0000-0000-0000-000000004092', '20000000-0000-0000-0000-000000004092', '10000000-0000-0000-0000-000000004091',
   ARRAY['50000000-0000-0000-0000-000000004095', '50000000-0000-0000-0000-000000004096']::uuid[],
   ARRAY['50000000-0000-0000-0000-000000004097', '50000000-0000-0000-0000-000000004098']::uuid[],
   '[{"team1Score": 6, "team2Score": 4}]');

INSERT INTO public.match_events (match_id, player_id, type, created_by)
VALUES
  ('60000000-0000-0000-0000-000000004091', '50000000-0000-0000-0000-000000004091', 'vibora', '10000000-0000-0000-0000-000000004091'),
  ('60000000-0000-0000-0000-000000004092', '50000000-0000-0000-0000-000000004095', 'vibora', '10000000-0000-0000-0000-000000004091');

INSERT INTO public.profiles (id, player_id, display_name, avatar_url)
VALUES ('10000000-0000-0000-0000-000000004091', '50000000-0000-0000-0000-000000004095', 'Leaver', 'https://example.com/a.png')
ON CONFLICT (id) DO UPDATE SET display_name = excluded.display_name, avatar_url = excluded.avatar_url;

INSERT INTO public.user_preferences (user_id, locale)
VALUES ('10000000-0000-0000-0000-000000004091', 'en');

INSERT INTO public.score_tokens (token, created_by, current_match_id, expires_at)
VALUES ('delete-account-token', '10000000-0000-0000-0000-000000004091', '60000000-0000-0000-0000-000000004092', 'infinity');

INSERT INTO auth.sessions (id, user_id)
VALUES ('70000000-0000-0000-0000-000000004091', '10000000-0000-0000-0000-000000004091');

CREATE FUNCTION pg_temp.act_as(p_user uuid)
RETURNS void
LANGUAGE sql
AS $function$
  SELECT set_config('request.jwt.claims', jsonb_build_object(
    'sub', p_user, 'role', 'authenticated', 'aud', 'authenticated'
  )::text, true);
$function$;

-- ------------------------------------------------------------
-- Only the service role can run it, and nobody else reads the handovers.
-- ------------------------------------------------------------
SELECT ok(
  NOT has_function_privilege('authenticated', 'public.prepare_account_deletion(uuid, uuid[])', 'EXECUTE')
    AND NOT has_function_privilege('anon', 'public.prepare_account_deletion(uuid, uuid[])', 'EXECUTE'),
  'Signed-in and anonymous clients cannot run prepare_account_deletion'
);

SELECT ok(
  has_function_privilege('service_role', 'public.prepare_account_deletion(uuid, uuid[])', 'EXECUTE'),
  'The service role can run prepare_account_deletion'
);

SELECT ok(
  NOT has_schema_privilege('authenticated', 'account_private', 'USAGE')
    AND NOT has_schema_privilege('anon', 'account_private', 'USAGE'),
  'Clients cannot reach the handover records'
);

SET LOCAL ROLE authenticated;
SELECT pg_temp.act_as('10000000-0000-0000-0000-000000004091');
SELECT throws_ok(
  $$SELECT public.prepare_account_deletion('10000000-0000-0000-0000-000000004092', '{}')$$,
  '42501',
  NULL,
  'A member cannot run it for another account'
);
RESET ROLE;

-- ------------------------------------------------------------
-- Preparing the deletion.
-- ------------------------------------------------------------
SET LOCAL ROLE service_role;
SELECT throws_ok(
  $$SELECT public.prepare_account_deletion('10000000-0000-0000-0000-000000004091', '{}')$$,
  'P0409',
  NULL,
  'It refuses when it would delete a group the person did not confirm'
);
RESET ROLE;

SELECT ok(
  EXISTS (SELECT 1 FROM public.groups WHERE id = '20000000-0000-0000-0000-000000004091')
    AND (SELECT role FROM public.group_members
         WHERE group_id = '20000000-0000-0000-0000-000000004092' AND user_id = '10000000-0000-0000-0000-000000004092') = 'member',
  'and changes nothing'
);

SET LOCAL ROLE service_role;
CREATE TEMP TABLE prepared AS
SELECT public.prepare_account_deletion(
  '10000000-0000-0000-0000-000000004091',
  ARRAY['20000000-0000-0000-0000-000000004091']::uuid[]
) AS result;
RESET ROLE;

SELECT is(
  (SELECT result FROM prepared),
  '{"deleted_groups": ["20000000-0000-0000-0000-000000004091"], "handed_over": [{"group_id": "20000000-0000-0000-0000-000000004092", "new_admin_id": "10000000-0000-0000-0000-000000004092"}]}'::jsonb,
  'It reports the deleted group and the handover'
);

SELECT ok(
  NOT EXISTS (SELECT 1 FROM public.groups WHERE id = '20000000-0000-0000-0000-000000004091'),
  'A group where the account is the only member is deleted'
);

SELECT ok(
  NOT EXISTS (SELECT 1 FROM public.matches WHERE group_id = '20000000-0000-0000-0000-000000004091')
    AND NOT EXISTS (SELECT 1 FROM public.players WHERE group_id = '20000000-0000-0000-0000-000000004091')
    AND NOT EXISTS (SELECT 1 FROM public.match_events WHERE match_id = '60000000-0000-0000-0000-000000004091'),
  'Its matches, players and events go with it'
);

SELECT is(
  (SELECT role FROM public.group_members
   WHERE group_id = '20000000-0000-0000-0000-000000004092' AND user_id = '10000000-0000-0000-0000-000000004092'),
  'admin',
  'The longest-standing member becomes admin of a group the account was the only admin of'
);

SELECT is(
  (SELECT role FROM public.group_members
   WHERE group_id = '20000000-0000-0000-0000-000000004092' AND user_id = '10000000-0000-0000-0000-000000004093'),
  'member',
  'Later members stay members'
);

SELECT is(
  (SELECT array_agg(new_admin_id::text) FROM account_private.group_admin_handovers
   WHERE group_id = '20000000-0000-0000-0000-000000004092'),
  ARRAY['10000000-0000-0000-0000-000000004092'],
  'The handover is recorded for the new admin'
);

SELECT is(
  (SELECT role FROM public.group_members
   WHERE group_id = '20000000-0000-0000-0000-000000004093' AND user_id = '10000000-0000-0000-0000-000000004093'),
  'member',
  'A group with another admin gets no new admin'
);

SELECT ok(
  NOT EXISTS (SELECT 1 FROM account_private.group_admin_handovers WHERE group_id = '20000000-0000-0000-0000-000000004093'),
  'and no handover is recorded for it'
);

-- ------------------------------------------------------------
-- Deleting the account (what auth.admin.deleteUser does to the row).
-- ------------------------------------------------------------
DELETE FROM auth.users WHERE id = '10000000-0000-0000-0000-000000004091';

SELECT ok(
  NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = '10000000-0000-0000-0000-000000004091'),
  'The profile (name, photo) is deleted'
);

SELECT ok(
  NOT EXISTS (SELECT 1 FROM public.user_preferences WHERE user_id = '10000000-0000-0000-0000-000000004091'),
  'The preferences are deleted'
);

SELECT ok(
  NOT EXISTS (SELECT 1 FROM public.group_members WHERE user_id = '10000000-0000-0000-0000-000000004091'),
  'The memberships are deleted'
);

SELECT ok(
  NOT EXISTS (SELECT 1 FROM auth.sessions WHERE user_id = '10000000-0000-0000-0000-000000004091'),
  'Every session ends'
);

SELECT ok(
  NOT EXISTS (SELECT 1 FROM public.score_tokens WHERE token = 'delete-account-token'),
  'The Watch and Shortcut token stops working'
);

SELECT is(
  ARRAY(
    SELECT c.conrelid::regclass::text || ':' || c.confdeltype::text
    FROM pg_constraint AS c
    WHERE c.contype = 'f' AND c.confrelid = 'auth.users'::regclass
      AND c.conrelid IN ('auth.oauth_authorizations'::regclass, 'auth.oauth_consents'::regclass)
    ORDER BY 1
  ),
  ARRAY['auth.oauth_authorizations:c', 'auth.oauth_consents:c'],
  'AI assistant connections (OAuth grants) are deleted with the account'
);

SELECT is(
  (SELECT user_id FROM public.players WHERE id = '50000000-0000-0000-0000-000000004095'),
  NULL,
  'The player stays in the group, unlinked from the account'
);

SELECT ok(
  EXISTS (SELECT 1 FROM public.matches WHERE id = '60000000-0000-0000-0000-000000004092' AND created_by IS NULL),
  'The matches they played stay'
);

SELECT ok(
  EXISTS (SELECT 1 FROM public.match_events WHERE match_id = '60000000-0000-0000-0000-000000004092' AND created_by IS NULL),
  'Their match events stay'
);

SELECT ok(
  EXISTS (SELECT 1 FROM public.groups WHERE id = '20000000-0000-0000-0000-000000004092' AND created_by IS NULL),
  'The handed-over group stays'
);

SELECT is(
  (SELECT count(*)::int FROM public.group_members WHERE group_id = '20000000-0000-0000-0000-000000004092' AND role = 'admin'),
  1,
  'The handed-over group still has exactly one admin'
);

-- ------------------------------------------------------------
-- MAR-431: two co-admins delete their accounts at the same time. Each
-- prepares while the other is still an admin, so neither hands the group
-- over; the second account to go must still leave the group an admin.
-- ------------------------------------------------------------
INSERT INTO auth.users (id, email)
VALUES
  ('10000000-0000-0000-0000-000000004311', 'co-admin-a@example.com'),
  ('10000000-0000-0000-0000-000000004312', 'co-admin-b@example.com'),
  ('10000000-0000-0000-0000-000000004313', 'stayer-early@example.com'),
  ('10000000-0000-0000-0000-000000004314', 'stayer-late@example.com'),
  ('10000000-0000-0000-0000-000000004315', 'only-admin-leaving@example.com');

INSERT INTO public.groups (id, name, emoji, invite_code, created_by)
VALUES
  ('20000000-0000-0000-0000-000000004311', 'Race', 'R', 'DELAC4', '10000000-0000-0000-0000-000000004311'),
  ('20000000-0000-0000-0000-000000004312', 'Left', 'L', 'DELAC5', '10000000-0000-0000-0000-000000004315');

INSERT INTO public.group_members (group_id, user_id, role, joined_at)
VALUES
  ('20000000-0000-0000-0000-000000004311', '10000000-0000-0000-0000-000000004311', 'admin', '2026-01-01'),
  ('20000000-0000-0000-0000-000000004311', '10000000-0000-0000-0000-000000004312', 'admin', '2026-01-02'),
  ('20000000-0000-0000-0000-000000004311', '10000000-0000-0000-0000-000000004314', 'member', '2026-03-01'),
  ('20000000-0000-0000-0000-000000004311', '10000000-0000-0000-0000-000000004313', 'member', '2026-02-01'),
  ('20000000-0000-0000-0000-000000004312', '10000000-0000-0000-0000-000000004315', 'admin', '2026-01-01'),
  ('20000000-0000-0000-0000-000000004312', '10000000-0000-0000-0000-000000004313', 'member', '2026-02-01');

SET LOCAL ROLE service_role;
SELECT is(
  public.prepare_account_deletion('10000000-0000-0000-0000-000000004311', '{}')
    || public.prepare_account_deletion('10000000-0000-0000-0000-000000004312', '{}'),
  '{"deleted_groups": [], "handed_over": []}'::jsonb,
  'Two co-admins preparing together each see the other as staying'
);
RESET ROLE;

DELETE FROM auth.users WHERE id = '10000000-0000-0000-0000-000000004311';

SELECT is(
  (SELECT role FROM public.group_members
   WHERE group_id = '20000000-0000-0000-0000-000000004311' AND user_id = '10000000-0000-0000-0000-000000004313'),
  'member',
  'While one co-admin remains, nobody else becomes admin'
);

DELETE FROM auth.users WHERE id = '10000000-0000-0000-0000-000000004312';

SELECT is(
  ARRAY(SELECT user_id::text FROM public.group_members
        WHERE group_id = '20000000-0000-0000-0000-000000004311' AND role = 'admin'),
  ARRAY['10000000-0000-0000-0000-000000004313'],
  'When the last co-admin goes, the longest-standing member becomes the only admin'
);

SELECT is(
  (SELECT array_agg(new_admin_id::text) FROM account_private.group_admin_handovers
   WHERE group_id = '20000000-0000-0000-0000-000000004311'),
  ARRAY['10000000-0000-0000-0000-000000004313'],
  'and the handover is recorded for the new admin'
);

-- MAR-396: an only admin leaving hands the group to the longest-standing
-- member too, but leaving isn't deleting an account, so nothing is recorded
-- for the deleted-account notice.
SET LOCAL ROLE authenticated;
SELECT pg_temp.act_as('10000000-0000-0000-0000-000000004315');
DELETE FROM public.group_members
WHERE group_id = '20000000-0000-0000-0000-000000004312' AND user_id = '10000000-0000-0000-0000-000000004315';
RESET ROLE;

SELECT is(
  ARRAY(SELECT user_id::text FROM public.group_members
        WHERE group_id = '20000000-0000-0000-0000-000000004312' AND role = 'admin'),
  ARRAY['10000000-0000-0000-0000-000000004313'],
  'An only admin leaving a group makes the longest-standing member admin'
);

SELECT ok(
  NOT EXISTS (SELECT 1 FROM account_private.group_admin_handovers WHERE group_id = '20000000-0000-0000-0000-000000004312'),
  'and records no account-deletion handover'
);

SELECT * FROM finish();
ROLLBACK;
