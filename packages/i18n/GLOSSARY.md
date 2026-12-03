# Glossary

How Padelaso's padel and product terms read in each language. The drafting
script (`scripts/translate.ts`) sends this file with every request, so a
translation follows it. Change a term here first, then redraft the messages
that use it.

English follows the marketing site (`apps/marketing/messages/en.json`), so the
app and padelaso.com name things the same way.

## Tone

From [`PRODUCT.md`](../../PRODUCT.md): social, playful and retro. Padelaso is
for groups of friends, not a professional ranking system.

- Write like a friend in the group chat, not like a bank. Short, warm, a bit
  cheeky in empty states and celebrations; plain and calm in errors.
- Address the reader as "you". Use contractions ("can't", "you're").
- Errors say what happened and what to do next, without blame: "Couldn't save
  the change. Try again."
- Keep data labels plain and short so stats stay easy to scan. Celebrate
  playing together, not only winning.
- Sentence case for titles and buttons ("New match", not "New Match").
- English labels are often shorter than Spanish; never make them longer than
  the Spanish where space is tight (buttons, tabs, stat tiles, the scorer).

## Terms

| Spanish | English | Keep as is? | Note |
| --- | --- | --- | --- |
| pádel | padel | | No accent in English. |
| partido | match | | "Log a match", never "game" (a game is a *juego*). |
| set | set | yes | |
| juego | game | | Games inside a set. "Diferencia de juegos" → "game difference". |
| punto | point | | Scorer buttons: "Add point" / "Remove point". |
| pista | court | | "Pista 3" → "Court 3". |
| pala | racket | | Padel players say racket; "paddle" sounds like another sport. |
| bandeja | bandeja | yes | Padel shot with no English name. |
| víbora | víbora | yes | Keep the accent. Event: "Killer víbora". |
| chiquita | chiquita | yes | Padel shot. Event: "Killer chiquita". |
| globo | lob | | |
| remate | smash | | |
| dejada | drop shot | | |
| por 3 / por 4 metros | x3 / x4 | | Shots out of the court over the 3 m / 4 m line. Events: "Out for 3", "Out for 4". |
| cristal / muro | glass / wall | | |
| equipo | team | | "Equipo 1" → "Team 1". |
| pareja | pair / partner | | Two players on a team = "pair" ("Pairs" tab, "Pair ranking"). Your teammate = "partner" ("Top partner"). |
| rival | rival / opponent | | "Rivalries" for the stats section. |
| jugador | player | | |
| grupo | group | | The friends who play together. Not "team" or "club". |
| miembro | member | | |
| invitación, código de invitación | invite, invite code | | |
| evento | event | | Something that happened in a match (an ace, an epic fall). |
| momentos (del partido), momentos destacados | highlights | | Marketing: "Never miss a highlight". |
| registrar / apuntar un partido | log a match | | Also "save" when it is the button that stores it. |
| marcador | score | | "Score URL" in the Shortcut guide. |
| resultado | score / result | | "Resultado por sets" → "Score by set". |
| scorekeeper, scorer | scorekeeper, scorer | yes | Product names for the live scoring screen. |
| en vivo / en directo / en juego | live | | "🔴 Match in progress." |
| victoria / derrota / empate | win / loss / draw | | Short forms: V → W, D → L. |
| racha | streak | | "Racha actual" → "Current streak"; "En racha" → "On fire". |
| % de victorias | win rate | | "Win rate" is already used in Spanish too. |
| índice | index | | The win rate adjusted to the group average. |
| ranking, clasificación | ranking, standings | | "Ranking" for performance and Elo; "standings" for a season table. |
| nivel Elo | Elo rating | | Never "Elo level". "Nivel en calibración" → "Rating still calibrating"; in a badge, "Calibrating · 3/10". |
| temporada | season | | Quarterly. |
| T4 2026 | Q4 2026 | | Season short name (quarter). Built in code, not in the messages. |
| puntos de temporada | season points | | Different from the Elo rating; say which one. Unit: "pts". |
| puesto | place | | "Puesto 3" → "3rd place" or "Place 3" in spoken text. |
| desempate | tiebreak | | |
| podio | podium | | |
| campeón | champion | | |
| trofeo | trophy | | Awards become trophies when a season closes. |
| logro | achievement | | |
| salón de la fama | Hall of Fame | | Title case, as a proper name. |
| resumen (de la temporada) | recap | | "Ver resumen" → "View recap". |
| MVP | MVP | yes | |
| Jugada del partido | Shot of the match | | Event. |
| cromo | player card | | The collectible card on a player's profile. |
| Aciertos / Fallos / Espectáculo | Hits / Misses / Showtime | | Player card attributes (positive, negative, fun events). |
| sello personal | signature move | | The player's most repeated event. |
| atajo, Atajos (app) | shortcut, Shortcuts | | Apple's app is "Shortcuts"; its actions keep Apple's English names (Get Contents of URL, Choose from Menu, Show Content…). |
| token | token | yes | |
| Ajustes, Configuración | Settings | | The assistant guides on padelaso.com point to **Padelaso settings → Integrations**. |
| Integraciones | Integrations | | |
| Desconectar | Disconnect | | Named by the assistant guides. |
| Permitir acceso | Allow access | | Named by the assistant guides. |
| asistente (de IA) | (AI) assistant | | ChatGPT, Claude, Grok Bot. |
| tema | theme | | Theme names (Default, Gameboy, Sega, Zelda, Light, Dark, System) stay in English. |

