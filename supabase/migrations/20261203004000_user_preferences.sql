-- MAR-317: each account's chosen app language.
--
-- The web app, the native app and (later) the MCP server need one place that
-- says which language a user picked. It lives in its own table, not on
-- public.profiles, because every signed-in user can read every profile; a
-- user's preferences are theirs alone.
--
-- One row per account, created on the first change. No row, or a null
-- locale, means "Automático": use the device or browser language when
-- Padelaso supports it, otherwise Spanish. So every existing and every new
-- account starts on Automático without a backfill.
--
-- Writes need no user id from the client: user_id defaults to auth.uid(), so
-- an upsert of { locale } lands on the caller's own row.
create table public.user_preferences (
  user_id uuid primary key default auth.uid() references auth.users on delete cascade,
  -- Supported language codes. Adding a language means widening this check in
  -- a new migration, together with the shared list in @padelaso/data
  -- (SUPPORTED_LOCALES in packages/data/src/contracts.ts).
  locale text constraint user_preferences_locale_supported check (locale in ('es', 'en'))
);

comment on table public.user_preferences is
  'Per-account settings, readable and writable only by their owner. No row means every setting is on its default.';
comment on column public.user_preferences.locale is
  'App language: a supported code, or null for Automático (device or browser language, else Spanish).';

alter table public.user_preferences enable row level security;

-- Owners read and write their own row. user_id is fixed at insert: updates
-- may change only the locale, and there is no delete (set null instead; the
-- row goes with the account).
revoke all on table public.user_preferences from public, anon, authenticated;
grant select on table public.user_preferences to authenticated;
grant insert (user_id, locale) on table public.user_preferences to authenticated;
grant update (locale) on table public.user_preferences to authenticated;

create policy "Users read their own preferences"
  on public.user_preferences for select
  to authenticated
  using (user_id = (select auth.uid()));

create policy "Users create their own preferences"
  on public.user_preferences for insert
  to authenticated
  with check (user_id = (select auth.uid()));

create policy "Users update their own preferences"
  on public.user_preferences for update
  to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- MAR-144: OAuth client tokens (MCP) get no direct access. The Data API
-- pre-request guard already refuses /user_preferences; this covers GraphQL and
-- Realtime, and keeps oauth_client_lockdown_test's every-table check true.
create policy "OAuth clients have no access"
  on public.user_preferences as restrictive for all
  to authenticated
  using ((select auth.jwt() ->> 'client_id') is null)
  with check ((select auth.jwt() ->> 'client_id') is null);
