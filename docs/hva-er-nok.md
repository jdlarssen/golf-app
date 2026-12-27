<!--
  Ferdiggrensen for Tørny. Opprettet 2026-07-10 etter eier-beslutning i økt.
  Eies av Jørgen — endres kun via PR han har sett. Konsumenter: økter og løkker
  som vurderer å opprette eller bygge feature-issues.
-->

# Hva er nok — ferdiggrensen for Tørny

Flyt-kompasset (`docs/flows/*-fremtid.svg` + `docs/user-flows.md`) sier hva kjernen ER.
Dette dokumentet sier det motsatte: hva som er ferdig, hva som er parkert, og hva som
skal til for å vekke noe. Formålet er å stoppe feature-push fra revisjoner og løkker —
backlogen skal vokse av ekte behov (pull), ikke av at maskineriet får gode ideer.
Konteksten som utløste dokumentet: appen har vært i ekte bruk siden 2026-06-20, kjernen
er komplett, og flaskehalsen er runder spilt — ikke funksjonalitet.

## Slik brukes dokumentet

- **Før et `enhancement`-issue opprettes eller bygges:** sjekk mot dette dokumentet.
  Issuet må enten (a) høre til en tillatt bane (§3), eller (b) navngi vekke-triggeren
  det svarer på (§5). Utenfor grensen: opprett gjerne issuet så ideen ikke mistes, men
  merk det `parked`, legg det i milestone «Backlog — uplanlagt / scale-triggered», og
  ikke bygg det.
- **Grensen gjelder ikke vedlikehold.** Bugs, sikkerhet, ytelse, opprydding og friksjon
  i eksisterende flater rammes aldri — det er stell, ikke nye features. Forenkling som
  krymper appen (subtraksjon på brukte flater) er alltid tillatt.
- **Grensen gjelder ikke verktøy.** Loop-/devx-infrastruktur styres av epic #1073, ikke
  av dette dokumentet.
- **Eieren overstyrer alltid.** En eksplisitt eier-bestilling er i seg selv en trigger.

## 1. Ferdig og fryst — kjernen

Alle flytene i `docs/user-flows.md` er bygget og i produksjon: innlogging (OTP),
invitasjoner og selv-påmelding, spill-veiviseren med den DB-drevne formatkatalogen
(20+ modi), offline scoring med sync, levering og godkjenning, leaderboards med podium,
avslutning med resultat-mail, klubber, venner, innboks, profil med historikk og
statistikk, GDPR-eksport og konto-sletting.

**Fryst betyr:** ingen nye features på disse flatene uten pull (§5). Ingen nye
spillformater uten at noen har bedt om dem. Bugfiks, sikkerhet og friksjonsretting
fortsetter som før.

## 2. Bygget, men ubrukt — fryst til bruk oppstår

