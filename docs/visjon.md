# Visjon og planleggingsløk for Tørny

Eies av Jørgen. Godkjent 2026-09-15, revidert 2026-09-16 og 2027-01-01 (strategisamtaler). Endres kun via PR han har sett.

## Visjon (ses på én gang i året)

Tørny lar hvem som helst arrangere en golfturnering på et par minutter, fra fire kompiser til en hel klubb, uten å kunne annet enn golf. Alt som ikke gjør det enklere å arrangere, spille og se resultatet, bygger vi ikke.

Ferdiggrensen som følger av visjonen står i [`hva-er-nok.md`](hva-er-nok.md). Kjerneflytene står i [`user-flows.md`](user-flows.md).

## Lagene (etter «The Planning Onion»)

Alt vi gjør skal kunne spores nedenfra og opp: et issue hører til en måned, måneden til et kvartalsmål, kvartalsmålet til visjonen.

| Lag | Hos Tørny | Hvor det bor | Ses på |
|---|---|---|---|
| Visjon | avsnittet over | denne fila og tavlas beskrivelse | årlig |
| Kvartalsmål | én milepæl per kvartal, med forfallsdato og «ferdig når»-setning | GitHub-milepæler | kvartalsvis |
| Månedsmål | én setning per måned, med issuene som utgjør den | [`roadmap.md`](roadmap.md) og feltet «Måned» på tavla | månedlig |
| Uka | mandagens ukesslipp, retro, «kjør gjennom» i orkestratoren | orkestratoren | ukentlig |
| Issues | kontrakt, arbeider, PR | GitHub Issues og tavla | daglig |

## Regler harnesset håndhever

1. Et issue startes ikke uten milepæl med forfallsdato. «Backlog — uplanlagt» er uforpliktet og har ingen dato; issues der må flyttes til et mål før de bygges.
2. Måldato på et issue fylles fra milepælens dato når feltet er tomt. Eieren kan overstyre.
3. Retroen rapporterer mål uten dato, mål som har passert datoen, issues uten mål, og livstegnet (se under).

## Kvartalsmål

| Kvartal | Milepæl | Ferdig når |
|---|---|---|
| Q3 2026 (31.10) | Selvkjørende loops | fire mandager på rad har ukeplan, retro, arkiv og versjon gått uten at Jørgen trykket på noe, og orkestratoren har tatt issues fra tavla på egen hånd med fast kapasitet i hver av de fire ukene |
| Q4 2026 (31.12) | Runde 3 — sesongslutt | prøvespill er levert, og Kavalkaden er sluppet før nyttår og delt av minst tre spillere som ikke er Jørgen |
| Q1 2027 (31.03) | Native app (iOS + Android) | Tørny ligger i App Store som ekte native app, og minst fire navngitte venner har installert den fra butikken og spilt én runde i appen. Google Play følger når Googles krav om 12 testere i 14 dager er oppfylt. Til da installerer spillere med Android fra den lukkede testen |
| Q2 2027 (30.06) | Liv laga — sesongstart 2027 | ti fullførte spill helt uten Jørgen (han verken arrangerte eller spilte), fra minst tre ulike arrangører |

**Endret 2026-12-01 (eierens valg):** Q1-målet krevde begge butikkene. Google krever 12 testere som har vært påmeldt i 14 dager før søknaden om produksjonstilgang kan sendes. Den lukkede testen hadde 1 tester 01.12, og eieren har ikke flere med Android å invitere. Eieren sa ja til at 1. mars blir iPhone først hvis Google ikke er klar. Milepælen heter det samme som før.

**Utfall Q3 (utkast 2026-11-23, eieren ser over):** milepælen «Selvkjørende loops» ble lukket 31.10 med 134 lukkede og 0 åpne issues. Om «fire mandager på rad uten at Jørgen trykket på noe» er oppfylt, er ikke dokumentert. Detaljer og september/oktober står i [`roadmap.md`](roadmap.md) under «Utfall».

Selvkjørende loops går én måned inn i Q4; datoen i tabellen er milepælens. Spriker tabellen og GitHub, er milepælene fasit.

**Endret 2026-11-20 (eierens beslutning):** «penger i potten» er tatt ut av målet for Q4. Pengeoppgjøret mellom spillere står fryst til etter lanseringen ([`hva-er-nok.md`](hva-er-nok.md)), og desemberplanen har det ikke med.

Månedsmålene står i [`roadmap.md`](roadmap.md).

## Livstegn (retroen rapporterer det hver måned)

Ett tall sier om Tørny er liv laga: **fullførte spill helt uten Jørgen**, altså spill der han verken
arrangerte eller spilte. Det kan ikke pyntes på ved at Jørgen arrangerer mer eller ber noen trykke
«opprett». «Arrangert av andre enn Jørgen» er et støttetall, ikke livstegnet.

Målestokk 2026-09-16 (prod): 31 fullførte spill siden mai 2026, **0 helt uten Jørgen**. Det ene spillet
en annen opprettet (juni) var på Jørgens oppfordring.

**Telleregelen (2027-01-01).** Et spill teller når alt dette stemmer:

1. Spillet er fullført, og minst to har spilt.
2. Jørgen har verken satt opp spillet eller spilt i det.
3. Spillet hører ikke til en liga eller en cup som Jørgen har satt opp.
4. Jørgen har ikke bedt noen sette det opp. Det vises ikke i tallene, så han sier fra selv.

En cup eller et sluttspill teller som ett spill, når hele er avsluttet. Det teller ikke når Jørgen har
satt opp eller spilt noen av matchene. Arrangøren er den som satte opp spillet, cupen eller
sluttspillet. I en liga er det den som laget ligaen, ikke spilleren som startet runden, og hver
ligarunde teller som ett spill.

Alle spill siden mai 2026 teller med, også mot Q2-målet. Uten regelen ville runder i Vinterligaen der
Jørgen ikke spilte, telt med, fordi spillerne starter dem selv. Én stor cup kunne også gitt alle de ti
spillene.

Målestokk 2027-01-01 (prod), etter telleregelen: **6 spill, fra 1 arrangør.** En cup som en annen har
laget, er ikke med, fordi Jørgen satte opp matchene. Mot Q2-målet mangler fire spill og to arrangører.
Planen står i [`roadmap.md`](roadmap.md) under «Flere arrangører».

Tallet skal stå i Sekretariatets nøkkeltall (oktober-målet i roadmapen) og rapporteres av retroen ved
siden av månedsmålet. Sesongen i Norge er stille oktober–mars; reisegolf kan flytte tallet i vinter,
ellers er det en vårtest. Q2-målet «Liv laga» er det første målet som måles på dette tallet.

Kilde: `admin_key_metrics()` → `months[].without_admin` og `livstegn_total` (Nøkkeltall i Sekretariatet).
Nøkkeltallene følger ikke telleregelen ennå, så tallet der er for høyt. De viser heller ikke antall
arrangører. Å rette det krever en migrasjon i prod. Eieren blir spurt om den for seg.
