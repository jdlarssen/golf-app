# App Store review-konto — oppsett og reset

Apple sine reviewere kan ikke motta OTP-kodene våre på mail, og App Store
Connect spør uansett etter et brukernavn/passord-par. Uten en konto de kommer
inn med, blir appen avvist på 2.1 («unable to review»). Derfor finnes én
dedikert konto med passord-innlogging, ferdig utfylte demo-data og en egen,
skjult inngang i appen.

**Fra #2561 finnes én konto per butikk.** Apple-revieweren skal kunne slette
kontoen (5.1.1(v)), mens Google krever at innloggingen virker til enhver tid, og de
to vurderingene kan gå samtidig. Apple-kontoen og Google-kontoen har hver sin
adresse, sitt eget passord og sine egne demo-runder (stableford og scramble) og sin egen liga. Skriptet velger med
`--store apple` (standard) eller `--store google`.

Bygget i #1284 (del 1) for skallet. Fra N8 (#1954, P1b) er det native-appen som
sendes inn, og inngangen revieweren bruker er langtrykket på innloggingsskjermen
beskrevet under. Nettsida `/review-login` bruker samme konto og passord. Notatet til Apple
nevner den, fordi noen lenker i appen åpner nettsiden, og den kontoen får ikke koden på e-post.

## Slik henger det sammen

| Del | Hvor | Hva den gjør |
|-----|------|--------------|
| Inngangen i appen | Innloggingsskjermen: hold overskriften («Tørny») inne i 1,5 s | Et passordfelt og knappen «Logg inn med passord» dukker opp under e-postfeltet. Ingen synlig lenke, ingen env-gate. |
| Innloggingssida (web) | `/review-login` (`/en/review-login` for engelsk) | E-post + passord. Ulenket, `noindex`. For lenkene i appen som åpner nettsiden. |
| Env-porten (web) | `REVIEW_ACCOUNT_EMAIL` i Vercel | Er den ikke satt, svarer web-sida «finnes ikke». Appen har ingen slik port — se sikkerhetsmodellen. |
| Provisjonering | `scripts/provision-review-account.mjs [--store apple\|google]` | Lager kontoen, demo-rundene, demo-ligaen og medspillerne for én butikk. Apple: `REVIEW_ACCOUNT_EMAIL`/`REVIEW_ACCOUNT_PASSWORD`, «Demo Round — Tørny» og «Demo Scramble — Tørny» og ligaen «Demo League — Tørny». Google: `REVIEW_ACCOUNT_EMAIL_GOOGLE`/`REVIEW_ACCOUNT_PASSWORD_GOOGLE`, «Demo Round (Google Play) — Tørny», «Demo Scramble (Google Play) — Tørny» og ligaen «Demo League (Google Play) — Tørny». Samme adresse for begge stopper skriptet. |
| Arrangør-porten | `REVIEW_DEMO_ORGANIZER_EMAIL` (valgfri, kun når skriptet kjører) | Peker ut hvem demo-rundene skal stå på når det ikke finnes nøyaktig én admin-konto. |

## Sikkerhetsmodellen

Én passord-inngang i en app som ellers kun bruker engangskoder er verdt å
være nøye med. Appen og nettsida har ulike forsvar, fordi de har ulike
forutsetninger.

**I appen** finnes det ingen adresse-port: `REVIEW_ACCOUNT_EMAIL` bakes ikke inn
i bundelen (det ville vært å publisere adressen til alle som pakker ut appen),
og et butikk-bygg kan ikke slås av med en env-var. Inngangen kaller derfor
Supabases `/auth/v1/token?grant_type=password` rett fram, og sperren er den samme
som alt gjelder for den som kaller det endepunktet direkte:

- **Bare review-kontoen har passord.** Alle andre kontoer er OTP-only; uansett
  hva som tastes svarer Supabase `invalid_credentials` for dem.
- **Passordstyrken er den bærende sperren.** Minst 24 tegn, tilfeldig generert
  (steg 1 under). Supabases egen rate-limit på `/token` kommer i tillegg.
- **Ingen konto-orakel.** Feil adresse, konto uten passord og feil passord gir
  nøyaktig samme melding i appen: «Feil e-post eller passord.» Aldri Supabases
  egen tekst.
