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

| Spanish | English | Catalan | Portuguese | French | Italian | German | Keep as is? | Note |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| pádel | padel | pàdel | padel | padel | padel | Padel |  | No accent in English. |
| partido | match | partit | partida | match | partita | Match |  | "Log a match", never "game" (a game is a *juego*). |
| set | set | set | set | set | set | Satz | yes |  |
| juego | game | joc | jogo | jeu | game | Spiel |  | Games inside a set. "Diferencia de juegos" → "game difference". |
| punto | point | punt | ponto | point | punto | Punkt |  | Scorer buttons: "Add point" / "Remove point". |
| pista | court | pista | campo | piste | campo | Court |  | "Pista 3" → "Court 3". |
| pala | racket | pala | raquete | raquette | racchetta | Schläger |  | Padel players say racket; "paddle" sounds like another sport. |
| bandeja | bandeja | bandeja | bandeja | bandeja | bandeja | Bandeja | yes | Padel shot with no English name. |
| víbora | víbora | víbora | víbora | víbora | víbora | Víbora | yes | Keep the accent. Event: "Killer víbora". |
| chiquita | chiquita | chiquita | chiquita | chiquita | chiquita | Chiquita | yes | Padel shot. Event: "Killer chiquita". |
| globo | lob | globus | lob | lob | pallonetto | Lob |  |  |
| remate | smash | rematada | smash | smash | smash | Smash |  |  |
| dejada | drop shot | deixada | amorti | amorti | smorzata | Stopp / Stoppball |  |  |
| por 3 / por 4 metros | x3 / x4 | per 3 / per 4 metres | por 3 / por 4 metros | par 3 / par 4 | por tres / por cuatro | Por 3 / Por 4 |  | Shots out of the court over the 3 m / 4 m line. Events: "Out for 3", "Out for 4". |
| cristal / muro | glass / wall | vidre / mur | vidro / parede | vitre / mur | vetro / parete | Glas / Wand |  |  |
| equipo | team | equip | equipa | équipe | squadra | Team |  | "Equipo 1" → "Team 1". |
| pareja | pair / partner | parella / company | dupla / parceiro | paire / partenaire | coppia / compagno | Duo / Partner |  | Two players on a team = "pair" ("Pairs" tab, "Pair ranking"). Your teammate = "partner" ("Top partner"). |
| rival | rival / opponent | rival | adversário / rival | adversaire | avversario | Gegner |  | "Rivalries" for the stats section. |
| jugador | player | jugador | jogador | joueur | giocatore | Spieler |  |  |
| grupo | group | grup | grupo | groupe | gruppo | Gruppe |  | The friends who play together. Not "team" or "club". |
| miembro | member | membre | membro | membre | membro | Mitglied |  |  |
| plaza | spot | plaça | vaga | place | posto | Platz |  | A place in a scheduled match. |
| lista de espera | waiting list | llista d'espera | lista de espera | liste d'attente | lista d'attesa | Warteliste |  | Who gets a spot next in a full match. |
| invitación, código de invitación | invite, invite code | invitació, codi d'invitació | convite, código de convite | invitation, code d'invitation | invito, codice invito | Einladung, Einladungscode |  |  |
| evento | event | esdeveniment | evento | événement | evento | Event |  | Something that happened in a match (an ace, an epic fall). |
| momentos (del partido), momentos destacados | highlights | moments (del partit), moments destacats | momentos (da partida), destaques | temps forts (du match) | momenti (della partita), momenti salienti | Highlights |  | Marketing: "Never miss a highlight". |
| registrar / apuntar un partido | log a match | apuntar / registrar un partit | registar uma partida | enregistrer / noter un match | registrare / segnare una partita | ein Match eintragen |  | Also "save" when it is the button that stores it. |
| marcador | score | marcador | marcador | score | punteggio | Spielstand |  | "Score URL" in the Shortcut guide. |
| resultado | score / result | resultat | resultado | score / résultat | risultato | Ergebnis |  | "Resultado por sets" → "Score by set". |
| scorekeeper, scorer | scorekeeper, scorer | scorekeeper, scorer | scorekeeper, scorer | scorekeeper, scorer | scorekeeper, scorer | Scorekeeper, Scorer | yes | Product names for the live scoring screen. |
| en vivo / en directo / en juego | live | en directe / en joc | em direto / em jogo | en direct / en cours / en jeu | live / in diretta / in corso | live / läuft |  | "🔴 Match in progress." |
| victoria / derrota / empate | win / loss / draw | victòria / derrota / empat | vitória / derrota / empate | victoire / défaite / nul | vittoria / sconfitta / pareggio | Sieg / Niederlage / Unentschieden |  | Short forms: V → W, D → L. |
| racha | streak | ratxa | série | série | serie | Serie |  | "Racha actual" → "Current streak"; "En racha" → "On fire". |
| % de victorias | win rate | % de victòries | % de vitórias | % de victoires | % di vittorie | Siegquote |  | "Win rate" is already used in Spanish too. |
| ranking, clasificación | ranking, standings | rànquing, classificació | ranking, classificação | classement | ranking, classifica | Ranking, Tabelle |  | "Ranking" for Elo, the only ranking of playing level; "standings" for a season table. Never call the win rate a ranking. |
| nivel Elo | Elo rating | nivell Elo | nível Elo | niveau Elo | rating Elo | Elo-Zahl |  | Never "Elo level". "Nivel en calibración" → "Rating still calibrating"; in a badge, "Calibrating · 3/10". |
| temporada | season | temporada | temporada | saison | stagione | Saison |  | Quarterly. |
| T4 2026 | Q4 2026 | T4 2026 | T4 2026 | T4 2026 | T4 2026 | Q4 2026 |  | Season short name (quarter). Built in code, not in the messages. |
| puntos de temporada | season points | punts de temporada | pontos de temporada | points de saison | punti stagione | Saisonpunkte |  | Different from the Elo rating; say which one. Unit: "pts". |
| puesto | place | lloc | lugar | place | posizione / posto | Platz |  | "Puesto 3" → "3rd place" or "Place 3" in spoken text. |
| desempate | tiebreak | desempat | desempate | départage | spareggio | Tiebreak |  |  |
| podio | podium | podi | pódio | podium | podio | Podium |  |  |
| campeón | champion | campió | campeão | champion | campione | Meister |  |  |
| reto del grupo | group challenge | repte del grup | desafio do grupo | défi du groupe | sfida del gruppo | Gruppen-Challenge |  | One goal a season for the whole group, in matches. |
| trofeo | trophy | trofeu | troféu | trophée | trofeo | Trophäe |  | Awards become trophies when a season closes. |
| logro | achievement | assoliment | conquista | succès | traguardo | Erfolg |  |  |
| salón de la fama | Hall of Fame | saló de la fama | Hall da Fama | Hall of Fame | Hall of Fame | Hall of Fame |  | Title case, as a proper name. |
| resumen (de la temporada) | recap | resum | resumo | récap | riepilogo | Rückblick |  | "Ver resumen" → "View recap". |
| MVP | MVP | MVP | MVP | MVP | MVP | MVP | yes |  |
| Jugada del partido | Shot of the match | Jugada del partit | Jogada da partida | Coup du match | Colpo della partita | Schlag des Matches |  | Event. |
| cromo | player card | cromo | cromo | carte joueur | figurina | Spielerkarte |  | The collectible card on a player's profile. |
| Aciertos / Fallos / Espectáculo | Hits / Misses / Showtime | Encerts / Errors / Espectacle | Acertos / Falhas / Espetáculo | Réussites / Ratés / Spectacle | Colpi riusciti / Errori / Spettacolo | Treffer / Fehler / Show |  | Player card attributes (positive, negative, fun events). |
| sello personal | signature move | segell personal | imagem de marca | coup signature | marchio di fabbrica | Markenzeichen |  | The player's most repeated event. |
| atajo, Atajos (app) | shortcut, Shortcuts | drecera, Dreceres (app) | atalho, Atalhos (app) | raccourci, Raccourcis (app) | comando rapido, Comandi rapidi (app) | Kurzbefehl, Kurzbefehle (App) |  | Apple's app is "Shortcuts"; its actions keep Apple's English names (Get Contents of URL, Choose from Menu, Show Content…). |
| token | token | token | token | token | token | Token | yes |  |
| Ajustes, Configuración | Settings | Configuració | Definições | Réglages | Impostazioni | Einstellungen |  | The assistant guides on padelaso.com point to **Padelaso settings → Integrations**. |
| Integraciones | Integrations | Integracions | Integrações | Intégrations | Integrazioni | Integrationen |  |  |
| Desconectar | Disconnect | Desconnecta | Desligar | Déconnecter | Disconnetti | Trennen |  | Named by the assistant guides. |
| Permitir acceso | Allow access | Permet l'accés | Permitir acesso | Autoriser l'accès | Consenti accesso | Zugriff erlauben |  | Named by the assistant guides. |
| asistente (de IA) | (AI) assistant | assistent (d'IA) | assistente (de IA) | assistant (IA) | assistente (IA) | (KI-)Assistent |  | ChatGPT, Claude, Grok Bot. |
| tema | theme | tema | tema | thème | tema | Theme |  | Theme names (Default, Gameboy, Sega, Zelda, Light, Dark, System) stay in English. |

## Season awards

| Spanish | English | Catalan | Portuguese | French | Italian | German | Icon |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Campeón de la temporada | Season champion | Campió de la temporada | Campeão da temporada | Champion de la saison | Campione della stagione | Saisonmeister | 🏆 |
| Podio | Podium | Podi | Pódio | Podium | Podio | Podium | 🥇 |
| Mayor subida | Most improved | Pujada més gran | Maior subida | Meilleure progression | Maggior crescita | Größter Sprung | 📈 |
| Mejor porcentaje de victorias | Best win rate | Millor percentatge de victòries | Melhor percentagem de vitórias | Meilleur taux de victoires | Miglior percentuale di vittorie | Beste Siegquote | 🎯 |
| En racha | On fire | En ratxa | Em chamas | En feu | Inarrestabile | Heißer Lauf | 🔥 |
| Matagigantes | Giant killer | Matagegants | Mata-gigantes | Tueur de géants | Ammazzagiganti | Riesentöter | 🪓 |
| Pareja de oro | Dream team | Parella d'or | Dupla de ouro | Duo en or | Coppia d'oro | Traumduo | 🤝 |
| Semana invicta | Unbeaten week | Setmana invicta | Semana invicta | Semaine invaincue | Settimana imbattuta | Ungeschlagene Woche | 🛡️ |
| Incombustible | Iron player | Incombustible | Incansável | Infatigable | Instancabile | Dauerbrenner | 🔋 |
| Reto conseguido | Challenge met | Repte aconseguit | Desafio cumprido | Défi relevé | Sfida completata | Challenge geschafft | 🙌 |

## Match events

| Spanish | English | Catalan | Portuguese | French | Italian | German |
| --- | --- | --- | --- | --- | --- | --- |
| MVP | MVP | MVP | MVP | MVP | MVP | MVP |
| Jugada del partido | Shot of the match | Jugada del partit | Jogada da partida | Coup du match | Colpo della partita | Schlag des Matches |
| Ace | Ace | Ace | Ás | Ace | Ace | Ass |
| Doble falta | Double fault | Doble falta | Dupla falta | Double faute | Doppio fallo | Doppelfehler |
| Bola fuera | Ball out | Bola fora | Bola fora | Balle out | Palla fuori | Ball im Aus |
| Bola perdida | Lost ball | Bola perduda | Bola perdida | Balle perdue | Palla persa | Verlorener Ball |
| Remate a la red | Smash into the net | Rematada a la xarxa | Smash na rede | Smash dans le filet | Smash in rete | Smash ins Netz |
| Remate imparable | Unstoppable smash | Rematada imparable | Smash imparável | Smash imparable | Smash imprendibile | Unhaltbarer Smash |
| Víbora letal | Killer víbora | Víbora letal | Víbora letal | Víbora fatale | Víbora letale | Killer-Víbora |
| Chiquita letal | Killer chiquita | Chiquita letal | Chiquita letal | Chiquita fatale | Chiquita letale | Killer-Chiquita |
| Bajada de muro | Off the back wall | Baixada de mur | Saída de parede | Sortie de vitre | Uscita di parete | Bajada von der Wand |
| Globo perfecto | Perfect lob | Globus perfecte | Lob perfeito | Lob parfait | Pallonetto perfetto | Perfekter Lob |
| Dejada imposible | Impossible drop shot | Deixada impossible | Amorti impossível | Amorti impossible | Smorzata impossibile | Unmöglicher Stopp |
| Salvada top | Top save | Salvada top | Defesa top | Sauvetage top | Salvataggio top | Top-Rettung |
| Por 4 metros | Out for 4 | Per 4 metres | Por 4 metros | Sortie par 4 | Por cuatro | Por 4 |
| Por 3 metros | Out for 3 | Per 3 metres | Por 3 metros | Sortie par 3 | Por tres | Por 3 |
| Por la puerta | Through the door | Per la porta | Pela porta | Par la porte | Dalla porta | Durch die Tür |
| Entre las piernas | Between the legs | Entre les cames | Entre as pernas | Entre les jambes | Tra le gambe | Zwischen den Beinen |
| Remontada épica | Epic comeback | Remuntada èpica | Reviravolta épica | Remontada épique | Rimonta epica | Epische Aufholjagd |
| Set perfecto | Perfect set | Set perfecte | Set perfeito | Set parfait | Set perfetto | Perfekter Satz |
| Caída épica | Epic fall | Caiguda èpica | Queda épica | Chute épique | Caduta epica | Epischer Sturz |
| Raquetazo al cristal | Racket to the glass | Raquetada al vidre | Raquetada no vidro | Raquette dans la vitre | Racchettata al vetro | Schläger ans Glas |
| Misil al cristal | Missile into the glass | Míssil al vidre | Míssil no vidro | Missile dans la vitre | Missile sul vetro | Rakete ins Glas |
| Pelotazo al rival | Ball to the body | Pilotada al rival | Bolada no adversário | Balle dans le corps | Pallonata all'avversario | Ball an den Gegner |
| Raquetazo al compañero | Racket to the partner | Raquetada al company | Raquetada no parceiro | Raquette sur le partenaire | Racchettata al compagno | Schläger an den Partner |
| Punto mágico | Magic point | Punt màgic | Ponto mágico | Point magique | Punto magico | Magischer Punkt |
| Caño | Nutmeg | Túnel | Cueca | Petit pont | Tunnel | Tunnel |
| Grito de guerra | Battle cry | Crit de guerra | Grito de guerra | Cri de guerre | Grido di guerra | Kampfschrei |
| Bendita red | Lucky net cord | Beneïda xarxa | Bendita rede | Filet béni | Benedetta rete | Netzroller |
| Al techo | Off the roof | Al sostre | No teto | Au plafond | Al soffitto | An die Decke |

## Player nicknames

The fun titles a player earns from a combination of events. They read like
nicknames, so they're in title case. Names of people (Ronaldinho, Tapia) stay.

| Spanish | English | Catalan | Portuguese | French | Italian | German |
| --- | --- | --- | --- | --- | --- | --- |
| Muro | The Wall | Mur | Muro | Le Mur | Il Muro | Die Wand |
| La Pared Humana | The Human Wall | La Paret Humana | A Parede Humana | Le Mur Humain | La Parete Umana | Die Menschliche Mauer |
| Showman | Showman | Showman | Showman | Showman | Showman | Showman |
| La Víbora | The Víbora | La Víbora | A Víbora | La Víbora | La Víbora | Die Víbora |
| Manos de Mantequilla | Butterfingers | Mans de Mantega | Mãos de Manteiga | Mains de Beurre | Mani di Pastafrolla | Butterhände |
| Rey del aire | King of the Air | Rei de l'aire | Rei do ar | Roi des Airs | Re dell'aria | König der Lüfte |
| Sniper | Sniper | Sniper | Sniper | Sniper | Sniper | Sniper |
| Despegue vertical | Vertical Takeoff | Enlairament vertical | Descolagem vertical | Décollage Vertical | Decollo verticale | Senkrechtstarter |
| Tapia | Tapia | Tapia | Tapia | Tapia | Tapia | Tapia |
| Artillería pesada | Heavy Artillery | Artilleria pesant | Artilharia pesada | Artillerie Lourde | Artiglieria pesante | Schwere Artillerie |
| Vikingo | Viking | Víking | Viking | Viking | Vichingo | Wikinger |
| Cañonero | Cannoneer | Canoner | Canhoneiro | Canonnier | Cannoniere | Kanonier |
| Suertudo | Lucky Charm | Sortós | Sortudo | Veinard | Fortunello | Glückspilz |
| La Ruleta | Roulette | La Ruleta | A Roleta | La Roulette | La Roulette | Das Roulette |
| Ronaldinho | Ronaldinho | Ronaldinho | Ronaldinho | Ronaldinho | Ronaldinho | Ronaldinho |
| Desastre | Disaster | Desastre | Desastre | Catastrophe | Disastro | Katastrophe |
| Killer | Killer | Killer | Killer | Killer | Killer | Killer |
| Techo | Roof Raiser | Sostre | Teto | Plafond | Spaccasoffitti | Deckenstürmer |
| Francotirador | Sharpshooter | Franctirador | Franco-atirador | Tireur d'Élite | Cecchino | Scharfschütze |
| Gritón | Loudmouth | Cridaner | Gritalhão | Grande Gueule | Urlatore | Schreihals |
| Faltón | Fault Machine | Faltaire | Faltoso | Roi de la Faute | Mister Fallo | Fehlerteufel |
| Cirujano | Surgeon | Cirurgià | Cirurgião | Chirurgien | Chirurgo | Chirurg |
| Triple Castigo | Triple Whammy | Triple Càstig | Triplo Castigo | Triple Peine | Triplo Castigo | Dreifachstrafe |
| Bombardero | Bomber | Bombarder | Bombardeiro | Bombardier | Bombardiere | Bomber |
| Acróbata | Acrobat | Acròbata | Acrobata | Acrobate | Acrobata | Akrobat |
| Impecable | Flawless | Impecable | Impecável | Impeccable | Impeccabile | Makellos |
| Destructivo | Wrecking Ball | Destructiu | Destrutivo | Démolisseur | Distruttore | Abrissbirne |
| Incombustible | Never Say Die | Incombustible | Inquebrável | Increvable | Indomito | Unkaputtbar |
| Mago | Wizard | Mag | Mago | Magicien | Mago | Zauberer |
| Controlador Aéreo | Air Traffic Control | Controlador Aeri | Controlador Aéreo | Contrôleur Aérien | Controllore di Volo | Fluglotse |
| Suicida | Kamikaze | Suïcida | Kamikaze | Kamikaze | Kamikaze | Kamikaze |
| Sigiloso | Ninja | Sigil·lós | Sigiloso | Furtif | Ninja | Ninja |
| Ilusionista | Illusionist | Il·lusionista | Ilusionista | Illusionniste | Illusionista | Illusionist |
| Imán del Cristal | Glass Magnet | Imant del Vidre | Íman do Vidro | Aimant à Vitres | Calamita del Vetro | Glasmagnet |
| Agujero Negro | Black Hole | Forat Negre | Buraco Negro | Trou Noir | Buco Nero | Schwarzes Loch |
| Coleccionista de Red | Net Collector | Col·leccionista de Xarxa | Colecionador de Rede | Collectionneur de Filets | Collezionista di Rete | Netzsammler |
| Cerrajero | Locksmith | Manyà | Serralheiro | Serrurier | Scassinatore | Schlüsseldienst |
| Fuego Amigo | Friendly Fire | Foc Amic | Fogo Amigo | Tir Ami | Fuoco Amico | Eigenbeschuss |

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

## Portuguese

Portuguese is European Portuguese (Portugal, `pt`), not Brazilian: "ecrã",
"telemóvel", "equipa", "guardar", "partilhar", "registar", "utilizador",
"palavra-passe", "ficheiro", "transferir". Same tone as Spanish: a friend in
the group chat, "tu" with its own verb forms ("Tenta novamente", "Junta-te",
"Precisas de…"), never "você".

- Buttons and links use the infinitive, as Portuguese iPhones and Android
  phones do ("Guardar", "Partilhar", "Eliminar partida", "Tentar novamente").
  Sentences that tell the reader what to do use the "tu" imperative ("Tenta
  novamente.", "Pede um link novo"). Progress labels use "a" + infinitive:
  "A carregar…", "A guardar…".
- Settings is "Definições", as on Portuguese iPhones and Android phones; Spanish
  "Ajustes" and "Configuración" both become "Definições".
- A match is "partida" (feminine) so that "jogo" stays free for a game inside a
  set ("diferença de jogos"). A court is "campo" ("Campo 3"), a racket is
  "raquete", a pair is "dupla" and your teammate is "parceiro". Connect and
  disconnect are "ligar" / "desligar"; a connection is "ligação".
- Padel shots: bandeja, víbora and chiquita stay in Spanish, as Portuguese
  players say them; "por 3" / "por 4" too. A smash is "smash", a lob is "lob",
  a drop shot is "amorti", "bajada de muro" is "saída de parede", "caño" is
  "cueca", an ace is "ás" (plural "ases").
- Places: Portuguese writes "1.º", "2.º", "3.º" like Spanish, and CLDR has only
  the `other` ordinal category, so "{rank}.º" stays as it is. "Puesto" is
  "lugar" ("A 3 pts do 2.º lugar").
- Plurals: `=1` and `other`, never `one`. The apps format with the bare `pt`
  tag, whose plural rules put 0 in `one` (Brazilian usage); European
  Portuguese says "0 empates". Bare Spanish counts ("{count} partidos") become
  ICU plural where the noun changes.
- Apple's Shortcuts app is "Atalhos"; name its actions as the Portuguese iPhone
  shows them ("Obter conteúdo do URL", "Escolher do menu", "Mostrar alerta",
  "Definir variável"). "URL" is masculine ("o URL").
- Dates read "a 7 de dezembro de 2026" ("Atualizado a …"). Quotation marks are
  « ». "Salón de la fama" is "Hall da Fama"; the season award "Incombustible"
  is "Incansável" and the nickname is "Inquebrável".

Grammar: "{names} y {last}" reads "{names} e {last}" with no comma before "e"
("Ana, Luis e Marta").

## French

French follows the same tone as Spanish: a friend in the group chat, "tu"
(never "vous" for the reader). "Vous" appears only when talking to the whole
group as a plural ("jouez avec qui vous voulez", "notez vos matchs").

- Buttons and links use the infinitive, as on French iPhones and Android
  phones: "Enregistrer", "Partager le récap", "Voir le match", "Réessayer".
  Instructions in running text use the imperative with "tu" ("Vérifie ta
  connexion et réessaie").
- Settings is "Réglages", as on French iPhones (Android says "Paramètres"; the
  app uses "Réglages" everywhere). "Padelaso settings → Integrations" is
  "Réglages de Padelaso → Intégrations".
- Typography: a non-breaking space ( ) before `:` `;` `?` `!` and `%`, and
  inside « ». Quotations use « », questions start without "¿" and
  exclamations without "¡". Straight apostrophes, as in Catalan; never put one
  right before `{` (ICU would read it as a quote).
- Places: "{rank}.º" becomes `selectordinal` with French's CLDR categories
  (one, other): "1er", "2e", "3e". "Puesto" is "place" ("Place 3"); spoken
  text says "3e place". To avoid "1er place", the gap line reads "À 2 pts du
  1er" (from the player in that place).
- Plurals need one and other (CLDR also lists many for very large numbers;
  it isn't needed). French "one" covers 0 and 1. "Match" takes an s in the
  plural ("2 matchs"); "fois" doesn't change.
- Padel terms French players keep from Spanish: bandeja, víbora, chiquita and
  "remontada" (in everyday French too). A lob is "lob", a remate "smash", a
  dejada "amorti", the back glass "vitre", and "por 3 / por 4" is "par 3 /
  par 4" ("Sortie par 4"). Pista is "piste", as French padel clubs say.
- Apple's Shortcuts app is "Raccourcis"; its actions use the French iPhone
  names: "Obtenir le contenu de l'URL", "Choisir dans le menu", "Choisir dans
  la liste", "Définir la variable", "Afficher l'alerte", "Afficher sur l'Apple
  Watch".
- Draws are "nul" ("match nul"); short forms V / N / D. A streak is "série";
  the "En racha" award is "En feu". The season award "Incombustible" (most
  matches) is "Infatigable"; the nickname "Incombustible" is "Increvable".
- Grammar lists: "{names} y {last}" is "{names} et {last}" (no comma before
  "et"), and a pair is "{first} et {second}".

## Italian

Italian follows the same tone as Spanish: a friend in the group chat, "tu"
(never "Lei"); plural "voi" when the message speaks to the whole group
("segnate le partite insieme").

- Buttons and links are second-person imperatives, as on Italian iPhones and
  Android phones: "Salva", "Condividi", "Elimina", "Riprova", "Vedi partita".
  Spanish infinitives in buttons ("Guardar partido") become imperatives too
  ("Salva partita").
- Settings is "Impostazioni", as on Italian iPhones and Android phones.
- Places: "{rank}.º" becomes "{rank}º" (no dot), so no `selectordinal` is
  needed; "Puesto" is "posizione" (or "posto" after an ordinal: "dal 2º posto").
- Plurals: ICU `one` and `other` are enough (`many` is not needed). Use plural
  where the noun or verb changes ("Manca 1 giorno" / "Mancano 2 giorni").
- Padel terms Italian players keep in Spanish: bandeja, víbora, chiquita and
  the "por tres" / "por cuatro" smashes (events "Por tres", "Por cuatro").
  Italian words for the rest: pallonetto, smash, smorzata, vetro, parete, campo.
  Games inside a set are "game" (as in Italian tennis); a match is "partita".
- "Nivel Elo" is "rating Elo", never "livello Elo" or "punteggio Elo"
  ("punteggio" is the match score).
- Apple's Shortcuts app is "Comandi rapidi"; a shortcut is "comando rapido".
  Name its actions as the Italian iPhone shows them (Ottieni contenuti
  dell'URL, Scegli dal menu, Mostra avviso…).
- ICU: never put an apostrophe straight before `{`, `#` or a `<tag>`
  ("nell'<link>" breaks parsing); reword ("nella nostra <link>…").
- Grammar lists: "{names} y {last}" reads "{names} e {last}", with no comma
  before "e" ("Ana, Luis e Marta").

## German

German follows the same tone as Spanish: a friend in the group chat, "du"
(never "Sie"), lowercase "du/dein" as in consumer apps. Plural "ihr/euch"
when the message speaks to the whole group ("Tragt eure Matches ein").

- Buttons and menu items are infinitives, as on German iPhones and Android
  phones: "Speichern", "Abbrechen", "Match speichern", "Erneut versuchen".
  Instructions and hints inside sentences use the "du" imperative ("Tippe
  auf …", "Prüf die Verbindung und versuch es noch mal").
- Settings is "Einstellungen" on both iPhone and Android.
- Places: "{rank}.º" becomes "{rank}." (German writes ordinals as a number with
  a period; CLDR has only `other`, so no `selectordinal` is needed). "Puesto" is
  "Platz" ("Platz 3", "hinter dem 2. Platz").
- Plurals use `one` and `other`. Use ICU plural wherever the Spanish prints a
  bare count before a noun ("{count, plural, one {# Match} other {# Matches}}").
  Some nouns don't change ("# Spieler", "# Titel", "# Mal").
- "Partido" is "Match" (das Match, die Matches), because "Spiel" is the game
  inside a set (Satz). "Pista" is "Court", so "Platz" stays free for places.
- Kept in Spanish, as German padel players say them: bandeja, víbora (with the
  accent), chiquita, bajada, and "por 3 / por 4" for balls out over the side
  walls. Tiebreak, Smash, Lob, Showman, Sniper and Killer are already German
  sports vocabulary.
- Apple's Shortcuts app is "Kurzbefehle"; name its actions as German iPhones
  show them ("Inhalte von URL abrufen", "Aus Menü auswählen", "Wörterbuchwert
  abrufen", "Hinweis anzeigen", "Wenn … Sonst").
- Short labels: Sieg/Unentschieden/Niederlage abbreviate to S/U/N, season
  points to "Pkt.", and a season's short name is "Q4 2026".
- Grammar lists: "{names} y {last}" reads "{names} und {last}", with no comma
  before "und" ("Ana, Luis und Marta").
