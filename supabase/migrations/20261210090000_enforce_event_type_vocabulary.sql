-- MAR-69: only event types Padelaso knows can be stored.
--
-- Native snapshots validate every event against EVENT_MAP (@padelaso/domain),
-- so one row with a type it doesn't know broke native scoring for that match,
-- and any group member could store one through a direct insert or a direct
-- native_apply_command call.
--
-- * public.match_events: a check constraint with every type in EVENT_MAP,
--   current and retired, covers every writer. Production was checked before
--   this migration (2026-12-08): 28 types in 729 rows, all in EVENT_MAP once
--   the retired `bandeja` (removed from the domain in #39 without being kept as
--   legacy, one row) is back in its legacy list. The integration test in
--   apps/app/src/lib/event-vocabulary.integration.test.ts records every
--   EVENT_MAP type, so a type added to the domain without this list fails CI.
-- * Native scoring commands: event.create takes only a type that may be recorded
--   now (match_private.recordable_event_types, as add_match_events does), an
--   INVALID_REQUEST otherwise, as the API's Zod schema already answers.
--
-- command_is_well_formed below is the previous definition (MAR-259) with only
-- the event.create type check changed.

-- Checked in a second step, so adding it doesn't block writes while existing
-- rows are scanned.
alter table public.match_events
  add constraint match_events_type_known
  check (type = any (array[
    -- Current (EVENT_CONFIGS).
    'remate_red', 'ace', 'doble_falta', 'remate', 'dejada_imposible', 'tomahawk',
    'salvada_top', 'por_4_metros', 'por_3_metros', 'grito_guerra', 'cinta', 'pelotazo',
    'por_debajo_piernas', 'tocaste_techo', 'por_la_puerta',
    -- Retired, still readable (LEGACY_EVENT_CONFIGS).
    'bola_fuera', 'bola_perdida', 'vibora', 'bajada_muro', 'caida_epica',
    'raquetazo_cristal', 'chiquita', 'remontada', 'raquetazo_companero', 'globo',
    'magic', 'cano', 'set_perfecto', 'bandeja'
  ]))
  not valid;

alter table public.match_events validate constraint match_events_type_known;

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
        and (c ->> 'type') = any(match_private.recordable_event_types());
    else
      return true;
  end case;
end;
$$;