- **Inngangen kan ikke opprette kontoer.** `signInWithPassword` gjør det aldri.
  Kode-veien lager kontoer med nettsidens sperrer (#2216), men den er ikke en del
  av passord-inngangen.
- **Skjult, ikke hemmelig.** Langtrykket er der for at skjermen ikke skal ha en
  synlig «passord»-lenke ingen spillere trenger. Det er ikke en del av
  sikkerheten — de fire punktene over er.

**På nettsida** står de fire opprinnelige sperrene: server-action-en
sammenligner adressen mot `REVIEW_ACCOUNT_EMAIL` før den spør Supabase, samme
feilmelding uansett årsak, samme rate-limit-buckets som vanlig innlogging (5
forsøk per adresse og 30 per IP per kvarter), og sida finnes ikke uten
env-varen.

Passordet skal være **minst 24 tegn**, tilfeldig generert, og bo bare der det trengs:
i Supabase (hashet), i nøkkelringen på eierens Mac, og i butikken kontoen hører til
(App Store Connect for Apple-kontoen, Play Console for Google-kontoen). Aldri i repoet,
aldri i en `.env`-fil som er sjekket inn, aldri i en logg, aldri i appen.

## Førstegangs-oppsett i produksjon

**Hvem gjør hva (#2561):** orkestratoren gjør steg 1 og 3 på eierens Mac, og eieren
gjør steg 2 og 4 i nettleseren. Steg 3 skriver til produksjonsdatabasen.

**Hvor adressene og passordene ligger:** i nøkkelringen på eierens Mac, aldri i repoet,
på GitHub eller i en logg. Ett element per butikk, med adressen i feltet «Konto» og
passordet som passord:

| Butikk | Element i nøkkelringen | Feltet «Konto» | Passordet |
|---|---|---|---|
| Apple | `torny-review-apple` | adressen til Apple-kontoen | passordet til Apple-kontoen |
| Google | `torny-review-google` | adressen til Google-kontoen | passordet til Google-kontoen |

Kommandoene under leser dem derfra, så en tilbakestilling bruker alltid det passordet
som står i butikken.

### 1. Lag passordene og legg dem i nøkkelringen

Én gang per butikk (her Apple; bytt `apple` med `google` for Google-kontoen). Adressen
er en alias-adresse eieren styrer:

```bash
security add-generic-password -s torny-review-apple -a '<review-epost>' \
  -w "$(LC_ALL=C tr -dc 'A-Za-z0-9!@#%^&*-_' < /dev/urandom | head -c 28)"
```

Passordet vises ikke. Eieren trenger det for å lime det inn i butikken (steg 4) og
henter det selv i appen **Nøkkelringtilgang**:

1. Trykk ⌘ og mellomrom (Spotlight), skriv «Nøkkelringtilgang» og trykk Enter.
2. Skriv `torny-review-apple` i søkefeltet øverst til høyre, og dobbeltklikk på raden.
3. Adressen står i feltet **«Konto»**.
4. Huk av for **«Vis passord»** og skriv Mac-passordet ditt. Da vises passordet.

Ingen av delene sendes i chatten.

### Første kjøring etter #2561 (engangssteg)

Apple-kontoen finnes alt i prod, med passordet fra innsendingen av 1.1.0 (3). Skriptet
beholder passordet til en konto som finnes, så første kjøring må bytte det til det nye i
nøkkelringen: orkestratoren kjører kommandoen i steg 3 med `--rotate-password` lagt til,
og eieren limer det nye passordet inn i App Store Connect (App Review Information og
TestFlight → Test Information). Det samme gjelder Google første gang. Finnes ikke
kontoen, lages den med passordet fra nøkkelringen, og flagget gjør ingen forskjell.
Etter første kjøring brukes flagget aldri, med mindre passordet skal byttes med vilje.

### 2. Sett env-varen i Vercel (kun for web-sida)

Innloggingen i appen trenger ikke dette steget, men notatet til Apple sender kontrolløren til
nettsida når en lenke åpner den. Skal `/review-login` på nettsida virke, gå til
**Vercel → prosjektet `golf-app` → Settings → Environment Variables**.

- **Key:** `REVIEW_ACCOUNT_EMAIL`
- **Value:** `<review-epost>` (adressen kontoen skal ha — f.eks. en alias-adresse du selv styrer)
- **Environments:** kryss av for **Production**

Trykk **Save**. Gå så til **Deployments**, finn den øverste produksjons-
deployen, og velg **⋯ → Redeploy**. Vercel gir nye env-verdier til nye
deployer — uten redeploy blir varen liggende ubrukt.

**Forventet resultat:** `https://tornygolf.no/en/review-login` viser et skjema
med «Email» og «Password». Før redeployen (eller om varen mangler) svarer
adressen «Fant ikke siden». Ser du fortsatt den gamle 404-en, vent til
deployen står som Ready og last på nytt.

### 3. Provisjoner kontoen

Fra rota av repoet, med `.env.local` på plass (prod-nøklene). Begge adressene settes
alltid, så skriptet kan stoppe hvis de to butikkene har samme adresse:

```bash
source ~/.nvm/nvm.sh && nvm use 22
kc_pass() { security find-generic-password -s "$1" -w; }
kc_addr() { security find-generic-password -s "$1" | awk -F'"' '/"acct"/ {print $4}'; }
REVIEW_ACCOUNT_EMAIL="$(kc_addr torny-review-apple)" \
REVIEW_ACCOUNT_PASSWORD="$(kc_pass torny-review-apple)" \
REVIEW_ACCOUNT_EMAIL_GOOGLE="$(kc_addr torny-review-google)" \
node scripts/provision-review-account.mjs --env prod --store apple
```

Skriptet printer hvilken Supabase-URL det skriver til før første skriv — les
den linja før du lar det gå videre. `--env prod` må stå der; uten flagget
kjører det mot staging. Skriptet sjekker selv at env-fila peker på prosjektet
flagget sier, og stopper før første kall hvis ikke. I en agentøkt stopper
kommandovakta `--env prod` til eieren har godkjent prod-kjøringen
(`touch .claude/approve-prod`, engangs, 10 minutter).

Skriptet setter admin-kontoen din som arrangør av demo-rundene og legger
review-kontoen inn som deltaker. Har du bare én admin-konto, finner det henne
selv. Har du flere (eller ingen), stopper det og ber deg si hvem det skal være:

```bash
REVIEW_DEMO_ORGANIZER_EMAIL='<din-admin-epost>' \
REVIEW_ACCOUNT_EMAIL="$(kc_addr torny-review-apple)" \
REVIEW_ACCOUNT_PASSWORD="$(kc_pass torny-review-apple)" \
REVIEW_ACCOUNT_EMAIL_GOOGLE="$(kc_addr torny-review-google)" \
node scripts/provision-review-account.mjs --env prod --store apple
```

Google-kontoen lages på samme måte, med sine egne variabler og `--store google`:

```bash
REVIEW_ACCOUNT_EMAIL_GOOGLE="$(kc_addr torny-review-google)" \
REVIEW_ACCOUNT_PASSWORD_GOOGLE="$(kc_pass torny-review-google)" \
REVIEW_ACCOUNT_EMAIL="$(kc_addr torny-review-apple)" \
node scripts/provision-review-account.mjs --env prod --store google
```

**Passordet beholdes.** Finnes kontoen fra før, rører skriptet ikke passordet, så det
som står i butikken, fortsatt virker. Bare `--rotate-password` setter et nytt fra
nøkkelringen. Bytt det der først, og lim det nye inn i butikken etterpå (steg 4).

**Forventet resultat:** en oppsummering som begynner med «✅ Provisjonert.» (en
konto som finnes fra før, gir «✅ Allerede provisjonert — resatt til frisk demo.»)
og så en `Liga`-linje og to blokker, én per runde, hver med `Spill` og `Kortnavn`:
stableford-runden har `Spillere: 5, scores: 27` (med demo-spilleren Sam Parker), og
scramble-runden har `Spillere: 4, scores: 9, utslag: 9`. Først står linjene `0.` (det
kontrolløren har laget selv). Før rundene står linjene
`2c` (blokkeringer slettet), `2d` (vilkårs-svaret), `2e` (demo-spilleren og
vennskapet) og `2f` («Del sjeldne slag med alle»). Til slutt kommer `Arrangør` og `Innlogging`.
E-postadressene står maskert i utskriften (bare domenet). Linja `Butikk:`
øverst viser hvilken butikk og hvilke demo-runder kjøringen gjelder. Feiler noe,
stopper skriptet med «❌» og en forklaring. En ny runde lages som «draft» og
settes til «pågår» først når alt er seedet, så en halvferdig runde aldri blir
hovedkortet. Står en demo-runde som utkast etter en feil, kjør samme kommando på
nytt. Ikke publiser den fra appen.

### 4. Legg inn i butikkene

Apple-kontoen går i **App Store Connect → appen → App Review Information** (og i
TestFlight → Test Information). Google-kontoen går i **Play Console → Policy → App
content → App access**, med teksten i `play-store-metadata.md`. Aldri bytt om på dem.

**App Store Connect → appen → App Review Information**:

- **Sign-in required:** kryss av
- **User name:** `<review-epost>`
- **Password:** passordet fra steg 1
- **Notes:** lim inn malen nederst i dette dokumentet

### 5. Prøv inngangen selv før innsending

På telefonen (TestFlight-kandidaten): hold overskriften inne til passordfeltet
dukker opp, skriv review-adressen og passordet, trykk «Logg inn med passord».
**Forventet:** hjem-skjermen med to runder i gang. Scramble-runden er nyest og
ligger øverst som det store kortet; stableford-runden står under «Flere runder i
gang». Apple: «Demo Scramble — Tørny» og «Demo Round — Tørny». Google: «Demo
Scramble (Google Play) — Tørny» og «Demo Round (Google Play) — Tørny». Under dem, på hjem-skjermen,
står «Ligaene dine» med «Demo League — Tørny» (Google: «Demo League (Google Play) — Tørny»);
åpne den, og runde 1 er åpen med «Spill runden». Feil passord skal gi
«Feil e-post eller passord.» og ingenting annet.

**Prøv også nettsiden.** Før innsending: logg inn på `https://tornygolf.no/en/review-login` med
Apple-kontoen. Virker det ikke, bytt setningen i notatet med:

```text
Some links open our website, which needs an email code. You do not need them.
```

## Reset før hver innsending — og etter hver review

**Revieweren kan slette review-kontoen.** Det er meningen: Apple krever
(5.1.1(v)) at sletting går an rett i appen, og fra #1909 slipper alle gjennom så
lenge de ikke arrangerer noe som pågår. Derfor er det admin-kontoen din som står
som arrangør av demo-rundene, ikke review-kontoen — den er bare deltaker. Prisen
er at demo-rundene ligger blant dine egne runder i appen. Det er en avtalt
kostnad, ikke en feil.

**Les lista først (#3041).** Mot den ekte databasen trenger du to ja fra eieren. `--vis`
bruker også opp en godkjenning. Hver godkjenning gjelder én kommando i 10 minutter.

1. Be eieren om ja til å lese lista.
2. Kjør kommandoen under med `--vis` bakerst. Den endrer ingenting.
3. Vis eieren lista.
4. Be om et nytt ja til selve kjøringen.
5. Kjør kommandoen uten `--vis`.

Lista viser navnet på kontoen, rundene, cupene og ligaene kontrolløren har laget, banene kontoen har svart
på posisjonsspørsmålet for, og om «Del sjeldne slag med alle» er på.

**Står det `STOPP`?** Da endrer heller ikke den vanlige kjøringen noe. Ikke slett rader
i databasen, og ikke ta spilleren ut av runden. `STOPP` kommer når andre er med eller
invitert, også når de har trukket seg. Det kommer også når en annen har laget raden, og
når runden hører til en cup eller liga kontrolløren ikke eier.

**Står det `STOPP: kontoen`?** Da kan adressen høre til feil person.

- «er administrator» eller «er arrangøren av demo-rundene»: adressen er feil. Rett den i
  nøkkelringen. Ingen kommando går forbi dette stoppet.
- «heter ikke «Alex Reviewer»»: se på linja «Kontoens navn». Kontrolløren kan ha byttet navn,
  eller en tidligere kjøring kan ha stoppet halvveis. Er du sikker på at det er demokontoen,
  legger du til `--bekreft-konto`, også sammen med `--vis`.

**Står det `STOPP` med en id?**

1. Vis eieren id-en, navnet og grunnen.
2. Har en ekte spiller ført slag, avgjør eieren hva som skal skje.
3. Ellers sletter eieren runden, cupen eller ligaen på nettsiden som admin. En planlagt
   runde blir avlyst, og spillerne får beskjed.
4. Kjør `--vis` på nytt.

**Står det at en liste har 1000 rader eller flere, eller at nettet falt ut?** Stopper
den mens lista leses, er ingenting endret. Kjør på nytt. Kommer det igjen om 1000 rader,
si fra til eieren.

Kjør samme kommando som i steg 3 på nytt, for den butikken det gjelder: Apple-kontoen
**før hver innsending til Apple, og etter hver review der kontoen kan ha blitt
slettet**. Google-kontoen **før det lukkede sporet og produksjonen sendes til
vurdering**, og sjekk etter hver vurdering at innloggingen fortsatt virker, fordi
Google krever at den virker hele tiden. Apple-kommandoen (Google-kommandoen står i
steg 3):

```bash
source ~/.nvm/nvm.sh && nvm use 22
kc_pass() { security find-generic-password -s "$1" -w; }
kc_addr() { security find-generic-password -s "$1" | awk -F'"' '/"acct"/ {print $4}'; }
REVIEW_ACCOUNT_EMAIL="$(kc_addr torny-review-apple)" \
REVIEW_ACCOUNT_PASSWORD="$(kc_pass torny-review-apple)" \
REVIEW_ACCOUNT_EMAIL_GOOGLE="$(kc_addr torny-review-google)" \
node scripts/provision-review-account.mjs --env prod --store apple
```

Har databasen flere admin-kontoer, stopper kjøringen før første skriving og ber om
`REVIEW_DEMO_ORGANIZER_EMAIL`, som i steg 3. Legg den foran kommandoen over. Staging
har fem admin-kontoer og trengte den 28.11 (#3019).

**Fra innsending til svar:** sjekk hver dag at passordet virker, og at begge demo-rundene og
ligarunden kan spilles. Kjør skriptet på nytt når kontoen er slettet eller brukt opp, også mens
statusen er «In Review».

Kjøringen rydder opp etter dette:

- **Slettet kontoen?** Adressen blir frigitt når kontoen anonymiseres, så
  kjøringen lager kontoen på nytt med samme adresse og passordet fra nøkkelringen,
  altså det som står i butikken.
  Det den slettede kontoen laget, ryddes ikke: avsluttede runder, cuper og ligaer blir
  stående. Posisjonssvaret er borte, så `--vis` kan ikke si om en bane er flyttet. Sjekk
  det med
  `select id, name, lat, lng, position_checked_at from courses where position_source = 'players' and position_checked_at >= '<dagen vurderingen startet>'`.
- **Står det en «Slettet bruker» igjen i en runde?** Den raden fjernes. Etterpå er
  rosteret i scramble-runden nøyaktig fire: review-kontoen, Emma, Jonas og Nora.
  Stableford-runden har i tillegg demo-spilleren Sam Parker, så rosteret der er fem.
- **Spilt, levert eller trukket seg?** Scorene og utslagene slettes og legges inn
  på nytt, rundene settes tilbake til «pågår», og alle leveringer nullstilles.
- **Spilt en liga-runde?** Flightene i ligaen slettes, rundevinduene settes om
  (runde 1 åpen i 90 dager, runde 2 etter) og medlemmene er igjen review-kontoen,
  Emma, Jonas og Nora. Skriptet stempler rundevarslene som sendt, så cronen ikke
  pusher til review-kontoen.
  Er en ekte person med i en flight, blir det `STOPP`, også når kontoen som startet den,
  er slettet.
- **Sendt resultatet til en gjest (#3041)?** Da tilhører gjesten en ekte person. Skriptet
  bruker ikke gjesten igjen, men lager en ny med samme navn. Den gamle plassen i
  demo-rundene og demo-ligaen fjernes.
- **Laget egne runder, cuper eller ligaer (#3041)?** De slettes. En åpen runde, cup eller
  liga ville ellers sperret «Slett konto» for neste reviewer. Demo-rundene og
  demo-ligaen røres ikke her, for arrangøren eier dem. En runde kontrolløren selv har
  gitt et demo-navn, slettes som de andre.
- **Sendt posisjonen fra en bane (#3041)?** Svaret slettes. Har det kanskje
  flyttet banen, sier lista hvilken bane det er. Skriptet retter ikke stedet selv.
- **«Del sjeldne slag med alle» (#3041)** slås av for kontoen og Sam Parker ved hver
  kjøring. Ellers ville 1 slag på et hull gitt alle brukere varsel om hole-in-one.
- **Står en gammel demo-runde på review-kontoen?** Den slettes, og kjøringen lager en ny
  som arrangøren eier. Står scramble-runden på
  en annen bane enn stableford-runden, flyttes den til samme bane.
- **Svart på spørsmålet om AI-tekster?** Svaret slettes, så neste reviewer får
  spørsmålet når hen logger inn. På en telefon der appen alt har sett et svar,
  kommer spørsmålet ikke igjen før appen er installert på nytt.
- **Godtatt vilkårene, blokkert eller rapportert (#3019)?** Vilkårs-svaret og
  review-kontoens blokkeringer slettes, så neste reviewer møter «Før første
  utslag» og kan blokkere Sam Parker igjen. Vennskapet med ham lages på nytt,
  fordi en blokkering fjerner det. Rapportene står: de har gått til admin på
  e-post, og du merker dem som behandlet på admin-sida «Rapporter».
  Unntaket er en rapport på en runde kontrolløren laget selv. Den slettes sammen med
  runden. Samme forbehold om telefonen som for AI-svaret gjelder vilkårene.
- **Dette blir liggende:** baner og baneforslag kontrolløren har lagt inn, klubber,
  venner utenom Sam Parker, gjester kontrolløren har laget, varsler om slettede cuper og
  ligaer, og plassen i runder, cuper og ligaer andre har laget. Nettsiden kan vise en
  slettet runde i opptil 15 minutter.

Den begynner med «✅ Allerede provisjonert — resatt til frisk demo.» og slutter med en
`Arrangør`-linje som viser hvem rundene står på. Les den linja — det er den som
avgjør om revieweren får slette kontoen sin.

Google-kontoen tilbakestilles med `--store google` og sine egne variabler (steg 3).

En tilbakestilling endrer ikke passordet, så steg 4 trenger ikke gjøres om. Bare hvis
passordet byttes med vilje (`--rotate-password`), må det nye limes inn i App Store
Connect eller Play Console, fordi de husker det gamle.

## Demo-dataene revieweren møter

- **Konto:** navn «Alex Reviewer» (fornavnet brukes i hilsenen på hjem-skjermen),
  handicap 18. `locale = 'en'` gjelder nettsida; appen er på norsk (se notatet —
  det oversetter de få knappene revieweren trenger).
- **Runder:** to, begge med status «pågår», på samme bane og tee, og begge
  arrangert av admin-kontoen din — revieweren er deltaker, ikke arrangør.
  Stableford-runden heter «Demo Round — Tørny» (Google: «Demo Round (Google Play)
  — Tørny») og har fem spillere i samme flight: kontoen, de tre gjestene og
  demo-spilleren Sam Parker.
- **Scramble-runde:** «Demo Scramble — Tørny» (Google: «Demo Scramble (Google
  Play) — Tørny»), Texas scramble, to lag à to. Revieweren er på lag 1 sammen
  med gjesten Emma. Jonas og Nora er lag 2. Lag 1 har spilt hull 1–3 og lag 2
  hull 1–6, med ett utslag per spilt hull, så «Hvem sitt utslag ble brukt?» og
  lagtavla har noe å vise (bilde 4 og 8 i butikksettet, #2561). Lagets slag
  står på lagkapteinen (laveste bruker-ID på laget). Lagkortet kan ikke leveres
  før hver spiller har tre utslag.
- **Liga:** «Demo League — Tørny» (Google: «Demo League (Google Play) — Tørny»), en
  vanlig slagspill-liga som er aktiv, arrangert av admin-kontoen. Review-kontoen,
  Emma, Jonas og Nora er medlemmer. Runde 1 er åpen (fra i går til om 90 dager) og
  runde 2 ligger etter, på samme bane og tee som rundene. Tabellen er tom til noen
  har levert en runde. En vanlig liga trenger en medspiller (markør), så revieweren
  starter runden sammen med for eksempel Emma: «Ligaene dine» → ligaen → «Spill
  runden» → «Start runden». Skriptet seeder ingen ferdige flights (#2561).
- **Medspillere:** Emma, Jonas og Nora — gjestespillere uten innlogging, på et
  plassholder-domene uten MX. De kan aldri motta mail. Hver runde har sine egne
  tre gjester.
- **Demo-spilleren (#3019):** Sam Parker er en ekte konto, fordi gjester ikke kan
  blokkeres, og Apple (1.2) prøver «Blokker». Én per butikk, på en
  `example.test`-adresse uten passord, så ingen kan logge inn som ham. Han er venn
  med review-kontoen og spiller stableford-runden (hull 1–6), ikke scrambleen og
  ikke ligaen. Revieweren finner ham under «Profil» → «Venner» og på
  startbilletten til «Demo Round — Tørny».
- **Scores (stableford):** medspillerne har spilt hull 1–6, kontoen selv hull
  1–3. Revieweren fortsetter på hull 4 og ser et levende leaderboard med en
  gang.
- **Så langt går det (stableford):** taste slag, følge leaderboardet og
  **levere scorekortet**. Å avslutte hele runden er arrangørens knapp, og den
  ser revieweren ikke.
- **Slett konto:** «Profil» (i menyen nederst) → «Personvern og konto» →
  «Slett konto» virker for denne kontoen. Brukes den, trekkes kontoen automatisk
  ut av rundene, rundene blir stående hos arrangøren, og neste kjøring av skriptet
  setter alt tilbake.

## Notes-mal til App Store Connect

Skrevet for native-appen som sendes inn i N8 (#1954, build `1.1.0 (3)`), og
oppdatert i #2561 for innsendingen i desember: AI-spørsmålet etter innlogging, varsler
på iOS, ingen kroner mellom spillerne, bare Norge, slettingen på Apple-kontoen og
(27.11) avsnittet «ENTRY FEE AND PRIZES» om startkontingenten og premiebordet, og
(28.11, #3019) vilkårene etter innlogging og avsnittet «USER CONTENT» om filter,
rapport, blokkering og kontakt, og
(01.01.2027) at referatet kommer etter de fleste runder, ikke alle, og linja om gjester. Lim den
inn som den er, med adressen og passordet til **Apple-kontoen** i feltene over —
notatet nevner ingen av delene selv. Google Play har sin egen konto og sin egen
tekst (`play-store-metadata.md`, «App-tilgang»).

**Lengden:** Apples Notes-felt tar maks 4 000 byte. Malen er 3 989 byte, målt med
`wc -c` på teksten i blokka (med linjeskift til slutt). Linjene er ikke brutt, så det du
limer inn, er det som er målt. Mål på nytt med `wc -c` hvis du endrer noe, og hold den
under 3 990.

**Banen i notatet** er «Miklagard Golfbane». Kontrolløren svarer kanskje ja på «Står du på banen?»
fra et annet land, og svaret går til den ekte databasen. Reglene for banen:

- Stedet kommer fra kartet (`position_source = 'osm'`). Da endrer ett svar langt unna ingenting
  (`lib/geo/resolveCoursePosition.ts`). En bane uten kjent sted får stedet fra det første svaret.
- Apple og Google får hver sin bane, fordi to svar innen 3 km fra hverandre kan flytte en bane.
  Skal Googles instruksjoner nevne en bane, er det «Trondheim Golfklubb». I dag nevner de ingen.

Begge ble lest i prod 26.12.2026. Les `position_source` på nytt før hver innsending.

Navnene står med de tegnene appen faktisk viser («Tørny», «Demo Round — Tørny»).
Anmelderen skal lete etter det som står på skjermen, ikke etter en forenklet
skrivemåte.

```text
Tørny is a Norwegian golf tournament app. Sign-in normally uses a one-time code sent by email, so this account has a password instead.

HOW TO SIGN IN
1. Press and hold the title "Tørny" for about two seconds. A password field and "Logg inn med passord" (Sign in with password) appear.
2. Paste the user name and password from the fields above and tap "Logg inn med passord".

AFTER SIGN-IN
Our terms: tap "Jeg godtar" (I accept).
Then "Kan AI-en skrive om deg?" (Can the AI write about you?). Claude from Anthropic writes a report after most rounds and a year summary.
- "Ja, det er greit" (Yes): the name can appear, and Anthropic receives names, results, game and course names and dates.
- "Nei takk" (No thanks): the name is left out of new texts; numbers without names may still be used.
Change it under "Profil" (Profile) > "Personvern og konto" > "AI-tekster om meg".

WHAT YOU WILL SEE
Two active rounds and one league, set up by another account.
- "Demo Scramble — Tørny" is the big card on home: a Texas scramble, you and Emma are team 1. Each hole asks whose tee shot was used. It cannot be submitted yet.
- "Demo Round — Tørny" is under "Flere runder i gang" (More active rounds). Open it and tap "Fortsett på hull 4" (Continue on hole 4). "Tavla" shows the results. To submit early: "Scorekort", "Lever scorekort", "Lever likevel" (Submit anyway).
- "Demo League — Tørny" is under "Ligaene dine" (Your leagues). Open it, tap "Spill runden", pick Emma, then "Start runden".

NEW IN THIS VERSION
- Location: a round played today can ask "Står du på <course>?" (Are you at the course?). Tap "Fortsett" (Continue) and iOS asks. If you allow it, approximate location is read once and stored on your account, for the weather. The demo rounds never ask. To see it: at the bottom of home tap "Opprett spill" > "Kompis-runde" > "Stableford" > course Miklagard Golfbane and a tee > the line "Tee-off" > "Nå" (Now). Publish; you can play alone. Tap "Gå til spillet".
- Cup: a team match. The organiser can share a web link to a group's scorecard. Anyone with the link can enter strokes in a browser, without an account.
- After a league ends, its players may get an optional survey.
- Guests: players without an account. Their names can be in the AI texts; the form says so.
- Also new: club rounds, scrambles, nine-hole match play, friends, notifications, Face ID lock, entry fee and prize table.

ACCOUNT DELETION (5.1.1(v))
"Profil" > "Personvern og konto" > "Slett konto" (Delete account). Please test it last.
End what you created or started first, also a league round. Round: open it, tap "Start runden nå" if you see it, then "Avslutt runden" (End the round), tick everyone under "Mangler kort" and confirm. Cup: "Slett cupen" before it starts, "Styr cupen" > "Avslutt cupen" after.

USER CONTENT (1.2)
A word filter refuses offensive words in names, round names and prizes. The terms forbid offensive content and harassment.
Report or block: "Profil" > "Venner" > "Sam Parker" > "Rapporter eller blokker", or the link at the bottom of a round. We review it within 24 hours. Undo a block under "Personvern og konto" > "Blokkerte". "Kontakt oss" (Contact us) is there.

NOTIFICATIONS
iOS asks only after a tap: the switch "Denne telefonen" under "Profil" > "Varsler og tema", or a card on home when no round is active.

ENTRY FEE AND PRIZES
An organiser can set an entry fee for a real golf event. Players pay the organiser directly, outside the app. The app takes no payment and no cut. The organiser hands out prizes. Tørny does not run, fund or award any contest or prize, and Apple is not a sponsor.

NOT IN THE APP
- No money between players. Skins, Wolf and Nassau only count points.
- No purchases, ads or third-party tracking.

Some links open our website. Sign in at https://tornygolf.no/en/review-login with the same user name and password.
Norway only. The demo data is not real. Public lists can show real rounds and players: please do not join them.
```

Er #3208 ikke med i bygget, stryk «nine-hole match play».

Referatet lages bare når minst 6 hull er ført (`MIN_SCORED_HOLES` i `lib/games/generateRoundReport.ts`),
og aldri for scorekortet til en cupgruppe.

## Hva som bevisst IKKE ligger i repoet

Repoet er public. Verken adressen eller passordet finnes her — begge leses fra
miljøet når skriptet kjører, og `REVIEW_ACCOUNT_EMAIL` settes i Vercel (for
web-sida). Appen har ingen av delene i bundelen: inngangen vet ikke hvilken
konto som har passord, den bare spør Supabase. Ser du en konkret e-postadresse
eller et passord i en fil under git, er det en feil som skal fikses før neste
push.

Skriptet skriver aldri passordet til skjermen eller til en logg — heller ikke
når noe går galt.
