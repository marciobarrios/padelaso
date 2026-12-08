-- MAR-426: live scoring can't add a highlight for a deleted player.
--
-- Since MAR-257 a deleted player stays in their matches as a hidden
-- placeholder. MAR-260 made add_match_events refuse events for one, but the
-- native scoring commands (iOS, Android and Apple Watch live scoring) checked
-- only that the player is one of the match's four players, so event.create
-- could still give the placeholder new highlights while the match was open.
--
-- event.create now refuses a deleted player with the error it returns for a
-- player outside the match.
--
-- The function below is the previous definition (20261208100000_cap_set_scores)
-- with only this check changed. create or replace keeps its owner and grants.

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
        -- A deleted player's placeholder stays in the match but gets no new
        -- events. The key share lock serializes this check with a player
        -- deletion, so the check sees a deletion that commits first.
        perform 1 from public.players
        where id = v_player_id and deleted_at is null
        for key share;
        if not found then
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
