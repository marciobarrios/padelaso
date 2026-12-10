export type WrappedStoryScope = "player" | "group";

/** `/wrapped` for the player's story, `/wrapped?historia=grupo` for the group's. */
export const wrappedHref = (scope: WrappedStoryScope) => (scope === "group" ? "/wrapped?historia=grupo" : "/wrapped");
