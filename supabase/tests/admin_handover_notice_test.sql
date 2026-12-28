BEGIN;

SELECT plan(12);

-- MAR-423: whoever a group is handed to when its only admin deletes their
-- account hears about it once, and sees a notice in the group until they close it.

-- Account 1 is the only admin; 2 has been there longer than 3.
INSERT INTO auth.users (id, email)
SELECT ('10000000-0000-0000-0000-00000042300' || n)::uuid, 'handover-' || n || '@example.com'
FROM generate_series(1, 3) AS n;
INSERT INTO public.groups (id, name, emoji, invite_code, created_by)
VALUES ('20000000-0000-0000-0000-000000000423', 'Handover', 'H', 'HAN423', '10000000-0000-0000-0000-000000423001');
INSERT INTO public.group_members (group_id, user_id, role, joined_at)
SELECT '20000000-0000-0000-0000-000000000423', ('10000000-0000-0000-0000-00000042300' || n)::uuid,
  CASE WHEN n = 1 THEN 'admin' ELSE 'member' END, now() - interval '1 day' * (10 - n)
FROM generate_series(1, 3) AS n;

-- What an account sees, asked as the apps do.
CREATE FUNCTION pg_temp.notice(p_account int, p_client_id text DEFAULT NULL) RETURNS boolean
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claims', jsonb_strip_nulls(jsonb_build_object(
    'sub', '10000000-0000-0000-0000-00000042300' || p_account, 'role', 'authenticated', 'client_id', p_client_id))::text, true);
  RETURN public.has_admin_handover_notice('20000000-0000-0000-0000-000000000423');
END;
$$;
-- What is waiting, as «account:what it says».
CREATE FUNCTION pg_temp.waiting() RETURNS text
LANGUAGE sql AS $$
  SELECT string_agg(right(q.user_id::text, 1) || ':' || coalesce(
    private.notification_content(q.group_id, q.user_id, q.kind, q.subject_id, q.details) ->> 'group', 'nothing'), ' ')
  FROM private.notification_queue AS q
  WHERE q.kind = 'admin_handover' AND q.group_id = '20000000-0000-0000-0000-000000000423';
$$;

SET LOCAL ROLE service_role;
SELECT lives_ok(
  $$SELECT public.prepare_account_deletion('10000000-0000-0000-0000-000000423001', '{}')$$,
  'the server hands the group over'
);
RESET ROLE;
DELETE FROM auth.users WHERE id = '10000000-0000-0000-0000-000000423001';

SELECT is(pg_temp.waiting(), '2:Handover', 'the new admin, and nobody else, gets one notification');

SET LOCAL ROLE authenticated;
SELECT ok(pg_temp.notice(2), 'the new admin has a notice');
SELECT ok(NOT pg_temp.notice(3), 'another member has none');
SELECT ok(NOT pg_temp.notice(2, 'mcp-client'), 'nor does an assistant with the new admin''s account');

SELECT pg_temp.notice(3);
SELECT public.dismiss_admin_handover_notice('20000000-0000-0000-0000-000000000423');
SELECT ok(pg_temp.notice(2), 'nobody closes it for someone else');
RESET ROLE;

UPDATE public.group_members SET role = 'member' WHERE user_id = '10000000-0000-0000-0000-000000423002';
SELECT is(pg_temp.waiting(), '2:nothing', 'no longer an admin: the notification is dropped');
SET LOCAL ROLE authenticated;
SELECT ok(NOT pg_temp.notice(2), 'and the notice is hidden');
RESET ROLE;
UPDATE public.group_members SET role = 'admin' WHERE user_id = '10000000-0000-0000-0000-000000423002';

SET LOCAL ROLE authenticated;
SELECT pg_temp.notice(2);
SELECT public.dismiss_admin_handover_notice('20000000-0000-0000-0000-000000000423');
SELECT ok(NOT pg_temp.notice(2), 'closing it hides it for good');
RESET ROLE;
SELECT is(pg_temp.waiting(), '2:nothing', 'and drops a notification that was still waiting');

SET LOCAL ROLE anon;
SELECT throws_ok($$SELECT public.has_admin_handover_notice('20000000-0000-0000-0000-000000000423')$$,
  '42501', NULL, 'signed-out callers cannot ask');
SELECT throws_ok($$SELECT public.dismiss_admin_handover_notice('20000000-0000-0000-0000-000000000423')$$,
  '42501', NULL, 'nor close one');
RESET ROLE;

SELECT * FROM finish();
ROLLBACK;
