-- MAR-260: a deleted player can't join a match or get new events.
--
-- Since MAR-257 a deleted player stays as a hidden placeholder, so their past
-- matches keep counting. These security definer RPCs checked only that a
-- player belongs to the group, so a placeholder's id (get_match returns it)
-- could still be put in a new match, moved into another one, or given events,
-- and the placeholder would get new results after its deletion.
--
-- * create_match: a deleted player is refused as PLAYER_NOT_IN_GROUP, like a
--   player of another group.
-- * update_match: a team change may keep a deleted player only on the team
--   they played for; bringing one in, or moving one to the other team, is
--   PLAYER_NOT_IN_GROUP. Edits that leave the teams alone are unchanged.
-- * add_match_events: an event for a deleted player is INVALID_EVENTS, the
--   error for any player outside the match.
--
-- The functions below are the previous definitions with only these checks
-- changed. create or replace keeps their owner and grants.

create or replace function public.create_match(p_request jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
set lock_timeout = '3s'
as $$
declare
  c_fields constant text[] := array[
    'groupId', 'team1', 'team2', 'sets', 'date', 'courtNumber', 'events', 'idempotencyKey'
  ];
  c_max_sets constant integer := 5;
  c_max_events constant integer := 50;
  c_duplicate_window constant interval := '15 minutes';
  c_date_tolerance constant interval := '12 hours';
  c_receipt_retention constant interval := '48 hours';
  -- now(), not clock_timestamp(): matches.created_at defaults to now().
  v_now timestamptz := now();
  v_user_id uuid := (select auth.uid());
  v_unknown text;
  v_group_id uuid;
  v_team1 uuid[];
  v_team2 uuid[];
  v_players uuid[];
  v_missing uuid[];
  v_set jsonb;
  v_set_number integer;
  v_sets jsonb := '[]'::jsonb;
  v_swapped_sets jsonb := '[]'::jsonb;
  v_date timestamptz;
  v_court integer;
  v_event jsonb;
  v_events jsonb := '[]'::jsonb;
  v_key text;
  v_request jsonb;
  v_receipt match_private.creation_receipts%rowtype;
  v_match_id uuid;
  v_status text;
begin
  if v_user_id is null then
    return match_private.error('AUTH_REQUIRED', 'Sign in again.');
  end if;

  if jsonb_typeof(p_request) is distinct from 'object' then
    return match_private.error('INVALID_REQUEST', 'The request must be a JSON object.');
  end if;

  select k into v_unknown
  from jsonb_object_keys(p_request) as k
  where k <> all (c_fields)
  limit 1;
  if v_unknown is not null then
    return match_private.error('INVALID_REQUEST', format('Unknown field: %s.', v_unknown));
  end if;

  v_group_id := match_private.try_uuid(p_request -> 'groupId');
  if v_group_id is null then
    return match_private.error('INVALID_REQUEST', 'groupId must be a group ID.');
  end if;

  -- Missing and forbidden look the same, as they do through RLS.
  if not exists (
    select 1 from public.group_members
    where group_id = v_group_id and user_id = v_user_id
  ) then
    return match_private.error('GROUP_NOT_FOUND', 'Group not found.');
  end if;

  -- ---------- Teams ----------
  v_team1 := match_private.team(p_request -> 'team1');
  v_team2 := match_private.team(p_request -> 'team2');
  if v_team1 is null or v_team2 is null then
    return match_private.error('INVALID_TEAMS', 'Each team must have exactly two players.');
  end if;
  v_players := v_team1 || v_team2;
  if (select count(distinct p) from unnest(v_players) as p) <> 4 then
    return match_private.error('INVALID_TEAMS', 'A match needs four different players.');
  end if;

  -- Key share blocks a concurrent player deletion until this transaction ends,
  -- so it cannot miss the new match when it rewrites the group's teams.
  perform 1 from public.players
  where id = any(v_players) and group_id = v_group_id
  for key share;

  select array_agg(p order by position) into v_missing
  from unnest(v_players) with ordinality as wanted(p, position)
  where not exists (
    select 1 from public.players
    where id = wanted.p and group_id = v_group_id and deleted_at is null
  );
  if v_missing is not null then
    return match_private.error('PLAYER_NOT_IN_GROUP', 'Some players are not in this group.', v_missing);
  end if;

  -- ---------- Sets ----------
  if jsonb_typeof(p_request -> 'sets') is distinct from 'array'
    or jsonb_array_length(p_request -> 'sets') not between 1 and c_max_sets then
    return match_private.error('INVALID_SETS', format('A match has between 1 and %s sets.', c_max_sets));
  end if;

  for v_set, v_set_number in
    select value, ordinality from jsonb_array_elements(p_request -> 'sets') with ordinality
  loop
    if jsonb_typeof(v_set) is distinct from 'object'
      or (select array_agg(k order by k) from jsonb_object_keys(v_set) as k)
        is distinct from array['team1Score', 'team2Score']
      or not match_private.is_score(v_set -> 'team1Score')
      or not match_private.is_score(v_set -> 'team2Score') then
      return match_private.error('INVALID_SETS',
        format('Set %s: scores must be whole numbers from 0 to 99.', v_set_number));
    end if;
    if (v_set ->> 'team1Score')::numeric = 0 and (v_set ->> 'team2Score')::numeric = 0 then
      return match_private.error('INVALID_SETS',
        format('Set %s has no score. Remove sets that were not played.', v_set_number));
    end if;
    -- Rebuilt as integers, the shape every other writer stores.
    v_sets := v_sets || jsonb_build_array(jsonb_build_object(
      'team1Score', (v_set ->> 'team1Score')::integer,
      'team2Score', (v_set ->> 'team2Score')::integer
    ));
    v_swapped_sets := v_swapped_sets || jsonb_build_array(jsonb_build_object(
      'team1Score', (v_set ->> 'team2Score')::integer,
      'team2Score', (v_set ->> 'team1Score')::integer
    ));
  end loop;

  -- ---------- Date and court ----------
  if jsonb_typeof(p_request -> 'date') is null or jsonb_typeof(p_request -> 'date') = 'null' then
    v_date := v_now;
  else
    v_date := match_private.try_timestamp(p_request -> 'date');
    if v_date is null then
      return match_private.error('INVALID_DATE', 'date must be an ISO 8601 date and time with a UTC offset.');
    end if;
    -- Matches are recorded after they are played; allow a little clock skew.
    if v_date > v_now + interval '5 minutes' then
      return match_private.error('INVALID_DATE', 'The match date is in the future.');
    end if;
    if v_date < v_now - interval '1 year' then
      return match_private.error('INVALID_DATE', 'The match date is more than a year ago.');
    end if;
  end if;

  if jsonb_typeof(p_request -> 'courtNumber') is not null
    and jsonb_typeof(p_request -> 'courtNumber') <> 'null' then
    if jsonb_typeof(p_request -> 'courtNumber') <> 'number' then
      return match_private.error('INVALID_REQUEST', 'courtNumber must be a whole number from 1 to 99.');
    end if;
    if (p_request ->> 'courtNumber')::numeric not between 1 and 99
      or (p_request ->> 'courtNumber')::numeric <> trunc((p_request ->> 'courtNumber')::numeric) then
      return match_private.error('INVALID_REQUEST', 'courtNumber must be a whole number from 1 to 99.');
    end if;
    v_court := (p_request ->> 'courtNumber')::integer;
  end if;

  -- ---------- Events ----------
  if jsonb_typeof(p_request -> 'events') is not null
    and jsonb_typeof(p_request -> 'events') <> 'null' then
    if jsonb_typeof(p_request -> 'events') <> 'array'
      or jsonb_array_length(p_request -> 'events') > c_max_events then
      return match_private.error('INVALID_EVENTS', format('A match can have at most %s events.', c_max_events));
    end if;
    for v_event in select value from jsonb_array_elements(p_request -> 'events') loop
      if jsonb_typeof(v_event) is distinct from 'object'
        or (select array_agg(k order by k) from jsonb_object_keys(v_event) as k)
          is distinct from array['playerId', 'type']
        or jsonb_typeof(v_event -> 'type') <> 'string'
        -- The vocabulary itself lives in @padelaso/domain, as for native commands.
        or (v_event ->> 'type') !~ '^[a-z][a-z0-9_]{0,63}$' then
        return match_private.error('INVALID_EVENTS', 'Each event needs a playerId and a type.');
      end if;
      if match_private.try_uuid(v_event -> 'playerId') is null
        or not (match_private.try_uuid(v_event -> 'playerId') = any(v_players)) then
        return match_private.error('INVALID_EVENTS', 'Every event must belong to one of the match''s four players.');
      end if;
      v_events := v_events || jsonb_build_array(jsonb_build_object(
        'playerId', match_private.try_uuid(v_event -> 'playerId'),
        'type', v_event ->> 'type'
      ));
    end loop;
  end if;

  -- ---------- Idempotency key ----------
  if jsonb_typeof(p_request -> 'idempotencyKey') is not null
    and jsonb_typeof(p_request -> 'idempotencyKey') <> 'null' then
    if jsonb_typeof(p_request -> 'idempotencyKey') <> 'string'
      or (p_request ->> 'idempotencyKey') !~ '^[A-Za-z0-9._:-]{8,128}$' then
      return match_private.error('INVALID_REQUEST',
        'idempotencyKey must be 8 to 128 letters, digits or . _ : - characters.');
    end if;
    v_key := p_request ->> 'idempotencyKey';
  end if;

  -- Normalized, so a retry that only spells the same values differently replays.
  v_request := jsonb_build_object(
    'groupId', v_group_id,
    'team1', to_jsonb(v_team1),
    'team2', to_jsonb(v_team2),
    'sets', v_sets,
    'date', case when jsonb_typeof(p_request -> 'date') = 'string'
      then match_private.timestamp(v_date) end,
    'courtNumber', v_court,
    'events', v_events
  );

  -- This block is a subtransaction: any exception below undoes the whole call.
  begin
    perform pg_advisory_xact_lock(hashtextextended('public.create_match:' || v_group_id::text, 0));

    if v_key is not null then
      delete from match_private.creation_receipts
      where user_id = v_user_id and retain_until < v_now;

      select * into v_receipt
      from match_private.creation_receipts
      where user_id = v_user_id and idempotency_key = v_key;

      if found then
        if v_receipt.request <> v_request then
          return match_private.error('IDEMPOTENCY_KEY_REUSED',
            'This idempotency key was already used for a different match.');
        end if;
        return match_private.summary(v_receipt.match_id, 'replayed');
      end if;
    end if;

    -- Teams compare as sets (both arrays hold two distinct IDs), in either order.
    select m.id into v_match_id
    from public.matches as m
    where m.group_id = v_group_id
      and m.created_at >= v_now - c_duplicate_window
      and m.date between v_date - c_date_tolerance and v_date + c_date_tolerance
      and (
        (m.team1 @> v_team1 and m.team1 <@ v_team1 and m.team2 @> v_team2 and m.team2 <@ v_team2
          and m.sets = v_sets)
        or (m.team1 @> v_team2 and m.team1 <@ v_team2 and m.team2 @> v_team1 and m.team2 <@ v_team1
          and m.sets = v_swapped_sets)
      )
    order by m.created_at desc, m.id
    limit 1;

    if found then
      v_status := 'duplicate';
    else
      v_status := 'created';
      insert into public.matches (group_id, team1, team2, sets, date, court_number, created_by)
      values (v_group_id, v_team1, v_team2, v_sets, v_date, v_court, v_user_id)
      returning id into v_match_id;

      insert into public.match_events (match_id, player_id, type, created_by)
      select v_match_id, (event ->> 'playerId')::uuid, event ->> 'type', v_user_id
      from jsonb_array_elements(v_events) with ordinality as item(event, position)
      order by position;
    end if;

    if v_key is not null then
      insert into match_private.creation_receipts (
        user_id, idempotency_key, match_id, request, retain_until
      )
      values (v_user_id, v_key, v_match_id, v_request, v_now + c_receipt_retention)
      on conflict do nothing;

      -- Only possible when the same user raced the same key in another group,
      -- because the group lock serializes every other case.
      if not found then
        raise exception 'idempotency key reused' using errcode = 'PM001';
      end if;
    end if;

    return match_private.summary(v_match_id, v_status);
  exception
    when sqlstate 'PM001' then
      return match_private.error('IDEMPOTENCY_KEY_REUSED',
        'This idempotency key was already used for a different match.');
    when lock_not_available or deadlock_detected then
      return match_private.error('BUSY', 'The group is busy. Try again in a moment.');
  end;
end;
$$;


create or replace function public.update_match(p_request jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
set lock_timeout = '3s'
as $$
declare
  c_fields constant text[] := array['groupId', 'matchId', 'expectedVersion', 'patch', 'idempotencyKey'];
  c_patch_fields constant text[] := array['team1', 'team2', 'sets', 'date', 'courtNumber'];
  c_max_sets constant integer := 5;
  c_receipt_retention constant interval := '48 hours';
  v_now timestamptz := now();
  v_user_id uuid := (select auth.uid());
  v_unknown text;
  v_group_id uuid;
  v_match_id uuid;
  v_expected_version bigint;
  v_patch jsonb;
  v_normalized jsonb := '{}'::jsonb;
  v_team1 uuid[];
  v_team2 uuid[];
  v_players uuid[];
  v_set jsonb;
  v_set_number integer;
  v_sets jsonb;
  v_date timestamptz;
  v_court integer;
  v_key text;
  v_request jsonb;
  v_match public.matches%rowtype;
  v_version bigint;
  v_receipt match_private.update_receipts%rowtype;
  v_missing uuid[];
  v_dropped uuid[];
  v_changed text[] := '{}';
  v_status text;
begin
  if v_user_id is null then
    return match_private.error('AUTH_REQUIRED', 'Sign in again.');
  end if;

  if jsonb_typeof(p_request) is distinct from 'object' then
    return match_private.error('INVALID_REQUEST', 'The request must be a JSON object.');
  end if;

  select k into v_unknown
  from jsonb_object_keys(p_request) as k
  where k <> all (c_fields)
  limit 1;
  if v_unknown is not null then
    return match_private.error('INVALID_REQUEST', format('Unknown field: %s.', v_unknown));
  end if;

  v_group_id := match_private.try_uuid(p_request -> 'groupId');
  v_match_id := match_private.try_uuid(p_request -> 'matchId');
  if v_group_id is null or v_match_id is null then
    return match_private.error('INVALID_REQUEST', 'groupId and matchId must be IDs.');
  end if;

  if jsonb_typeof(p_request -> 'expectedVersion') is distinct from 'number'
    or (p_request ->> 'expectedVersion')::numeric < 0
    or (p_request ->> 'expectedVersion')::numeric <> trunc((p_request ->> 'expectedVersion')::numeric)
    or (p_request ->> 'expectedVersion')::numeric > 9007199254740991 then
    return match_private.error('INVALID_REQUEST',
      'expectedVersion is required: the version get_match returned.');
  end if;
  v_expected_version := (p_request ->> 'expectedVersion')::bigint;

  -- ---------- Patch ----------
  v_patch := p_request -> 'patch';
  if jsonb_typeof(v_patch) is distinct from 'object' then
    return match_private.error('INVALID_REQUEST', 'patch must be an object with the fields to change.');
  end if;
  select k into v_unknown
  from jsonb_object_keys(v_patch) as k
  where k <> all (c_patch_fields)
  limit 1;
  if v_unknown is not null then
    return match_private.error('INVALID_REQUEST', format('Unknown patch field: %s.', v_unknown));
  end if;
  if v_patch = '{}'::jsonb then
    return match_private.error('INVALID_REQUEST', 'patch has nothing to change.');
  end if;

  -- Teams: both or neither, so a correction always states the whole line-up.
  if v_patch ? 'team1' or v_patch ? 'team2' then
    v_team1 := match_private.team(v_patch -> 'team1');
    v_team2 := match_private.team(v_patch -> 'team2');
    if v_team1 is null or v_team2 is null then
      return match_private.error('INVALID_TEAMS',
        'Give both teams, each with exactly two players.');
    end if;
    v_players := v_team1 || v_team2;
    if (select count(distinct p) from unnest(v_players) as p) <> 4 then
      return match_private.error('INVALID_TEAMS', 'A match needs four different players.');
    end if;
    v_normalized := v_normalized || jsonb_build_object('team1', to_jsonb(v_team1), 'team2', to_jsonb(v_team2));
  end if;

  if v_patch ? 'sets' then
    if jsonb_typeof(v_patch -> 'sets') is distinct from 'array'
      or jsonb_array_length(v_patch -> 'sets') not between 1 and c_max_sets then
      return match_private.error('INVALID_SETS', format('A match has between 1 and %s sets.', c_max_sets));
    end if;
    v_sets := '[]'::jsonb;
    for v_set, v_set_number in
      select value, ordinality from jsonb_array_elements(v_patch -> 'sets') with ordinality
    loop
      if jsonb_typeof(v_set) is distinct from 'object'
        or (select array_agg(k order by k) from jsonb_object_keys(v_set) as k)
          is distinct from array['team1Score', 'team2Score']
        or not match_private.is_score(v_set -> 'team1Score')
        or not match_private.is_score(v_set -> 'team2Score') then
        return match_private.error('INVALID_SETS',
          format('Set %s: scores must be whole numbers from 0 to 99.', v_set_number));
      end if;
      if (v_set ->> 'team1Score')::numeric = 0 and (v_set ->> 'team2Score')::numeric = 0 then
        return match_private.error('INVALID_SETS',
          format('Set %s has no score. Remove sets that were not played.', v_set_number));
      end if;
      -- Rebuilt as integers, the shape every other writer stores.
      v_sets := v_sets || jsonb_build_array(jsonb_build_object(
        'team1Score', (v_set ->> 'team1Score')::integer,
        'team2Score', (v_set ->> 'team2Score')::integer
      ));
    end loop;
    v_normalized := v_normalized || jsonb_build_object('sets', v_sets);
  end if;

  if v_patch ? 'date' then
    v_date := match_private.try_timestamp(v_patch -> 'date');
    if v_date is null then
      return match_private.error('INVALID_DATE', 'date must be an ISO 8601 date and time with a UTC offset.');
    end if;
    if v_date > v_now + interval '5 minutes' then
      return match_private.error('INVALID_DATE', 'The match date is in the future.');
    end if;
    if v_date < v_now - interval '1 year' then
      return match_private.error('INVALID_DATE', 'The match date is more than a year ago.');
    end if;
    v_normalized := v_normalized || jsonb_build_object('date', match_private.timestamp(v_date));
  end if;

  -- null clears the court.
  if v_patch ? 'courtNumber' then
    if jsonb_typeof(v_patch -> 'courtNumber') <> 'null' then
      if jsonb_typeof(v_patch -> 'courtNumber') <> 'number'
        or (v_patch ->> 'courtNumber')::numeric not between 1 and 99
        or (v_patch ->> 'courtNumber')::numeric <> trunc((v_patch ->> 'courtNumber')::numeric) then
        return match_private.error('INVALID_REQUEST',
          'courtNumber must be a whole number from 1 to 99, or null to clear it.');
      end if;
      v_court := (v_patch ->> 'courtNumber')::integer;
    end if;
    v_normalized := v_normalized || jsonb_build_object('courtNumber', to_jsonb(v_court));
  end if;

  -- ---------- Idempotency key (required) ----------
  if jsonb_typeof(p_request -> 'idempotencyKey') is distinct from 'string'
    or (p_request ->> 'idempotencyKey') !~ '^[A-Za-z0-9._:-]{8,128}$' then
    return match_private.error('INVALID_REQUEST',
      'idempotencyKey is required: 8 to 128 letters, digits or . _ : - characters.');
  end if;
  v_key := p_request ->> 'idempotencyKey';

  -- Normalized, so a retry that only spells the same values differently replays.
  v_request := jsonb_build_object(
    'groupId', v_group_id,
    'matchId', v_match_id,
    'expectedVersion', v_expected_version,
    'patch', v_normalized
  );

  -- This block is a subtransaction: any exception below undoes the whole call.
  begin
    -- For update: blocks every other writer of the match and, through the
    -- match_events foreign key, every event insert, until this transaction ends.
    -- A concurrent retry waits here and then finds the receipt.
    select m.* into v_match
    from public.matches as m
    where m.id = v_match_id
      and m.group_id = v_group_id
      and exists (
        select 1 from public.group_members as member
        where member.group_id = m.group_id and member.user_id = v_user_id
      )
    for update of m;

    -- Before replay as well: a removed member can't read through a retry.
    if not found then
      return match_private.error('MATCH_NOT_FOUND', 'Match not found in this group.');
    end if;

    delete from match_private.update_receipts
    where user_id = v_user_id and retain_until < v_now;

    select * into v_receipt
    from match_private.update_receipts
    where user_id = v_user_id and idempotency_key = v_key;

    if found then
      if v_receipt.request <> v_request then
        return match_private.error('IDEMPOTENCY_KEY_REUSED',
          'This idempotency key was already used for a different request.');
      end if;
      v_status := 'replayed';
      v_changed := v_receipt.changed;
    else
      -- Locked too: deleting an event takes no lock on the match row, but bumps
      -- this one, so it can't slip in between the check and the write.
      select revision into strict v_version
      from native_private.match_state
      where match_id = v_match_id
      for update;
      if v_version <> v_expected_version then
        return match_private.error('STALE_VERSION',
          'The match changed since it was read. Read it again before changing it.')
          || jsonb_build_object('version', v_version);
      end if;

      if v_players is not null then
        -- Key share blocks a concurrent player deletion until this transaction
        -- ends, so it cannot miss this match when it rewrites the group's teams.
        perform 1 from public.players
        where id = any(v_players) and group_id = v_group_id
        for key share;

        select array_agg(p order by position) into v_missing
        from unnest(v_players) with ordinality as wanted(p, position)
        where not exists (
          select 1 from public.players
          where id = wanted.p and group_id = v_group_id
            and (
              deleted_at is null
              -- A deleted player stays only on the team they played for.
              or wanted.p = any(case when wanted.position <= 2 then v_match.team1 else v_match.team2 end)
            )
        );
        if v_missing is not null then
          return match_private.error('PLAYER_NOT_IN_GROUP', 'Some players are not in this group.', v_missing);
        end if;

        select array_agg(distinct event.player_id order by event.player_id) into v_dropped
        from public.match_events as event
        where event.match_id = v_match_id
          and not (event.player_id = any(v_players));
        if v_dropped is not null then
          return match_private.error('PLAYER_HAS_EVENTS',
            'Players leaving the match still have events. Remove their events first.', v_dropped);
        end if;

        if not (v_match.team1 @> v_team1 and v_match.team1 <@ v_team1 and cardinality(v_match.team1) = 2) then
          v_changed := v_changed || 'team1'::text;
        end if;
        if not (v_match.team2 @> v_team2 and v_match.team2 <@ v_team2 and cardinality(v_match.team2) = 2) then
          v_changed := v_changed || 'team2'::text;
        end if;
      end if;

      if v_sets is not null and v_match.sets is distinct from v_sets then
        v_changed := v_changed || 'sets'::text;
      end if;
      if v_patch ? 'date' and v_match.date is distinct from v_date then
        v_changed := v_changed || 'date'::text;
      end if;
      if v_patch ? 'courtNumber' and v_match.court_number is distinct from v_court then
        v_changed := v_changed || 'courtNumber'::text;
      end if;

      if cardinality(v_changed) > 0 then
        -- Only the changed fields: one statement, so the version moves by one.
        update public.matches
        set
          team1 = case when 'team1' = any(v_changed) then v_team1 else team1 end,
          team2 = case when 'team2' = any(v_changed) then v_team2 else team2 end,
          sets = case when 'sets' = any(v_changed) then v_sets else sets end,
          date = case when 'date' = any(v_changed) then v_date else date end,
          court_number = case when 'courtNumber' = any(v_changed) then v_court else court_number end
        where id = v_match_id;
        v_status := 'updated';
      else
        v_status := 'unchanged';
      end if;

      insert into match_private.update_receipts (
        user_id, idempotency_key, match_id, request, changed, retain_until
      )
      values (v_user_id, v_key, v_match_id, v_request, v_changed, v_now + c_receipt_retention)
      on conflict do nothing;

      -- Only possible when the same user raced the same key against another
      -- match, because this match's row lock serializes every other case.
      if not found then
        raise exception 'idempotency key reused' using errcode = 'PM001';
      end if;
    end if;

    return match_private.summary(v_match_id, v_status) || jsonb_build_object(
      'version', (select revision from native_private.match_state where match_id = v_match_id),
      'changed', to_jsonb(v_changed)
    );
  exception
    when sqlstate 'PM001' then
      return match_private.error('IDEMPOTENCY_KEY_REUSED',
        'This idempotency key was already used for a different request.');
    when lock_not_available or deadlock_detected then
      return match_private.error('BUSY', 'The match is busy. Try again in a moment.');
  end;
end;
$$;


create or replace function public.add_match_events(p_request jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
set lock_timeout = '3s'
as $$
declare
  c_fields constant text[] := array['groupId', 'matchId', 'events', 'idempotencyKey'];
  c_max_events constant integer := 50;
  c_receipt_retention constant interval := '48 hours';
  v_now timestamptz := now();
  v_user_id uuid := (select auth.uid());
  v_unknown text;
  v_group_id uuid;
  v_match_id uuid;
  v_event jsonb;
  v_events jsonb := '[]'::jsonb;
  v_key text;
  v_request jsonb;
  v_players uuid[];
  v_outsiders uuid[];
  v_existing integer;
  v_receipt match_private.event_receipts%rowtype;
  v_event_ids uuid[];
  v_status text;
begin
  if v_user_id is null then
    return match_private.error('AUTH_REQUIRED', 'Sign in again.');
  end if;

  if jsonb_typeof(p_request) is distinct from 'object' then
    return match_private.error('INVALID_REQUEST', 'The request must be a JSON object.');
  end if;

  select k into v_unknown
  from jsonb_object_keys(p_request) as k
  where k <> all (c_fields)
  limit 1;
  if v_unknown is not null then
    return match_private.error('INVALID_REQUEST', format('Unknown field: %s.', v_unknown));
  end if;

  v_group_id := match_private.try_uuid(p_request -> 'groupId');
  v_match_id := match_private.try_uuid(p_request -> 'matchId');
  if v_group_id is null or v_match_id is null then
    return match_private.error('INVALID_REQUEST', 'groupId and matchId must be IDs.');
  end if;

  -- ---------- Events ----------
  if jsonb_typeof(p_request -> 'events') is distinct from 'array'
    or jsonb_array_length(p_request -> 'events') not between 1 and c_max_events then
    return match_private.error('INVALID_EVENTS',
      format('Add between 1 and %s events at a time.', c_max_events));
  end if;
  for v_event in select value from jsonb_array_elements(p_request -> 'events') loop
    if jsonb_typeof(v_event) is distinct from 'object'
      or (select array_agg(k order by k) from jsonb_object_keys(v_event) as k)
        is distinct from array['playerId', 'type']
      or match_private.try_uuid(v_event -> 'playerId') is null
      or jsonb_typeof(v_event -> 'type') <> 'string' then
      return match_private.error('INVALID_EVENTS', 'Each event needs a playerId and a type.');
    end if;
    if not ((v_event ->> 'type') = any(match_private.recordable_event_types())) then
      return match_private.error('INVALID_EVENTS',
        format('Unknown event type: %s.', left(v_event ->> 'type', 64)));
    end if;
    v_events := v_events || jsonb_build_array(jsonb_build_object(
      'playerId', match_private.try_uuid(v_event -> 'playerId'),
      'type', v_event ->> 'type'
    ));
  end loop;

  -- ---------- Idempotency key (required) ----------
  if jsonb_typeof(p_request -> 'idempotencyKey') is distinct from 'string'
    or (p_request ->> 'idempotencyKey') !~ '^[A-Za-z0-9._:-]{8,128}$' then
    return match_private.error('INVALID_REQUEST',
      'idempotencyKey is required: 8 to 128 letters, digits or . _ : - characters.');
  end if;
  v_key := p_request ->> 'idempotencyKey';

  -- Normalized, so a retry that only spells the same values differently replays.
  v_request := jsonb_build_object('groupId', v_group_id, 'matchId', v_match_id, 'events', v_events);

  -- This block is a subtransaction: any exception below undoes the whole call.
  begin
    perform pg_advisory_xact_lock(hashtextextended('public.add_match_events:' || v_match_id::text, 0));

    -- Share lock: the teams can't change, nor the match be deleted, until this
    -- transaction ends, so the player check below stays true.
    select m.team1 || m.team2 into v_players
    from public.matches as m
    where m.id = v_match_id
      and m.group_id = v_group_id
      and exists (
        select 1 from public.group_members as member
        where member.group_id = m.group_id and member.user_id = v_user_id
      )
    for share of m;

    -- Before replay as well: a removed member can't read through a retry.
    if not found then
      return match_private.error('MATCH_NOT_FOUND', 'Match not found in this group.');
    end if;

    delete from match_private.event_receipts
    where user_id = v_user_id and retain_until < v_now;

    select * into v_receipt
    from match_private.event_receipts
    where user_id = v_user_id and idempotency_key = v_key;

    if found then
      if v_receipt.request <> v_request then
        return match_private.error('IDEMPOTENCY_KEY_REUSED',
          'This idempotency key was already used for a different request.');
      end if;
      v_status := 'replayed';
      v_event_ids := v_receipt.event_ids;
    else
      -- Key share waits for a concurrent player deletion to commit, so the
      -- deleted_at check below sees it.
      perform 1 from public.players
      where id = any(v_players)
        and id in (select (event ->> 'playerId')::uuid from jsonb_array_elements(v_events) as event)
      for key share;

      select array_agg(distinct (event ->> 'playerId')::uuid) into v_outsiders
      from jsonb_array_elements(v_events) as event
      where not ((event ->> 'playerId')::uuid = any(v_players))
        or exists (
          select 1 from public.players as player
          where player.id = (event ->> 'playerId')::uuid and player.deleted_at is not null
        );
      if v_outsiders is not null then
        return match_private.error('INVALID_EVENTS',
          'Every event must belong to one of the match''s four players.', v_outsiders);
      end if;

      select count(*) into v_existing
      from public.match_events
      where match_id = v_match_id;
      if v_existing + jsonb_array_length(v_events) > c_max_events then
        return match_private.error('TOO_MANY_EVENTS',
          format('A match can have at most %s events; this one has %s.', c_max_events, v_existing));
      end if;

      -- sequence is an identity column, so it follows this insert order.
      with inserted as (
        insert into public.match_events (match_id, player_id, type, created_by)
        select v_match_id, (event ->> 'playerId')::uuid, event ->> 'type', v_user_id
        from jsonb_array_elements(v_events) with ordinality as item(event, position)
        order by position
        returning id, sequence
      )
      select array_agg(id order by sequence) into v_event_ids from inserted;

      insert into match_private.event_receipts (
        user_id, idempotency_key, match_id, request, event_ids, retain_until
      )
      values (v_user_id, v_key, v_match_id, v_request, v_event_ids, v_now + c_receipt_retention)
      on conflict do nothing;

      -- Only possible when the same user raced the same key against another
      -- match, because this match's lock serializes every other case.
      if not found then
        raise exception 'idempotency key reused' using errcode = 'PM001';
      end if;
      v_status := 'added';
    end if;

    return match_private.summary(v_match_id, v_status) || jsonb_build_object(
      'version', (select revision from native_private.match_state where match_id = v_match_id),
      'addedEventIds', to_jsonb(v_event_ids)
    );
  exception
    when sqlstate 'PM001' then
      return match_private.error('IDEMPOTENCY_KEY_REUSED',
        'This idempotency key was already used for a different request.');
    when lock_not_available or deadlock_detected then
      return match_private.error('BUSY', 'The match is busy. Try again in a moment.');
  end;
end;
$$;

