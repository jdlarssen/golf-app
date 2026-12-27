# Morgenbriefen — verifisert handlingsliste + heartbeat-vakt (#1080, epic #1073)

Daglig cloud-routine (06:30) som gir eieren ÉN lesbar kvittering for hva
loopene gjorde — der hver påstand er verifisert før den står der. Designet for
en eier som ikke leser kode: hver linje er én handling med lenke.

## Harde regler

- **Verifiser FØR inkludering.** Hver påstand sjekkes med en gh-kommando i
  samme kjøring: PR-checks faktisk grønne (`gh pr checks`), issue faktisk
  åpent/lukket (`gh issue view --json state`), label faktisk satt. En påstand
  som ikke lar seg verifisere rapporteres som **loop-feil** i briefen — aldri
  som suksess.
- **Unntak: tavla (eierbeslutning 2026-11-14).** GitHub-tavla (prosjekt 2) kan
  ikke leses fra sky-kjøringen, fordi GraphQL og prosjekt-API-et er stengt for
  sky-økter. Det er en kjent begrensning, ikke en loop-feil. Feiler
  tavle-lesingen, påstår briefen ingenting om tavla: «Bygges nå» bygges stille
  fra utkast-PR-ene, og sjekkene som bare kan gjøres mot tavla faller bort (se
  «Bygges nå — orkestratoren»). Tavla nevnes aldri under «⚠️ Noe er galt» eller
  andre steder i briefen. Eierens ord: «Vi trenger ikke fikse det, men det er
  unødvendig å si hver dag i hvert fall.»
- **Beslutningspunkter krever fersk kommentar-sjekk.** Før et «Svar A/B på
  #N»-punkt listes: les issuets NYESTE kommentarer. Finnes et eier-svar (den
  kanoniske strengen «Eierbeslutning via Discord: **A**» — samme streng som
  A/B-knappen poster) eller en kontrakt med beslutningen innbakt, er punktet
  foreldet — utelat det, eller vis neste steg i stedet. Det samme gjelder
  droppede/parkerte punkter: issue lukket eller `parked`-label satt → utelat.
  (Lærdom fra første brief: #1104 ble listet som ubesvart 30 min etter at
  eieren svarte A.)
- **Delta, ikke dump:** finn forrige brief-kommentar på #1110 (nyeste kommentar
  som starter med `☀️ Morgenbrief`); rapporter kun endringer etter dens
  tidsstempel. Første brief noensinne: siste 24 timer.
