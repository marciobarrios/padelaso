-- MAR-385: create_group loses the group_invite_code parameter it has ignored
-- since MAR-311. No client sends it any more: web, phone and the data package
-- call create_group with named arguments (name, emoji, timezone, creation key).
-- Dropping a parameter means a new signature, so the old one is dropped first.
-- The body is unchanged from 20261204160000_invite_codes_from_the_database.sql.

drop function if exists public.create_group(text, text, text, text, text);

create function public.create_group(
  group_name text,
  group_emoji text,
  group_timezone text default null,
  group_creation_key text default null
)
returns public.groups
language plpgsql
security definer
set search_path = ''
as $$
declare
  request_user_id uuid := (select auth.uid());
  new_group public.groups;
begin
  if request_user_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  if group_creation_key is not null then
    -- Two tries of the same creation wait for each other here.
    perform pg_advisory_xact_lock(
      hashtextextended('group_creations:' || request_user_id::text || ':' || group_creation_key, 0)
    );

    select created_group.*
    into new_group
    from private.group_creations as creation
    join public.groups as created_group on created_group.id = creation.group_id
    where creation.user_id = request_user_id
      and creation.creation_key = group_creation_key;

    if found then
      return new_group;
    end if;
  end if;

  insert into public.groups (name, emoji, created_by, timezone)
  values (
    group_name,
    group_emoji,
    request_user_id,
    case when private.is_iana_timezone(group_timezone) then group_timezone else 'Europe/Madrid' end
  )
  returning * into new_group;

  insert into public.group_members (group_id, user_id, role)
  values (new_group.id, request_user_id, 'admin');

  perform private.sync_group_seasons(new_group.id, now());

  if group_creation_key is not null then
    insert into private.group_creations (user_id, creation_key, group_id)
    values (request_user_id, group_creation_key, new_group.id);
  end if;

  return new_group;
end;
$$;

revoke all on function public.create_group(text, text, text, text) from public, anon, authenticated;
grant execute on function public.create_group(text, text, text, text) to authenticated;
