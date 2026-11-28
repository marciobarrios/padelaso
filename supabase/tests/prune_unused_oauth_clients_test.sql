BEGIN;

SELECT plan(17);

-- ------------------------------------------------------------
-- Fixtures: one user and a set of OAuth clients.
--
-- Most clients are named "Claude" with Claude's callback and were registered
-- shortly before client 08, the twin the connection went through on (it has a
-- consent). Each of them would be pruned if it were not for the one property
-- its test checks.
-- ------------------------------------------------------------
INSERT INTO auth.users (id, email)
VALUES ('10000000-0000-0000-0000-000000000071', 'prune-oauth@example.com');

CREATE TEMP TABLE t0 AS SELECT now() - interval '2 days' AS at;

INSERT INTO auth.oauth_clients
  (id, client_name, registration_type, client_type, token_endpoint_auth_method, grant_types, redirect_uris, created_at, deleted_at)
SELECT v.id::uuid, v.name, v.reg::auth.oauth_registration_type, 'confidential', 'client_secret_post', 'authorization_code,refresh_token', v.uri, v.created_at, v.deleted_at
FROM t0, LATERAL (VALUES
  -- Pruned: unused, and its twin 08 went through 5 seconds later.
  ('70000000-0000-0000-0000-000000000001', 'Claude', 'dynamic', 'https://claude.ai/api/mcp/auth_callback', t0.at, NULL::timestamptz),
  -- Kept: the twin the connection went through on.
  ('70000000-0000-0000-0000-000000000008', 'Claude', 'dynamic', 'https://claude.ai/api/mcp/auth_callback', t0.at + interval '5 seconds', NULL),
  -- Kept: has a consent.
  ('70000000-0000-0000-0000-000000000003', 'Claude', 'dynamic', 'https://claude.ai/api/mcp/auth_callback', t0.at - interval '1 minute', NULL),
  -- Kept: has an authorization.
  ('70000000-0000-0000-0000-000000000004', 'Claude', 'dynamic', 'https://claude.ai/api/mcp/auth_callback', t0.at - interval '2 minutes', NULL),
  -- Kept: has a session.
  ('70000000-0000-0000-0000-000000000005', 'Claude', 'dynamic', 'https://claude.ai/api/mcp/auth_callback', t0.at - interval '3 minutes', NULL),
  -- Kept: registered by hand.
  ('70000000-0000-0000-0000-000000000006', 'Claude', 'manual', 'https://claude.ai/api/mcp/auth_callback', t0.at - interval '4 minutes', NULL),
  -- Untouched: already deleted.
  ('70000000-0000-0000-0000-000000000007', 'Claude', 'dynamic', 'https://claude.ai/api/mcp/auth_callback', t0.at - interval '5 minutes', '2026-01-01 00:00:00+00'),
  -- Kept: its twin came more than 10 minutes later.
  ('70000000-0000-0000-0000-000000000012', 'Claude', 'dynamic', 'https://claude.ai/api/mcp/auth_callback', t0.at - interval '20 minutes', NULL),
  -- Kept: same time, but a different client name.
  ('70000000-0000-0000-0000-000000000013', 'ChatGPT', 'dynamic', 'https://claude.ai/api/mcp/auth_callback', t0.at - interval '1 minute', NULL),
  -- Kept: same time, but different redirect URIs.
  ('70000000-0000-0000-0000-000000000014', 'Claude', 'dynamic', 'https://example.com/callback', t0.at - interval '1 minute', NULL),
  -- Kept: an abandoned connection; neither client of the pair was used.
  ('70000000-0000-0000-0000-000000000010', 'Cursor', 'dynamic', 'https://www.cursor.com/agents/mcp/oauth/callback', t0.at, NULL),
  ('70000000-0000-0000-0000-000000000011', 'Cursor', 'dynamic', 'https://www.cursor.com/agents/mcp/oauth/callback', t0.at + interval '5 seconds', NULL),
  -- Kept: registered within the last day, though its twin 09 went through.
  ('70000000-0000-0000-0000-000000000002', 'Claude', 'dynamic', 'https://claude.ai/api/mcp/auth_callback', now() - interval '1 hour', NULL),
  ('70000000-0000-0000-0000-000000000009', 'Claude', 'dynamic', 'https://claude.ai/api/mcp/auth_callback', now() - interval '1 hour' + interval '5 seconds', NULL)
) AS v(id, name, reg, uri, created_at, deleted_at);

