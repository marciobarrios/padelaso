# Design decisions

The source of truth for how screens look is the Cape project **Padelaso**, page **App**. This file records the decisions behind those designs that code must follow but cannot show on its own. When a design decision changes, update this file in the same change as the design.

[PRODUCT.md](PRODUCT.md) covers who the app is for and its tone.

## Headers

Phone screens are short, so headers stay as small as they can. The Cape frame «Reglas · Cabeceras» draws these rules. Implementation: MAR-567.

There are three kinds of header.

| Kind | Screens | Header |
| --- | --- | --- |
| Inicio | Inicio | The title shows the group emoji, name and ▾. A small line below shows «48 partidos · 6 jugadores». |
| Other tabs | Jugadores, Stats | One row: screen title on the left; a compact group pill and the screen's actions on the right. |
| Detail | Partidos, Partido, Jugador, Campeones, Ajustes del grupo, Marcador, Nuevo partido | One row: back, title (30 px), actions. No group switcher. |

Rules:

- Show the group's chosen emoji before its name in the group picker and both sizes of the Inicio header. Keep the emoji and ▾ visible when the name truncates. The narrower Jugadores and Stats pills show only the name and ▾.
- The group switcher appears only on tab screens. A screen you reach from another screen shows back and a title.
- The match and player counts appear only on Inicio. No other screen shows them at a glance, so they stay there; other headers don't repeat them.
- Inicio has no «Padelaso» title and no refresh button. Pull to refresh replaces the button (MAR-561).
- The group pill takes the room the title leaves. A long name ends with «…» only when it doesn't fit.
- Details about one item go in a small line below the header, not in the title. Partido shows «Lun 16 nov · Creado por Marta» above the scoreboard.
- Tab screen headers scroll away with the page: the tab bar already shows where you are. A court-blue strip stays under the status bar, so content never runs under the clock. Detail headers stay pinned at the top, so back and the screen's actions are always in reach.
- Ajustes is a tab: no back button, and the group pill switches groups as on Jugadores and Stats. Group settings remain a detail screen.

## Tab bar

The tab bar stays on every screen a tab leads to, as iOS and Material recommend for bottom navigation, so Inicio is one tap away from any match or player. On those detail screens the tab you came from stays marked, and tapping it returns to that tab's first screen.

| Tab marked | Detail screens |
| --- | --- |
| Inicio | Partidos, Partido |
| Jugadores | Jugador |
| Stats | Campeones, Nivel Elo |
| Ajustes | Ajustes del grupo |

Tasks that end in saving or leaving hide it: Nuevo partido, editing a match or a player, the scorer, sign-in, invites and joining a group. The web keeps it on Nuevo partido too; the pinned scorer takes the whole screen on both.

## Stats

The period and player controls apply across Ranking, Parejas and Eventos. Default to the current quarter when seasons are enabled and offer the full history in the same picker. Elo always spans the group's history. Leave at least 20 px between the title row and filters and 16 px between each row of controls.

## Player card

The player's card («cromo») is the one collectible object in the app, so it's the one that moves (MAR-649).

- The court behind the portrait has a slow dithered grain, the landing page's: `#5278ff` on the court blue, close enough to read as texture. The name, the stats and the matches pill never sit under moving light.
- The card leans towards the mouse, or a finger held on it. While it leans, light crosses the court and the grain runs faster; let go and it swings back. A vertical swipe always scrolls. On iPhone, the player screen goes back only from the screen's edge, so a slide across the card stays with the card.
- With reduced motion the card stays still and the grain is a single frame.
- On a low-end device the card stays still and the court is plain blue, with no grain: an Android phone with 4 GB of memory or less in the app, and on the web a browser that reports 4 GB or less, which takes in some 6 GB phones. iPhones, Safari and Firefox always get the full card.
- The web draws the grain with Paper's Dithering shader. The phone app has no WebGL, so it fades between frames drawn by `apps/mobile/src/players/grain/generate.mjs`: change the colours in both.

## Logo in the app

The app's screens use a flat version of the ball from the app icon. Its files are in `apps/app/public/brand/`:

| File | Use |
| --- | --- |
| `ball.svg` | Full colour, 48 px and larger. Chartreuse ball, white seam, crescent shadow at the bottom right. No outline. |
| `ball-small.svg` | Full colour, 24–32 px. No shadow, thicker seam. |
| `ball-mono.svg` | One colour (`currentColor`) at 16–24 px, and on yellow backgrounds, where the full-colour ball disappears. |

- The ball keeps its own chartreuse (`#d5f03a`); it is not the app's yellow.
- The seam's stem runs off the edge of the ball; it does not end with a round cap.
- Where the logo goes in the app: MAR-561 (pull to refresh), MAR-562 (empty states), MAR-563 (screens outside a group), MAR-564 (share images and Wrapped), MAR-565 (Ajustes footer).

## Dark mode

Dark mode is «Tinta invertido»: lighter indigo boxes on a darker indigo page, with black outlines and print shadows. It replaced the first dark frames («Inicio · Oscuro» and the others), which had light outlines and no shadows. The values live in `apps/app/src/app/padelaso.css` and `apps/mobile/src/theme.ts`.

| Role | Light | Dark |
| --- | --- | --- |
| Page background | `#fffdf7` | `#262c6c` |
| Card | white | `#3d45ad` |
| Muted box, podium row | `#eff0fa`, `#fff5c3` | `#4b54c4` |
| Tint | `#e5eaff` | `#4b54c4` |
| Text | `#14163a` | `#eef0ff` |
| Secondary text | `#4a4e78` | `#c6cbf2` |
| Divider | `#d9dbec` | `#555ec8` |
| Links and accents | `#284be1` | `#b4c2ff` |
| Destructive | `#be174e` | `#ffb3cc` |
| Header | `#2f57f5` | `#2f57f5` |
| Outlines | `#14163a` | `#05061a` |
| Print shadow | `4px 4px 0 #14163a` | `4px 4px 0 #05061a` |

- Outlines and print shadows turn near-black, so cards and buttons keep their thick border and shadow on the dark page.
- In dark mode a 3 px rule parts the blue header (or the blue band under it) from the page. Light mode has no rule.
- Yellow, pink, the blue cover and the ball keep their light-mode colours. Text, icons and outlines on them stay dark (`#14163a`), and an outline button on them stays white (class `on-color`, or inside `.court-cover`).
- Text keeps at least 4.5:1 against a card in both modes.
- A disabled primary button goes flat and muted instead of fading: half-transparent yellow turns khaki on the dark page.
- Team 1 and team 2 have no colours of their own. Name them in the text colour, as the phone app does.
- A destructive dialog confirms with the filled destructive button. A button that only opens the dialog is an outline button with destructive text.
