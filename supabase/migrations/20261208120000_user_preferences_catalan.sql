-- MAR-355: accounts can save Catalan as their app language.
--
-- Widens the check from 20261203004000_user_preferences.sql to the languages
-- in @padelaso/i18n `locales` (SUPPORTED_LOCALES in packages/data). Existing
-- rows hold 'es', 'en' or null, which the new check still accepts, so the
-- validation scan can't fail.
alter table public.user_preferences
  drop constraint user_preferences_locale_supported,
  add constraint user_preferences_locale_supported check (locale in ('es', 'en', 'ca'));
