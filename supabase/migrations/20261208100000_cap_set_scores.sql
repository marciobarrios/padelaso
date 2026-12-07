-- MAR-259: cap set scores at 99 on every write path.
--
-- 99 is MAX_SET_SCORE in packages/domain/src/matches.ts, which create_match and
-- update_match already enforce. Other writers only checked for an integer, and
-- native scoring accepted up to 2,147,483,647 games. Since MAR-254, every match
-- write replays the group's Elo and season standings, which sum games as
-- integers, so one oversized score would make every later write in that group
-- fail.
--
-- * public.matches: a check constraint covers every writer, including the web
--   app's direct inserts and updates under RLS. Production was checked before
--   this migration (2026-12-08): 207 set rows, highest score 11.
-- * increment_match_score (web scorekeeper, Apple Watch and Shortcut through
--   /api/score): a clear error instead of the constraint's.
-- * Native scoring commands: a corrected or incremented score above 99 is an
--   INVALID_REQUEST, as before for scores above the integer limit.
--
-- The functions below are the previous definitions with only the cap changed.

-- Checked in a second step, so adding it doesn't block writes while existing
-- rows are scanned. In lax mode a non-number score compares as unknown and is
-- left to the other checks.
alter table public.matches
  add constraint matches_set_scores_within_cap
  check (not jsonb_path_exists(sets, '$[*] ? (@.team1Score > 99 || @.team2Score > 99)'))
  not valid;

alter table public.matches validate constraint matches_set_scores_within_cap;

create or replace function public.increment_match_score(
  p_match_id uuid,
  p_team int,
  p_delta int,
  p_new_set boolean default false
) returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  current_sets jsonb;
  last_index int;
  field text;
  current_val int;
  new_val int;
begin
  if p_team not in (1, 2) then
    raise exception 'team must be 1 or 2' using errcode = '22023';
  end if;

  -- Row lock: serialize concurrent score writes against this match
  select sets into current_sets
  from public.matches
  where id = p_match_id
  for update;

  if not found then
    raise exception 'match % not found', p_match_id using errcode = 'P0002';
  end if;

  if p_new_set then
    current_sets := coalesce(current_sets, '[]'::jsonb)
      || jsonb_build_array(jsonb_build_object('team1Score', 0, 'team2Score', 0));
  end if;

  if current_sets is null or jsonb_array_length(current_sets) = 0 then
    current_sets := jsonb_build_array(
      jsonb_build_object('team1Score', 0, 'team2Score', 0)
    );
  end if;

  last_index := jsonb_array_length(current_sets) - 1;
  field := case when p_team = 1 then 'team1Score' else 'team2Score' end;
  current_val := coalesce((current_sets -> last_index ->> field)::int, 0);
  new_val := greatest(0, current_val + p_delta);

  if new_val > 99 then
    raise exception 'Set scores go up to 99' using errcode = '22003';
  end if;

  current_sets := jsonb_set(
    current_sets,
    array[last_index::text, field],
    to_jsonb(new_val)
  );

  update public.matches set sets = current_sets where id = p_match_id;

  return current_sets;
end;
$$;

create or replace function native_private.command_is_well_formed(c jsonb)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  max_safe constant numeric := 9007199254740991;
  max_score constant numeric := 99;
  fields text[];
  id_field text;
