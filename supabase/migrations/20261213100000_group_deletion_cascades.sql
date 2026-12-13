-- MAR-397: deleting a group deletes its players and matches.
--
-- players.group_id and matches.group_id were added without an ON DELETE
-- action (20250401000000_groups.sql), so deleting a group that has any
-- player or match failed with a foreign key violation, on the web and on the
-- phone. Everything else of a group already cascades from it, and match
-- events, votes and receipts cascade from their match and player. Who may
-- delete a group is unchanged: the "Group admins can delete group" policy.
--
-- delete_account (MAR-409) deletes a group's matches and players itself
-- before the group, so it works the same with or without these cascades.

alter table public.players
  drop constraint players_group_id_fkey,
  add constraint players_group_id_fkey
    foreign key (group_id) references public.groups (id) on delete cascade;

alter table public.matches
  drop constraint matches_group_id_fkey,
  add constraint matches_group_id_fkey
    foreign key (group_id) references public.groups (id) on delete cascade;
