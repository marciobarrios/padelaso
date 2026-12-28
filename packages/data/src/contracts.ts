import * as z from 'zod';
import { EVENT_CONFIGS, EVENT_MAP } from '@padelaso/domain/events';
import { MAX_SET_SCORE } from '@padelaso/domain/matches';
import { locales, type Locale } from '@padelaso/i18n';

const id = z.string().min(1).max(128);
const integer = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const timestamp = z.iso.datetime();
export const setSchema = z.object({ team1Score: integer, team2Score: integer });
const setScore = z.number().int().min(0).max(MAX_SET_SCORE);
// A resource limit, not a padel rule: leave room for long scoring sessions.
// Zod >=4.6.6 rejects an oversized array before validating its elements.
export const MAX_MATCH_SETS = 100;
export const scoreSchema = z.array(setSchema).max(MAX_MATCH_SETS);
const eventType = z.enum(EVENT_CONFIGS.map(event => event.type));
const historicalEventType = z.enum([...EVENT_MAP.keys()]);
const envelope = { version: z.literal(1), matchId: id, sessionId: id };
export const snapshotSchema = z.object({
  ...envelope, groupId: id, revision: integer, generatedAt: timestamp,
  authorizationExpiresAt: timestamp.nullable(), date: timestamp,
  courtNumber: integer.nullable(),
  // `deleted` (MAR-611) is missing before its migration.
  roster: z.array(z.object({ id, name: z.string(), emoji: z.string(), deleted: z.boolean().optional() })),
  team1: z.array(id), team2: z.array(id),
  sets: z.array(setSchema.extend({ id })).max(MAX_MATCH_SETS), activeSetId: id.nullable(),
  events: z.array(z.object({ id, playerId: id, type: historicalEventType,
    sequence: integer, createdAt: timestamp })),
}).superRefine((value, ctx) => {
  const roster = new Set(value.roster.map(p => p.id));
  const sets = new Set(value.sets.map(s => s.id));
  const team = [...value.team1, ...value.team2];
  if (roster.size !== value.roster.length || sets.size !== value.sets.length ||
      new Set(team).size !== team.length || team.some(p => !roster.has(p)) ||
      (value.activeSetId !== null && !sets.has(value.activeSetId)) ||
      new Set(value.events.map(e => e.id)).size !== value.events.length ||
      value.events.some((e, i) => !roster.has(e.playerId) ||
        (i > 0 && e.sequence <= value.events[i - 1].sequence))) {
    ctx.addIssue({ code: 'custom', message: 'Invalid snapshot identity or ordering' });
  }
});
const commandBase = { ...envelope, commandId: z.uuid(), clientId: id,
  sequence: integer, expectedRevision: integer, createdAt: timestamp,
  expiresAt: timestamp };
export const commandSchema = z.discriminatedUnion('kind', [
  z.strictObject({ ...commandBase, kind: z.literal('score.delta'), setId: id,
    team: z.union([z.literal(1), z.literal(2)]), delta: z.union([z.literal(-1), z.literal(1)]) }),
  z.strictObject({ ...commandBase, kind: z.literal('score.correct'), setId: id,
    score: z.strictObject({ team1Score: setScore, team2Score: setScore }) }),
  z.strictObject({ ...commandBase, kind: z.literal('set.create'), afterSetId: id.nullable(), setId: id }),
  z.strictObject({ ...commandBase, kind: z.literal('event.create'), eventId: id, playerId: id, type: eventType }),
  z.strictObject({ ...commandBase, kind: z.literal('event.undo'), eventId: id }),
]).refine(c => {
  const lifetime = Date.parse(c.expiresAt) - Date.parse(c.createdAt);
  return lifetime > 0 && lifetime <= 86_400_000;
}, 'Command lifetime must be between zero and 24 hours');
export const acknowledgementSchema = z.object({ ...envelope, commandId: z.uuid(),
  status: z.enum(['applied', 'replayed']), appliedRevision: integer,
  acknowledgedAt: timestamp, snapshot: snapshotSchema,
}).refine(a => a.snapshot.matchId === a.matchId && a.snapshot.sessionId === a.sessionId &&
  a.snapshot.revision >= a.appliedRevision, 'Acknowledgement identity/revision mismatch');
export const errorSchema = z.object({ version: z.literal(1), commandId: z.uuid().nullable(),
  occurredAt: timestamp, code: z.enum(['INVALID_REQUEST', 'UNSUPPORTED_VERSION',
    'AUTH_EXPIRED', 'AUTH_STALE', 'FORBIDDEN', 'NOT_FOUND', 'STALE_SESSION',
    'STALE_REVISION', 'STALE_SET', 'OUT_OF_ORDER', 'COMMAND_EXPIRED',
    'COMMAND_ID_REUSED', 'IN_FLIGHT', 'INTERNAL_ERROR']), message: z.string(),
  retryAfterMs: integer.nullable(), canonicalRevision: integer.nullable(),
});
export type NativeSnapshot = z.infer<typeof snapshotSchema>;
export type NativeCommand = z.infer<typeof commandSchema>;
export type NativeAcknowledgement = z.infer<typeof acknowledgementSchema>;
export type NativeError = z.infer<typeof errorSchema>;

// ---------- Group seasons (MAR-233): public.get_group_seasons ----------

const instant = z.iso.datetime({ offset: true });
export const groupSeasonSchema = z.object({
  id: z.uuid(),
  year: z.number().int().min(2000).max(9999),
  quarter: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]),
  startsOn: z.iso.date(),
  endsOn: z.iso.date(),
  timezone: z.string().min(1),
  startsAt: instant,
  endsAt: instant,
  closesAt: instant,
  ruleVersion: z.number().int().min(1),
  status: z.enum(['active', 'closing', 'closed']),
  backfilledAt: instant.nullable(),
  closedAt: instant.nullable(),
  // MAR-255. Missing before that migration: never corrected.
  correctedAt: instant.nullable().default(null),
});
export const groupSeasonsSchema = z.object({
  groupId: z.uuid(),
  timezone: z.string().min(1),
  seasonsEnabled: z.boolean(),
  seasons: z.array(groupSeasonSchema),
});

// ---------- Language preference (MAR-317): public.user_preferences ----------

/**
 * Language codes an account can save: the languages `@padelaso/i18n` offers.
 * The database check `user_preferences_locale_supported` must accept each one;
 * the integration test `locale-preference` fails when a language is added here
 * without a migration that widens it.
 */
export const SUPPORTED_LOCALES = locales;
export type SupportedLocale = Locale;

/**
 * A user's saved language, or `null` for Automático: use the device or browser
 * language when Padelaso supports it, otherwise Spanish.
 */
export const localePreferenceSchema = z.enum(SUPPORTED_LOCALES).nullable();
export type LocalePreference = z.infer<typeof localePreferenceSchema>;

/** What a notification can be about: the database's `notification_kind` (MAR-817). */
export type NotificationKind =
  | 'match_recorded'
  | 'voting_open'
  | 'friend_joined'
  | 'season_closing'
  | 'season_closed'
  | 'season_overtaken'
  | 'scheduled_match_signup'
  | 'scheduled_match_full'
  | 'scheduled_match_reminder'
  | 'admin_handover';
