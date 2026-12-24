# Seasons, Elo and awards: UX design spec (MAR-236)

Status: **proposed for owner review**. Approve this document before UI work
starts in [MAR-238](https://linear.app/marciobarrios/issue/MAR-238),
[MAR-241](https://linear.app/marciobarrios/issue/MAR-241),
[MAR-242](https://linear.app/marciobarrios/issue/MAR-242),
[MAR-243](https://linear.app/marciobarrios/issue/MAR-243),
[MAR-244](https://linear.app/marciobarrios/issue/MAR-244) and
[MAR-245](https://linear.app/marciobarrios/issue/MAR-245).

The rules are fixed by [seasons-elo-awards.md](seasons-elo-awards.md)
(MAR-232, approved 30 November 2026). This document only decides how they
look, read and behave. If the two disagree, the rules document wins and this
one gets fixed.

## 1. Principles

1. **Three numbers, three jobs.** Every surface makes clear which number it
   shows and never mixes them in one column:
   - **Puntos de temporada**: what you have earned this quarter by playing.
     Resets every quarter. Rewards turning up.
   - **Nivel Elo**: our estimate of how well you play. Never resets.
   - **% de victorias** (Stats → General «Resultados»): wins over matches in
     the chosen period. A plain record, not a ranking: no positions and no
     score. It replaced the «Ranking de rendimiento» and its «Índice», which
     ranked players next to «Nivel Elo» while ignoring partner and opponent
     strength, so the page had two rankings that disagreed.
2. **Celebrate playing, not only winning.** Every eligible finished match
   adds points (a loss adds 1); unfinished or void matches add nothing. Copy never ranks people as "worst", "last" or "bottom".
   The last row of a table looks exactly like every other row.
3. **No pay-to-win.** Nothing in seasons, Elo or awards is behind a payment
   or a paid badge. Event highlights and MVP votes never add points (rules
   §11–12); the UI never suggests otherwise.
4. **Plain Spanish, no formulas.** No K values, no `400`, no expected-score
   maths in the normal UI. The help sheet (§7) explains the ideas in words.
5. **Mobile first, familiar patterns.** Tabs, lists and bottom sheets the app
   already uses. Emphasis only on the podium and on "you".

## 2. Glossary (final user-facing copy)

Use exactly these terms on web, native and MCP cards. Code identifiers keep
their technical names.

| Concept | Spanish UI term | Notes |
| --- | --- | --- |
| Season | Temporada | Named by quarter: «Temporada T4 2026» (short: «T4 2026») |
| Season points | Puntos de temporada | Short form in tables: «pts» |
| Standings | Clasificación | «Clasificación de la temporada» |
| Elo rating | Nivel Elo | Write «Elo», never «ELO» |
| Provisional rating | Nivel en calibración | First 10 eligible matches |
| Rating change | Variación de Elo | Shown as «+12» / «−8» |
| K-factor | Factor de ajuste | Help sheet only, never a number |
| Champion / co-champions | Campeón / Campeones | Co-champions: «Campeones (empate)» |
| Podium | Podio | |
| In-season achievement | Logro | Earned during a live season, can still change hands |
| End-of-season trophy | Trofeo | Fixed when the season closes |
| Grace period | Temporada en cierre | 7 days after the quarter ends |
| Closed season | Temporada cerrada | |
| Retroactive | «Otorgado con carácter retroactivo el <fecha>» | Backfilled seasons and awards |
| Corrected | «Corregido el <fecha>» | After a recalculation |
| Archive | Historial de temporadas | |
| Hall of Fame | Salón de la fama | MAR-242 |
| Seasons setting | Temporadas trimestrales | Group setting |

Award names (MAR-239 owns thresholds; names are final here):

| Award (rules doc) | Spanish name | Icon |
| --- | --- | --- |
| Champion | Campeón de la temporada | 🏆 |
| Podium | Podio | 🥇🥈🥉 |
| Most matches | Incombustible | 🔋 |
| Best win rate | Mejor porcentaje de victorias | 🎯 |
| Most Improved (Biggest Climb) | Mayor subida | 📈 |
| On Fire | En racha | 🔥 |
| Giant Killer | Matagigantes | 🪓 |
| Dream Team | Pareja de oro | 🤝 |
| Unbeaten week | Semana invicta | 🛡️ |
| Challenge met (MAR-779) | Reto conseguido | 🙌 |

Icons are decoration: every award also has its name in text, and the icon is
`aria-hidden`.

### Fixed copy strings

| Key | Copy |
| --- | --- |
| `season.points.explainer` | «Cada partido terminado de dos contra dos suma: 3 puntos por victoria, 2 por empate y 1 por derrota. Los partidos sin terminar, anulados o con jugadores incompletos no cuentan. No hay límite: cuantos más partidos juegas, más puntos sumas. Cada temporada empieza de cero.» |
| `season.points.short` | «Victoria 3 · Empate 2 · Derrota 1» |
| `elo.explainer` | «El nivel Elo estima cómo juegas. Sube si ganas y baja si pierdes, y se mueve más cuando el resultado sorprende: ganar a una pareja más fuerte suma más que ganar a una más débil. No se reinicia entre temporadas.» |
| `elo.calibration` | «Durante tus primeros diez partidos, tu nivel Elo se ajusta más rápidamente para encontrar tu nivel de juego.» |
| `elo.calibration.badge` | «Nivel en calibración · <n>/10» (n = partidos terminados que cuentan) |
| `elo.factor.help` | «El factor de ajuste decide cuánto se mueve tu nivel en cada partido. Es mayor durante la calibración y luego se estabiliza.» |
| `elo.delta.provisional` | «Variación mayor: <nombre> está en calibración.» |
| `compare.explainer` | «Los puntos de temporada premian jugar y ganar este trimestre. El nivel Elo estima tu nivel de juego a largo plazo: es el número para comparar niveles. El % de victorias solo cuenta resultados, sin mirar con quién ni contra quién juegas.» |
| `tiebreak.explainer` | «Empate a puntos: decide quién tiene más victorias y, después, mejor diferencia de juegos. Si siguen empatados, comparten puesto.» |
| `grace.banner` | «La temporada T<n> está en cierre hasta el <fecha>. Los partidos de esas fechas que se registren ahora todavía cuentan.» |
| `next.position` | «A <n> pts de <puesto>» (e.g. «A 2 pts del 3.º puesto») |
| `next.position.leader` | «Vas primero» |
| `next.position.tied` | «Empatado con <nombre>» / «Empatado con <n> jugadores» (exact ties only) |
| `next.position.tiebreak` | «Mismos puntos que <nombre>: decide el desempate» |
| `retroactive.label` | «Otorgado con carácter retroactivo el <fecha>» |
| `corrected.label` | «Corregido el <fecha>» |
| `below.minimum` | «Necesita <n> partidos para optar a este trofeo» |
| `low.data` | «Aún no hay partidos esta temporada. ¡El primero suma puntos para los cuatro!» |
| `disabled.notice` | «Las temporadas están desactivadas en este grupo. El nivel Elo y las estadísticas siguen funcionando.» |

Dates use the group's timezone and Spanish long format («7 de enero»).

## 3. Information architecture

```mermaid
flowchart TD
  Nav["Bottom nav: Inicio · Jugadores · Stats"]
  Nav --> Home["Inicio"]
  Nav --> Stats["Stats"]
  Nav --> Players["Jugadores"]
  Home --> SeasonCard["Tarjeta de temporada<br/>(tu puesto, pts, próximo puesto)"]
  SeasonCard --> Season
  Stats --> Tabs["Tabs: Temporada · General · Parejas · Eventos"]
  Tabs --> Season["Temporada<br/>selector · clasificación · logros"]
  Tabs --> General["General<br/>Nivel Elo + Resultados"]
  Season --> Archive["Historial de temporadas"]
  Archive --> Summary["Resumen de temporada cerrada<br/>campeón · podio · trofeos"]
  Players --> Player["Ficha de jugador<br/>Nivel Elo · tendencia · trofeos"]
  Match["Detalle de partido"] --> Delta["Puntos y variación de Elo por jugador"]
  Settings["Ajustes del grupo"] --> Toggle["Temporadas trimestrales on/off"]
```

- **Stats gets a new first tab, «Temporada»**, shown only when seasons are
  enabled. When disabled, Stats opens on «General» as today.
- The existing time-range filter does not apply to the Temporada tab: the
  season selector replaces it there (hide the filter on that tab). On that
  tab the «Partidos» counter shows the selected season's eligible matches,
  and the player filter highlights that player's row.
- **Nivel Elo lives on «General»** as its own card, first on the tab (above
  «Resultados»), with its own heading. It is the group's only ranking there. It is not seasonal, so it is not on the
  Temporada tab, except as the secondary «Nivel Elo» line in player rows
  (§4.2).
- Inicio gets one compact season card. No new bottom-nav item.

## 4. Screens and states

Phone layout first (360–430 px wide, `max-w-lg` column as today). Wireframes
are schematic.

### 4.1 Season selector

A single-line control at the top of the Temporada tab:

```
┌──────────────────────────────────────┐
│ ◀  Temporada T4 2026 · En curso  ▾  ▶│
└──────────────────────────────────────┘
```

- Opens a bottom sheet (web `Drawer`, native sheet) listing seasons newest
  first, each with a status chip: «En curso», «En cierre», «Cerrada»,
  «Retroactiva».
- Arrows step to the previous/next selectable season, skipping «Sin partidos»
  quarters; disabled at the ends.
- Default selection: the current quarter. During the grace period the
  default stays on the **current** quarter, and the grace banner (§4.6) links
  to the closing one.
- Seasons are listed from the group's first eligible quarter. Quarters with
  no eligible matches inside that range are shown as «Sin partidos» and are
  not selectable, except the current quarter, which is always selectable
  (it shows `low.data` until its first match).

### 4.2 Season standings (current season)

```
┌──────────────────────────────────────┐
│ Temporada T4 2026 · En curso         │
│ Victoria 3 · Empate 2 · Derrota 1  ⓘ │
│ Quedan 32 días                       │
├──────────────────────────────────────┤
│ TÚ  4.º · 41 pts · A 2 pts del 3.º   │
├──────────────────────────────────────┤
│ 1  🦊 Ana        58 pts  18V 0E 4D  │
│ 1  🐻 Luis       58 pts  18V 0E 4D  │  ← same pts, wins and +37 juegos
│ 3  🐙 Marta      45 pts  12V 0E 9D  │
│ 4  🐢 Tú         41 pts  ...         │  ← highlighted row
│ …                                    │
├──────────────────────────────────────┤
│ Logros de la temporada (en juego)    │
└──────────────────────────────────────┘
```

Row anatomy (shared `StandingRow`):

- Rank number; shared ranks repeat the number (1, 1, 3). Screen-reader text:
  «Puesto 1, empatado».
- Avatar, name.
- Main figure: «58 pts» (`tabular-nums`).
- Secondary line: «18V 0E 4D · 22 partidos · +37 juegos · Nivel Elo 1612». The Elo figure
  is muted and labelled so it never reads as part of the points.
- Podium rows (1–3) get a subtle medal tint and 🥇🥈🥉, plus the rank number,
  so position never depends on colour.
- The signed-in player's row is outlined and labelled «Tú». A sticky «TÚ»
  summary at the top shows rank, points and `next.position` when the row is
  off-screen.
- Tapping a row opens the existing `PlayerCardDialog` with a season section.
- ⓘ opens the help sheet (§7) on the «Puntos de temporada» section.
- When players are tied on points but split by the tie-break, the lower row
  shows a small «desempate» hint; tapping it opens `tiebreak.explainer`.

Players with very few matches are **listed and ranked like everyone else**
(uncapped rules); there is no "provisional" split in this table. Award
minimums are shown on the awards, not here.

### 4.3 Points to next position

- Use standings ranks, not display order. Rules, first match wins:
  1. Rank 1 alone: «Vas primero».
  2. Player shares their rank (exact tie): `next.position.tied`, naming the
     **other** players on that rank (Ana sees «Empatado con Luis», Luis sees
     «Empatado con Ana»; at rank 1 add «en cabeza»). Everyone sharing a rank
     gets this hint type.
  3. The nearest strictly higher rank has the same points (split by the
     tie-break): `next.position.tiebreak`, naming that rank's player(s).
  4. Otherwise: `next.position`, the gap in points to the nearest strictly
     higher rank, named by that rank: «A 2 pts del 3.º puesto».
- Never say «empatado» for a tie-break split.
- Hint, not pressure: one line, muted, no red, no countdowns.
- Show «Una victoria suma 3 pts» under the gap only when the gap is ≤ 3.

### 4.4 Season transition and grace period

```mermaid
stateDiagram-v2
  [*] --> EnCurso: quarter starts (00:00, group timezone)
  EnCurso --> EnCierre: quarter ends, next one starts at 0 pts
  EnCierre --> Cerrada: 7 local days later
  Cerrada --> Cerrada: correction, labelled «Corregido el …»
  state EnCierre {
    [*] --> Provisional
    Provisional: results can still change
  }
  note right of Cerrada
    champion, podium and trophies
    snapshotted (MAR-240)
  end note
```

- **Day 1 of a new quarter**: Temporada tab shows the new season with 0 pts
  for everyone and `low.data` until the first match, plus the grace banner
  linking to the closing season.
- **Closing season view**: chip «En cierre», banner `grace.banner`, podium
  shown as «Podio provisional». No trophy animation, no «Campeón» wording
  yet: use «Va primero».
- **On close**: chip «Cerrada»; the season summary (§4.7) becomes available
  and the champion is announced once (§4.9).

### 4.5 Retroactive (backfilled) and corrected seasons

- Backfilled seasons carry the chip «Retroactiva» in the selector and the
  `retroactive.label` under the champion and on each trophy.
- First visit after the feature ships: a one-time card on the Temporada tab:
  «Hemos calculado las temporadas anteriores con los partidos ya jugados.
  Tus partidos y estadísticas no cambian.» with «Ver historial».
- Corrected seasons show `corrected.label` next to the season title and on
  any trophy whose holder changed. Tapping it opens a sheet with the change
  in plain words: «El 3 de febrero se editó un partido del 12 de diciembre.
  Antes, campeona: Ana. Ahora, campeones: Ana y Luis.» Who made the edit is
  shown only to group admins (privacy; MAR-240 decides the exact audit
  surface).

### 4.6 Banners and empty states

| State | Where | What to show |
| --- | --- | --- |
| No matches in the current season | Temporada tab, Inicio card | `low.data`; everyone listed at 0 pts in alphabetical order with rank «—» |
| Fewer than 4 players with matches | Temporada tab | Normal table; podium only shows filled places |
| Group has no matches at all | Temporada tab | Existing empty state + «Registra un partido para empezar la temporada» CTA |
| Grace period | Temporada tab (current and closing season) | `grace.banner`, link «Ver T<n>» |
| Seasons disabled | Stats (no Temporada tab), player card, match detail | `disabled.notice` only in settings and the help sheet; elsewhere hide season UI silently |
| Re-enabled | Temporada tab | One-time card: «Las temporadas vuelven a estar activas. Hemos calculado las que se cerraron mientras estaban desactivadas.» |
| Loading | Temporada tab | Skeleton rows matching `StandingRow` height |
| Offline / error | Temporada tab | Existing route error pattern with retry |

### 4.7 Season summary (closed season)

Opened from the archive or the closing announcement.

```
┌──────────────────────────────────────┐
│ Temporada T3 2026 · Cerrada          │
│ 52 partidos · 9 jugadores            │
│                                      │
│        🏆 Campeona: Marta            │
│      🥈 Ana        🥉 Luis           │
│ Otorgado con carácter retroactivo…   │  (if backfilled)
├──────────────────────────────────────┤
│ Trofeos                              │
│ 🔋 Incombustible     Marta · 52      │
│ 🎯 Mejor % victorias Luis · 68%      │
│ 📈 Mayor subida      Ana · +84 Elo   │
│ …                                    │
├──────────────────────────────────────┤
│ Clasificación final  (full table)    │
└──────────────────────────────────────┘
```

- Co-champions: «🏆 Campeones (empate): Ana y Luis», same size, alphabetical.
- Shared awards list every holder.
- A player below a minimum appears in the final table but not under the
  trophy; the trophy row shows `below.minimum` only when **nobody** met it:
  «Desierto: nadie llegó a 15 partidos».
- Champion and podium need 6 matches in the quarter. Each podium place is
  handled on its own: a ranked player below the minimum keeps their rank in
  the final table, their place shows «Desierto», and nobody below is
  promoted. Places that were awarded are always shown. If rank 1 is vacant,
  the champion line reads «Sin campeón esta temporada» (with any awarded 2.º
  and 3.º places below it).
- The final table uses the same `StandingRow`, with a «Cerrada» chip and no
  `next.position`.

### 4.8 Archive and Hall of Fame

- «Historial de temporadas»: a list of season cards (newest first), each with
  champion(s), match count and status chip. Entry point: link under the
  season selector sheet and on the season summary.
- «Salón de la fama» (MAR-242): per-player trophy counts across seasons,
  sorted by titles then trophies then name. Shows only trophies, never
  "worst" lists.

### 4.9 Achievements vs trophies

| | Logro (in-season) | Trofeo (end-of-season) |
| --- | --- | --- |
| When | Live during «En curso» and «En cierre» | Fixed on close |
| Can change | Yes («ahora mismo: Ana») | Only by correction |
| Look | Outlined chip, muted, «en juego» | Filled badge with season label «T3 2026» |
| Where | Temporada tab, player card «Esta temporada» | Season summary, player card «Trofeos», Salón de la fama |
| Unbeaten week | A *logro* awarded at week end, kept in the season's list | Counted on close |

Closing announcement (once per player per season, in the app on next open,
not a push notification in v1): a sheet «¡Se cerró la temporada T3!» with the
podium as awarded (empty places «Desierto») and «Ver resumen». The champion
sees «¡Eres campeón de la T3!». With no champion, the sheet says «¡Se cerró la
temporada T3!» and the same podium (awarded places and «Desierto» slots) as
the summary, without champion wording. Nobody
sees their own low position.

### 4.10 Nivel Elo on «General»

```
┌──────────────────────────────────────┐
│ Nivel Elo                          ⓘ │
│ Estima cómo juegas. No se reinicia.  │
├──────────────────────────────────────┤
│ 1  🦊 Ana     1793  ▁▂▄▆▇  +12      │
│ 2  🐻 Luis    1702  ▅▄▅▆▆   −8      │
│ …                                    │
├──────────────────────────────────────┤
│ Nivel en calibración                 │
│ —  🐙 Marta   1540  · 4/10           │
└──────────────────────────────────────┘
```

- Ranked by rating; players with fewer than 10 eligible matches are listed
  below under «Nivel en calibración», with rank «—».
- Sparkline = last 10 ratings (decorative, `aria-hidden`); the text value is
  the source of truth. The trailing figure is the last match's
  «Variación de Elo».
- The section is visible whether or not seasons are enabled.
- The Elo ranking and «Variación de Elo» always use the group's full eligible
  history: the time-range filter does not apply to this card. The player
  filter only highlights that player's row.

### 4.11 Player card and player page

New sections, in order, after existing stats:

1. **Esta temporada** (if enabled): rank, pts, record, `next.position`,
   live logros.
2. **Nivel Elo**: big number, «Nivel en calibración · n/10» badge when needed,
   trend chart over the last 20 matches (MAR-241), highest rating reached.
3. **Trofeos**: badges grouped by season, newest first, with retroactive and
   corrected labels.

### 4.12 Match detail: points and rating change

Under the score, one compact table:

```
             Puntos   Variación de Elo
🦊 Ana        +3          +11
🐻 Luis       +3          +11
🐙 Marta      +1          −22  ⓘ
🐢 Pablo      +1          −11
```

- «Puntos» is the season points earned: +3 win, +2 draw, +1 loss (column
  hidden when seasons are disabled).
- Variación de Elo is per player; partners can differ because calibrating
  players move more. A player in calibration gets ⓘ with
  `elo.delta.provisional`.
- Unfinished or ineligible matches show «Este partido no cuenta para la
  temporada ni para el nivel Elo» and no numbers.
- Corrected matches show `corrected.label`.

### 4.13 Inicio season card

```
┌──────────────────────────────────────┐
│ Temporada T4 2026        Quedan 32 d │
│ 4.º · 41 pts · A 2 pts del 3.º       │
│ Ver clasificación →                  │
└──────────────────────────────────────┘
```

A viewer with no player linked to their account in this group
(`players.user_id`) sees the top 3 instead of «Tú», everywhere «Tú» appears.

## 5. Group setting: Temporadas trimestrales

In Ajustes → group section (admins only; others see the state read-only).

- Switch «Temporadas trimestrales», on by default for existing and new groups.
- Description: «Clasificación por trimestres con puntos de temporada y
  trofeos. El nivel Elo funciona siempre.»
- Turning off: confirm dialog (existing `ConfirmDialog`):
  «¿Desactivar las temporadas? Se ocultarán la clasificación y los trofeos.
  No se borra nada y puedes volver a activarlas cuando quieras.» Buttons:
  «Desactivar» / «Cancelar».
- Turning on: no confirmation; the re-enabled card (§4.6) explains the
  backfill.
- Timezone row (read-only in v1 unless MAR-233 adds editing): «Zona horaria:
  Europa/Madrid · las temporadas cambian a medianoche de esta zona».

```mermaid
flowchart LR
  A[Admin abre Ajustes] --> B{Temporadas activas?}
  B -- Sí --> C[Pulsa desactivar] --> D[ConfirmDialog] -->|Desactivar| E[Se ocultan Temporada, logros y trofeos<br/>Elo sigue]
  D -->|Cancelar| B
  B -- No --> F[Pulsa activar] --> G[Recálculo retroactivo] --> H[Aviso «vuelven a estar activas»]
```

## 6. Responsive and native variants

| Element | Phone web | Desktop web (≥ 768 px) | iOS / Android (MAR-244) |
| --- | --- | --- | --- |
| Season selector | Arrows + bottom `Drawer` | Same control, popover list | Native menu / action sheet |
| Standings | Single column `StandingRow` | Same column, `max-w-lg` as today; no wide table | `FlatList` rows, same anatomy |
| Help | Bottom `Drawer` | `Dialog` | Native sheet with detents |
| Elo trend | Inline SVG sparkline | Larger line chart in player page | Native chart, same data |
| Closing announcement | Drawer on next open | Dialog | Sheet on next foreground |
| Watch | Out of scope v1 | — | — |

MCP cards (MAR-245) reuse the glossary and fixed copy strings, show points
and Elo in separate fields, and always state the season and its status.

## 7. Help sheet «¿Cómo funciona?»

One sheet, three sections, opened from every ⓘ and scrolled to the relevant
section:

1. **Puntos de temporada** — `season.points.explainer`, `tiebreak.explainer`,
   «Los momentos destacados y los votos MVP no suman puntos.»
2. **Nivel Elo** — `elo.explainer`, `elo.calibration`, `elo.factor.help`.
3. **¿Qué número miro?** — `compare.explainer` and a three-row table:

| | Mide | Se reinicia |
| --- | --- | --- |
| Puntos de temporada | Jugar y ganar este trimestre | Cada trimestre |
| Nivel Elo | Tu nivel de juego estimado | Nunca |
| % de victorias | Resultados en el periodo elegido | Según el filtro |

## 8. Accessibility and motion

- Rank, podium, «Tú», ties, streaks and status chips always have text; colour
  and emoji are reinforcement only. Emoji are `aria-hidden` with text labels.
- Numbers use `tabular-nums`. Signed values use a real minus sign «−» and an
  accessible label: «Variación de Elo: menos 8».
- Rows are one focusable control each (as `PlayerCardTrigger` today), touch
  targets ≥ 44 px, visible `focus-visible` ring.
- Selector arrows have labels «Temporada anterior» / «Temporada siguiente».
- Contrast: medal tints and muted text must keep AA (4.5:1 for text).
- Charts expose a text summary: «Nivel Elo de Ana: de 1650 a 1793 en los
  últimos 20 partidos».
- **Motion**: rank changes animate rows with a short position transition
  (≤ 200 ms, ease-out); the closing announcement may use a single confetti
  burst. Under `prefers-reduced-motion` (already handled globally in
  `globals.css`) and native «Reducir movimiento»: no row movement, no
  confetti, plain fade or none. Never loop animations.
- Announcements use a live region only for the closing sheet title.

## 9. Shared components

| Component | Purpose | Used by |
| --- | --- | --- |
| `SeasonSelector` | Pick season + status chip | Temporada tab, archive |
| `SeasonStatusChip` | En curso / En cierre / Cerrada / Retroactiva / Corregida | Selector, summary, cards |
| `StandingRow` | Rank, avatar, pts, record, Elo, «Tú», tie text | Standings, summary, Inicio card |
| `NextPositionHint` | `next.position` copy | Standings, Inicio card |
| `EloBadge` | Rating + «Nivel en calibración · n/10» | Elo card, player card, rows |
| `EloDelta` | Signed «Variación de Elo» with a11y label | Match detail, Elo card |
| `EloTrend` | Sparkline / chart + text summary | Elo card, player page |
| `AwardBadge` | Logro (outlined) vs Trofeo (filled) variants | Tab, summary, player, Hall of Fame |
| `ProvenanceNote` | Retroactive / corrected labels and sheet | Summary, trophies, match detail |
| `HowItWorksSheet` | Help sheet (§7) | Every ⓘ |

Every client uses the copy keys in §2, so wording stays
identical across platforms.

## 10. Scope for v1 and later

In v1 (MAR-238, MAR-241, MAR-242, MAR-244, MAR-245): everything in §3–§9.

Not in v1:

- Push notifications for season close or rank changes.
- Sharing images of trophies or the podium.
- Watch app season UI.
- Per-player season goals or streak reminders.
- Exposing «Factor de ajuste» values or the formula anywhere.
- Season variants (best-N weeks, mean) — MAR-247.

## 11. Assumptions for owner review

1. «Temporada en cierre» is the user-facing name for the grace period, to
   avoid a third use of «provisional» next to «Nivel en calibración» and the
   existing «Provisionales» list. The podium itself is still called
   «Podio provisional».
2. Award Spanish names in §2 (Incombustible, Matagigantes, Pareja de oro…)
   are proposals that MAR-239 can rename without changing layout.
3. Season standings rank every player (no minimum), matching the uncapped
   rules; minimums appear only on trophies.
4. The Temporada tab becomes the first Stats tab when seasons are enabled.
5. The closing announcement is in-app only in v1.
6. Who made a correction is visible to group admins only.
