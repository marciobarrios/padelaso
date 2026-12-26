-- MAR-797: the match that records a scheduled match's result points at it.
--
-- The link is saved with the match itself, in the same insert, so a scheduled
-- match either has its result or is still waiting for one. It is unique: the
-- second person to record the same scheduled match is refused. Deleting the
-- recorded match frees the scheduled one, which can be recorded again.
--
-- The foreign key includes group_id, so a match can only point at a scheduled
-- match of its own group. No policy, grant or function changes: whoever may
-- record or edit a match in the group may set its link.
--
-- Existing rows keep a null link.
--
-- Rollback: drop the column, then the constraint on scheduled_matches.

alter table public.scheduled_matches
  add constraint scheduled_matches_id_group_id_key unique (id, group_id);

alter table public.matches
  add column scheduled_match_id uuid,
  add constraint matches_scheduled_match_id_key unique (scheduled_match_id),
  add constraint matches_scheduled_match_id_fkey
    foreign key (scheduled_match_id, group_id)
    references public.scheduled_matches (id, group_id)
    on delete set null (scheduled_match_id);

comment on column public.matches.scheduled_match_id is
  'The scheduled match this one is the result of; null when it was not scheduled (MAR-797).';

notify pgrst, 'reload schema';
