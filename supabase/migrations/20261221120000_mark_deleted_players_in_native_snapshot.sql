-- MAR-611: the native match snapshot says which players were deleted.
--
-- Since MAR-257 a deleted player stays in their matches as a placeholder row.
-- The snapshot listed that row like any other player, so the phone scorer had
-- to recognise it by its name and emoji to leave it out of the highlight
-- choices, where the server would refuse it.
--
-- Each roster entry now carries `deleted`. Version 1 readers ignore fields
-- they don't know, so installed apps keep working.
--
-- The function below is the previous definition
-- (20261109113655_native_scoring_commands) with only that key added.
-- create or replace keeps its owner and grants: no client role can call it
-- directly. No table, policy, grant or row changes.
--
-- Rollback: run the previous definition again with create or replace, after
-- going back to an app that recognises the placeholder by name: without the
-- flag, the scorer offers deleted players again and the server refuses them.

create or replace function native_private.build_snapshot(p_match_id uuid)
returns jsonb
language sql
volatile
set search_path = ''
as $$
  select jsonb_build_object(
    'version', 1,
    'matchId', m.id,
    'sessionId', state.session_id,
    'groupId', m.group_id,
    'revision', state.revision,
    'generatedAt', native_private.timestamp(clock_timestamp()),
    'authorizationExpiresAt', null,
    'date', native_private.timestamp(m.date),
    'courtNumber', m.court_number,
    'roster', (
      select coalesce(
        jsonb_agg(
          jsonb_build_object(
            'id', player.id,
            'name', player.name,
            'emoji', player.emoji,
            'deleted', player.deleted_at is not null
          )
          order by player.id
        ),
        '[]'::jsonb
      )
      from public.players as player
      where player.id = any(m.team1 || m.team2)
        or exists (
          select 1 from public.match_events as event
          where event.match_id = m.id and event.player_id = player.id
        )
    ),
    'team1', to_jsonb(m.team1),
    'team2', to_jsonb(m.team2),
    'sets', (
      select coalesce(
        jsonb_agg(
          jsonb_build_object(
            'id', state.set_ids[item.position::integer],
            'team1Score', coalesce((item.score ->> 'team1Score')::bigint, 0),
            'team2Score', coalesce((item.score ->> 'team2Score')::bigint, 0)
          )
          order by item.position
        ),
        '[]'::jsonb
      )
      from jsonb_array_elements(m.sets) with ordinality as item(score, position)
    ),
    -- Scoring targets the latest set, matching the legacy increment RPC.
    'activeSetId', state.set_ids[cardinality(state.set_ids)],
    'events', (
      select coalesce(
        jsonb_agg(
          jsonb_build_object(
            'id', event.id,
            'playerId', event.player_id,
            'type', event.type,
            'sequence', event.sequence,
            'createdAt', native_private.timestamp(event.created_at)
          )
          order by event.sequence
        ),
        '[]'::jsonb
      )
      from public.match_events as event
      where event.match_id = m.id
    )
  )
  from public.matches as m
  join native_private.match_state as state on state.match_id = m.id
  where m.id = p_match_id;
$$;