## Season awards

| Spanish | English | Icon |
| --- | --- | --- |
| Campeón de la temporada | Season champion | 🏆 |
| Podio | Podium | 🥇 |
| Mayor subida | Most improved | 📈 |
| Mejor porcentaje de victorias | Best win rate | 🎯 |
| En racha | On fire | 🔥 |
| Matagigantes | Giant killer | 🪓 |
| Pareja de oro | Dream team | 🤝 |
| Semana invicta | Unbeaten week | 🛡️ |
| Incombustible | Iron player | 🔋 |

## Match events

| Spanish | English |
| --- | --- |
| MVP | MVP |
| Jugada del partido | Shot of the match |
| Ace | Ace |
| Doble falta | Double fault |
| Bola fuera | Ball out |
| Bola perdida | Lost ball |
| Remate a la red | Smash into the net |
| Remate imparable | Unstoppable smash |
| Víbora letal | Killer víbora |
| Chiquita letal | Killer chiquita |
| Bajada de muro | Off the back wall |
| Globo perfecto | Perfect lob |
| Dejada imposible | Impossible drop shot |
| Salvada top | Top save |
| Por 4 metros | Out for 4 |
| Por 3 metros | Out for 3 |
| Por la puerta | Through the door |
| Entre las piernas | Between the legs |
| Remontada épica | Epic comeback |
| Set perfecto | Perfect set |
| Caída épica | Epic fall |
| Raquetazo al cristal | Racket to the glass |
| Misil al cristal | Missile into the glass |
| Pelotazo al rival | Ball to the body |
| Raquetazo al compañero | Racket to the partner |
| Punto mágico | Magic point |
| Caño | Nutmeg |
| Grito de guerra | Battle cry |
| Bendita red | Lucky net cord |
| Al techo | Off the roof |

## Player nicknames

The fun titles a player earns from a combination of events. They read like
nicknames, so they're in title case. Names of people (Ronaldinho, Tapia) stay.

| Spanish | English | Spanish | English |
| --- | --- | --- | --- |
| Muro | The Wall | La Pared Humana | The Human Wall |
| Showman | Showman | La Víbora | The Víbora |
| Manos de Mantequilla | Butterfingers | Rey del aire | King of the Air |
| Sniper | Sniper | Despegue vertical | Vertical Takeoff |
| Tapia | Tapia | Artillería pesada | Heavy Artillery |
| Vikingo | Viking | Cañonero | Cannoneer |
| Suertudo | Lucky Charm | La Ruleta | Roulette |
| Ronaldinho | Ronaldinho | Desastre | Disaster |
| Killer | Killer | Techo | Roof Raiser |
| Francotirador | Sharpshooter | Gritón | Loudmouth |
| Faltón | Fault Machine | Cirujano | Surgeon |
| Triple Castigo | Triple Whammy | Bombardero | Bomber |
| Acróbata | Acrobat | Impecable | Flawless |
| Destructivo | Wrecking Ball | Incombustible | Never Say Die |
| Mago | Wizard | Controlador Aéreo | Air Traffic Control |
| Suicida | Kamikaze | Sigiloso | Ninja |
| Ilusionista | Illusionist | Imán del Cristal | Glass Magnet |
| Agujero Negro | Black Hole | Coleccionista de Red | Net Collector |
| Cerrajero | Locksmith | Fuego Amigo | Friendly Fire |

The nickname "Incombustible" (a comeback plus a top save) is "Never Say Die";
the season award "Incombustible" (most matches) is "Iron player".

## Grammar

- Plurals: use ICU plural for every count in English, even where the Spanish
  message prints a bare number ("{count} partidos" → `{count, plural, one {#
  match} other {# matches}}`). The catalog check only compares argument names,
  so this is allowed.
- Names: "{first} and {second}". For three or more, a catalog message like
  "{names} y {last}" becomes "{names}, and {last}": the app's `Intl` list
  formatting already writes English lists with that comma ("Ana, Luis, and
  Marta").
- Places: Spanish writes "{rank}.º"; English uses `selectordinal` ("1st",
  "2nd", "3rd", "4th"). A season is "{season} season" ("Q4 2026 season").
- Dates come formatted from code (`3 Dec`, `December 3`); don't add "the" or
  "on" around a date unless the sentence needs it.
- Keep every `{argument}` and `<tag>` from the Spanish message; rename none.
