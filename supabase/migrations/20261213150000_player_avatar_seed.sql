-- Generated player avatars (DiceBear).
--
-- players.avatar_seed: the seed of the DiceBear «Fun Emoji» avatar the app
-- draws for the player. A new player gets a random one when it is created;
-- null means the player shows its emoji, as every player did before.
-- Choosing an emoji again clears it.
--
-- One nullable column: existing players keep their emoji, and clients that
-- don't know the column keep working (they read and write `emoji` only).

alter table public.players
  add column avatar_seed text
  constraint players_avatar_seed_length check (char_length(avatar_seed) between 1 and 64);

comment on column public.players.avatar_seed is
  'Seed of the player''s generated DiceBear avatar; null shows the emoji instead.';
