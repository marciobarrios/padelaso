-- A player can wear a drawn character as their avatar instead of an emoji.
--
-- players.mascot holds the character's id from PLAYER_MASCOTS in
-- packages/domain/src/mascots.ts, or null for none. The emoji column stays and
-- stays required: choosing a character saves its emoji too, so everything that
-- shows only text (MCP tools, Shortcuts, the watch roster, card names, older app
-- builds) keeps working unchanged.
--
-- Only the id's shape is checked, not the list: a build that doesn't know an id
-- shows the emoji, so adding characters needs no migration.
--
-- Nullable column with no default: adding it rewrites nothing. The existing
-- update policy (creator, linked account, or any member while none is linked)
-- covers it like name and emoji, and authenticated's table grants include it.

alter table public.players
  add column mascot text
  constraint players_mascot_id check (mascot ~ '^[a-z]{1,32}$');

comment on column public.players.mascot is
  'Drawn character worn instead of the emoji (an id from PLAYER_MASCOTS), or null. The emoji is kept as its text fallback.';