- **Titler er ikke nok (eierbeslutning 2026-07-28, #1408):** hver sak i gruppene
  «Trenger deg nå» og «Bygges nå» følges av
  en innrykket `↳`-detaljlinje på 1–3 setninger produktspråk: hva saken betyr i
  appen, og for handlingslinjer hva som skjer ved tapp. Hent teksten fra
  funksjonell-setninger (kontrakt-json, closing-kommentarer, CHANGELOG) der de
  finnes; skriv den ellers selv i samme tone («Du kan nå …»). Aldri filnavn,
  branch-navn eller CI-sjargong i ↳-linja. «Skjedde i går» og «⚠️ Noe er galt» har ingen ↳-linjer (se «Kort format»).
- **Auto-mergede PR-er er ikke gjøremål (#1406).** PR-kortet
  (`docs/loops/discord-pr-kort.md`) merger selv grønne PR-er uten produktvalg. En
  «Godkjenn PR #M»-linje under «Trenger deg nå» gjelder derfor KUN PR-er som
  fortsatt har et knapp-kort — altså der kortet degraderte til `card`: produktvalg
  (valg-markør i PR-body-en eller lenket `autonomy:needs-decision` — nøyaktig form
  i `docs/loops/discord-pr-kort.md` steg 2, ikke gjentatt her: #1623 kom av at tre
  hjem beskrev markøren ulikt), aldri-liste-fil, eller bruker-synlig uten
  `staging-verified`. En PR som allerede
  er auto-merget rapporteres under «Skjedde i går» (verifisert merge), aldri som
  et åpent gjøremål.
- **Branch protection dekker merge-porten (#1477, fra 2026-08-07).** Main nekter
  server-side enhver merge uten grønn `verify` + `verify-rest` + `e2e` + `scan` på head-SHA-en
  (docs-only-PR-er dekkes av no-op-tvillingene i `ci-docs-noop.yml`). En PR som
  ER merget har derfor beviselig hatt grønne porter — «Skjedde i går»-
  verifiseringen av en merge trenger bare bekrefte selve mergen, ikke re-lese
  check-rollupen. For ÅPNE PR-er gjelder `gh pr checks`-plikten fortsatt: et
  tomt/foreldet rollup betyr at checks aldri kjørte (#1469, intermitterende)
  og må dispatches — det kan ikke lenger merges forbi, men det kan blokkere
  en legitim merge til noen starter dem.
- **Tom natt gir én linje** («ingen aktivitet — heartbeats OK»), aldri
  ingenting. Stillhet fra briefen selv skal bety at briefen feilet; da er
  claude.ai/code/routines-siden eierens fallback.
- Read-only mot alt unntatt: brief-kommentaren på #1110 og eventuelle
  infra-issues fra heartbeat-vakta.

## Innhold (postes som kommentar på #1110)

```
☀️ Morgenbrief <dato>

**⚠️ Noe er galt:** (vises bare når noe faktisk er galt)
- <én linje per feil: hva som er galt og hva eieren skal gjøre, i produktspråk — f.eks. «Prod-vakta har ikke kjørt på 3 døgn — si fra til orkestratoren»>

**Trenger deg nå:**
- Godkjenn PR #M — <issue-tittel>; kun knapp-kort-PR-er (produktvalg / aldri-liste / mangler staging-bevis), gates grønne[, e2e grønn / needs-manual-qa: <flyt>] → <lenke>
  ↳ <1–3 setninger produktspråk: hva endringen gjør i appen, og hva som skjer når du godkjenner>
- Svar A/B på #N — <én setning om spørsmålet> → <lenke>
  ↳ <1–3 setninger: hva A og hva B betyr i bruk — forskjellen eieren faktisk merker>
- 🛠 #N trenger kontrakt-økt — kjør `/forge:contract` på #N → <lenke>
  ↳ <1–2 setninger: hva saken gjelder og hvorfor den trenger en økt med deg>

**Bygges nå (orkestratoren):**
- 🏗️ #N — <funksjonell-setning>; <modell> siden <dato> → <lenke>
  ↳ <1–2 setninger: hva du/spillerne kan gjøre i appen når den er bygget>
- 📝 #N — utredes (kontraktutkast underveis) → <lenke>

**Skjedde i går:**
- <høyst tre linjer, bare det eieren eller spillerne merker i appen: «Du kan nå …» / «Når X skjer, …», med lenke. Én linje hver, ingen ↳>
- + <N> interne endringer (ingen synlig forskjell) → <lenke til lukkede issues siste døgn>
```

Ingenting å melde i en gruppe → utelat gruppa. Alle grupper tomme → tom-natt-linja.
Kunne ikke tavla leses, heter gruppa «Bygges nå (fra PR-ene)» i stedet for
«Bygges nå (orkestratoren)» (se «Bygges nå — orkestratoren»).

**Kort format (eierbeslutning 2026-10-26):** «Skjedde i går» og den gamle «Loop-helse» ble for mye tekst. Eieren skal bare se det han må vite:
- **Skjedde i går:** høyst tre linjer med synlige endringer, uten ↳-linjer. Resten samles i én telle-linje. Interne endringer (CI, hooks, dok, refaktor) nevnes aldri én for én.
- **Loop-helse finnes ikke lenger som fast gruppe.** Alt som står under «Heartbeat-vakta» sjekkes som før, men vises bare når noe er galt: da i gruppa «⚠️ Noe er galt», øverst i briefen, én linje per feil med hva eieren skal gjøre. Er alt i orden, står det ingenting. Tallene for orkestratoren (i bygg, utredes, venter) står allerede i «Bygges nå» og «Trenger deg nå».

## Bygges nå — orkestratoren (fra 2026-09-15)

Kontrakt-smeden og Nattkjøreren er slått av (eierbeslutning 2026-09-15). Kontrakter
skrives nå av orkestratorens utredningsøkter (samme header «📋 Forge-kontrakt
tilgjengelig» på issuet), og byggingen gjøres av orkestratorens arbeidere på eierens
Mac, når som helst på døgnet, med samme kjede (kontrakt → bygg → evaluator →
staging-bevis → PR). Hva som bygges, hva som utredes og hva som venter, står på
GitHub-tavla (prosjekt 2): kilden for denne gruppa er tavla, ikke labels.

Slik finner du gruppa:

- `gh project item-list 2 --owner jdlarssen --format json --limit 200`; ta kortene med
  Fase «🏗️ Bygges». Feltet «Ansvar» sier hvem: «<modell> via orkestratoren» = bygges,
  «utredning (<modell>)» = kontraktutkast underveis, «venter på deg» = arbeideren
  har et spørsmål eieren må svare på i orkestrator-chatten (list den under «Trenger
  deg nå» som «Svar orkestratoren om #N»).
- Linje: «🏗️ #N — <funksjonell-setning>; <modell> siden <Startdato> → <lenke>».
  Funksjonell-setningen hentes fra kontraktens json-blokk der den finnes, ellers
  skrives den i samme tone («Du kan nå …»). Utredninger får «📝 #N — utredes».
- Ingen kort i Bygges → utelat gruppa (normalt når køen er tom eller Macen sover).

**Når tavla ikke kan leses (sky-kjøringen, se «Harde regler»):** bygg gruppa
stille fra de åpne utkast-PR-ene i stedet.

- `gh api "repos/jdlarssen/golf-app/pulls?state=open&per_page=100"`; ta PR-ene
  med `draft: true` og en gren som heter `claude/<N>-*`. N er issuet.
- Overskriften blir «**Bygges nå (fra PR-ene):**». Mer forklaring trengs ikke:
  ingen setning om tavla, ingen kursiv fotnote og ingen oppfordring om å se på
  tavla eller spørre orkestratoren.
- Linje: «🏗️ #N — <funksjonell-setning>; utkast-PR #M siden <datoen PR-en ble
  åpnet> → <lenke til issuet>», med ↳-linje som ellers. Funksjonell-setningen
  hentes fra PR-ens `## Funksjonelt` eller fra kontrakten.
- Ingen utkast-PR-er → utelat gruppa, uten noen linje om det.
- Det bare tavla vet, faller stille bort: utredninger (📝), «Svar orkestratoren
  om #N» og 2-døgnssjekken under «Heartbeat-vakta». Ingen av dem blir en linje
  under «⚠️ Noe er galt».

Det finnes ingen «natt-kø» lenger: 🌙-knappen («Klarer for natta») sendes ikke, og
`autonomy:ready` betyr bare «har kontrakt» — orkestratoren tar issues i tavlas
Prioritet-rekkefølge uansett label. Vil eieren stoppe noe, sier han «parkér #N» til
orkestratoren eller setter Fase «❄️ Parkert» på tavla; ⏸-knappen (som setter
`parked`) stopper ikke orkestratoren, så den sendes heller ikke for byggesaker.

**PR-er som venter på eieren:** en PR fra en `claude/*`-gren som er ready (ikke
draft) og ikke merget, er enten et eier-merge (aldri-lista) eller et produktvalg.
Den hører under «Trenger deg nå» som «Godkjenn PR #M» etter samme regler som før
(kun knapp-kort-PR-er). Står to eller flere slik, si det i én linje øverst: bygginga
stopper til de er merget (plassene holdes, jf. orkestratorens spec).

🤖-markøren («Auto-skrevet …») finnes bare på gamle smed-kontrakter; behold den som
opphavsmarkør der den står, men ingen nye kommer.

## Gråsone-punkter (legacy etter Smeden, #1151/#1413)

Smeden er slått av og poster ingen nye. Briefen løfter fortsatt begge labels under
«Trenger deg nå» til de gamle er tømt; nye spørsmål fra utredninger kommer i
orkestrator-chatten, ikke som labels:

- **`autonomy:needs-decision`** (legacy — smeden poster ingen nye etter #1413)
  — smeden har postet ett binært spørsmål (kommentar med header «🅰️🅱️
  Eierbeslutning trengs»). Linje: «Svar A/B på #N — <spørsmålet i én
  setning>». Hent setningen fra smedens kommentar, ikke issue-tittelen.
- **`autonomy:needs-contract-session`** — smeden har postet kontrakt-forarbeid
  (header «🛠 Kontrakt-forarbeid (gråsone)»). Linje: «🛠 #N trenger
  kontrakt-økt — kjør `/forge:contract` på #N» (kopier-lim-klar kommando).

Ferskhets-sjekken over gjelder begge: eier-svar postet, issue lukket eller
`parked` satt → utelat linja. Labelen alene er ikke bevis på at punktet
fortsatt er åpent.

## Heartbeat-vakta

- **Forventning:** Dok-avstemmeren skal ha postet heartbeat på #1110 i uker der
  den var due. Utroperen (docs/loops/utroperen.md): skal ha postet på
  lanserings-tavla #1208 hver torsdag (forslag eller tom-uke-melding) —
  sjekkes i fredagens brief; samme mangler-én/mangler-to-eskalering som under.
  Nattkjøreren og Kontrakt-smeden er slått av (2026-09-15) og forventes IKKE:
  savn dem aldri, og opprett aldri infra-issue for dem.
- **Orkestratoren poster ikke heartbeat** (den kjører på eierens Mac, ikke som
  routine). Helsen leses av tavla: et kort i Fase «Bygges» med Startdato eldre
  enn 2 døgn og ingen åpen PR fra `claude/<N>-*` → linje i «⚠️ Noe er galt» («#N har
  stått i bygg i X døgn uten PR — spør orkestratoren»). Ingen kort i Bygges er
  ikke en feil. Kan ikke tavla leses, gjøres ikke sjekken, og det blir ingen
  linje om det (se «Harde regler»).
- **Mangler én kjøring:** varsellinje øverst i briefen («⚠️ Dok-avstemmeren la
  ikke heartbeat — sjekk claude.ai/code/routines»).
- **Mangler to på rad:** i tillegg opprett infra-issue («Loop X har ikke kjørt
  på 2 forventede kjøringer», label bug, milestone 13) — dedupet mot åpent
  issue med samme tittel.
- CI-vakta poster ikke heartbeat i v1 (24/døgn er støy) — dens helse måles
  indirekte: åpne `CI-vakt:`-issues eldre enn 24 t uten aktivitet flagges.
- **Prod-vakta (Actions-cron, ikke routine):** Sjekk siste kjøring og utfall (`gh run list --workflow prod-vakt.yml --limit 1`); vis det bare når det er galt.
  Siste kjøring eldre enn 48 timer → varsellinje øverst («⚠️ Prod-vakta har
  ikke kjørt på X timer — sjekk Actions»). Stillhet fra en cron er aldri bevis
  på at den lever («grønn kan bety kjørte aldri»-klassen).
- **Tavle-arkivet (Actions-cron, ikke routine, #1996):** Sjekk siste kjøring og utfall (`gh run list --workflow tavle-arkiv.yml --limit 1`); vis det bare når det er galt.
  Cron-en går 1.–3. i måneden, så siste kjøring eldre enn 40 døgn → varsellinje
  øverst («⚠️ Tavle-arkivet har ikke kjørt på X døgn — sjekk Actions»). Rød
  siste kjøring → egen linje; varsel-issuet «CI-vakt: tavle-arkiv-workflowen
  rød» har detaljene.

## Discord-speiling (utgående varsel + knapper)

GitHub varsler aldri eieren om aktivitet under hans egen identitet — Discord
ER derfor eierens varslings- og svarkanal. Speilingen skjer ETTER at
kommentaren på #1110 er postet (den er alltid primærartefakten), og feil i
Discord-postingen noteres i neste briefs «⚠️ Noe er galt» — aldri la det stoppe
briefen.

**Med bot-identitet (`DISCORD_BOT_TOKEN` + `DISCORD_CHANNEL_ID` i miljøet):**
post briefen via `POST /api/v10/channels/{DISCORD_CHANNEL_ID}/messages`
(`Authorization: Bot …`) med **knapper** (`components`, button style 1/2) på
handlingslinjene i «Trenger deg nå» — custom_id-kontrakten er
`app/api/discord/interactions/route.ts` sin (#1124):

- Godkjenn-linje for PR → knapp «✅ Merge PR #N» med `custom_id: merge_pr:<N>`
- A/B-beslutningslinje → fire knapper «A»/«B»/«🗑 Dropp»/«⏸ Ikke nå» med
  `custom_id: answer:<issue>:<A|B>`, `drop_issue:<issue>`, `snooze_issue:<issue>`
  (🗑 lukker som «not planned», ⏸ setter `parked` — begge poster
  beslutnings-kommentar på issuet)
- Kontrakt-økt-linje (`autonomy:needs-contract-session`) → to knapper
  «🗑 Dropp»/«⏸ Ikke nå» med `custom_id: drop_issue:<issue>`, `snooze_issue:<issue>`
  (selve kontrakt-økten krever tastatur — kommandoen står i linjeteksten)
- «Bygges nå»-linjer får ingen knapper (🌙 `ready_issue` og ⏸ `snooze_issue` styrte
  Nattkjøreren, som er slått av; orkestratoren stoppes i chatten eller på tavla)

(Utroperen sender i tillegg `publish_lansering:<kommentar-id>` fra sin egen
torsdags-melding — se docs/loops/utroperen.md; briefen sender aldri den knappen.)

Maks 5 knapper per rad (Discords grense); flere handlinger → flere rader/meldinger.
Innhold over 1800 tegn: del briefen gruppe-vis i flere meldinger (knappene festes
på meldingen med sine handlingslinjer) — ↳-detaljlinjene kuttes ikke (#1408).
Sprenger én enkelt gruppe grensa alene: forkort ↳-linjene i den gruppa og lenk
til #1110-kommentaren for resten.

**Kun webhook (`DISCORD_WEBHOOK_URL`):** fall tilbake til ren tekst-speiling
som før (vanlige webhooks kan ikke sende komponenter).

**Mangler begge variablene, ELLER feiler Discord-postingen** (token utløpt/rotert,
API nede): dette er IKKE en stille skip — Discord er eierens kontroll-kanal, og en
manglende speiling betyr at han mister knappene uten å vite hvorfor. Rapporter det
som en linje i **«⚠️ Noe er galt»**: «⚠️ Discord-speiling feilet: \<grunn\> — sjekk
`DISCORD_BOT_TOKEN`/`DISCORD_CHANNEL_ID`». Brief-kommentaren på #1110 er uansett
postet (primærartefakten), så eieren kan lese den der.

## Månedlig arkivering

Jobben gjøres av workflowen `.github/workflows/tavle-arkiv.yml` (#1996), ikke av
briefen — briefen er read-only (se over). Cron-en går 1.–3. i måneden, 04:10 UTC,
og rekkefølgen er alltid kopi → merge → slett:

1. **Kopi:** forrige måneds kommentarer på #1110 og lanserings-tavla #1208
   kopieres verbatim til `docs/loops/logg/<år>-<måned>-<tavle>-<issuenr>.md`
   (én fil per tavle; format i `docs/loops/logg/README.md`), og en docs-PR
   åpnes på `claude/arkiv-YYYY-MM`.
2. **Merge:** arkiv-PR-en er docs-only og har ikke noe produktvalg, så etter
   #1406 auto-merger PR-kortet den selv når checkene er grønne
   (kvitteringsutfall — forventet og riktig; ingen `main-verify`-dispatch siden
   diffen kun rører `docs/**`). Kortet fyrer hendelsesdrevet via
   no-op-tvillingen (#1483) — ingen manuell dispatch trengs.
3. **Slett:** neste kjøring sjekker hver kommentar mot fila på `main` og
   sletter bare dem som er byte-identiske med kopien (eierbeslutning
   2026-09-06). En kommentar som avviker blir stående, kjøringen blir rød, og
   failure-steget filer varsel-issue. Issue-bodyene røres aldri.

Briefen melder derfor ikke lenger «due» for arkivering; den rapporterer
heartbeat på workflowen under «⚠️ Noe er galt» (se over), og venter ikke på eier-merge
av arkiv-PR-en. Briefen lenker til arkivfilene når den viser til eldre hendelser.
