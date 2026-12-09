-- MAR-430: two live players in a group can't share a name.
--
-- The web and phone apps refuse a name another player in the group already
-- has, ignoring spaces, accents and capitals (playerNameProblem in
-- packages/domain/src/players.ts). Two members saving «Lucía» and «lucia» at
-- the same moment both passed that check; this index makes the second save
-- fail with 23505 on players_group_name_key, which the apps show as «Ya hay un
-- jugador con ese nombre en el grupo.». Deleted players don't hold their name.
--
-- Production had no such duplicates when this was written (36 live players);
-- if one appears before it is applied, creating the index fails and nothing
-- changes.

-- The comparable form of a name, as in the domain's `comparable`: spaces
-- collapsed and trimmed, accents dropped (NFD, then the combining marks
-- removed), lowercased. Only Unicode's combining-mark blocks are removed, so a
-- rare mark outside them keeps two names apart here while the apps still
-- refuse them; never the other way round. Immutable so an index can use it.
-- Not in an exposed schema: no RPC.
create function private.player_name_key(p_name text)
returns text
language sql
immutable
parallel safe
set search_path = ''
as $$
  select lower(
    regexp_replace(
      normalize(btrim(regexp_replace(p_name, '\s+', ' ', 'g')), NFD),
      '[\u0300-\u036f\u1ab0-\u1aff\u1dc0-\u1dff\u20d0-\u20ff\ufe20-\ufe2f]', '', 'g'
    )
  );
$$;

-- Postgres checks EXECUTE on an index's functions for every write, so the
-- roles that add or rename players need it.
revoke all on function private.player_name_key(text) from public, anon;
grant execute on function private.player_name_key(text) to authenticated, service_role;

create unique index players_group_name_key
  on public.players (group_id, private.player_name_key(name))
  where deleted_at is null;
