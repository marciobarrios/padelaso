-- MAR-386: drop the old md5-based invite code generator.
--
-- public.generate_invite_code() came with the first groups migration and
-- nothing calls it. Since MAR-311, invite codes come from
-- private.new_invite_code(); leaving the weaker generator around invites
-- someone to use it again.
drop function if exists public.generate_invite_code();
