-- Invite links show which group you're joining before you sign in, and chat
-- apps (WhatsApp) build their link preview from the same data. Group rows are
-- visible only to members under RLS, so this narrow SECURITY DEFINER read
-- returns the three display fields an invite needs and nothing else: no group
-- id, no member or player names, no invite code echo. It never joins anyone;
-- joining stays with join_group_by_code, for signed-in callers only.
create or replace function public.get_group_invite_preview(code text)
returns table (name text, emoji text, member_count integer)
language sql
stable
security definer
set search_path = ''
as $$
  select
    invited_group.name,
    invited_group.emoji,
    (
      select count(*)::integer
      from public.group_members as member
      where member.group_id = invited_group.id
    )
  from public.groups as invited_group
  where invited_group.invite_code = upper(btrim(code))
    -- Codes are short; refuse oversized input before it reaches the index.
    and length(code) <= 16;
$$;

revoke all on function public.get_group_invite_preview(text)
  from public, anon, authenticated;
grant execute on function public.get_group_invite_preview(text)
  to anon, authenticated;
