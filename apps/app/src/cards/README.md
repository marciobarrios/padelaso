# Image cards

PNG cards that members share on WhatsApp (MAR-475): the match card, the
player card, the season podium and the season recap. This folder is the base
they share (MAR-476).

## Where they render

On the server, with `next/og` (`ImageResponse`: Satori and Resvg), in the web
app's route handlers. The web and the native app download the same PNG, so
each card has one design and one implementation. The native app is
Expo/React Native and has no view capture; it fetches the PNG with its
session and shares it as a file.

Capturing on the client was the alternative: two implementations (DOM and
React Native), a native capture library and a rebuild, and results that
differ by device.

## Sizes

`CARD_FORMATS` in `@padelaso/data/cards`:

| Format | Pixels | For |
| --- | --- | --- |
| `story` | 1080×1920 (9:16) | WhatsApp status and stories |
| `square` | 1080×1080 (1:1) | The chat |
| `og` | 1200×630 (1.91:1) | Link previews only |

A card is one design. It takes every size from `context.layout`
(`cardLayout(format)` in `theme.ts`: padding, gap, font sizes, icon size) and
lays out by `layout.direction`: `column` for `story` and `square`, `row` for
`og`. `story` and `square` carry the same content; only the link preview
(`og`) may leave out secondary blocks rather than shrink text (the sample
card drops the chips, the fourth player and the award there).

Every PNG must stay under ~300 KB: WhatsApp drops larger link previews.
Flat colours keep them around 70–190 KB.

## The endpoint

```
GET /api/cards/<card>?group=<group id>&format=story|square|og&<card params>
```

Build the path with `cardImagePath({ card, groupId, format, params })` from
`@padelaso/data/cards`.

- **Web:** the session cookie. An `<img src>` or `fetch` from the app works.
- **Native:** `Authorization: Bearer <access token>`.
  `cardImageSource(serverOrigin, token, locale, card)` in
  `apps/mobile/src/cards/card-image.ts` gives the URL and headers. The token
  is never read from the URL.
- **Answers:** 200 PNG; 400 bad query; 401 no valid session; 404 a group that
  doesn't exist or isn't the caller's (they look the same), or the card's
  `render` returned null; 500 render failed (reported to Sentry).
- **Privacy:** `Cache-Control: private, no-store` and
  `X-Robots-Tag: noindex, nofollow`. There is no public URL for a card.
- **Language:** the caller's saved language, else `Accept-Language` (the
  browser's or the phone's), as the pages resolve it for someone signed in.

## Adding a card

1. Write the card in `src/cards/<name>.tsx` as a `CardDefinition`:

   ```tsx
   export const matchCard: CardDefinition<{ match: string }> = {
     name: "match",
     params: z.object({ match: z.uuid() }),
     async render({ client, group, layout, t, write }, { match }) {
       const detail = await getMatchDetail(client, group.id, match);
       if (!detail) return null; // 404
       return <CardFrame layout={layout} group={group} subtitle={…}>…</CardFrame>;
     },
   };
   ```

   - `client` acts as the caller, so RLS applies. Never read with the
     service role.
   - `group` is already checked: the caller is a member. Still filter the
     card's own data by `group.id` and return null when it isn't there.
   - Use the same domain functions as the screen the card comes from, so the
     numbers match (`getMatchRatingSummary`, `seasonPodium`, …).
2. Its route, `src/app/api/cards/<name>/route.ts`:

   ```ts
   import { cardRoute } from "@/cards/card-route";
   import { matchCard } from "@/cards/match";

   export const GET = cardRoute(matchCard);
   ```

   One folder per card, so cards don't touch a shared list.
3. A render test with fixtures, like `render.test.tsx`: the text in two
   languages, and empty states.

`src/cards/sample.tsx` uses every component; its route,
`/api/cards/sample?group=<id>&format=story`, answers only under `next dev`.
Open it while signed in to see changes to the base.

## Components (`components.tsx`)

All take `layout` and finished text (translate first with `t` or `write`).

| Component | What it draws |
| --- | --- |
| `CardFrame` | Background, header (group emoji and name, `subtitle`), footer (🎾 Padelaso · padelaso.com). The card's body goes inside. |
| `CardPanel` | A rounded block on the surface colour. |
| `PlayerRow` | Optional `leading` emoji or medal, name (cut with «…»), optional `detail`, optional `eloChange`, `highlight` for the protagonist. |
| `EloChange` | «↑ +11» green, «↓ −22» red, «= 0» grey (`formatEloChange`). |
| `SetScore` | One column per set, team 1 over team 2, each set's winning score in green; optional team labels. |
| `MomentChip` / `MomentChips` | A momentazo's emoji, name and «×N»; chips wrap. |
| `PodiumMedal` | 🥇 🥈 🥉 (`PODIUM_MEDALS`). |
| `AwardBlock` | An award's icon, name, winner and reason. |

Rules for Satori: only flexbox, every element with more than one child needs
`display: "flex"`, no hooks or context, no `grid`. Long text: spread
`oneLine` into the style.

## Names, languages and emojis

- A deleted player's name is `t("common.deletedPlayer")`, as on the screens.
- Names are cut on one line with «…».
- Geist covers Latin (every catalog language) and Cyrillic. For any other
  character, `next/og` would fetch a font from Google Fonts with those
  characters in the URL, leaking bits of private names. `renderCard` replaces
  them with «?» first (`glyphs.ts`), so Greek, CJK, Hebrew, Arabic or Thai
  names show as «?». Don't bypass `renderCard`.
- Emojis are Twemoji SVGs that Satori downloads from jsDelivr while rendering
  (only the emoji's code point is sent), as the invite preview does. All
  event, fun award, award and medal emojis render, including skin tones (🦵🏽)
  and variation selectors (🕸️). If jsDelivr can't be reached, the render
  fails and the route answers 500.
- Text comes from `@padelaso/i18n`. Only «Padelaso» and `padelaso.com` are
  fixed.