Cup, liga og betaling (startkontingent/premiebord) er komplette, men hadde per
2026-07-07 null reell bruk i prod (0 cuper, 0 ligaer, 0 spill med kontingent).
Ingen videre investering utover sikkerhet og bugfiks før ekte bruk oppstår.
Oppryddings-issuene for disse flatene (#1142–#1145) lå parkert av samme grunn;
eieren vekket dem 2026-07-14 (se §4-noten).

**Unntak 2026-07-15 — #1052 (sponsorlogo på premiebordet):** bygget på den frosne
betaling-flaten etter eier-pull — en eksplisitt eier-bestilling overstyrer grensen
(jf. «Eieren overstyrer alltid» over). Flaten er fortsatt fryst; unntaket gjaldt
det ene issuet.

**Presisert 2026-09-16 — liga:** flaten forblir fryst, men har nå en navngitt vekke-trigger: en
gjeng som i dag fører liga i en Messenger-chat tar Tørny-ligaen i bruk. Det er en test av det som
finnes, ikke bygging; livstegnet i `visjon.md` avgjør om noe mer skal til.

**Vekket 2026-11-01 — liga, kontingent/premiebord og cup i appen:** eieren satte ny
prioritering for butikklanseringen (#1816, «Prioritering (MoSCoW — eierbeslutning
2026-11-01)»). Tre deler av denne flaten er Må før lanseringen og bygges i appen: å se en
liga og bli med via delt lenke (#2748), startkontingent med betalingslenke og premiebord i
venterommet (#2749), og cup som lages, spilles og avsluttes i appen (#2752). Det er en
eksplisitt eier-bestilling, så frysen er opphevet for disse delene. Pengeoppgjøret mellom
spillere står fortsatt fryst og skjult i appen til etter lanseringen, så #2452 (penger på
spill) bygges ikke ennå. Å melde seg på og av en klubbliga var Bør, rett etter lanseringen,
men eieren hentet det fram 2026-11-12 (#2839, se §4-noten «Hentet fram 2026-11-12»).

**Unntak 2026-12-24 — #3044 (spørreskjema til ligaens deltakere):** en eksplisitt eier-bestilling. Ett fast
skjema per liga, sendt av global admin. Ingen skjemabygger, og ingen skjema for cup eller enkeltrunder.

**Unntak 2026-12-27 — #3199 (Sluttspill for åtte og seksten spillere):** en eksplisitt eier-bestilling.
Sluttspillet går over to runder på 18 hull, og de to størrelsene bygges og slås på samlet. Ute av
bestillingen: andre antall, 18 hull i hver match, åtte eller seksten på én runde, og oppsett på nettsiden.

## 3. Tillatte baner nå (per juli 2026)

| Bane | Hva | Issues |
|---|---|---|
| **Herding** | Kjernesløyfa skal aldri ødelegge en lørdag: stagingbevis-porten, staging/prod-paritet, natt-miljøets e2e | #1076 (+ flake-datapunktet #1168) |
| **Sesongstyrt** | Kavalkaden — golfåret som delbar fortelling. Bygges mot sesongslutt; start dekomponering tidligst september | #1040 |
| **Native app** | Etappe 1: skall i begge butikker (TWA + Capacitor, eier-bestilt 2026-07-17). Etappe 2: ekte native app (React Native + Expo) som erstatter skallene under samme oppføringer (eier-bestilt 2026-08-30) | Epic #1276 (etappe 1, del-issues #1277–#1284) + epic #1816 (etappe 2) |
| **Arrangør-veiviseren** | Forslagene fra designgjennomgangen av «Nytt spill» (#2250) på nettsiden. Eier-bestilt 2026-10-30: «Legg de til rett mål og håndter de nå». Første bølge i november, resten mot «Liv laga» | #2447, #2448, #2454, #2458, #2459, #2607 (november), #2463 og #2457 (hentet til november 31.10); øvrige under milepælen «Liv laga» |

Når en bane tømmes, beslutter eieren neste — dokumentet oppdateres i samme PR.

**Åpnet 2026-10-30 — arrangør-veiviseren:** 13.10 bestemte eieren at arrangørverktøyene skulle vente til etter lanseringen. 30.10 snudde eieren det for veiviseren. Ligaen åpner først 8.11, og en veiviser som er lett å bruke for andre er det som flytter livstegnet. Betaling står fortsatt fryst (§2), så #2452 (penger på spill) bygges ikke før den flaten vekkes. 31.10 hentet eieren #2463 og #2457 fram fra april til november, fordi køen sto tom.

**Tømt 2026-07-12 — Vekstsløyfa (Tier 1):** alle fem (#1169, #1170, #1173, #1176, #1177)
er bygget og i prod, sammen med forutsetningene #1183 (natt-e2e) og #1192 (funnel-måling).
Eieren åpnet samtidig adferdspsykologi-pulja (se §4-noten) — begge kjørt kontrakt-først
via kontrakt-kommentar på issuet.

**Tømt 2026-07-13 — avstand til green:** #1210 (crowdsourcet green-pinning + «~X m til
green» på hullskjermen) er levert og live i prod. Banen sto her som eier-pull etter
board-møtet 2026-07-10; design-dokumentet ligger i
`docs/superpowers/specs/2026-07-10-avstand-til-green-design.md`. Gjenværende baner er
Herding og Sesongstyrt — neste bane besluttes av eieren.

**Innenfor kjernen 2026-09-16 — reisegolf:** en runde på utenlandsk bane er kjerneflyten på en annen
bane, ikke en ny feature. Ingenting bygges på forskudd. Når en navngitt bruker faktisk reiser, testes
friksjonen: lage banen på under fem minutter, offline-scoring uten nett, avstand til green. Funn
behandles som friksjon i brukte flater, som alltid er innenfor grensen.

## 4. Parkert — med vekke-trigger

| Hva | Issues | Vekkes av |
|---|---|---|
| Flere språk utover norsk og engelsk | #61, #455 | Ekte brukere i prod som trenger et tredje språk. Engelsk er levert (`messages/en.json`) |
| Resend Pro / nytt mail-domene | #54, #55 | >100 mail/dag (som issuene selv sier) |
| Booking-integrasjon | #51 | En klubb ber om det |
| Emoji-reaksjoner på lag/matchplay | #977 | Målt bruk av reaksjoner i solo-formater |
| Lag-påmeldings-forenklinger (slot-radioer, lagnavn-forslag + rename, kvittering→oversikt) | #1069 (lukket — triage-kart der) | Første reelle lag-påmelding i prod |
| QR-snarvei forbi re-bekreftelsen etter OTP (open+solo) | #1069 (lukket — triage-kart der) | Eier-pull, eller turnering med plakat-QR planlagt |
| Liga videre (§2) | — | Messenger-liga-gjengen tar Tørny-ligaen i bruk. Delvis vekket 2026-11-01 for appen: se og bli med via delt lenke (#2748), se §2 |

Worth-do-forenklingene fra subtraksjonsrevisjonen (#1133–#1141) er alle tatt —
siste lukket 2026-07-15. Beslutnings-issues (f.eks. #1146) venter på eier-svar og
er verken parkert eller tillatt.

**Avgjort 2026-08-29 — restfunn-triagen (#1069):** raden «Restfunn
subtraksjonsrevisjonen | Eier-triage» slo til — eieren triagerte alle 15 punktene i
fire tap-spørsmål. 11 punkter ble polish-bølgen #1792–#1800 (kontrakt
`.forge/contracts/1069-polish-bolgen.md`, postet på hvert issue); lag-klyngen og
QR-snarveien ble de to parkerte radene over; «Forkastet av verifikatorene»-lista i
#1069 står ved lag og re-forsøkes ikke. Merk: polish-bølgen er friksjon-i-brukte-
flater og subtraksjon — innenfor grensen uten egen vekking, jf. §Slik brukes
dokumentet.

**Vekket 2026-07-14 — null-bruk-oppryddingen cup/liga/betaling (#1142–#1145):**
raden sto parkert med trigger «ekte bruk av flaten, eller eier-beslutning om
rydding» — eieren besluttet rydding. #1143 er bygget (lukket 2026-07-15);
#1142, #1144 og #1145 er merket `autonomy:ready` med kontrakter og går via
natt-køen. Merk: dette er rydding/subtraksjon, ikke ny investering — §2-frysen
for nye features på flatene står.

**Bygget 2026-07-10 → 12 — adferdspsykologi-bølgen:** bølgen sto parkert her med trigger
«Tier 1 tom + eieren åpner pulja» — begge slo til: #1171, #1172, #1174, #1175, #1178,
#1179, #1185, #1186 pluss de brainstormede #1193 (sosialt bevis) og #1194 (streak) er
alle bygget kontrakt-først og i prod. Effekten måles i onboarding-funnelen fra #1192.

**Vekket 2026-07-17 — native app / App Store (#52/#53):** raden sto parkert med trigger
«klubb-skala med betalende klubb + eier-beslutning». Eieren bestilte banen direkte
2026-07-17 — klubb-skala-delen er ikke nådd, men en eksplisitt eier-bestilling
overstyrer alltid grensen. #52 (React Native-premisset, forkastet i researchen) og #53
er lukket som superseded; arbeidet spores i epic #1276 (del-issues #1277–#1284), og
banen står nå i §3.

**Utvidet 2026-08-30 — native-appen er målet, ikke skallene:** eieren presiserte at
nettsiden/PWA-en var en stop-gap og at målet er ekte native iOS-/Android-apper — alt i
appen fra dag én, butikk-byttet skjer først ved full paritet. Skall-løpet i #1276
fullføres som etappe 1; den native appen (React Native + Expo) spores i epic #1816 og
erstatter skallene under samme butikk-oppføringer. Etter byttet bygges ny funksjonalitet
app-først; webben består som døråpner (invitasjonslenker, tilskuere, offentlige
banesider) og fryses på vedlikehold. RN-premisset fra 2026-07-17-researchen er dermed
reversert av eier-bestilling.

**Revidert 2026-11-01 — Må-lista for butikklanseringen:** eieren erstattet MoSCoW-en fra
2026-08-30 (#1816). 12 Må-punkter manglet helt eller delvis i appen og har fått saker
(#2748–#2759, i tillegg til #2348). Påmelding bygges i appen, ikke som en knapp til
nettsiden; nettsiden er fortsatt døråpner for folk uten appen. Varsler skal virke på både
iPhone og Android ved lanseringen. Bør-punktene (klubbliga, åpen runde, terminliste,
lagpåmelding, oppgjøret og Face ID-lås) kommer rett etter lanseringen. Kan-punktene
(gjester, «Revansje?»/«Som sist», flere formater og formatinnstillinger i appen) bygges
ved behov. Det som ikke står på lista, beholder prioriteten fra 2026-08-30.

**Hentet fram 2026-11-12 — Bør-lista før lanseringen:** Må-lista var nesten levert, og
eieren hentet fem Bør-punkter fram fra «rett etter lanseringen» til november og desember:
påmelding til åpen runde i appen (#2837), turneringslista i appen (#2838), klubbliga-
påmelding (#2839), lagpåmelding (#2840) og Face ID-lås (#2841). Det er en eksplisitt
eier-bestilling. Oppgjøret mellom spillere (#2452) er ikke med og står fortsatt fryst og
skjult i appen, fordi butikktekstene og aldersmerkingen lover at appen ikke viser
pengeoppgjør. Lag-påmeldings-forenklingene i §4 er heller ikke med; appen speiler det nettet
gjør. Det som er merget før bumpen til bygg 14 (27.11, #2715), blir med i innsendingsbygget;
resten kommer som oppdateringer.

## 5. Hva teller som «pull» (vekke-kriterier)

Noe av dette må være sant før et parkert issue vekkes eller et nytt feature-issue
regnes som innenfor grensen:

- **En navngitt ekte bruker har bedt om det** — feedback i appen, mail, eller muntlig
  til eieren. «Spillere kommer til å ville …» teller ikke; «Kristian spurte om …» teller.
- **Bruksdata viser behovet** — folk leter etter noe som ikke finnes, eller en flate
  med null bruk får faktisk bruk.
- **En skala-terskel issuet selv navngir er krysset** — mail-volum, klubbstørrelse,
  antall samtidige spill.
- **En sesong-hendelse inntreffer** — sesongslutt vekker Kavalkaden.

Dette er IKKE pull: en idé fra en revisjon eller løkke, et adferdspsykologi-prinsipp,
«hadde vært fint», eller at en konkurrent har funksjonen.

## 6. Vedlikehold av grensen

Eieren eier dette dokumentet. Økter og løkker foreslår endringer via PR — aldri ved å
tolke seg rundt den. Står grensen i veien for noe som kjennes riktig, er svaret å ta
det med eieren, ikke å bygge først og spørre etterpå.
