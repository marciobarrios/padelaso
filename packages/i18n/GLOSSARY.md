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

| Spanish | English | Catalan | Keep as is? | Note |
| --- | --- | --- | --- | --- |
| pádel | padel | pàdel |  | No accent in English. |
| partido | match | partit |  | "Log a match", never "game" (a game is a *juego*). |
| set | set | set | yes |  |
| juego | game | joc |  | Games inside a set. "Diferencia de juegos" → "game difference". |
| punto | point | punt |  | Scorer buttons: "Add point" / "Remove point". |
| pista | court | pista |  | "Pista 3" → "Court 3". |
| pala | racket | pala |  | Padel players say racket; "paddle" sounds like another sport. |
| bandeja | bandeja | bandeja | yes | Padel shot with no English name. |
| víbora | víbora | víbora | yes | Keep the accent. Event: "Killer víbora". |
| chiquita | chiquita | chiquita | yes | Padel shot. Event: "Killer chiquita". |
| globo | lob | globus |  |  |
| remate | smash | rematada |  |  |
| dejada | drop shot | deixada |  |  |
| por 3 / por 4 metros | x3 / x4 | per 3 / per 4 metres |  | Shots out of the court over the 3 m / 4 m line. Events: "Out for 3", "Out for 4". |
| cristal / muro | glass / wall | vidre / mur |  |  |
| equipo | team | equip |  | "Equipo 1" → "Team 1". |
| pareja | pair / partner | parella / company |  | Two players on a team = "pair" ("Pairs" tab, "Pair ranking"). Your teammate = "partner" ("Top partner"). |
| rival | rival / opponent | rival |  | "Rivalries" for the stats section. |
| jugador | player | jugador |  |  |
| grupo | group | grup |  | The friends who play together. Not "team" or "club". |
| miembro | member | membre |  |  |
| invitación, código de invitación | invite, invite code | invitació, codi d'invitació |  |  |
| evento | event | esdeveniment |  | Something that happened in a match (an ace, an epic fall). |
| momentos (del partido), momentos destacados | highlights | moments (del partit), moments destacats |  | Marketing: "Never miss a highlight". |
| registrar / apuntar un partido | log a match | apuntar / registrar un partit |  | Also "save" when it is the button that stores it. |
| marcador | score | marcador |  | "Score URL" in the Shortcut guide. |
| resultado | score / result | resultat |  | "Resultado por sets" → "Score by set". |
| scorekeeper, scorer | scorekeeper, scorer | scorekeeper, scorer | yes | Product names for the live scoring screen. |
| en vivo / en directo / en juego | live | en directe / en joc |  | "🔴 Match in progress." |
| victoria / derrota / empate | win / loss / draw | victòria / derrota / empat |  | Short forms: V → W, D → L. |
| racha | streak | ratxa |  | "Racha actual" → "Current streak"; "En racha" → "On fire". |
| % de victorias | win rate | % de victòries |  | "Win rate" is already used in Spanish too. |
| ranking, clasificación | ranking, standings | rànquing, classificació |  | "Ranking" for Elo, the only ranking of playing level; "standings" for a season table. Never call the win rate a ranking. |
| nivel Elo | Elo rating | nivell Elo |  | Never "Elo level". "Nivel en calibración" → "Rating still calibrating"; in a badge, "Calibrating · 3/10". |
| temporada | season | temporada |  | Quarterly. |
| T4 2026 | Q4 2026 | T4 2026 |  | Season short name (quarter). Built in code, not in the messages. |
| puntos de temporada | season points | punts de temporada |  | Different from the Elo rating; say which one. Unit: "pts". |
| puesto | place | lloc |  | "Puesto 3" → "3rd place" or "Place 3" in spoken text. |
| desempate | tiebreak | desempat |  |  |
| podio | podium | podi |  |  |
| campeón | champion | campió |  |  |
| trofeo | trophy | trofeu |  | Awards become trophies when a season closes. |
| logro | achievement | assoliment |  |  |
| salón de la fama | Hall of Fame | saló de la fama |  | Title case, as a proper name. |
| resumen (de la temporada) | recap | resum |  | "Ver resumen" → "View recap". |
| MVP | MVP | MVP | yes |  |
| Jugada del partido | Shot of the match | Jugada del partit |  | Event. |
| cromo | player card | cromo |  | The collectible card on a player's profile. |
| Aciertos / Fallos / Espectáculo | Hits / Misses / Showtime | Encerts / Errors / Espectacle |  | Player card attributes (positive, negative, fun events). |
| sello personal | signature move | segell personal |  | The player's most repeated event. |
| atajo, Atajos (app) | shortcut, Shortcuts | drecera, Dreceres (app) |  | Apple's app is "Shortcuts"; its actions keep Apple's English names (Get Contents of URL, Choose from Menu, Show Content…). |
| token | token | token | yes |  |
| Ajustes, Configuración | Settings | Configuració |  | The assistant guides on padelaso.com point to **Padelaso settings → Integrations**. |
| Integraciones | Integrations | Integracions |  |  |
| Desconectar | Disconnect | Desconnecta |  | Named by the assistant guides. |
| Permitir acceso | Allow access | Permet l'accés |  | Named by the assistant guides. |
| asistente (de IA) | (AI) assistant | assistent (d'IA) |  | ChatGPT, Claude, Grok Bot. |
| tema | theme | tema |  | Theme names (Default, Gameboy, Sega, Zelda, Light, Dark, System) stay in English. |

## Season awards

| Spanish | English | Catalan | Icon |
| --- | --- | --- | --- |
| Campeón de la temporada | Season champion | Campió de la temporada | 🏆 |
| Podio | Podium | Podi | 🥇 |
| Mayor subida | Most improved | Pujada més gran | 📈 |
| Mejor porcentaje de victorias | Best win rate | Millor percentatge de victòries | 🎯 |
| En racha | On fire | En ratxa | 🔥 |
| Matagigantes | Giant killer | Matagegants | 🪓 |
| Pareja de oro | Dream team | Parella d'or | 🤝 |
| Semana invicta | Unbeaten week | Setmana invicta | 🛡️ |
| Incombustible | Iron player | Incombustible | 🔋 |

## Match events

| Spanish | English | Catalan |
| --- | --- | --- |
| MVP | MVP | MVP |
| Jugada del partido | Shot of the match | Jugada del partit |
| Ace | Ace | Ace |
| Doble falta | Double fault | Doble falta |
| Bola fuera | Ball out | Bola fora |
| Bola perdida | Lost ball | Bola perduda |
| Remate a la red | Smash into the net | Rematada a la xarxa |
| Remate imparable | Unstoppable smash | Rematada imparable |
| Víbora letal | Killer víbora | Víbora letal |
| Chiquita letal | Killer chiquita | Chiquita letal |
| Bajada de muro | Off the back wall | Baixada de mur |
| Globo perfecto | Perfect lob | Globus perfecte |
| Dejada imposible | Impossible drop shot | Deixada impossible |
| Salvada top | Top save | Salvada top |
| Por 4 metros | Out for 4 | Per 4 metres |
| Por 3 metros | Out for 3 | Per 3 metres |
| Por la puerta | Through the door | Per la porta |
| Entre las piernas | Between the legs | Entre les cames |
| Remontada épica | Epic comeback | Remuntada èpica |
| Set perfecto | Perfect set | Set perfecte |
| Caída épica | Epic fall | Caiguda èpica |
| Raquetazo al cristal | Racket to the glass | Raquetada al vidre |
| Misil al cristal | Missile into the glass | Míssil al vidre |
| Pelotazo al rival | Ball to the body | Pilotada al rival |
| Raquetazo al compañero | Racket to the partner | Raquetada al company |
| Punto mágico | Magic point | Punt màgic |
| Caño | Nutmeg | Túnel |
| Grito de guerra | Battle cry | Crit de guerra |
| Bendita red | Lucky net cord | Beneïda xarxa |
| Al techo | Off the roof | Al sostre |

## Player nicknames

The fun titles a player earns from a combination of events. They read like
nicknames, so they're in title case. Names of people (Ronaldinho, Tapia) stay.

| Spanish | English | Catalan | Spanish | English | Catalan |
| --- | --- | --- | --- | --- | --- |
| Muro | The Wall | Mur | La Pared Humana | The Human Wall | La Paret Humana |
| Showman | Showman | Showman | La Víbora | The Víbora | La Víbora |
| Manos de Mantequilla | Butterfingers | Mans de Mantega | Rey del aire | King of the Air | Rei de l'aire |
| Sniper | Sniper | Sniper | Despegue vertical | Vertical Takeoff | Enlairament vertical |
| Tapia | Tapia | Tapia | Artillería pesada | Heavy Artillery | Artilleria pesant |
| Vikingo | Viking | Víking | Cañonero | Cannoneer | Canoner |
| Suertudo | Lucky Charm | Sortós | La Ruleta | Roulette | La Ruleta |
| Ronaldinho | Ronaldinho | Ronaldinho | Desastre | Disaster | Desastre |
| Killer | Killer | Killer | Techo | Roof Raiser | Sostre |
| Francotirador | Sharpshooter | Franctirador | Gritón | Loudmouth | Cridaner |
| Faltón | Fault Machine | Faltaire | Cirujano | Surgeon | Cirurgià |
| Triple Castigo | Triple Whammy | Triple Càstig | Bombardero | Bomber | Bombarder |
| Acróbata | Acrobat | Acròbata | Impecable | Flawless | Impecable |
| Destructivo | Wrecking Ball | Destructiu | Incombustible | Never Say Die | Incombustible |
| Mago | Wizard | Mag | Controlador Aéreo | Air Traffic Control | Controlador Aeri |
| Suicida | Kamikaze | Suïcida | Sigiloso | Ninja | Sigil·lós |
| Ilusionista | Illusionist | Il·lusionista | Imán del Cristal | Glass Magnet | Imant del Vidre |
| Agujero Negro | Black Hole | Forat Negre | Coleccionista de Red | Net Collector | Col·leccionista de Xarxa |
| Cerrajero | Locksmith | Manyà | Fuego Amigo | Friendly Fire | Foc Amic |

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

## Catalan

Catalan follows the same tone as Spanish: a friend in the group chat, "tu"
(never "vostè").

- Buttons and links are imperatives in the second person: "Desa", "Comparteix",
  "Mostra el partit", "Torna-ho a provar". Spanish infinitives in buttons
  ("Guardar partido") become imperatives too ("Desa el partit").
- Settings is "Configuració", as on Catalan iPhones and Android phones.
- Questions start without "¿" and exclamations without "¡".
- Places: "{rank}.º" becomes `selectordinal` with the masculine abbreviations
  of "lloc" ("1r", "2n", "3r", "4t", "5è"). "Puesto" is "lloc".
- Counts that the Spanish prints as a bare number keep working as they are;
  use ICU plural (one, other) where the noun changes ("Queda 1 dia" / "Queden
  2 dies").
- Names in example sentences take the personal article ("l'Ana i el Pablo").
- Apple's Shortcuts app is "Dreceres"; name its actions as the Catalan iPhone
  shows them.

