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
- A long group name ends with «…»; the pill has a maximum width.
- Details about one item go in a small line below the header, not in the title. Partido shows «Lun 16 nov · Creado por Marta» above the scoreboard.
- On tab screens, the large title collapses to a one-line bar when you scroll: the title is centred, the actions stay on the right, and the group pill hides until you scroll back to the top. Detail headers don't change on scroll.
- Ajustes is an account tab. It has no back button or group switcher. Group settings remain a detail screen.

## Stats

The period and player controls apply across Ranking, Parejas and Eventos. Default to the current quarter when seasons are enabled and offer the full history in the same picker. Elo always spans the group's history. Leave at least 20 px between the title row and filters and 16 px between each row of controls.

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

The Cape frames «Inicio · Oscuro», «Partido · Oscuro», «Nuevo partido · Oscuro» and «Jugador · Oscuro» show dark mode.

| Role | Light | Dark |
| --- | --- | --- |
| Page background | `#fffdf7` | `#121433` |
| Card | white | `#1e2250` |
| Raised card | — | `#2a2f66` |
| Text | `#14163a` | `#eef0ff` |
| Secondary text | `#4a4e78` | `#a6acd8` |
| Divider | `#d9dbec` | `#30356b` |
| Header | `#2f57f5` | `#1f3fd0` |
| Outlines | `#14163a` | `#c3cbff` |

- Outlines turn light, so cards and buttons keep their thick border on a dark page.
- No offset shadows in dark mode. A dark shadow on a dark page adds noise and no depth, for example under the + button in the tab bar.
- Yellow, pink and the ball keep their light-mode colours. Text, icons and outlines on them stay dark (`#14163a`).