begin
  fields := case c ->> 'kind'
    when 'score.delta' then array['setId', 'team', 'delta']
    when 'score.correct' then array['setId', 'score']
    when 'set.create' then array['afterSetId', 'setId']
    when 'event.create' then array['eventId', 'playerId', 'type']
    when 'event.undo' then array['eventId']
  end;
  if fields is null then
    return false;
  end if;

  if (select array_agg(k order by k) from jsonb_object_keys(c) as k) is distinct from (
    select array_agg(k order by k)
    from unnest(fields || array[
      'version', 'matchId', 'sessionId', 'commandId', 'clientId', 'sequence',
      'expectedRevision', 'createdAt', 'expiresAt', 'kind'
    ]) as k
  ) then
    return false;
  end if;

  foreach id_field in array array['matchId', 'sessionId', 'clientId'] loop
    if jsonb_typeof(c -> id_field) <> 'string'
      or length(c ->> id_field) not between 1 and 128 then
      return false;
    end if;
  end loop;

  foreach id_field in array array['setId', 'eventId', 'playerId'] loop
    if c ? id_field and (
      jsonb_typeof(c -> id_field) <> 'string'
      or length(c ->> id_field) not between 1 and 128
    ) then
      return false;
    end if;
  end loop;

  foreach id_field in array array['sequence', 'expectedRevision'] loop
    if jsonb_typeof(c -> id_field) <> 'number'
      or (c ->> id_field)::numeric not between 0 and max_safe
      or (c ->> id_field)::numeric <> trunc((c ->> id_field)::numeric) then
      return false;
    end if;
  end loop;

  case c ->> 'kind'
    when 'score.delta' then
      return (c -> 'team') in ('1'::jsonb, '2'::jsonb)
        and (c -> 'delta') in ('-1'::jsonb, '1'::jsonb);
    when 'score.correct' then
      return jsonb_typeof(c -> 'score') = 'object'
        and (select count(*) from jsonb_object_keys(c -> 'score')) = 2
        and jsonb_typeof(c #> '{score,team1Score}') = 'number'
        and jsonb_typeof(c #> '{score,team2Score}') = 'number'
        and (c #>> '{score,team1Score}')::numeric between 0 and max_score
        and (c #>> '{score,team2Score}')::numeric between 0 and max_score
        and (c #>> '{score,team1Score}')::numeric = trunc((c #>> '{score,team1Score}')::numeric)
        and (c #>> '{score,team2Score}')::numeric = trunc((c #>> '{score,team2Score}')::numeric);
    when 'set.create' then
      return jsonb_typeof(c -> 'afterSetId') = 'null'
        or (
          jsonb_typeof(c -> 'afterSetId') = 'string'
          and length(c ->> 'afterSetId') between 1 and 128
        );
    when 'event.create' then
      return jsonb_typeof(c -> 'type') = 'string'
        and length(c ->> 'type') between 1 and 64;
    else
      return true;
  end case;
end;
$$;

create or replace function public.native_apply_command(p_command jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
set lock_timeout = '3s'
as $$
declare
  v_user_id uuid := (select auth.uid());
  v_now timestamptz := clock_timestamp();
  -- Echoed as sent: Swift's UUID generates uppercase text.
  v_command_text text;
  v_command_id uuid;
  v_created_at timestamptz;
  v_expires_at timestamptz;
  v_match_id uuid;
  v_kind text;
  v_group_id uuid;
  v_team1 uuid[];
  v_team2 uuid[];
  v_sets jsonb;
  v_state native_private.match_state%rowtype;
  v_receipt native_private.command_receipts%rowtype;
  v_expected_revision bigint;
  v_sequence bigint;
  v_last_sequence bigint;
  v_set_id text;
  v_set_index integer;
  v_set_count integer;
  v_field text;
  v_score bigint;
  v_event_id uuid;
  v_player_id uuid;
  v_applied_revision bigint;
begin
  if jsonb_typeof(p_command) is distinct from 'object' then
    return native_private.error(null, 'INVALID_REQUEST', 'Command must be a JSON object');
  end if;

  v_command_id := native_private.try_uuid(p_command ->> 'commandId');
  if v_command_id is not null and jsonb_typeof(p_command -> 'commandId') = 'string' then
    v_command_text := p_command ->> 'commandId';
  else
    v_command_id := null;
  end if;

  if v_user_id is null then
    return native_private.error(v_command_text, 'AUTH_EXPIRED', 'Authenticate again');
  end if;

  if (p_command -> 'version') is distinct from '1'::jsonb then
    return native_private.error(v_command_text, 'UNSUPPORTED_VERSION', 'Unsupported command version');
  end if;

  if v_command_id is null or not native_private.command_is_well_formed(p_command) then
    return native_private.error(v_command_text, 'INVALID_REQUEST', 'Malformed command');
  end if;

  v_created_at := native_private.try_timestamp(p_command ->> 'createdAt');
  v_expires_at := native_private.try_timestamp(p_command ->> 'expiresAt');
  if v_created_at is null or v_expires_at is null
    or v_expires_at <= v_created_at
    or v_expires_at - v_created_at > interval '24 hours'
    -- createdAt is client-supplied. Without this bound, a future-dated command
    -- could outlive its receipt and then be applied a second time.
    or v_expires_at > v_now + interval '24 hours 5 minutes' then
    return native_private.error(v_command_text, 'INVALID_REQUEST', 'Invalid command lifetime');
  end if;

  -- Checked before the receipt lookup, so the outcome is the same whether or not
  -- the receipt has been evicted.
  if v_expires_at <= v_now then
    return native_private.error(v_command_text, 'COMMAND_EXPIRED', 'Command expired');
  end if;

  v_match_id := native_private.try_uuid(p_command ->> 'matchId');
  v_kind := p_command ->> 'kind';
  v_expected_revision := (p_command ->> 'expectedRevision')::bigint;
  v_sequence := (p_command ->> 'sequence')::bigint;

  -- This block is a subtransaction: any exception below undoes the whole command.
  begin
    -- Lock order is always match, then state, as legacy writers do through their
    -- triggers. This row lock serializes commands for the match, so a concurrent
    -- identical retry waits and then finds the receipt.
    select group_id, team1, team2, sets
    into v_group_id, v_team1, v_team2, v_sets
    from public.matches
    where id = v_match_id
    for update;

    if not found then
      return native_private.error(v_command_text, 'NOT_FOUND', 'Match not found');
    end if;

    -- Before replay as well: a removed member cannot read through a retry.
    if not exists (
      select 1 from public.group_members
      where group_id = v_group_id and user_id = v_user_id
    ) then
      return native_private.error(v_command_text, 'FORBIDDEN', 'Not a member of this match''s group');
    end if;

    select * into strict v_state
    from native_private.match_state
    where match_id = v_match_id
    for update;

    delete from native_private.command_receipts
    where user_id = v_user_id and retain_until < v_now;

    select * into v_receipt
    from native_private.command_receipts
    where user_id = v_user_id and command_id = v_command_id;

    if found and v_receipt.payload <> p_command then
      return native_private.error(
        v_command_text, 'COMMAND_ID_REUSED', 'Command ID was used with a different payload',
        v_state.revision
      );
    end if;

    if (p_command ->> 'sessionId') is distinct from v_state.session_id::text then
      return native_private.error(
        v_command_text, 'STALE_SESSION', 'Scoring session was replaced', v_state.revision
      );
    end if;

    if v_receipt.command_id is not null then
      return jsonb_build_object(
        'version', 1,
        'matchId', v_match_id,
        'sessionId', v_state.session_id,
        'commandId', v_command_text,
        'status', 'replayed',
        'appliedRevision', v_receipt.applied_revision,
        'acknowledgedAt', native_private.timestamp(clock_timestamp()),
        'snapshot', native_private.build_snapshot(v_match_id)
      );
    end if;

    if v_expected_revision <> v_state.revision then
      return native_private.error(
        v_command_text, 'STALE_REVISION', 'Match changed; resynchronize', v_state.revision
      );
    end if;

    select last_sequence into v_last_sequence
    from native_private.client_sequences
    where user_id = v_user_id
      and session_id = v_state.session_id
      and client_id = p_command ->> 'clientId';

    if v_last_sequence is not null and v_sequence <= v_last_sequence then
      return native_private.error(
        v_command_text, 'OUT_OF_ORDER', 'Command sequence is not newer than the last applied',
        v_state.revision
      );
    end if;

    v_set_id := p_command ->> 'setId';
    v_set_count := cardinality(v_state.set_ids);

    case v_kind
      when 'score.delta', 'score.correct' then
        v_set_index := array_position(v_state.set_ids, v_set_id);
        if v_set_index is null or (v_kind = 'score.delta' and v_set_index <> v_set_count) then
          return native_private.error(
            v_command_text, 'STALE_SET', 'Set is not the expected scoring target', v_state.revision
          );
        end if;

        if v_kind = 'score.correct' then
          update public.matches
          set sets = jsonb_set(sets, array[(v_set_index - 1)::text], p_command -> 'score')
          where id = v_match_id;
        else
          v_field := case when (p_command -> 'team') = '1'::jsonb then 'team1Score' else 'team2Score' end;
          v_score := greatest(
            0,
            coalesce((v_sets -> (v_set_index - 1) ->> v_field)::bigint, 0)
              + (p_command ->> 'delta')::bigint
          );
          if v_score > 99 then
            return native_private.error(
              v_command_text, 'INVALID_REQUEST', 'Set scores go up to 99', v_state.revision
            );
          end if;
          update public.matches
          set sets = jsonb_set(sets, array[(v_set_index - 1)::text, v_field], to_jsonb(v_score))
          where id = v_match_id;
        end if;

      when 'set.create' then
        if (p_command ->> 'afterSetId') is distinct from v_state.set_ids[v_set_count] then
          return native_private.error(
            v_command_text, 'STALE_SET', 'Predecessor is not the latest set', v_state.revision
          );
        end if;
        if v_set_id = any(v_state.set_ids) then
          return native_private.error(
            v_command_text, 'INVALID_REQUEST', 'Set ID already exists', v_state.revision
          );
        end if;
        if v_set_count >= 100 then
          return native_private.error(
            v_command_text, 'INVALID_REQUEST', 'Match set limit reached', v_state.revision
          );
        end if;
        -- IDs first, so the match trigger keeps this client-chosen ID.
        update native_private.match_state
        set set_ids = set_ids || v_set_id
        where match_id = v_match_id;
        update public.matches
        set sets = sets || jsonb_build_array(jsonb_build_object('team1Score', 0, 'team2Score', 0))
        where id = v_match_id;

      when 'event.create' then
        v_event_id := native_private.try_uuid(p_command ->> 'eventId');
        v_player_id := native_private.try_uuid(p_command ->> 'playerId');
        if v_event_id is null then
          return native_private.error(
            v_command_text, 'INVALID_REQUEST', 'Event ID must be a UUID', v_state.revision
          );
        end if;
        if v_player_id is null or not (v_player_id = any(v_team1 || v_team2)) then
          return native_private.error(
            v_command_text, 'INVALID_REQUEST', 'Player is not part of this match', v_state.revision
          );
        end if;
        if exists (select 1 from public.match_events where id = v_event_id) then
          return native_private.error(
            v_command_text, 'INVALID_REQUEST', 'Event ID already exists', v_state.revision
          );
        end if;
        insert into public.match_events (id, match_id, player_id, type, created_by)
        values (v_event_id, v_match_id, v_player_id, p_command ->> 'type', v_user_id);

      when 'event.undo' then
        v_event_id := native_private.try_uuid(p_command ->> 'eventId');
        delete from public.match_events
        where id = v_event_id and match_id = v_match_id;
        if not found then
          return native_private.error(
            v_command_text, 'NOT_FOUND', 'Event not found', v_state.revision
          );
        end if;
    end case;

    -- Triggers advanced the revision. A clamped or identical score writes nothing,
    -- so it is acknowledged at the unchanged revision.
    select revision into strict v_applied_revision
    from native_private.match_state
    where match_id = v_match_id;

    -- Retained at least 48 hours and past expiry plus clock skew.
    insert into native_private.command_receipts (
      user_id, command_id, match_id, payload, applied_revision, retain_until
    )
    values (
      v_user_id, v_command_id, v_match_id, p_command, v_applied_revision,
      greatest(v_now + interval '48 hours', v_expires_at + interval '24 hours')
    )
    on conflict do nothing;

    -- Only possible when the same user raced the same ID against a different
    -- match, because this match's lock serializes every other case.
    if not found then
      raise exception 'command id reused' using errcode = 'PN001';
    end if;

    insert into native_private.client_sequences (
      user_id, match_id, session_id, client_id, last_sequence
    )
    values (
      v_user_id, v_match_id, v_state.session_id, p_command ->> 'clientId', v_sequence
    )
    on conflict (user_id, session_id, client_id)
    do update set last_sequence = excluded.last_sequence;

    return jsonb_build_object(
      'version', 1,
      'matchId', v_match_id,
      'sessionId', v_state.session_id,
      'commandId', v_command_text,
      'status', 'applied',
      'appliedRevision', v_applied_revision,
      'acknowledgedAt', native_private.timestamp(clock_timestamp()),
      'snapshot', native_private.build_snapshot(v_match_id)
    );
  exception
    when sqlstate 'PN001' then
      return native_private.error(
        v_command_text, 'COMMAND_ID_REUSED', 'Command ID was used with a different payload'
      );
    when lock_not_available or deadlock_detected then
      return native_private.error(v_command_text, 'IN_FLIGHT', 'Match is busy; retry', null, 1000);
  end;
end;
$$;
