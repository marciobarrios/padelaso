# Image cards

PNG cards that members share on WhatsApp (MAR-475): the match card, the
player card, the season podium, the season recap and the yearly Wrapped's
slides. This folder is the base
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
`og`. `story` and `square` carry the same content, except that the match card's
`story` tells the match's story in place of its MVP, combo and highlight
lines when it fits (MAR-557); only the link preview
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

## Sharing a card (MAR-481)

A card is shared from its screen with one component, on each platform:

```tsx
// Web (apps/app)
import { ShareCardButton } from "@/components/cards/share-card";
// Native (apps/mobile)
import { ShareCardButton } from "../cards/share-card";

<ShareCardButton
  card="match"
  groupId={group.id}
  params={{ match: match.id }}
  link={{ kind: "match", groupId: group.id, matchId: match.id }}
/>
```

It opens a sheet with the preview, the 9:16 / 1:1 choice and «Compartir»
(the system share sheet with the PNG as an image and the link back),
«Guardar imagen» on the web, and «Copiar enlace».

- **Web:** `navigator.share({ files, text })` when the browser can share
  files; otherwise «Guardar imagen» downloads the PNG and the text says so.
  The PNG is fetched when the sheet opens, because Safari only opens the
  share sheet straight from a tap.
- **Native:** the PNG is downloaded to the cache with the session's bearer
  token (`expo-file-system`) and sent with `expo-sharing`. Its share sheet
  takes a file, not a file and text, so the link goes to the clipboard first
  to paste as the caption. (React Native's `Share` takes both on iOS but
  never answers when the person picks an app and then cancels.)
- **The link back** (`link`, a `ShareTarget` from
  `@padelaso/domain/share-links`): a match, a player, a season or a Wrapped. A season
  keeps `/temporada?…`; the others are `/compartido/<partido|jugador>?grupo=…&…`.
  Installed apps open them (Universal Links and App Links claim
  `/temporada` and `/compartido/*`); in a browser they land on
  `/compartido/<kind>`, which sends a member to the screen in that group
  and shows anyone else only what kind of thing it is and a sign-in button.
  Its link preview (`opengraph-image.tsx`, 1200×630) names only the kind:
  chat apps fetch it signed out.
- **Usage:** each share, save or link copy inserts a row in
  `card_shares` (group, card, size, action, platform; no user). Members
  can only insert; read it with SQL.
- Cancelling a share sheet is not an error. The web records only finished
  shares; the native share sheet doesn't say, so it records each one opened.

## The yearly Wrapped (MAR-497)

`wrapped.tsx` draws one image per slide of the player's and the group's
Wrapped (`computePlayerWrapped` / `computeGroupWrapped`), plus a final
summary card for each:

```
/api/cards/wrapped-player?group=…&player=<id>&year=2026&slide=<slide>|summary
/api/cards/wrapped-group?group=…&year=2026&slide=<slide>|summary
```

- A slide the Wrapped doesn't show (below the minimums, no data) answers 404.
- Each slide has its own bright background from the Wrapped palette
  (`@padelaso/domain/wrapped-palette`), the same colour as its slide in the
  story; `CardFrame` takes it through `colors`. It fades into the colour's
  `front` through a dithered gradient (`dither.ts`: ordered 8×8 Bayer
  dithering, a 1-bit PNG passed as `CardFrame`'s `backdrop`), a still frame of
  the story's animated background (Paper's `Dithering` shader). Rows keep a
  solid fill so small text never sits on the grain. Both ends of every
  gradient pass WCAG AA with the text colour (tested in the domain).
- `loadWrappedInput` reads what the Wrapped is computed from; the story uses
  it too, so both show the same numbers. Opt-outs from the group slides
  belong there once they're stored (MAR-496).
- Each image repeats its slide: the same lead number, the same list (nobody
  singled out when the slide lists them equally), the player's emoji, and
  the story's own lines.
- The story shares a slide with
  `<ShareCardButton {...wrappedShareCard({ scope, groupId, year, slide, … })} />`
  (`components/cards/share-wrapped.ts`); the link back is a `wrapped`
  `ShareTarget`: `/wrapped/compartido?grupo=…&anio=…`, the same landing as
  the other cards but outside `/compartido/`, which installed apps claim
  (the Wrapped is web-only). A member goes on to `/wrapped?anio=…` in that
  group.

## Components (`components.tsx`)

All take `layout` and finished text (translate first with `t` or `write`).

| Component | What it draws |
| --- | --- |
| `CardFrame` | Background, header (group emoji and name, `subtitle`), footer (the Padelaso ball, «Padelaso» · padelaso.com). The card's body goes inside. `colors` swaps the dark theme and `backdrop` draws an image over it (the Wrapped's slides). `blockGap` tightens the space between blocks (a match card with a lot to show). |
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
- The cards draw in the app's fonts: Bricolage Grotesque (Medium, ExtraBold
  and the condensed Display cut) and JetBrains Mono SemiBold, static TTF cuts
  of the variable WOFF2 files in `src/fonts/` (Satori can't read WOFF2), made
  with fontTools' `varLib.instancer`. Geist Regular and Bold draw what
  Bricolage's Latin subset lacks. They all live in `src/cards/fonts/` (OFL;
  Geist copied from the `geist` package). Don't read them through `node_modules/geist`: pnpm links it,
  and Vercel's function bundle leaves the link out, so cards there fell back
  to an ASCII-only font and showed «a?n» (MAR-492). A font that can't be read
  makes the route answer 500 and report to Sentry; there's no fallback.
- Geist covers Latin (every catalog language) and Cyrillic. For any other
  character, `next/og` would fetch a font from Google Fonts with those
  characters in the URL, leaking bits of private names. `renderCard` replaces
  them with «?» first (`glyphs.ts`), so Greek, CJK, Hebrew, Arabic or Thai
  names show as «?». Don't bypass `renderCard`.
- Emojis are Twemoji SVGs. Satori would download each one from jsDelivr while
  rendering and fail the image if it couldn't, so draw images with `drawImage`
  (`emoji.ts`), not `ImageResponse`. The emojis Padelaso itself uses (events,
  awards, medals, the footer, the emojis people can pick) come from
  `twemoji.json`; after adding one, run `pnpm --filter @padelaso/app twemoji`
  (a test fails until you do). Any other emoji, such as one in a group's name,
  is still downloaded (only its code point is sent) and left blank if that
  fails; the server keeps it blank until it restarts, because `next/og`
  remembers it. Twemoji's graphics are © Twitter, Inc and other contributors,
  CC-BY 4.0: https://github.com/twitter/twemoji.
- Text comes from `@padelaso/i18n`. Only «Padelaso» and `padelaso.com` are
  fixed.