INSERT INTO auth.oauth_consents (id, user_id, client_id, scopes)
VALUES
  ('71000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000071', '70000000-0000-0000-0000-000000000003', 'openid'),
  ('71000000-0000-0000-0000-000000000008', '10000000-0000-0000-0000-000000000071', '70000000-0000-0000-0000-000000000008', 'openid'),
  ('71000000-0000-0000-0000-000000000009', '10000000-0000-0000-0000-000000000071', '70000000-0000-0000-0000-000000000009', 'openid');

INSERT INTO auth.oauth_authorizations (id, authorization_id, client_id, redirect_uri, scope)
VALUES ('72000000-0000-0000-0000-000000000004', 'prune-test-authorization', '70000000-0000-0000-0000-000000000004', 'https://claude.ai/api/mcp/auth_callback', 'openid');

INSERT INTO auth.sessions (id, user_id, oauth_client_id)
VALUES ('73000000-0000-0000-0000-000000000005', '10000000-0000-0000-0000-000000000071', '70000000-0000-0000-0000-000000000005');

CREATE FUNCTION pg_temp.deleted(p_id text)
RETURNS boolean
LANGUAGE sql
AS $function$
  SELECT deleted_at IS NOT NULL FROM auth.oauth_clients WHERE id = p_id::uuid;
$function$;

-- ------------------------------------------------------------
-- Pruning
-- ------------------------------------------------------------
SELECT is(mcp_private.prune_unused_oauth_clients(), 1, 'prunes exactly one client');

SELECT ok(pg_temp.deleted('70000000-0000-0000-0000-000000000001'), 'unused client whose twin went through is soft-deleted');
SELECT ok(NOT pg_temp.deleted('70000000-0000-0000-0000-000000000008'), 'the twin the connection went through on is kept');
SELECT ok(NOT pg_temp.deleted('70000000-0000-0000-0000-000000000003'), 'client with a consent is kept');
SELECT ok(NOT pg_temp.deleted('70000000-0000-0000-0000-000000000004'), 'client with an authorization is kept');
SELECT ok(NOT pg_temp.deleted('70000000-0000-0000-0000-000000000005'), 'client with a session is kept');
SELECT ok(NOT pg_temp.deleted('70000000-0000-0000-0000-000000000006'), 'manually registered client is kept');
SELECT is((SELECT deleted_at FROM auth.oauth_clients WHERE id = '70000000-0000-0000-0000-000000000007'), '2026-01-01 00:00:00+00'::timestamptz, 'already deleted client keeps its deleted_at');
SELECT ok(NOT pg_temp.deleted('70000000-0000-0000-0000-000000000012'), 'client whose twin came over 10 minutes later is kept');
SELECT ok(NOT pg_temp.deleted('70000000-0000-0000-0000-000000000013'), 'client with a different name than the twin is kept');
SELECT ok(NOT pg_temp.deleted('70000000-0000-0000-0000-000000000014'), 'client with different redirect URIs than the twin is kept');
SELECT ok(NOT pg_temp.deleted('70000000-0000-0000-0000-000000000010') AND NOT pg_temp.deleted('70000000-0000-0000-0000-000000000011'), 'both clients of an abandoned connection are kept');
SELECT ok(NOT pg_temp.deleted('70000000-0000-0000-0000-000000000002'), 'client registered within the last day is kept');

SELECT is(mcp_private.prune_unused_oauth_clients(), 0, 'a second run prunes nothing');

-- ------------------------------------------------------------
-- Access and schedule
-- ------------------------------------------------------------
SELECT ok(
  NOT has_function_privilege('anon', 'mcp_private.prune_unused_oauth_clients()', 'execute')
  AND NOT has_function_privilege('authenticated', 'mcp_private.prune_unused_oauth_clients()', 'execute'),
  'anon and authenticated cannot execute prune_unused_oauth_clients'
);
SELECT ok(
  NOT has_function_privilege('service_role', 'mcp_private.prune_unused_oauth_clients()', 'execute'),
  'service_role cannot execute prune_unused_oauth_clients'
);

SELECT results_eq(
  $$ SELECT schedule, command FROM cron.job WHERE jobname = 'prune-unused-oauth-clients' $$,
  $$ VALUES ('0 4 1 * *'::text, 'select mcp_private.prune_unused_oauth_clients()'::text) $$,
  'cron job runs the prune at 04:00 UTC on the 1st of each month'
);

SELECT * FROM finish();
ROLLBACK;
