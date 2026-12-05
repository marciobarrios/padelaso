// Pure, so node tests can run it (tests/active-group.test.mjs).

/**
 * The group the account screen shows: the remembered one while the person is
 * still a member, otherwise their first group (oldest first, as on the web),
 * or none. A group they left or were removed from never shows again.
 */
export function chooseActiveGroup<T extends { id: string }>(groups: readonly T[], rememberedId: string | null): T | null {
  return groups.find((group) => group.id === rememberedId) ?? groups[0] ?? null;
}
