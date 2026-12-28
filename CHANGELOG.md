<!-- ─────────────────────────────────────────────────────────────────────
     Format: les docs/changelog-conventions.md FØR ny oppføring.
     Ett ukeslipp per blokk under ## Ukeslipp — funksjonsrader (tittel +
     brødtekst + lenke + cta_label, klar for Lanseringer) og én rettinger-skuff.
     Skrives av scripts/weekly-release.mjs; ikke rediger for hånd utenom
     rettelser i tekst.
     ───────────────────────────────────────────────────────────────────── -->

# Changelog

Alle bruker-synlige endringer i Tørny. Versjonering følger [Semantic Versioning](https://semver.org/lang/no/).

Ett **ukeslipp** per mandag med innhold: nyeste øverst, funksjonene som rader du kan brette ut, rettingene samlet i én skuff under. Alt fra før ukeslippene (1.0–1.232) og alfa-historikken ligger foldet nederst.

---

## Ukeslipp

### 1.251.0 · mandag 28. desember 2026

<details>
<summary><strong>Påminnelsen kvelden før kan slås av i appen</strong></summary>

[#2450](https://github.com/jdlarssen/golf-app/issues/2450) — På «Klar?» i appens «Nytt spill» står «Minn gjengen på runden», på fra start, med varselet gjengen får kvelden før. Slå den av hvis runden ikke trenger påminnelse.
</details>

<details>
<summary><strong>Påminnelse til gjengen kvelden før runden</strong></summary>

[#2450](https://github.com/jdlarssen/golf-app/issues/2450) — Kvelden før runden minner Tørny gjengen på tid, bane, tee og flight. På «Klar?» kan du slå påminnelsen av når du lager runden.

↳ /opprett-spill · «Lag et spill»
</details>

<details>
<summary><strong>Spillerne viser hvor banen ligger</strong></summary>

[#2464](https://github.com/jdlarssen/golf-app/issues/2464) — Når du spiller en runde i appen, kan Tørny spørre «Står du på banen?». Sier du ja, bruker appen omtrentlig posisjon én gang, så været for banen stemmer.
</details>

<details>
<summary><strong>Se hvor mange slag de andre får</strong></summary>

[#3042](https://github.com/jdlarssen/golf-app/issues/3042) — I appen ser du nå hvor mange slag alle i gruppa får på runden, også gjester. Trykk «Se alle» under «Dine slag», eller se summen i hver rad mens du fører score.
</details>

<details>
<summary><strong>Si hva du syntes om ligaen</strong></summary>

[#3044](https://github.com/jdlarssen/golf-app/issues/3044) — Når ligaen er ferdig, kan du få et kort spørreskjema. Du svarer på ligasiden på omtrent 3 minutter, og svarene lagres uten navnet ditt.
</details>

<details>
<summary><strong>Hent appen rett fra invitasjonen</strong></summary>

[#3164](https://github.com/jdlarssen/golf-app/issues/3164) — Inviterer du noen, får de nå se hvordan de henter testversjonen av appen, på iPhone og Android.
</details>

<details>
<summary><strong>Før slag for gruppa uten konto</strong></summary>

[#3174](https://github.com/jdlarssen/golf-app/issues/3174) — En cupgruppe kan nå føre slagene sine i nettleseren via en lenke, uten konto og uten app. Mister dere nettet, ligger slagene på telefonen til det er tilbake. Gjestene får kortet levert samme sted.
</details>

<details>
<summary><strong>Gjester i cupen, og del føringslenkene fra appen</strong></summary>

[#3174](https://github.com/jdlarssen/golf-app/issues/3174) — Legg til gjester uten konto rett i spillerlista, og sett dem på lag og i gruppe. Setter du opp cupen, deler du føringslenkene fra appen og fører slag for alle gruppene, også når du ikke spiller selv. Du ser hvilke slag som kom via lenken, og retter dem med et trykk.
</details>

<details>
<summary><strong>Foursomes og greensome i cuprunden</strong></summary>

[#3174](https://github.com/jdlarssen/golf-app/issues/3174) — Når du setter opp en cuprunde i appen, kan laget nå dele én ball på noen av hullene. Velg foursomes eller greensome, eller start med malen «Klassisk cup» eller «Splittet cup-dag». Appen sier hva lagball stenger, og spør før et bytte fjerner matcher.
</details>

<details>
<summary><strong>Sett opp cuprunden hull for hull i appen</strong></summary>

[#3174](https://github.com/jdlarssen/golf-app/issues/3174) — I appen kan du nå dele cuprunden som du vil. Spill best ball og singler på de samme slagene, start en ny match hvert 9., 6. eller 3. hull, eller velg hullene selv. Du bestemmer poengene og hvem som møter hvem.
</details>

<details>
<summary><strong>Sidepoeng teller med i «først til»</strong></summary>

[#3174](https://github.com/jdlarssen/golf-app/issues/3174) — Poengmålet i en cup regner nå med sidepoengene du har satt opp. Seks matcher og to sidepoeng gir først til 4,5. Cuper med GIR får ikke noe mål, for der er ikke summen kjent på forhånd.

↳ /admin/cup · «Åpne cupene»
</details>

<details>
<summary><strong>Matchplay over ni hull</strong></summary>

[#3198](https://github.com/jdlarssen/golf-app/issues/3198) — Sett opp en match over første ni eller siste ni når dere ikke rekker alle 18. Du velger hullene rett under banen, både i appen og på nettet.

↳ /opprett-spill · «Sett opp en match»
</details>

<details>
<summary><strong>Se hva som mangler før du avslutter runden</strong></summary>

Når du avslutter en runde, ser du hvor mange hull hver spiller uten levert kort har ført. I en ligarunde står det også hvem runden ikke teller for, og ligasiden viser «Teller ikke» for kort som falt ut.
</details>

<details>
<summary>106 rettinger</summary>

- [#2449](https://github.com/jdlarssen/golf-app/issues/2449) — Åpner du veiviseren fra en revansje eller «Som sist» med flere eller færre enn fire spillere, viser steg 2 nå riktig antall i stedet for alltid 4.
- [#3041](https://github.com/jdlarssen/golf-app/issues/3041) — Når appen på iPhone sier at den må oppdateres, åpner «Oppdater» nå TestFlight, der testerne får nye versjoner. Har du ikke TestFlight, åpnes App Store.
- [#3044](https://github.com/jdlarssen/golf-app/issues/3044) — Er du innlogget og åpner appen uten dekning, kommer du nå rett inn og kan føre slag på runden din.
- [#3044](https://github.com/jdlarssen/golf-app/issues/3044) — Bryteren for månedsbrevet på Profil heter nå «Månedsbrev og spørreskjema på e-post». Den stopper begge e-postene. Spørreskjemaer om ligaer får du alltid i Tørny.
- [#3174](https://github.com/jdlarssen/golf-app/issues/3174) — Når en match på hull 10–18 er avgjort, viser tavla nå hullet den ble avgjort på. Før sto det hvor mange hull dere hadde spilt.
- [#3174](https://github.com/jdlarssen/golf-app/issues/3174) — Alle på cupens deltakerliste kan nå byttes inn i en match som ikke har startet, også om de ikke er venner med arrangøren. På nettsiden gjelder det gjester også.
- [#3174](https://github.com/jdlarssen/golf-app/issues/3174) — Bytter du inn en spiller som alt spiller i en annen gruppe, sier skjermen fra, så du kan bytte hen ut der også.
- [#3174](https://github.com/jdlarssen/golf-app/issues/3174) — Når du lager matcher i en cup som har en runde fra før, står det nå at de nye kommer i tillegg.
- [#3174](https://github.com/jdlarssen/golf-app/issues/3174) — Tavla til en cupmatch på nettet oppdaterer seg selv når noen fører et slag på cuprunden.
- [#3174](https://github.com/jdlarssen/golf-app/issues/3174) — Runder i en ferdig cup kan ikke lenger flyttes.
- [#3174](https://github.com/jdlarssen/golf-app/issues/3174) — Når du flytter en cuprunde, flyttes matchene i runden også. Før kunne de starte til den gamle tiden.
- [#3174](https://github.com/jdlarssen/golf-app/issues/3174) — Når kortene til gjestene er levert, sier ikke føringslenken lenger hva som skjer hvis du leverer nå.
- [#3174](https://github.com/jdlarssen/golf-app/issues/3174) — Føringslenken du har delt med en gruppe, virker fortsatt når du lagrer cuprunden på nytt med de samme fire spillerne. Er gruppa endret, eller bytter du en spiller, slås lenken av. Da får du beskjed om å dele en ny.
- [#3174](https://github.com/jdlarssen/golf-app/issues/3174) — Føringslenken sier fra når et slag ikke ble lagret, eller når noen har endret et tall du førte. Er runden ferdig, ser du hvilke slag som ikke ble sendt.
- [#3174](https://github.com/jdlarssen/golf-app/issues/3174) — Rundeoppsettet i en cup beholder nå gruppene fra scorekortene når du har byttet spillere.
- [#3174](https://github.com/jdlarssen/golf-app/issues/3174) — Deler laget ball og har ført slag, kan arrangøren ikke lenger flytte spilleren som slagene står på. Før kunne slagene havne hos feil lag.
- [#3174](https://github.com/jdlarssen/golf-app/issues/3174) — Når laget deler én ball og en av dere har levert, kan ingen endre lagets slag før kortet åpnes igjen. Slag dere fører etterpå, kommer ikke med. Nettsiden sier at laget har levert, og det gjør også neste versjon av appen.
- [#3174](https://github.com/jdlarssen/golf-app/issues/3174) — Mens en cuprunde spilles, avsluttes matchene som bruker slagene fra den, sammen med runden. Det gjelder på nettet og i appen.
- [#3174](https://github.com/jdlarssen/golf-app/issues/3174) — En match som hører til en cuprunde, kan ikke lenger flyttes eller slettes alene. Den starter sammen med runden. Ble den hengende igjen da runden startet, kan du starte den selv.
- [#3174](https://github.com/jdlarssen/golf-app/issues/3174) — Navnet på en gjest kan ha høyst 60 tegn. Er navnet for langt, eller har det et ord som ikke er lov i Tørny, sier Tørny nå hva som er galt.
- [#3174](https://github.com/jdlarssen/golf-app/issues/3174) — En cuprunde som flere matcher bruker slagene fra, står ikke lenger som åpen runde i klubben. Har noen alt meldt seg på uten å være med i en match, kan arrangøren fjerne spilleren igjen.
- [#3174](https://github.com/jdlarssen/golf-app/issues/3174) — «Prøv igjen» på siden «Du er uten nett» åpner nå føringslenken igjen. Før kunne du få beskjed om at lenken ikke virker.
- [#3174](https://github.com/jdlarssen/golf-app/issues/3174) — Når arrangøren avslutter én enkelt singelmatch i cupen, står det nå i e-posten hvem som vant.
- [#3174](https://github.com/jdlarssen/golf-app/issues/3174) — Oppsettet av en cuprunde endrer du nå bare fra cupen. Før kunne en lagring i spillskjemaet fjerne lagene fra scorekortet.
- [#3174](https://github.com/jdlarssen/golf-app/issues/3174) — I en cup kan du ikke lenger legge til eller fjerne en spiller på bare én av matchene som bruker slagene fra samme runde. En som står på runden uten å være med i noen av matchene, kan du fjerne på nettsiden.
- [#3174](https://github.com/jdlarssen/golf-app/issues/3174) — Har gruppa spilt foursomes eller greensome på noen av hullene, og du sletter cupen, blir ikke scorekortet lenger vist som en tavle med en vinner.
- [#3174](https://github.com/jdlarssen/golf-app/issues/3174) — Et planlagt spill uten starttid har fått lenken «Sett starttid». Den virker også for en runde i en cup som er i gang.
- [#3174](https://github.com/jdlarssen/golf-app/issues/3174) — Slag du fører med føringslenken på dårlig nett, forsvinner ikke lenger når du fører neste slag før det forrige er sendt.
- [#3174](https://github.com/jdlarssen/golf-app/issues/3174) — Slettesiden for en cuprunde sier nå hvor mange matcher som slettes sammen med runden.
- [#3174](https://github.com/jdlarssen/golf-app/issues/3174) — I en splittet cup-dag har matchene som bruker slagene fra samme runde, alltid samme tid og bane.
- [#3174](https://github.com/jdlarssen/golf-app/issues/3174) — Er cupen et utkast, setter du starttiden i cupoppsettet for matchene som er laget der.
- [#3174](https://github.com/jdlarssen/golf-app/issues/3174) — Endrer du tee for en spiller i en cuprunde i appen, gjelder den også matchene.
- [#3174](https://github.com/jdlarssen/golf-app/issues/3174) — Mister du nettet mellom to hull, åpner runden seg selv igjen når nettet er tilbake. Da sendes slagene du har ført.
- [#3174](https://github.com/jdlarssen/golf-app/issues/3174) — Fører du et hull på nytt og tallet blir lagret, forsvinner varselet om at det forrige tallet ikke kom med.
- [#3198](https://github.com/jdlarssen/golf-app/issues/3198) — Går matchen over ni hull, sier billetten i appen hvilke. Det gjelder også matcher i en cup. «Dine slag» teller bare hullene i matchen.
- [#3198](https://github.com/jdlarssen/golf-app/issues/3198) — I foursomes over siste ni spør hullsiden på hull 10 hvem som teer ut for dere. Før kom spørsmålet bare på hull 1. Den dere velger, slår ut på 10, 12, 14, 16 og 18.
- [#3198](https://github.com/jdlarssen/golf-app/issues/3198) — Bruker du stor skrift på telefonen, står valgene i «Nytt spill» i appen under hverandre. Før ble ordene på knappene delt midt i.
- [#3198](https://github.com/jdlarssen/golf-app/issues/3198) — I en match over ni hull leverer du kortet til gjesten og makkerne sammen med ditt eget, og spillsiden viser ikke par og lengde for 18 hull, verken før, under eller etter runden.
- [#3198](https://github.com/jdlarssen/golf-app/issues/3198) — Når du åpner et levert kort for å godkjenne det, sier overskriften hvor mange hull kortet har. Før sto det «18-hulls-kort» også over ni hull.
- [#3198](https://github.com/jdlarssen/golf-app/issues/3198) — Lager du en match over ni hull, teller bare lengste drive og nærmest pinnen i sideturneringen. Velger du ingen av dem, blir det ingen sideturnering.
- [#3199](https://github.com/jdlarssen/golf-app/issues/3199) — Starter runden mens du lagrer spillerlista, mister ingen som blir stående på lista, banehandicapet sitt lenger.
- [#3199](https://github.com/jdlarssen/golf-app/issues/3199) — Kort fra en cup viser ikke lenger «Flight 1» over scorekortet på nettsiden. Det sto der for alle gruppene.
- [#3199](https://github.com/jdlarssen/golf-app/issues/3199) — I en cup viser rundesiden, forsiden og arrangørens side ikke lenger «Flight 1». Det sto der for alle gruppene. Laget vises som før, og appen gjør det samme.
- [#3199](https://github.com/jdlarssen/golf-app/issues/3199) — Linja over scorekortet ditt på nettsiden viser «Flight» bare når flighten er en gruppe på banen, ikke i Wolf, Round Robin og matchplay.
- [#3199](https://github.com/jdlarssen/golf-app/issues/3199) — Er dere for mange til formatet, får du vite det når du skal starte, i stedet for å bli bedt om å dele i flighter.
- [#3199](https://github.com/jdlarssen/golf-app/issues/3199) — Trekker du deg for sent fra et spill der ingen kan trekke seg underveis, får du nå vite det. Før skjedde det ingenting på nettsiden, og appen ba deg prøve igjen.
- [#3199](https://github.com/jdlarssen/golf-app/issues/3199) — Legger du til eller fjerner en spiller for sent, eller endrer tee eller kategori, sier appen hvorfor. Setningen går bort når den ikke lenger stemmer.
- [#3199](https://github.com/jdlarssen/golf-app/issues/3199) — Når du leverer kortet på nettsiden, står det «Lag» over scorekortet bare når du spiller på lag. Par-stableford kalles ikke lenger individuell.
- [#3199](https://github.com/jdlarssen/golf-app/issues/3199) — Fjerner du en spiller fra et par i stableford, blir plassen ledig igjen. Da kan du senke antall plasser i samme lagring.
- [#3199](https://github.com/jdlarssen/golf-app/issues/3199) — Når du redigerer en best ball-match i en cup på nettsiden, velger du ikke flight lenger. Tee velger du som før.
- [#3199](https://github.com/jdlarssen/golf-app/issues/3199) — Trekker du en spiller etter at runden er ferdig, får du vite hvorfor det ikke går.
- [#3199](https://github.com/jdlarssen/golf-app/issues/3199) — Trekker du en spiller etter at runden er ferdig, svarer Sekretariatet at spillet ikke er i gang. Det samme gjelder når du godkjenner eller gjenåpner et kort.
- [#3199](https://github.com/jdlarssen/golf-app/issues/3199) — Endrer du spillerlista i et spill som er ferdig, står det nå at spillet er ferdig. Før kunne det stå at det var i gang.
- [#3199](https://github.com/jdlarssen/golf-app/issues/3199) — Fjerner du en spiller idet runden starter, får du vite at runden er i gang.
- [#3199](https://github.com/jdlarssen/golf-app/issues/3199) — Fjerner du gjesten din etter at påmeldingen er stengt eller runden har startet, får du svar på siden i stedet for «ikke funnet».
- [#3199](https://github.com/jdlarssen/golf-app/issues/3199) — Bytter du bane og lagringen av spillerlista feiler, blir ingen stående på en tee fra den gamle banen.
- [#3199](https://github.com/jdlarssen/golf-app/issues/3199) — Feiler lagringen av spillerlista, tar den bare ut spillere den selv la til, og legger bare tilbake spillere den selv tok ut.
- På Android ble raden til spilleren borte når slaget var ført, helt til du åpnet hullet på nytt. Nå blir navnet og scoren stående. Teksten på «Avslutt runden» og på filteret du velger i innboksen, blir heller ikke borte lenger.
- Telefonen jobber mindre når hullsiden eller resultatet står åpent i appen og ingen fører slag.
- Resultatsiden i appen har den samme toppen fra du åpner den. Medaljene på bildet du deler er helt runde.
- Appen henter nye tall når du tar opp telefonen igjen, også i cupen, ligaen og vennelista. En ny venn dukker opp i spillerlista mens du lager en runde. Feiler det når du trekker noen fra en cup, står valgene dine.
- Appen lagrer ikke lenger et gammelt tall over et nyere. Har du endret handicapet et annet sted, eller har en annen arrangør registrert et sidepoeng, henter appen det når du kommer tilbake til siden.
- Appen sier fra når en annen har endret kortet du skal godkjenne som markør, eller økten du skal slette. Har en annen endret et sidepoeng, ser du det nye før noe lagres. Bruker du skjermleser, leses beskjeden opp.
- Endrer du lag, kaptein eller gruppe for en spiller i en cup, lagrer appen bare det du har endret. Er en kamp ikke i gang lenger når du skal avslutte den, sier appen det.
- Må noe rettes før «Rediger spill» kan lagre, står det du har skrevet og valgt. Før gikk skjemaet tilbake til det som var lagret, og du måtte gjøre endringene på nytt.
- Blir ikke en bane lagret, leser skjermleseren fortsatt opp antallet hull du valgte.
- Godkjenner eller avviser du et baneforslag i innboksen og går tilbake til banen, viser skjemaet banen slik den er nå. Det gjelder også når en annen har avgjort forslaget før deg. Før kunne den gamle stå der, og «Lagre» skrev den over forslaget.
- Forslaget til antall kamper i cuputtaket følger lagene, også når du har flyttet spillere siden sist.
- «Fordel & generer» på nettsiden starter på nytt når spillerne, lagene, formatet, øktene eller paringsstrategien i cupen er endret. Da lages matchene av det som gjelder nå, ikke av de gamle lagene. Legger du til eller tar ut en spiller og går tilbake, står lagene du valgte og tallene under «Matcher per økt».
- «Spillere» i cupen viser laget og kapteinen som gjelder når du åpner siden på nytt fra menyen eller en lenke. Før kunne en rad vise det gamle laget når det var endret et annet sted, og «Lagre» skrev det tilbake.
- Blir ikke en flytting av runden godtatt, viser «Si fra til gjengen» fortsatt det du valgte. Før kunne bryteren stå på selv om du hadde slått den av.
- «Flytt runden» starter på tiden runden har nå, også når du nettopp har flyttet den.
- Slagene du fører for de andre, blir nå lagret også etter at du har trukket deg fra runden.
- Mister du nettet mens du lagrer et punkt ved greenen, kan du prøve igjen. Før sto knappen låst på «Lagrer…».
- Kortene øverst på Hjem følger med: når du har svart på ett, kommer det neste ved neste besøk, og et kort du ikke trenger lenger, er borte.
- Innboks viser nye varsler når du åpner den igjen fra menyen, uten at du laster siden på nytt.
- Tørny slipper gjennom flere innloggingskoder fra samme nett. Når grensen er nådd, står det hvor lenge du må vente, ikke at koden er feil.
- Vinduet med stegene for å installere Tørny ligger ikke lenger åpent når du kommer tilbake til Profil.
- Sluttdatoen for en klubb blir stående når du lagrer flere ganger. Før kunne neste lagring sette klubben tilbake til «Uendelig».
- Går du til Venner fra lagpåmeldingen, er arket «Legg til en venn» lukket når du kommer tilbake.
- Lagvelgeren i sekretariatet viser laget spilleren står på når du åpner siden på nytt fra menyen eller en lenke. Før kunne den vise et gammelt lag, og «Flytt» sendte spilleren tilbake dit.
- En spiller du legger til i ligaen og så fjerner, står ikke lenger krysset av i lista. Før kunne spilleren bli med igjen sammen med den neste du la til.
- Har medspilleren du valgte, startet ligarunden med noen andre imens, kan du likevel starte din. Før stoppet startknappen hver gang.
- Er live-lenken slått av et annet sted, viser rundens side det, og deler ikke en lenke som ikke virker.
- «Logg ut» gjelder bare enheten du trykker på. Logger du ut på PC-en i klubbhuset, er du fortsatt logget inn på telefonen. Har du mistet telefonen, velger du «Logg ut på alle enheter» på profilsiden på nettet.
- «Logg ut» på nettsiden sier fra hvis det ligger slag som ikke er sendt. Da velger du selv om du vil logge ut eller vente.
- Bryteren «Månedsbrev og spørreskjema på e-post» på Profil viser valget du sist gjorde når du åpner siden igjen, også når du har meldt deg av fra lenka i e-posten.
- Ventetiden på «Send ny kode» starter ikke på nytt når du går innom en annen side.
- «Sett opp en runde for klubben» åpner alltid med klubben valgt, også når du nettopp har vært inne på «Nytt spill».
- Profil viser det nye handicapet ditt når du åpner siden igjen. Før kunne det gamle stå der og bli lagret på nytt.
- «Rediger spill» viser spillerne som er med når du åpner siden på nytt fra menyen eller en lenke, også når noen har meldt seg på etter at du åpnet den sist. Du kan også fjerne en spiller du nettopp la til. Har du begynt å endre noe når noen melder seg på, står det du har skrevet og valgt.
- Når du retter på en bane, et cupoppsett eller oppsettet av en runde, starter skjemaet på det som er lagret nå. Før kunne skjemaet vise gamle verdier, og «Lagre» kunne skrive dem over de nye.
- «Sender…» blir ikke stående på et hull du går videre fra med en gang, og «Kopiert» blir ikke stående i oppgjøret.
- Kommer scoren til en medspiller inn akkurat idet du trykker, havner ikke trykket ditt lenger på nestemann. To raske trykk på «+» gir to slag. Får ikke nettleseren lagret scoren, sier hullsiden fra.
- «Slett konto» i appen spør på nytt når du kommer tilbake fra nettsiden. Har du ordnet det som sto i veien, kan du slette kontoen med en gang.
- Sletter du kontoen, prøver Tørny å sende slagene dine først. Blir noen igjen, får du vite hvor mange før du bestemmer deg. Det gjelder både i appen og på nettsiden.
- Et utkast du sletter, er borte. Før kunne spillet stå ferdig utfylt når du trykket «Nytt spill», og kortet kom tilbake på Hjem.
- Må noe rettes før endringene på en spiller kan lagres i administrasjonen, står det du har skrevet og valgt. Før gikk skjemaet tilbake til det som var lagret.
- Siden for en spiller i sekretariatet viser det som er lagret, når du åpner den igjen. Før kunne et gammelt handicap stå der og bli lagret over det nye.
- En runde med mange spillere starter raskere, og appen gir ikke lenger opp før alle er med.
- Går du tilbake til resultattavla eller venterommet på nettsiden, ser du nå slagene, reaksjonene og starten du gikk glipp av. Når slagene kommer tett, samler tavla dem og henter nye tall hvert 15. sekund.
- Trykker du tilbake etter at du har logget ut på nettsiden, kommer du til innloggingen.
- Lagrer du et utkast og åpner det igjen med en gang, kommer du til «Klar?». Før kunne du havne på det første steget.
- Et påbegynt spill blir ikke lenger slettet når du åpner «Nytt spill» fra klubben eller trykker «Ny cup» bare for å se. Det ligger der til du begynner på et nytt.
- Blir ikke et valg på et hull lagret, får du nå beskjed også når du har gått videre: «Hull 7: Bingo til Nina ble ikke lagret», med en knapp til hullet. Er du ulv, kan du endre valget så lenge runden pågår. I Bingo Bango Bongo velger et trykk på et navn alltid navnet, og «Ingen» fjerner det.
- Flytter arrangøren deg til en annen flight, står «Din» på riktig flight i venterommet.
</details>

### 1.250.0 · mandag 21. desember 2026

<details>
<summary><strong>Været på banen i appens «Nytt spill»</strong></summary>

[#2464](https://github.com/jdlarssen/golf-app/issues/2464) — Appen viser nå været på banen for hele runden når du velger bane, dag og klokkeslett i «Nytt spill», som på nettet.
</details>

<details>
<summary><strong>Været på banen når dere slår ut</strong></summary>

[#2464](https://github.com/jdlarssen/golf-app/issues/2464) — Når du velger bane, dag og klokkeslett i «Nytt spill», ser du været på banen for hele runden, de seks timene fra tee-off: symbol, temperatur og nedbør, fra Meteorologisk institutt.

↳ /opprett-spill · «Lag et spill»
</details>

<details>
<summary><strong>Lagene får navn i appen også</strong></summary>

[#2479](https://github.com/jdlarssen/golf-app/issues/2479) — Gi hvert lag et navn på lagkortet når du setter opp runden i appen. Navnet står på tavla, i resultatet, på hullsidene og i spillerlista. Et lag uten navn heter «Lag 1», «Lag 2» som før.
</details>

<details>
<summary><strong>Lagene kan få navn</strong></summary>

[#2479](https://github.com/jdlarssen/golf-app/issues/2479) — Gi lagene navn i «Nytt spill». Navnet står på tavla, på pallen og på delekortet. Et lag som meldte seg på med navn, har navnet med seg inn i spillet.

↳ /opprett-spill · «Lag et spill»
</details>

<details>
<summary><strong>Banene dine i Klubbhuset</strong></summary>

[#2495](https://github.com/jdlarssen/golf-app/issues/2495) — «Baner» i Klubbhuset viser nå banene du har spilt og lagt inn, med søk, i stedet for å gå rett til skjemaet for ny bane.

↳ /klubbhuset/baner · «Åpne banene»
</details>

<details>
<summary><strong>Hele Tørny får vite om hole-in-one</strong></summary>

[#2894](https://github.com/jdlarssen/golf-app/issues/2894) — Slår noen hole-in-one eller albatross, får alle i Tørny et varsel, og et trykk åpner Æreslista. Vil du ikke dele slagene dine, slår du av «Del sjeldne slag med alle» under Personvern og konto.
</details>

<details>
<summary><strong>Mot par på kortene etter runden</strong></summary>

[#3042](https://github.com/jdlarssen/golf-app/issues/3042) — Kortene etter runden viser nå resultatet mot par, for eksempel +14, ved siden av bruttoen.
</details>

<details>
<summary><strong>Velg nettoprosent på kortene etter runden</strong></summary>

[#3042](https://github.com/jdlarssen/golf-app/issues/3042) — Trykk på nettosummen under kortet etter runden, så kan du se netto med en annen prosent, fra 0 til 100 %.
</details>

<details>
<summary><strong>Prikker for slagene du får på kortene etter runden</strong></summary>

[#3042](https://github.com/jdlarssen/golf-app/issues/3042) — Kortene etter runden har nå en prikk under par-tallet for hvert slag spilleren får på hullet.
</details>

<details>
<summary><strong>Birdier, par og bogeyer under kortene etter runden</strong></summary>

[#3042](https://github.com/jdlarssen/golf-app/issues/3042) — Under kortene etter runden står nå hvor mange hull som ble birdie, par, bogey og dobbeltbogey eller verre.
</details>

<details>
<summary><strong>Legg til en gjest i en planlagt runde fra appen</strong></summary>

[#3097](https://github.com/jdlarssen/golf-app/issues/3097) — Under «Legg til spiller» i appen kan du nå legge til en gjest i en runde som ikke har startet.
</details>

<details>
<summary><strong>Gjester og e-post når du lager spill i appen</strong></summary>

[#3097](https://github.com/jdlarssen/golf-app/issues/3097) — Nå kan du legge til gjester og invitere på e-post rett fra «Nytt spill» i appen.
</details>

<details>
<summary><strong>Velg bane og tid i appen</strong></summary>

[#3097](https://github.com/jdlarssen/golf-app/issues/3097) — I appen velger du blant banene du brukte sist, teen med fargeprikk og tidspunktet på et hjul. Mangler banen en tee, kan du legge den til.
</details>

<details>
<summary><strong>«I dag» velger en tid som ikke har passert</strong></summary>

[#3097](https://github.com/jdlarssen/golf-app/issues/3097) — Velger du «I dag» og klokkeslettet alt har passert, flytter Tørny det til neste hele kvarter. Det gjelder både i appen og på nettet.
</details>

<details>
<summary><strong>«Klar?» i appens «Nytt spill»</strong></summary>

[#3097](https://github.com/jdlarssen/golf-app/issues/3097) — Det siste steget i «Nytt spill» i appen viser invitasjonen slik gjengen får den. Under står en sjekkliste, og innstillingene endrer du rett der. Har runden åpen påmelding, velger du antall plasser, påmeldingsfrist og om det skal være venteliste.
</details>

<details>
<summary><strong>«Klar?» sier fra når dere er færre enn du sa</strong></summary>

[#3097](https://github.com/jdlarssen/golf-app/issues/3097) — Sier du på steg 2 at dere er fire, og bare to står på lista, blir Spillere-raden på «Klar?» gul: «2 av 4. Du kan legge til flere senere.» Du kan fortsatt publisere.
</details>

<details>
<summary><strong>Del lenka først når ingen er invitert</strong></summary>

[#3097](https://github.com/jdlarssen/golf-app/issues/3097) — Når ingen er invitert ennå, er «Del i gruppechatten» hovedknappen på kvitteringen. «Kopier lenke» og «Gå til spillet» står som to like, rolige knapper under.
</details>

<details>
<summary><strong>Kvittering når du publiserer i appen</strong></summary>

[#3097](https://github.com/jdlarssen/golf-app/issues/3097) — Når du publiserer en runde i appen, ser du hvem som har fått invitasjonen og hvordan den ser ut. Har runden åpen påmelding, kan du dele lenka i gruppechatten eller kopiere den.

↳ /opprett-spill · «Lag et spill»
</details>

<details>
<summary><strong>Rolige knapper på kvitteringen</strong></summary>

[#3097](https://github.com/jdlarssen/golf-app/issues/3097) — Etter «Publiser» har kvitteringen én hovedknapp, «Gå til spillet». «Del i gruppechatten» og «Kopier lenke» står ved siden av hverandre som like store, rolige knapper.
</details>

<details>
<summary><strong>«Nytt spill» i appen har fem steg, som på nettet</strong></summary>

[#3097](https://github.com/jdlarssen/golf-app/issues/3097) — «Nytt spill» i appen har fem steg, som på nettet. Trykker du på en type, går du rett videre. På steg 2 velger du hvor mange dere er, og appen viser formatene som går opp. Er du usikker, hjelper to spørsmål deg å velge. Formatet du velger, blir til én linje med oppsettet rett under.
</details>

<details>
<summary><strong>Velg spillere og lag i appen</strong></summary>

[#3097](https://github.com/jdlarssen/golf-app/issues/3097) — Vennene dine står som kort, med dem du spilte med sist først. Telleren nederst viser hvor mange som mangler. Lagene fordeler du på en egen skjerm, eller du trykker «Jevne lag». Før start kan du endre herre, dame eller junior for hver spiller.

↳ /opprett-spill · «Lag et spill»
</details>

<details>
<summary><strong>Ryddigere spillerliste for arrangøren i appen</strong></summary>

[#3097](https://github.com/jdlarssen/golf-app/issues/3097) — Spillerlista under Arrangør er nå én linje per spiller, og et trykk åpner tee, kategori og handlinger. Lista flytter seg ikke lenger etter at du har endret tee.
</details>

<details>
<summary><strong>Første steg er en kompakt liste</strong></summary>

[#3097](https://github.com/jdlarssen/golf-app/issues/3097) — Steg 1 i «Nytt spill» er én kompakt liste i stedet for store fliser. Hver type står på ei rad med ikon, navn og én linje forklaring. Den valgte raden har hake og lys bakgrunn, og alle radene er like høye.
</details>

<details>
<summary><strong>Formatsteget er kortere</strong></summary>

[#3097](https://github.com/jdlarssen/golf-app/issues/3097) — På steg 2 i «Nytt spill» står valgt format som én linje du kan åpne, og lista er kompakte rader. «Usikker? To spørsmål» og valgene for formatet (lagstørrelse, scoring, variant) er sammenfoldede linjer som viser valgt verdi. «Alene» og «Par» er like store.
</details>

<details>
<summary><strong>Bane, tee og tee-off i ett kort</strong></summary>

[#3097](https://github.com/jdlarssen/golf-app/issues/3097) — Steg 3 i «Nytt spill» i appen har bane, tee og tee-off som tre linjer i ett kort. Nå/Senere og I dag/Annen dag er like store, og hvert steg starter øverst.
</details>

<details>
<summary><strong>Spillersteget er kortere</strong></summary>

[#3097](https://github.com/jdlarssen/golf-app/issues/3097) — På steg 4 i «Nytt spill» står påmeldingen som én linje du kan åpne, «Individuelt» og «Lag» er like store, spillerrutene er lavere, og «Gjest» og «E-post» står på én rad. Ingenting havner bak knappen nederst.
</details>

<details>
<summary><strong>«Klar?» er et kort sammendrag</strong></summary>

[#3097](https://github.com/jdlarssen/golf-app/issues/3097) — Siste steg i «Nytt spill» viser valgene i ett kort: Format, Bane, Tee, Tee-off og Spillere. Et trykk på en rad tar deg til steget den hører til. Under står navnet på runden og «Vis avanserte innstillinger», som folder ut scoring, kontingent, sideturnering og premier på siden. Publiser-knappen sier hva som publiseres, og blir grå med «Mangler: …» når noe mangler.
</details>

<details>
<summary><strong>Publiser-knappen sier hva som publiseres</strong></summary>

[#3097](https://github.com/jdlarssen/golf-app/issues/3097) — På «Klar?» står publiseringsknappen nå med spillernes antall, formatet og banen. Mangler noe, står det under knappen hva som mangler, og fargen på knappen viser at den ikke kan trykkes.
</details>

<details>
<summary><strong>Tee-off nå eller senere</strong></summary>

[#3097](https://github.com/jdlarssen/golf-app/issues/3097) — Når du lager et spill, velger du «Nå» eller «Senere». Velger du «Senere», setter du dato og klokkeslett selv.

↳ /opprett-spill · «Lag et spill»
</details>

<details>
<summary><strong>Bunnmeny og Klubbhus i appen</strong></summary>

[#3101](https://github.com/jdlarssen/golf-app/issues/3101) — Appen har fått bunnmeny med Hjem, Klubbhuset og Profil. I Klubbhuset søker du i banene, legger inn en ny og trykker på en bane for å rette den.
</details>

<details>
<summary><strong>Klubbhuset i appen er en meny</strong></summary>

[#3101](https://github.com/jdlarssen/golf-app/issues/3101) — Klubbhuset i appen har nå en meny i stedet for å gå rett til banene. Under Spill finner du Turneringer. Under Klubben finner du Baner, Topplista og Æreslista. Topplista ligger ikke lenger i Profil, og Turneringer ikke lenger på Hjem. Hvert rom har én inngang.

↳ /klubbhuset · «Åpne Klubbhuset»
</details>

<details>
<summary><strong>Teen du foreslår, kan du spille fra med en gang</strong></summary>

[#3104](https://github.com/jdlarssen/golf-app/issues/3104) — Legger du til en tee som mangler på en fast bane, kan du velge den i spillet du lager. Admin godkjenner teen før andre kan bruke den.
</details>

<details>
<summary><strong>Rett banen selv, eller send et forslag</strong></summary>

[#3104](https://github.com/jdlarssen/golf-app/issues/3104) — Mangler banen en tee? Har du lagt den inn selv, retter du den med en gang. Er banen fast, sender du endringen, og den gjelder så snart admin har sagt ja.

↳ /opprett-spill · «Sett opp en runde»
</details>

<details>
<summary><strong>Én spiller kan spille fra en annen tee</strong></summary>

[#3105](https://github.com/jdlarssen/golf-app/issues/3105), [#3097](https://github.com/jdlarssen/golf-app/issues/3097) — Spiller én i gjengen fra rød mens resten spiller fra gul, velger du det på spillerraden, både på nettet og i appen. Tørny regner handicapet og skåreforskjellen fra teen spilleren faktisk spiller fra.

↳ /opprett-spill · «Sett opp en runde»
</details>

<details>
<summary><strong>Gjestene står med navn i historien om runden</strong></summary>

[#3106](https://github.com/jdlarssen/golf-app/issues/3106) — Har du med gjester uten konto, står de nå med navn i historien om runden og i Kavalkaden.
</details>

<details>
<summary><strong>Se scorekortet til de andre etter runden</strong></summary>

[#3113](https://github.com/jdlarssen/golf-app/issues/3113) — Når runden er ferdig, åpner du kortet til hvem som helst i runden i appen. Trykk på raden på tavla, eller trykk på «Scorekort» og bytt mellom navnene øverst. Appen har ikke lenger reaksjoner på tavla.
</details>

<details>
<summary><strong>Send resultatet til gjesten fra appen</strong></summary>

[#3138](https://github.com/jdlarssen/golf-app/issues/3138) — Etter runden sender du resultatet til gjesten fra appen, også når det var du som tok gjesten med. Gjesten logger inn med e-posten og har runden på plass.
</details>

<details>
<summary>13 rettinger</summary>

- [#2455](https://github.com/jdlarssen/golf-app/issues/2455) — Handicap-eksempelet i veiviseren viser nå slagene for alle når spillet har opptil fire spillere, og sier at andelen gjelder alle. Med flere spillere vises høyeste og laveste, og eksempelet sier hvor mange som ikke vises.
- [#3042](https://github.com/jdlarssen/golf-app/issues/3042) — Som admin åpner du nå scorekortene til alle i en avsluttet runde i appen, også når du ikke spilte selv.
- [#3097](https://github.com/jdlarssen/golf-app/issues/3097) — En gjest som får en annen tee enn resten av runden, spiller nå fra den teen når du publiserer. Før fikk gjesten rundens tee, selv om «Klar?» viste noe annet.
- [#3097](https://github.com/jdlarssen/golf-app/issues/3097) — En juniorjente spiller nå fra damesettet når teen mangler juniorvurdering, ikke fra herresettet.
- [#3097](https://github.com/jdlarssen/golf-app/issues/3097) — Har du alt sendt et forslag på en bane, sier «Legg til tee» nå at det nye forslaget erstatter det gamle. Feiler sendingen, blir det gamle stående.
- [#3097](https://github.com/jdlarssen/golf-app/issues/3097) — To spillere som heter det samme i fornavn, kan nå skilles i appen: de får fullt navn i veiviseren, på kvitteringen og på startbilletten i stedet for to like fornavn.
- [#3097](https://github.com/jdlarssen/golf-app/issues/3097) — Med tastaturet oppe virker første trykk i «Nytt spill» nå: et spillerkort, «Dame» i gjesteskjemaet og «Legg til tee-en» blir valgt eller sendt med én gang.
- [#3097](https://github.com/jdlarssen/golf-app/issues/3097) — Bryterne, profilbrikken og innboksen på Hjem er nå store nok å trykke på. På Android skjuler ikke lenger knappefeltet gjesteskjemaet når tastaturet er oppe.
- [#3099](https://github.com/jdlarssen/golf-app/issues/3099) — Appen husker hvilken tidssone telefonen sto i da runden ble laget, og viser tee-off i rundens tid også på en telefon et annet sted.
- [#3099](https://github.com/jdlarssen/golf-app/issues/3099) — Tee-off-tiden du legger inn, er klokka der du er, og runden husker den. Under klokka står det om det er norsk tid eller telefonens tid.
- [#3099](https://github.com/jdlarssen/golf-app/issues/3099) — En runde i utlandet viser tiden dere faktisk skal spille, med «lokal tid» bak, overalt på nettet.
- [#3104](https://github.com/jdlarssen/golf-app/issues/3104) — «Foreslå en endring» sier nå «Banen er fast» bare når banen er fast. Ellers står det at noen andre la inn banen.
- [#3104](https://github.com/jdlarssen/golf-app/issues/3104) — Ble banen endret mens du rettet den, får du nå beskjed i stedet for at endringen sendes, så et gammelt skjema aldri fjerner en tee admin la til imens.
</details>

### 1.249.0 · mandag 7. desember 2026

<details>
<summary><strong>Kavalkaden sier fra når den åpner</strong></summary>

[#3043](https://github.com/jdlarssen/golf-app/issues/3043) — Har du spilt en runde i år, får du et varsel 24. desember som tar deg rett inn i Kavalkaden.

↳ /kavalkade/2026 · «Åpne Kavalkaden»
</details>

<details>
<summary><strong>E-post til Kontakt oss samlet i admin</strong></summary>

[#3074](https://github.com/jdlarssen/golf-app/issues/3074) — E-post til «Kontakt oss» havner nå under Henvendelser i admin, og du svarer rett derfra.

↳ /admin/henvendelser · «Se henvendelsene»
</details>

<details>
<summary><strong>Personvernerklæringen forklarer e-post til Kontakt oss</strong></summary>

[#3074](https://github.com/jdlarssen/golf-app/issues/3074) — Personvernerklæringen sier nå hva Tørny lagrer når du skriver til «Kontakt oss», hvem som ser det, og at det slettes etter 6 måneder.

↳ /legal/privacy · «Les personvernerklæringen»
</details>

<details>
<summary>13 rettinger</summary>

- [#3042](https://github.com/jdlarssen/golf-app/issues/3042) — Arrangerer du en runde uten å spille selv, viser appen nå navnene på spillerne der det før sto «Ukjent spiller».
- [#3042](https://github.com/jdlarssen/golf-app/issues/3042) — Appen daterer rundene i dagboka som nettet, og hullstripa hopper ikke lenger når du bytter hull. En cupkamp som ble avsluttet uten resultat, står nå som «Avsluttet».
- [#3042](https://github.com/jdlarssen/golf-app/issues/3042) — Går klokka på telefonen for fort, kommer rettingen din på et hull fram med en gang, og «Lever scorekort» står ikke lenger sperret.
- [#3042](https://github.com/jdlarssen/golf-app/issues/3042) — På nettet venter nå «Avslutt», «Avslutt cup» og trekk av spillere til slagene i køen er sendt. Da forsvinner ingen slag når kortet låses.
- [#3042](https://github.com/jdlarssen/golf-app/issues/3042) — I appen venter «Avslutt runden», cupavslutningen og trekk til slagene i køen er sendt, så ingen slag forsvinner når kortet låses.
- [#3042](https://github.com/jdlarssen/golf-app/issues/3042) — Har du tastet et slag for en medspiller du ikke lenger kan føre for, står ikke «Lever scorekort» sperret for godt. Slag på kortene du leverer, må fortsatt fram først.
- [#3042](https://github.com/jdlarssen/golf-app/issues/3042) — Starter du en ligaflight, får medspillerne riktig tee også når dere aldri har spilt sammen før.
- [#3042](https://github.com/jdlarssen/golf-app/issues/3042) — «Purr de som mangler» purrer ikke lenger deg som laget spillet. Innloggingen i appen har nå en lenke til personvernerklæringen.
- [#3042](https://github.com/jdlarssen/golf-app/issues/3042) — Du fører ikke lenger putter i Tørny, verken i appen eller på nettet. Puttene du har ført, er lagret.
- [#3042](https://github.com/jdlarssen/golf-app/issues/3042) — Vi har rettet det testerne fant i appen. Handicapet står likt overalt, vilkårene ligger under «Personvern og konto», og du kan dra hullstripa sidelengs for å se de ni andre hullene.
- [#3061](https://github.com/jdlarssen/golf-app/issues/3061) — Tørny runder nå en halv opp slik handicapreglene sier, både i lag-handicapet i Ambrose og i handicapformen din: 5,65 blir 5,7.
- [#3064](https://github.com/jdlarssen/golf-app/issues/3064) — Når oppgjøret i et pottspill ikke går opp i hele kroner, går den ekstra kronen nå til riktig spiller og ikke til en tilfeldig.
- [#3079](https://github.com/jdlarssen/golf-app/issues/3079) — Premien «Allsidig birdie» i sideturneringen følger nå par fra din egen tee. Har du netto birdie på et par 3, et par 4 og et par 5 derfra, får du premien, selv om banen mangler ett av dem fra herretee.
</details>

### 1.248.0 · mandag 30. november 2026

<details>
<summary><strong>Et lett dunk når slaget er ført</strong></summary>

[#2928](https://github.com/jdlarssen/golf-app/issues/2928) — Telefonen gir et lett dunk når du fører et slag. Knappene skifter utseende mens du holder dem inne, og hullstripa og to lenker i «Opprett spill» er lettere å treffe.
</details>

<details>
<summary><strong>Myke kanter på rader som ruller sidelengs</strong></summary>

[#2930](https://github.com/jdlarssen/golf-app/issues/2930) — Når en rad går ut av skjermen, toner kanten nå ut, så du ser at du kan rulle videre. Det gjelder venneforslagene i appen og spillerne på «Følg»-siden.
</details>

<details>
<summary><strong>Poengene dine i rundelista på ligasiden</strong></summary>

[#2980](https://github.com/jdlarssen/golf-app/issues/2980) — Se poengene dine for hver runde rett i rundelista på ligasiden, og trykk på runden for å åpne kortet ditt.
</details>

<details>
<summary><strong>Rundeoppsummeringen viser hvem som klatret og falt</strong></summary>

[#2983](https://github.com/jdlarssen/golf-app/issues/2983) — E-posten som sier at en ny ligarunde er åpen, viser nå hvem som har klatret og hvem som har falt i tabellen siden forrige runde.
</details>

<details>
<summary><strong>Referatet etter en ligaflight kjenner tabellen</strong></summary>

[#2983](https://github.com/jdlarssen/golf-app/issues/2983) — Referatet etter en ligaflight forteller nå hvor du står i runden og i tabellen så langt, og hvem du gikk forbi. Spilte du alene i flighten, står det ikke lenger at de andre skjuler kortene. Ingen referater nevner ukedag eller dato.
</details>

<details>
<summary><strong>Rapporter og blokker i appen</strong></summary>

[#3019](https://github.com/jdlarssen/golf-app/issues/3019) — I appen kan du nå rapportere en spiller eller en runde og blokkere den som plager deg.
</details>

<details>
<summary><strong>Si fra om støtende innhold</strong></summary>

[#3019](https://github.com/jdlarssen/golf-app/issues/3019) — Du kan nå rapportere stygge navn og trakassering, og blokkere en spiller som plager deg. Tørny stopper også stygge ord i navn og rundenavn.

↳ /legal/vilkar · «Les vilkårene»
</details>

<details>
<summary><strong>Ideene dine legges ut åpent på GitHub</strong></summary>

Når du sender inn en idé, legges teksten ut åpent på GitHub uten navnet ditt, og skjemaet sier det før du sender.

↳ /foreslaa-ide · «Foreslå en idé»
</details>

<details>
<summary>12 rettinger</summary>

- [#2561](https://github.com/jdlarssen/golf-app/issues/2561) — Personvernerklæringen sier nå hva som lagres om startkontingenten, hvem som ser den og at betalingen skjer utenfor Tørny.
- [#2929](https://github.com/jdlarssen/golf-app/issues/2929) — I sollys-modus sier hullsiden nå «Går til hull 3 …» i 2 sekunder før den går videre. Trykk «Bli her» for å bli på hullet. Retter du et slag mens varselet står, blir du også, og rettingen havner på hullet du ser.
- [#2931](https://github.com/jdlarssen/golf-app/issues/2931) — Den levende tavla har nå en tynn kant om natta, lik den ferdige. Før smeltet den sammen med bakgrunnen.
- [#2939](https://github.com/jdlarssen/golf-app/issues/2939) — Et halvt slag i handicapet rundes nå alltid opp, slik reglene sier. Har du banehandicap over 54, teller et hull aldri mer enn par + 5 i rundehistorikken.
- [#2940](https://github.com/jdlarssen/golf-app/issues/2940) — I nye spill teller Tørny videre på hull 4–9, 7–9 og 9 når to står helt likt etter hull 18, slik regelboka sier. I slagspill trekker Tørny også fra halve handicapet på siste ni, en tredel på siste seks og en sjettedel på siste tre.
- [#2941](https://github.com/jdlarssen/golf-app/issues/2941) — I matchspill der dere har ulik par, for eksempel herre mot dame, får den med høyest par nå like mange ekstra slag som forskjellen, slik regelboka sier.
- [#2942](https://github.com/jdlarssen/golf-app/issues/2942) — Nye spill i best ball og stableford i par starter nå på 85 % handicap, og nye vanlige ligaer på 100 %, slik NGF anbefaler. Du kan fortsatt velge et annet tall.
- [#2997](https://github.com/jdlarssen/golf-app/issues/2997) — Four-ball og Round Robin gir deg nå slag etter forskjellen til den laveste i matchen, og nye matcher starter på 90 %. I foursomes, greensome, scramble og patsome runder appen av handicapet bare én gang, slik regelboka sier.
- [#3002](https://github.com/jdlarssen/golf-app/issues/3002) — Nye Texas- og Florida-spill vekter hver spiller slik NGF gjør, og nye patsome-spill gir 85 % av handicapet på hull 1–6. Du kan fortsatt velge din egen prosent. Spill som alt finnes, beholder tallene sine.
- [#3030](https://github.com/jdlarssen/golf-app/issues/3030) — Scorekortet i appen viser hele sum-kolonnen på smale telefoner. «Finn turneringer» viser ikke lenger runder fra dager som er gått. «og 1 til» på snowman-kortet står samlet på én linje. Du kan blokkere arrangøren av en runde du ikke selv spiller i.
- Tre ting er lettere å lese: «Neste hull»-knappen i nattmodus, kolonnetitlene i admin-listene i lys modus, og kanten på en bryter som står av.
- Personvernsiden sier nå hvem som ser dataene dine og hva som lagres, og «Slett konto» sier hva som skjer med slagene i en runde som pågår. Forsiden lover ikke lenger premiepott med Vipps.
</details>

### 1.247.0 · mandag 23. november 2026

<details>
<summary><strong>Egen starttid på startbilletten i appen</strong></summary>

[#2451](https://github.com/jdlarssen/golf-app/issues/2451) — Har runden flere flighter, sier startbilletten i appen når du går ut, for eksempel «Du går ut 09:10 i flight 2.».
</details>

<details>
<summary><strong>Egen starttid for hver flight</strong></summary>

[#2451](https://github.com/jdlarssen/golf-app/issues/2451) — Er dere flere enn fire, går flightene ut med 8, 10 eller 12 minutters mellomrom. Invitasjonen og spillets side sier når hver spiller går ut, og spilleren får beskjed hvis tiden endres.

↳ /opprett-spill · «Sett opp en runde»
</details>

<details>
<summary><strong>Handicap-andelen vist i slag</strong></summary>

[#2455](https://github.com/jdlarssen/golf-app/issues/2455) — Velg 100, 95, 90 eller 85 % med ett trykk, eller still prosenten med − og +. Før du publiserer, ser du hvor mange slag spillerne får.

↳ /opprett-spill · «Sett opp en runde»
</details>

<details>
<summary><strong>Lagene fordeles med to trykk</strong></summary>

[#2456](https://github.com/jdlarssen/golf-app/issues/2456) — Trykk på en spiller, så på laget spilleren skal til. Trykk på en spiller på et annet lag, så bytter de to plass. De som ennå ikke har lag, står under «Uten lag».

↳ /opprett-spill · «Sett opp en runde»
</details>

<details>
<summary><strong>Gjenta runden hver uke</strong></summary>

[#2460](https://github.com/jdlarssen/golf-app/issues/2460) — Slå på «Gjenta hver uke» når du setter opp runden. Når den er ferdig, lager Tørny neste runde med samme gjeng, og invitasjonen går ut av seg selv.

↳ /opprett-spill · «Sett opp en runde»
</details>

<details>
<summary><strong>Hjelp til å velge format i veiviseren</strong></summary>

[#2462](https://github.com/jdlarssen/golf-app/issues/2462) — Usikker på hvilket format dere skal velge? Svar på to spørsmål på steg 2, så foreslår appen ett som passer gjengen.

↳ /opprett-spill · «Lag et spill»
</details>

<details>
<summary><strong>Jevne lag med ett trykk</strong></summary>

[#2478](https://github.com/jdlarssen/golf-app/issues/2478) — Trykk «Jevne lag», så setter Tørny den beste sammen med den svakeste etter handicap. Hvert lag viser summen, og du ser hvor mye som skiller sterkeste og svakeste lag.

↳ /opprett-spill · «Sett opp en runde»
</details>

<details>
<summary><strong>Plasser, frist og venteliste på åpen påmelding</strong></summary>

[#2482](https://github.com/jdlarssen/golf-app/issues/2482) — Sett antall plasser og en påmeldingsfrist når folk melder seg på selv. Er det fullt, havner de på ventelista, og trekker noen seg, får den første plassen og et varsel.

↳ /admin/games/new · «Lag et spill»
</details>

<details>
<summary><strong>Status og purring kvelden før runden</strong></summary>

[#2483](https://github.com/jdlarssen/golf-app/issues/2483) — Kvelden før runden får du som arrangør et varsel om hvem som har bekreftet, og du kan purre den som ikke har svart, rett fra lista.
</details>

<details>
<summary><strong>Ligavarsler på e-post når du ikke har varsler på</strong></summary>

[#2974](https://github.com/jdlarssen/golf-app/issues/2974) — Har du ikke slått på varsler, får du nå en e-post når en ligarunde åpner, og en påminnelse før den stenger hvis du ikke har spilt den.
</details>

<details>
<summary><strong>Appen sier fra når en ny versjon er ute</strong></summary>

[#2975](https://github.com/jdlarssen/golf-app/issues/2975) — Når en nyere versjon av appen er klar, kommer et ark med det som er nytt og knappen «Oppdater». Velger du «Senere», står en prikk på profilen din til du har oppdatert.
</details>

<details>
<summary><strong>Rundeoppsummering når neste ligarunde åpner</strong></summary>

[#2979](https://github.com/jdlarssen/golf-app/issues/2979) — Når en ny ligarunde åpner, får alle i ligaen en e-post med en kort nyhetssak om runden som stengte, rundens beste og tabellen.
</details>

<details>
<summary>39 rettinger</summary>

- [#2924](https://github.com/jdlarssen/golf-app/issues/2924) — Spiller du med handicap-andel under 100 %, regner appen nå prosenten av banehandicapet før det rundes av, slik handicapreglene sier. Noen får ett slag mer eller mindre enn før.
- [#2974](https://github.com/jdlarssen/golf-app/issues/2974) — Varselet om at en ligarunde er åpen, og påminnelsen før den stenger, kommer nå om morgenen i stedet for midt på natta.
- [#2979](https://github.com/jdlarssen/golf-app/issues/2979) — Nyhetssaken i ligaposten sier ikke lenger at dere «møtte opp» når ligaen går på simulator.
- Admin kan nå slette en spiller som har spilt, og e-posten blir ledig når du trekker en invitasjon. Har du fått nei, gått ut eller blitt fjernet fra en klubb, kan du be om å bli med igjen etter sju dager, og siden sier fra hvilken dato. «Fjern» på spillerlista spør først og sier hvilke gjester som går også.
- Appen tilbyr nå de samme flightene og lagene som nettsiden, og en flight du satte på nettet står valgt i appen.
- Hullsiden i appen tåler stor skrift: radene vokser med teksten, og tall og knapper flyter ikke lenger ut av boksene sine.
- Bytter du lagstørrelse i veiviseren i appen, nullstilles lagene du hadde fordelt, så runden ikke lagres med lag som ikke passer.
- «Rediger profil» og «Slett konto» i appen har nå «Prøv igjen» når lastingen feiler, og «Prøv igjen» på ligakortet og markørkortet viser at appen henter.
- «Scratch» på hullsiden i appen står nå bare under spillere som ikke får slag på runden, ikke under alle som er uten slag på akkurat det hullet.
- Appen flytter deg ikke lenger bort fra en skjerm du har åpnet mens et svar var på vei, og knapper som sender noe, sender bare én gang selv om du trykker to ganger fort.
- Avmeldingslenken i månedsbrevet melder deg av først når du trykker på knappen, så et e-postfilter ikke kan melde deg av i det stille.
- Par 3-baner kan lagres, baneskjemaet og profilen beholder det du skrev når lagringen avvises, og et handicap som stemmer kan bekreftes fra profilen. Historikken viser ikke netto for ni hull eller uferdige runder.
- Bingo Bango Bongo spilles nå i én flight, med to til fire spillere.
- To raske trykk på pluss i Bingo Bango Bongo i appen gir nå to slag.
- Cupen tar poengvekter med høyst én desimal, og et bytte setter aldri en spiller inn på motstanderlaget.
- Handicapresultatet for runden regnes nå av hele banehandicapet ditt, også når runden spilles med andel eller tak på slag. Et hull med mange slag teller da slik handicapreglene sier.
- Svikter databasen, viser siden en feilmelding med «Prøv igjen» i stedet for en tom liste, og «gjort» vises bare når noe faktisk ble endret. Spillsidene viser ikke lenger gamle banetall etter en baneendring.
- Årskavalkaden viser medspillerne med fornavn og forbokstav i etternavnet, som «Marte H.». Verste hull regnes per bane, så hull 7 på to baner ikke blandes.
- Bare en eier kan fjerne en annen eier fra klubben.
- Lagsiden skjuler lagknappene når runden har startet eller fristen er ute, og velger kapteinen en venn som allerede er påmeldt, får kapteinen beskjed om det. Appen sender lagnavnet slik du skrev det, også uten at du trykker «Ferdig», og på engelsk foreslår skjemaet et engelsk lagnavn.
- Ligaer og cuper tåler dobbelttrykk: de starter og avsluttes én gang, varselet går én gang, og en liga som ikke har startet, står som «Ikke startet» på klubbsiden.
- Kortet bak et resultat i ligatabellen kan du nå bare åpne når du selv er med i ligaen eller arrangerer den.
- Resultatmailen for modifisert stableford viser samme plass og poeng som resultatsiden, en påminnelse som ikke kom fram, blir sendt på nytt, og månedsbrevet kan ikke lenger gå ut to ganger.
- «Rediger spill» lar innsats, brutto eller netto og lagstørrelse stå som de var når du bare flytter starttiden, og et tømt prosentfelt lagres ikke lenger som 0 %.
- Mangler et navn i en invitasjon eller en forespørsel om å bli med i en klubb, står reserven nå på ditt språk.
- Rundedagboka i appen viser alle rundene dine, også når du har spilt mange.
- Gjester du har lagt inn selv, kan du ta med i nye runder. En gjest som en annen arrangør la inn, legger du inn på nytt. Flaggposisjonen på et hull gir du én gang per 30 dager.
- «Fortsett runden» følger shotgun-starten på nettet og i appen: startet flighten på hull 10, sendes du til neste hull der, ikke til hull 1.
- I en ny singel-match får den med høyest handicap nå forskjellen i slag, på de vanskeligste hullene. Matcher som alt er spilt, regnes ikke om.
- Sletter du kontoen din, forsvinner navnet ditt nå også fra andres varsler og kampreferater. «Last ned dataene dine» tar med påmeldingene, ligaene og cupene dine, og appen lar ikke fila bli liggende på telefonen.
- Små rettelser i tider og tekster: «for 60 minutter siden» og «i går» rundt midnatt stemmer nå, «+0,0» vises som «E», «1 av 1 kamper» leses riktig, Siste 14 dager viser dagen, og noen skrivefeil er rettet.
- Appen: et deltakerbeløp over 100 000 kr stoppes i feltet, cup-resultatene kan ikke lenger doble eller miste en sidepoeng-linje, og cup-skjermene viser ikke lenger en gammel liste etter en ny.
- En sponsorlogo du fjerner eller bytter i «Rediger spill», slettes først når endringen er lagret.
- Den engelske visningen har ikke lenger norske rester («Tilbake», lagnavn på hullskjermen, «mot», «best 2»). Teksten bruker ett ord for samme ting, skrivefeil er rettet, og regneeksempelet for modifisert stableford stemmer.
- Flere tavler regner nå riktig: modifisert lag-stableford, Wolf, shamble, «Dro ned mest» og sideturneringen (delt plass og eget par). Ferdige spill kan derfor vise nye tall på tavla, men resultatkortet beholder de gamle. En skins-runde uten skins teller ikke lenger som seier. Ender alle på null, står det «Ingen vinner». En blind runde avsløres så snart den er avsluttet.
- Et slag som ikke kom fram, står nå som ikke lagret til det er sendt, også når du fjerner varselet.
- Utkastet i veiviseren husker «Gjenta hver uke», og det blir liggende til runden faktisk er lagret.
- «Legg til venn på e-post» er nå ett steg: har adressen en konto, får personen en venneforespørsel, og har den ikke, får adressen en invitasjon. Du kan legge noen til i et spill når de har godtatt forespørselen.
- Får du ikke lagret et Wolf-valg, sier meldingen nå hva som gikk galt.
</details>

### 1.246.0 · mandag 16. november 2026

<details>
<summary><strong>Sjeldne slag på Topplista</strong></summary>

[#2259](https://github.com/jdlarssen/golf-app/issues/2259) — Under Topplista står nå «Sjeldne slag»: hver hole-in-one, albatross og eagle i sesongen, med hvem som slo den, hvor og når.
</details>

<details>
<summary><strong>Topplista i appen</strong></summary>

[#2259](https://github.com/jdlarssen/golf-app/issues/2259) — Under Profil finner du nå Topplista: sesongens beste i seire, birdies og runder i hele Tørny, med plassen din og hvor langt det er opp til topp 5.
</details>

<details>
<summary><strong>Sidekonkurransen på hullet i appen</strong></summary>

[#2283](https://github.com/jdlarssen/golf-app/issues/2283) — På et hull med sidekonkurranse melder flighten inn hvem som lå nærmest pinnen eller slo lengst, og i cup hvem som traff greenen. Arrangøren kårer vinneren til slutt.
</details>

<details>
<summary><strong>Innmeldingene fra kampene når du registrerer cupens sidepoeng</strong></summary>

[#2283](https://github.com/jdlarssen/golf-app/issues/2283) — Under hver plass for nærmest pinnen og lengste drive står det kampene har meldt inn, og ved hvert GIR-hull summen per lag med navn. Tallene taster du selv som før.
</details>

<details>
<summary><strong>Sideturneringen på hullet, også på nettsiden</strong></summary>

[#2283](https://github.com/jdlarssen/golf-app/issues/2283) — Velg hull for lengste drive og nærmest pinnen når du lager spillet. Flighten melder inn på hullet, og du ser innmeldingene når du kårer vinneren.

↳ /opprett-spill · «Lag et spill»
</details>

<details>
<summary><strong>Hull for sideturneringen i appen</strong></summary>

[#2283](https://github.com/jdlarssen/golf-app/issues/2283) — Når du lager et spill i appen, kan du velge hullet for lengste drive og nærmest pinnen. Når du avslutter, ser du hva flightene har meldt inn før du kårer vinneren.
</details>

<details>
<summary><strong>Oppdater handicapet rett fra spillet</strong></summary>

[#2297](https://github.com/jdlarssen/golf-app/issues/2297) — Er handicapet ditt fire uker gammelt eller mer før en runde, kan du rette det på spillsiden i appen. Dra linjalen eller skriv inn tallet og lagre. Du slipper å gå via profilen.
</details>

<details>
<summary><strong>Velg selv hva som plinger</strong></summary>

[#2315](https://github.com/jdlarssen/golf-app/issues/2315) — Under Profil og Varsler i appen kan du nå slå av pling for scorekort, venner og påmeldinger, og slå på stille tid fra 22 til 07. Rundene dine plinger alltid.
</details>

<details>
<summary><strong>Lagtavla på nettet</strong></summary>

[#2316](https://github.com/jdlarssen/golf-app/issues/2316) — Texas scramble, Ambrose, Florida, lag-stableford, shamble og best ball har fått samme lagtavle på nettet som i appen. Du ser plassen, laget ditt, om dere har klatret og hvordan de siste fem hullene gikk, og stripen «Laget ditt» viser veien videre. I best ball står hull 1–9 mens runden pågår.
</details>

<details>
<summary><strong>Skinspotten i appen</strong></summary>

[#2317](https://github.com/jdlarssen/golf-app/issues/2317) — Spiller dere Skins, viser tavla i appen nå potten øverst og én mynt per hull, akkurat som på nettet.
</details>

<details>
<summary><strong>Skinspotten øverst på tavla</strong></summary>

[#2317](https://github.com/jdlarssen/golf-app/issues/2317) — Spiller dere Skins, ser du øverst hvor mange skins som står på spill og på hvilket hull, og hull for hull er én mynt per hull med vinnerens initialer.
</details>

<details>
<summary><strong>Klubbens æresbrett</strong></summary>

[#2326](https://github.com/jdlarssen/golf-app/issues/2326) — Klubbsiden viser hvem som har vunnet flest av klubbens runder i år, og hvilken plass du har.

↳ /klubber · «Se klubbene dine»
</details>

<details>
<summary><strong>Klubbsiden viser klubbens neste runder</strong></summary>

[#2326](https://github.com/jdlarssen/golf-app/issues/2326) — Nå kan du melde deg på klubbens runder rett fra klubbsiden. Eier og admin finner forespørsler og invitasjoner bak «Administrer klubben».

↳ /klubber · «Åpne klubbene dine»
</details>

<details>
<summary><strong>Nassau-tavla viser tre kamper i én</strong></summary>

[#2327](https://github.com/jdlarssen/golf-app/issues/2327) — Nassau-tavla viser front 9, back 9 og totalen som tre kort side om side. Du ser hvem som leder hver kamp, hvor du ligger, og om noen kan ta alle tre.
</details>

<details>
<summary><strong>Tavla får plass på klubbens nettside</strong></summary>

[#2330](https://github.com/jdlarssen/golf-app/issues/2330) — Legger du tavla inn på klubbens nettside, ser besøkerne nå et lite kort med de fem beste i slagspill og stableford i stedet for hele tavla. Kortet oppdaterer seg selv, og «Vis alle» åpner resten i en ny fane.
</details>

<details>
<summary><strong>Se hva Tørny lagrer om deg, og hvem som ser det</strong></summary>

[#2332](https://github.com/jdlarssen/golf-app/issues/2332) — I appen åpner «Personvern og konto» nå med «Dine data»: seks rader om hva vi lagrer, hvem av de andre som ser det, og hva administratoren ser.
</details>

<details>
<summary><strong>Last ned dataene dine, rett i appen</strong></summary>

[#2332](https://github.com/jdlarssen/golf-app/issues/2332) — Trykk «Last ned dataene dine» i «Personvern og konto», så åpner telefonen delingsarket med fila. Du kan lagre den i Filer eller sende den videre.
</details>

<details>
<summary><strong>Se hva Tørny lagrer om deg, også på nettsiden</strong></summary>

[#2332](https://github.com/jdlarssen/golf-app/issues/2332) — «Dine data» under Profil viser hva vi lagrer og hvem som ser det, med nedlastingen, personvernerklæringen og sletting samlet på ett sted.

↳ /profile/konto · «Se dataene dine»
</details>

<details>
<summary><strong>Sekretariatet blir en morgenrapport</strong></summary>

[#2345](https://github.com/jdlarssen/golf-app/issues/2345) — Sekretariatet viser nå uka, det som venter på deg og dagens runder. Nøkkeltallene har fått sin egen side.

↳ /admin · «Åpne Sekretariatet»
</details>

<details>
<summary><strong>Se at slagene er trygge, også uten dekning</strong></summary>

[#2348](https://github.com/jdlarssen/golf-app/issues/2348) — På hullsiden i appen viser en liten brikke om slagene er sendt, ligger på telefonen eller ikke ble lagret. Trykk på den, så ser du hull for hull hva som er sendt, og kan sende på nytt med en gang.
</details>

<details>
<summary><strong>Egen side for hver venn i appen</strong></summary>

[#2381](https://github.com/jdlarssen/golf-app/issues/2381) — Trykk på en venn i Venner eller på et navn i ligatabellen, så får du en egen side: hvordan det har gått mellom dere i rundene mot hverandre, og alle rundene dere har spilt sammen. Er dere ikke venner ennå, kan du legge til eller godta derfra.
</details>

<details>
<summary><strong>Huk av hvem som har betalt, rett fra appen</strong></summary>

[#2749](https://github.com/jdlarssen/golf-app/issues/2749) — Under «Arrangør» ser du hvor mange som har betalt startkontingenten. Trykk deg inn på «Hvem har betalt?» for å huke av spillerne og purre dem som mangler.
</details>

<details>
<summary><strong>Sett kontingent og premier når du lager runden i appen</strong></summary>

[#2749](https://github.com/jdlarssen/golf-app/issues/2749) — Nederst i «Sett opp runden» skriver du inn startkontingenten, Vipps-nummeret eller betalingslenka, og premiene med sponsor. Spillerne ser det på spillets side.
</details>

<details>
<summary><strong>Kontingent og premiebord i appen</strong></summary>

[#2749](https://github.com/jdlarssen/golf-app/issues/2749) — Før runden ser du i appen hva den koster. Betal med lenka arrangøren har lagt inn, eller kopier Vipps-nummeret. Premiebordet ligger rett under, og et trykk åpner det.
</details>

<details>
<summary><strong>Lag en klubbturnering i appen</strong></summary>

[#2753](https://github.com/jdlarssen/golf-app/issues/2753) — Er du eier eller admin i en klubb, kan du nå lage en klubbturnering i appen. Velg klubben og hvem som skal spille, eller la lista stå tom, så melder medlemmene seg på selv.
</details>

<details>
<summary><strong>Klubbturneringene dine på Hjem i appen</strong></summary>

[#2753](https://github.com/jdlarssen/golf-app/issues/2753) — Er du medlem av en klubb, ser du nå klubbens kommende turneringer på Hjem i appen og melder deg på derfra.
</details>

<details>
<summary><strong>Texas scramble, Ambrose, Florida og shamble i appen</strong></summary>

[#2753](https://github.com/jdlarssen/golf-app/issues/2753) — Appen kan nå lage runder i Texas scramble, Ambrose, Florida Scramble og shamble eller Champagne Scramble, med lagstørrelse og lag-handicap som på nettet.
</details>

<details>
<summary><strong>Slagspill og Patsome i appen</strong></summary>

[#2753](https://github.com/jdlarssen/golf-app/issues/2753) — Du kan nå lage en runde i slagspill eller Patsome rett i appen, både som kompisrunde og klubbturnering.
</details>

<details>
<summary><strong>Velg hva slags arrangement når du lager en runde i appen</strong></summary>

[#2753](https://github.com/jdlarssen/golf-app/issues/2753) — «Opprett spill» i appen spør nå først om det er en kompisrunde eller en cup, og cupen lager du derfra.
</details>

<details>
<summary><strong>Nassau hull for hull i appen</strong></summary>

[#2755](https://github.com/jdlarssen/golf-app/issues/2755) — Etter en Nassau-runde ser du hvem som vant hvert hull, og hvor vinneren av hver kamp tok ledelsen for godt.
</details>

<details>
<summary><strong>Lag Nassau-runder i appen</strong></summary>

[#2755](https://github.com/jdlarssen/golf-app/issues/2755) — Du kan nå opprette en Nassau-runde i appen. Du velger om handicap eller brutto avgjør hver av de tre kampene, og så spilles runden som på nettet.
</details>

<details>
<summary><strong>Nassau-tavla i appen</strong></summary>

[#2755](https://github.com/jdlarssen/golf-app/issues/2755) — Spiller dere Nassau, viser tavla i appen nå tre kamper side om side: front 9, back 9 og totalt. Du ser hvem som leder hver kamp og hvor du selv ligger, og et trykk på en kamp viser hele lista.
</details>

<details>
<summary><strong>Vennene får høre om eaglen din</strong></summary>

[#2800](https://github.com/jdlarssen/golf-app/issues/2800) — Slår du eagle, albatross eller hole-in-one, får vennene dine beskjed når runden er avsluttet. I en ligarunde får alle i ligaen vite det også.

↳ /profile/venner · «Se vennene dine»
</details>

<details>
<summary><strong>Ekte navn i stedet for kallenavn</strong></summary>

[#2813](https://github.com/jdlarssen/golf-app/issues/2813) — Nå ser du ekte navn i ligatabellen, på scorekortet og ellers i Tørny, også for dem som har kallenavn. Kallenavnet står fortsatt på profilen.
</details>

<details>
<summary><strong>Scorekortet bak hvert resultat i sesongtabellen</strong></summary>

[#2815](https://github.com/jdlarssen/golf-app/issues/2815) — Trykk på et runderesultat i sesongtabellen, så ser du kortet til spilleren for den runden, med slag, netto eller poeng per hull og spillehandicapet.
</details>

<details>
<summary><strong>Be om plass i en full runde i appen, og trekk forespørselen</strong></summary>

[#2837](https://github.com/jdlarssen/golf-app/issues/2837) — Er runden full, viser påmeldingen i appen plassene og «Be om plass». Har du sendt en forespørsel, kan du trekke den igjen med «Trekk forespørselen».
</details>

<details>
<summary><strong>Be om plass når en åpen runde er full</strong></summary>

[#2837](https://github.com/jdlarssen/golf-app/issues/2837) — Er en åpen runde full, sender du arrangøren en forespørsel fra påmeldingssiden i stedet for å bli stoppet av «Spillet er fullt».
</details>

<details>
<summary><strong>Terminlista i appen</strong></summary>

[#2838](https://github.com/jdlarssen/golf-app/issues/2838) — Du kan nå finne åpne runder i appen. «Finn turneringer» på Hjem viser dem dag for dag, med «Denne helga» og «Klubben min». Trykk på en runde for å melde deg på.

↳ /finn-turneringer · «Finn en runde»
</details>

<details>
<summary><strong>Klubbligaer du kan melde deg på, står på Hjem</strong></summary>

[#2839](https://github.com/jdlarssen/golf-app/issues/2839) — Klubbligaer du kan melde deg på, står nå under Klubbturneringer på Hjem. Trykk på en for å åpne den og bli med.
</details>

<details>
<summary><strong>Egen skjerm når du melder deg av klubbligaen</strong></summary>

[#2839](https://github.com/jdlarssen/golf-app/issues/2839) — Melder du deg av en klubbliga i appen, får du først en egen skjerm der du bekrefter. Har du allerede spilt en runde, sier den fra og ber deg kontakte klubb-admin.
</details>

<details>
<summary><strong>Meld deg på og av klubbligaen i appen</strong></summary>

[#2839](https://github.com/jdlarssen/golf-app/issues/2839) — Er du medlem i en klubb, kan du melde deg på klubbens liga før den starter, og melde deg av igjen før du har spilt en runde. Det gjør du nå rett fra ligasiden i appen.
</details>

<details>
<summary><strong>Bare venner på laget</strong></summary>

[#2840](https://github.com/jdlarssen/golf-app/issues/2840) — Når du melder på et lag, velger du nå medspillerne blant vennene dine.

↳ /profile/venner · «Se vennene dine»
</details>

<details>
<summary><strong>Meld på laget ditt i appen</strong></summary>

[#2840](https://github.com/jdlarssen/golf-app/issues/2840) — Du kan nå melde på et lag i appen: velg vennene dine, og de svarer med ett trykk.
</details>

<details>
<summary><strong>Lagsiden i appen</strong></summary>

[#2840](https://github.com/jdlarssen/golf-app/issues/2840) — Kapteinen ser laget sitt i appen, sender invitasjonen på nytt, bytter medspillere og gir bort kapteinsrollen.
</details>

<details>
<summary><strong>Nytt lagskjema og lagside på nettet</strong></summary>

[#2840](https://github.com/jdlarssen/golf-app/issues/2840) — På nettsiden velger du nå lagkameratene fra vennelista og ser laget som en rad med skiver, og på lagsiden bytter du ut eller legger til en venn med ett klikk.
</details>

<details>
<summary><strong>Påmelding når du lager en runde i appen</strong></summary>

[#2840](https://github.com/jdlarssen/golf-app/issues/2840) — Lager du en kompisrunde i appen, kan spillerne nå melde seg på selv, enten rett inn eller etter at du har sagt ja. I lagformatene kan de melde på et helt lag. Da melder du på ditt eget lag fra runden når den er publisert.
</details>

<details>
<summary><strong>Lås appen med Face ID</strong></summary>

[#2841](https://github.com/jdlarssen/golf-app/issues/2841) — Du kan nå låse Tørny-appen med Face ID, Touch ID eller fingeravtrykk. Slå på låsen under Profil, Personvern og konto, så spør appen når du åpner den.
</details>

<details>
<summary><strong>Legg til venn fra ligatabellen</strong></summary>

[#2878](https://github.com/jdlarssen/golf-app/issues/2878) — Trykk på et navn i ligatabellen i appen, så åpnes et lite ark med handicap og runder dere har spilt sammen. Der kan du sende en venneforespørsel eller godta den du har fått.
</details>

<details>
<summary><strong>Æreslista med hver hole-in-one og albatross i Tørny</strong></summary>

[#2894](https://github.com/jdlarssen/golf-app/issues/2894) — I appen finner du nå Æreslista: hver hole-in-one og albatross i Tørny, alle år. Et nytt slag står som banner på Hjem i en uke, og du åpner lista fra banneret eller fra kortet «Sjeldne slag» på Topplista.
</details>

<details>
<summary><strong>Du bestemmer om de sjeldne slagene dine vises for alle</strong></summary>

[#2894](https://github.com/jdlarssen/golf-app/issues/2894) — Under Profil, Personvern og konto kan du nå slå av «Del sjeldne slag med alle». Da står ikke slagene dine i «Sjeldne slag» på Topplista, men vennene og ligaen får fortsatt vite det.
</details>

<details>
<summary>16 rettinger</summary>

- [#2259](https://github.com/jdlarssen/golf-app/issues/2259) — Toppliste-kortet på Hjem og sida bak det er borte fra nettsiden, fordi Topplista nå ligger i appen under Profil. Den gamle adressen sender deg til Hjem.
- [#2332](https://github.com/jdlarssen/golf-app/issues/2332) — Fila du laster ned fra profilen har nå også handicaphistorikken, varslene, reaksjonene, AI-svaret, Kavalkaden og ideene dine.
- [#2332](https://github.com/jdlarssen/golf-app/issues/2332) — Pila øverst på personvernerklæringen, siden om sletting, ligaen, cupen, Kavalkaden og påmeldingen tar deg nå tilbake til siden du kom fra, også når du åpnet Tørny fra hjemskjermen.
- [#2561](https://github.com/jdlarssen/golf-app/issues/2561) — Premiebordet i appen sier nå at arrangøren deler ut premiene og at Tørny ikke står bak konkurransen.
- [#2755](https://github.com/jdlarssen/golf-app/issues/2755) — Skins-myntene synes nå om natten. Mynten til den som vant hullet, er lysegrønn med mørke initialer.
- [#2814](https://github.com/jdlarssen/golf-app/issues/2814) — Sender markøren kortet ditt tilbake i en simulatorliga, går det til samme markør når du har rettet det, og arrangøren kan godkjenne hvis dere er uenige.
- [#2814](https://github.com/jdlarssen/golf-app/issues/2814) — Åpner arrangøren et kort igjen i en simulatorliga, går det til samme markør når du sender det inn, og det blir ikke godkjent av seg selv.
- [#2814](https://github.com/jdlarssen/golf-app/issues/2814) — I en simulatorliga blir du markør for kortene du har ført for flighten, og kameratene kan velges som markør for ditt eget kort.
- [#2829](https://github.com/jdlarssen/golf-app/issues/2829) — Markørkortet og rundestarten blir ikke liggende dobbelt når du åpner dem fra ligaen, så tilbake-knappen tar deg dit du kom fra.
- [#2829](https://github.com/jdlarssen/golf-app/issues/2829) — Kortet bak et resultat i ligatabellen viser nå netto nederst, også i stableford, akkurat som ditt eget kort.
- [#2840](https://github.com/jdlarssen/golf-app/issues/2840) — Lager du en runde med lagpåmelding, står du ikke lenger på spillerlista fra start, så du kan melde på ditt eget lag.
- [#2840](https://github.com/jdlarssen/golf-app/issues/2840) — Når du har meldt på laget ditt på nettet, sier påmeldingssiden at laget er påmeldt, og «Gå til laget» tar deg rett til lagsiden.
- [#2850](https://github.com/jdlarssen/golf-app/issues/2850) — En ligarunde med flere i flighten viser nå «Godkjent» og poengene dine, ikke «2. plass av 2» eller «Du vant». Plassen din står på ligasiden.
- [#2880](https://github.com/jdlarssen/golf-app/issues/2880) — Netto eller brutto for handicap-andelen (Stableford m.fl.) og for lag-handicap i scramble står nå som to kort i appen, ikke som små knapper.
- [#2880](https://github.com/jdlarssen/golf-app/issues/2880) — Når du lager en Wolf- eller Skins-runde i appen, velger du nå mellom «Med handicap (netto)» og «Brutto» på to store kort, som for Nassau. Wolf forklarer også at rotasjonen trekkes når runden starter.
- [#2894](https://github.com/jdlarssen/golf-app/issues/2894) — En slettet konto står ikke lenger på Topplista, verken i seire, birdies, runder eller «Sjeldne slag».
</details>

### 1.245.0 · mandag 9. november 2026

<details>
<summary><strong>Knappen «Åpne i appen» på nettsiden</strong></summary>

[#2748](https://github.com/jdlarssen/golf-app/issues/2748) — Kommer du til nettsiden fra en lenke, for eksempel i Messenger eller Gmail, kan du nå trykke «Åpne i appen».
</details>

<details>
<summary><strong>Lenkene åpner appen på iPhone</strong></summary>

[#2748](https://github.com/jdlarssen/golf-app/issues/2748) — Ligalenka, invitasjonen, e-postene om en runde, påmeldingslenka og cup-lenka åpner nå appen på iPhone, hvis du har den.
</details>

<details>
<summary><strong>Patsome i appen</strong></summary>

[#2751](https://github.com/jdlarssen/golf-app/issues/2751) — Du kan nå føre Patsome hull for hull i appen, også uten nett, og se alle lagene side om side på tavla. I Patsome og foursomes velger dere hvem som slår ut rett på hullet, også uten dekning.
</details>

<details>
<summary><strong>Lag en cup i appen, fra lagfordeling til start</strong></summary>

[#2752](https://github.com/jdlarssen/golf-app/issues/2752) — Fordel spillerne på lag, se forslaget til kamper og bytt spillere før du oppretter dem, også for en delt cup-dag. Så starter du cupen fra cup-rommet. Døra til en ny cup står på Hjem.
</details>

<details>
<summary><strong>Kapteinene tar ut lagene i appen</strong></summary>

[#2752](https://github.com/jdlarssen/golf-app/issues/2752) — Arrangøren setter lag og kaptein i spillerlista og åpner øktene. Hver kaptein tar ut laget sitt i hemmelighet, og kampene kommer når begge har levert.
</details>

<details>
<summary><strong>Sett opp cupen i appen, og bli med fra cup-lenka</strong></summary>

[#2752](https://github.com/jdlarssen/golf-app/issues/2752) — Fortsett oppsettet av en cup fra appen: bane, tid, format, sidepoeng og spillere, med lenka du deler. Vennene dine melder seg på og av fra lenka. Trykk på varselet om en påmelding, så åpnes spillerlista.
</details>

<details>
<summary><strong>Slett et cup-utkast i appen</strong></summary>

[#2752](https://github.com/jdlarssen/golf-app/issues/2752) — Et utkast du ikke vil ha, sletter du fra cup-rommet. Både cupen og en økt i uttaket har nå egen bekreftelse.
</details>

<details>
<summary><strong>Reager på tavla i appen</strong></summary>

[#2754](https://github.com/jdlarssen/golf-app/issues/2754) — Du kan nå gi og fjerne reaksjoner på radene på tavla i appen, både under og etter runden. Trykk på en rad, så blir stripa nederst til de seks reaksjonene, og hele tavla står synlig mens du velger.
</details>

<details>
<summary><strong>Resultatet etter runden i appen</strong></summary>

[#2756](https://github.com/jdlarssen/golf-app/issues/2756) — Når runden er ferdig, sier appen hvem som vant øverst på tavla, med medaljer på de tre beste. «Del resultat» sender resultatkortet til gruppechatten, også uten nett.
</details>

<details>
<summary><strong>Legg inn en ny bane i appen</strong></summary>

[#2757](https://github.com/jdlarssen/golf-app/issues/2757) — Finner du ikke banen når du setter opp en runde i appen, kan du nå legge den inn der, med hull, par, indeks og tee-er, og komme rett tilbake med banen valgt.
</details>

<details>
<summary><strong>Appen spør om varsler</strong></summary>

[#2758](https://github.com/jdlarssen/golf-app/issues/2758) — Appen spør én gang om du vil ha varsler, med et kort øverst på Hjem. Bryteren under Profil står som før.
</details>

<details>
<summary><strong>Varsler på Android</strong></summary>

[#2758](https://github.com/jdlarssen/golf-app/issues/2758) — Android-appen gir deg nå de samme varslene som iPhone-appen. Slå dem på under Profil, Varsler og tema.
</details>

<details>
<summary><strong>Innboksen er i appen</strong></summary>

[#2759](https://github.com/jdlarssen/golf-app/issues/2759) — Du finner nå varslene dine i appen, på iPhone og Android. Konvolutten øverst på Hjem viser hvor mange som er uleste, og det som venter på deg, står samlet øverst. Et trykk på et varsel, også på push, tar deg rett dit det gjelder.
</details>

<details>
<summary><strong>En sak står til den er gjort</strong></summary>

[#2759](https://github.com/jdlarssen/golf-app/issues/2759) — En sak under «Krever handling» står nå til den er gjort, i appen og på nett. Å åpne den eller trykke «Marker alt lest» tar den ikke ut.

↳ /innboks · «Åpne innboksen»
</details>

<details>
<summary>1 retting</summary>

- [#2757](https://github.com/jdlarssen/golf-app/issues/2757) — Går du tilbake mens profilen lagres eller en lenke laster, blir «Nytt spill» stående på samme steg.
</details>

### 1.244.0 · mandag 2. november 2026

<details>
<summary><strong>Wolf: gangen i hullet og catch-up på de siste hullene</strong></summary>

[#2314](https://github.com/jdlarssen/golf-app/issues/2314) — Ulvens kort sier nå hvordan hullet går, appen viser hvem som er ulv på de neste hullene, og i nye spill blir den som ligger sist, ulv på de siste hullene bare når den ligger langt nok bak.

↳ /spillformater/wolf · «Se reglene for Wolf»
</details>

<details>
<summary><strong>Spillerregisteret viser hvem som spiller</strong></summary>

[#2346](https://github.com/jdlarssen/golf-app/issues/2346) — Spillerlisten viser nå hvor mange runder hver spiller har og når de spilte sist, med filter for dem som har spilt i år og for gjester. Ventende invitasjoner viser hvor langt mottakeren har kommet, og «+ Inviter en spiller» ligger fast nederst.

↳ /admin/spillere · «Åpne spillerlista»
</details>

<details>
<summary><strong>Rekkefølgen på spillformatene</strong></summary>

[#2347](https://github.com/jdlarssen/golf-app/issues/2347) — Format-styring viser steg 2 slik arrangøren ser det, og med pilene flytter du et format opp eller ned.

↳ /admin/formats · «Ordne formatene»
</details>

<details>
<summary><strong>Ny runde som sist med ett trykk</strong></summary>

[#2446](https://github.com/jdlarssen/golf-app/issues/2446) — Når du lager en ny runde, står forrige runde øverst med bane, tee, format og gjengen. Trykk «Bruk samme oppsett», så er alt fylt inn med lørdag kl. 09:00 som ny tid, og du står klar til å publisere.

↳ /opprett-spill · «Sett opp neste runde»
</details>

<details>
<summary><strong>Velg påmelding før du bygger spillerlista</strong></summary>

[#2447](https://github.com/jdlarssen/golf-app/issues/2447) — Når du lager et spill, velger du først hvordan spillerne kommer med: du velger dem selv, de ber om plass, eller påmeldingen er åpen. Velger du påmelding, går du rett til «Klar?» uten å velge noen, også i en best ball-runde der du står på lista alene.

↳ /opprett-spill · «Lag et spill»
</details>

<details>
<summary><strong>Banene du spilte sist står øverst når du lager et spill</strong></summary>

[#2448](https://github.com/jdlarssen/golf-app/issues/2448) — På «Hvor og når?» står de to banene du spilte sist som kort, med hvor mange runder du har spilt der i høst. Teen har egne knapper med farge, og dag og klokkeslett velger du med ett trykk. Da slipper du å lete i lista og stille hjulet.

↳ /opprett-spill · «Lag et spill»
</details>

<details>
<summary><strong>Valgt spillform blir én linje</strong></summary>

[#2454](https://github.com/jdlarssen/golf-app/issues/2454) — Når du har valgt spillform i «Nytt spill», krymper lista til én linje med navnet, regelen i en setning og «Bytt». Oppsettet for formatet står rett under, så du slipper å rulle forbi formatene du ikke valgte.

↳ /opprett-spill · «Lag et spill»
</details>

<details>
<summary><strong>Innstillingene på «Klar?» som korte rader</strong></summary>

[#2457](https://github.com/jdlarssen/golf-app/issues/2457) — På siste steg i «Nytt spill» står handicap, startkontingent, synlighet og sideturnering som korte rader med verdien som er satt. Du ser at handicapet er 100 % uten å åpne noe, og «Endre» åpner et ark med bare den raden. Premiebordet er lukket til du åpner det, i veiviseren og i «Rediger spill».

↳ /opprett-spill · «Lag et spill»
</details>

<details>
<summary><strong>Kvittering når spillet er publisert</strong></summary>

[#2458](https://github.com/jdlarssen/golf-app/issues/2458) — Når du publiserer et spill, ser du hvem som har fått invitasjonen. Derfra kan du dele lenka i gruppechatten, legge runden i kalenderen eller gå rett til spillet.
</details>

<details>
<summary><strong>Nytt spill lagres av seg selv</strong></summary>

[#2459](https://github.com/jdlarssen/golf-app/issues/2459) — Veiviseren lagrer oppsettet mens du fyller ut. På Hjem står det under «Fortsett der du slapp», også i morgen og i en ny fane på samme telefon.

↳ /opprett-spill · «Start et spill»
</details>

<details>
<summary><strong>«Nå» når gjengen står på første tee</strong></summary>

[#2463](https://github.com/jdlarssen/golf-app/issues/2463) — Står dere på banen, velger du «Nå» under tee-off. Tiden settes når du publiserer, så du kan bruke så lang tid du vil på spillere og lag, og runden starter med en gang. Lørdag er ikke lenger eget valg blant dagene, men lørdag kl. 09:00 står fortsatt som forslag under «Annen dag».

↳ /opprett-spill · «Lag et spill»
</details>

<details>
<summary><strong>Flytt runden, og gjengen får beskjed</strong></summary>

[#2480](https://github.com/jdlarssen/golf-app/issues/2480) — Flytter du en planlagt runde til en ny dag eller tid, får alle på lista et varsel med den nye tiden. Velg «Flytt runden» på spillets side, eller endre tee-off i «Rediger».
</details>

<details>
<summary><strong>Avlys runden, og gjengen får beskjed</strong></summary>

[#2481](https://github.com/jdlarssen/golf-app/issues/2481) — Avlyser du en planlagt runde, får spillerne beskjed i innboksen og på e-post, med en hilsen fra deg hvis du vil.
</details>

<details>
<summary><strong>Skriv inn 9-hullsbanen én gang</strong></summary>

[#2484](https://github.com/jdlarssen/golf-app/issues/2484) — Har banen 9 hull som spilles to ganger, skriver du hullene én gang med begge indeksene fra scorekortet. Tørny lagrer dem som 18 hull.

↳ /opprett-bane · «Legg til en bane»
</details>

<details>
<summary><strong>«Finnes banen alt?» når du legger til en bane</strong></summary>

[#2485](https://github.com/jdlarssen/golf-app/issues/2485) — Skriver du navnet på en ny bane, viser Tørny baner som ligner. Da kan du bruke den som finnes, i stedet for å legge den inn en gang til.

↳ /opprett-bane · «Legg til en bane»
</details>

<details>
<summary><strong>Tee-ene som brikker og én slope-tabell</strong></summary>

[#2486](https://github.com/jdlarssen/golf-app/issues/2486) — Når du legger inn en bane, velger du tee-ene med fargebrikker og skriver slope og CR fra scorekortet rett inn i én tabell.

↳ /opprett-bane · «Legg til en bane»
</details>

<details>
<summary><strong>Gjestene følger kapteinen</strong></summary>

[#2607](https://github.com/jdlarssen/golf-app/issues/2607) — Trekker du deg som kaptein, eller fjerner arrangøren deg, går gjestene du meldte på også, og du ser navnene før du bekrefter. En gjest kan ikke bli kaptein.
</details>

<details>
<summary><strong>Ta med en gjest på runden</strong></summary>

[#2607](https://github.com/jdlarssen/golf-app/issues/2607) — Er du med i en runde med åpen påmelding eller godkjenning, kan du nå ta med én gjest uten konto. Trekker du deg, går gjesten også.
</details>

<details>
<summary><strong>Liga med redusert handicap</strong></summary>

[#2660](https://github.com/jdlarssen/golf-app/issues/2660) — Når du lager en liga, velger du hvor mye av handicapen som teller, og om slagene skal ha et tak. En simulatorliga starter på 75 % og maks 32 slag, en vanlig liga på 95 %.

↳ /admin/liga/new · «Lag en liga»
</details>

<details>
<summary><strong>Markøren godkjenner runden i simulatorligaen</strong></summary>

[#2661](https://github.com/jdlarssen/golf-app/issues/2661) — I en simulatorliga velger du en markør fra ligaen når du leverer kortet. Markøren får beskjed og godkjenner runden. Først da teller den i tabellen.
</details>

<details>
<summary><strong>Del ligaen med én lenke</strong></summary>

[#2662](https://github.com/jdlarssen/golf-app/issues/2662) — Del lenken til ligaen, så lager folk konto og blir med selv. De får en kort intro til hvordan ligaen funker, og kan sende lenken videre.

↳ /admin/liga · «Åpne ligaene»
</details>

<details>
<summary><strong>Simulatorligaen sier hva du skal stille inn før start</strong></summary>

[#2666](https://github.com/jdlarssen/golf-app/issues/2666) — Før du starter en runde i en simulatorliga, viser appen bane, tee og alle innstillingene du skal sette i Trackman, og «Start runden» venter til du har krysset av for at det er gjort. Varselet når en runde åpner nevner bane og tee, og et trykk tar deg rett til startsiden. Lange lister med medspillere og markør har fått søk.
</details>

<details>
<summary><strong>Sjekkliste for Trackman i simulatorligaen i appen</strong></summary>

[#2675](https://github.com/jdlarssen/golf-app/issues/2675) — Før du starter en runde i en simulatorliga, viser appen bane, tee og alle innstillingene du skal sette i Trackman, og «Start runden» venter til du har krysset av for at det er gjort. Lange lister med medspillere og markør har fått søk, og et trykk på varselet om en åpen runde tar deg rett til startsiden.
</details>

<details>
<summary><strong>Meld deg på rett fra lenka</strong></summary>

[#2748](https://github.com/jdlarssen/golf-app/issues/2748) — Lenka og QR-koden arrangøren deler, kan nå åpne appen. Der ser du runden, og du melder deg på eller ber om plass med ett trykk. Lag og valg av side gjør du fortsatt på nettsiden.
</details>

<details>
<summary><strong>Invitasjonen og e-postene åpner runden</strong></summary>

[#2748](https://github.com/jdlarssen/golf-app/issues/2748) — Invitasjonen og e-postene om en runde kan nå åpne appen, og du havner samme sted som når du trykker på varselet. Uten appen åpner de nettsiden som før.
</details>

<details>
<summary><strong>Bli med i ligaen rett fra lenka</strong></summary>

[#2748](https://github.com/jdlarssen/golf-app/issues/2748) — Ligalenka kan nå åpne appen. Der ser du ligaen, og ett trykk er nok for å bli med. Fra ligasiden deler du lenka videre.
</details>

<details>
<summary><strong>Velg flight selv i appen</strong></summary>

[#2750](https://github.com/jdlarssen/golf-app/issues/2750) — Nå velger og bytter du flight selv rett under startbilletten i appen, fram til runden starter.
</details>

<details>
<summary><strong>Cupen i appen</strong></summary>

[#2752](https://github.com/jdlarssen/golf-app/issues/2752) — Følg cupene dine i appen: hvor mange matcher som er spilt, med dine egne kamper øverst. Når arrangøren avslutter cupen, står resultatet samme sted.
</details>

<details>
<summary><strong>Delte cup-dager kan spilles i appen</strong></summary>

[#2752](https://github.com/jdlarssen/golf-app/issues/2752) — Du kan nå føre en delt cup-dag i appen, også uten nett. Fra hull 9 går du rett videre til hull 10, og du leverer én gang for hele runden. Singlene som henter slagene fra en annen kamp, viser stillingen i appen, med en knapp til kampen der du fører.
</details>

<details>
<summary><strong>Sidepoeng og avslutning av cupen, i appen</strong></summary>

[#2752](https://github.com/jdlarssen/golf-app/issues/2752) — Registrer sidepoeng, avslutt én kamp eller hele cupen fra appen. Hjem viser de tre siste ferdige cupene, og i cupen kan du åpne tavla til andres ferdige kamper.
</details>

<details>
<summary><strong>Trekk og bytte i cupen, i appen</strong></summary>

[#2752](https://github.com/jdlarssen/golf-app/issues/2752) — Styr cupen fra appen: trekk en spiller og angre, velg om makkeren spiller alene, og bytt spiller i en kamp. Som spiller kan du trekke deg selv, og du ser hva som skjer med kampene før du trykker.
</details>

<details>
<summary>41 rettinger</summary>

- [#1378](https://github.com/jdlarssen/golf-app/issues/1378) — I appen er den åpne runden i ligatabellen markert med en prikk, og de som ikke er rangert, står samlet under egne overskrifter.
- [#1378](https://github.com/jdlarssen/golf-app/issues/1378) — Ligatabellen har tynne skillelinjer mellom radene, uten linje ved overskriftene for dem som ikke er rangert.
- [#1378](https://github.com/jdlarssen/golf-app/issues/1378) — Ligatabellen viser nå totalen rett etter spillernavnet, så du slipper å rulle sidelengs for å finne den. Den åpne runden er markert med en prikk, og de som ikke er rangert, står samlet under egne overskrifter.
- [#2664](https://github.com/jdlarssen/golf-app/issues/2664) — Når du velger bane på en liga-runde, vises tee-ene for banen med en gang, uten at du må lagre først.
- [#2688](https://github.com/jdlarssen/golf-app/issues/2688) — Ligarunden heter nå «Vinterliga – Runde 1», og den som starter en simulatorliga-flight får ikke lenger arrangørknapper. Markøren ser ventende kort på Hjem, banen står på hver runde, og «Neste hull» tar deg videre.
- [#2700](https://github.com/jdlarssen/golf-app/issues/2700) — Premiebordet og tavlene viser den tegnede medaljen i gull, sølv og bronse i stedet for medalje-emoji.
- [#2700](https://github.com/jdlarssen/golf-app/issues/2700) — Bekreftelser og knapper står nå uten ✓, og et vunnet spill sier bare «Du vant». Juletreet foran Kavalkaden er borte.
- [#2709](https://github.com/jdlarssen/golf-app/issues/2709) — I appen ser veiviseren for nytt spill, venne-arket, de enkle tavlene og kontosidene ut som resten: skoggrønn ramme rundt det du velger, Tørnys egne brytere, samme overskrifter og hjørner, og venne-arket blir mørkt om kvelden.
- [#2709](https://github.com/jdlarssen/golf-app/issues/2709) — Profilen sier fra om gammelt handicap én gang, under navnet, i stedet for to ganger.
- [#2709](https://github.com/jdlarssen/golf-app/issues/2709) — Fire små steder på nettsiden har fått halvfet skrift som resten av Tørny, og «Ikke klar ennå» på ligasiden står ikke lenger i kursiv.
- [#2709](https://github.com/jdlarssen/golf-app/issues/2709) — Knapper og varsler står uten emoji, og korte bekreftelser som «Kopiert» står uten utropstegn. «1 seier», «1 spiller» og «1 tee» står nå i entall, i appen og på nettsiden.
- [#2712](https://github.com/jdlarssen/golf-app/issues/2712) — Etter en ligarunde du spilte alene, viser Hjem, Rundedagboka og innboksen nå «Godkjent» der det før sto «Du vant» eller «1. plass av 1». I en simulatorliga står det «Venter på markøren» mens kortet venter.
- [#2712](https://github.com/jdlarssen/golf-app/issues/2712) — I en simulatorliga kan du ikke lenger trekke deg fra runden etter at du har levert kortet, så hver runde har ett forsøk.
- [#2712](https://github.com/jdlarssen/golf-app/issues/2712) — En ligarunde du spilte alene, teller ikke lenger som seier i sesongtallene i appen, på statistikksiden eller i Kavalkaden.
- [#2712](https://github.com/jdlarssen/golf-app/issues/2712) — Mailen «Resultatet er klart» gratulerer ikke lenger med seieren etter en ligarunde du spilte alene.
- [#2712](https://github.com/jdlarssen/golf-app/issues/2712) — Når du har levert kortet i en liga, sier spillsiden på nett nå at det venter på markøren.
- [#2712](https://github.com/jdlarssen/golf-app/issues/2712) — I en simulatorliga sier scorekortet nå at det venter på markøren, og at runden teller når markøren har godkjent.
- [#2712](https://github.com/jdlarssen/golf-app/issues/2712) — Etter en ligarunde spilt alene finnes det ingen premieutdeling, og TV-skjermen ber ikke lenger folk se hvem som vant.
- [#2712](https://github.com/jdlarssen/golf-app/issues/2712) — Referatet «Fra pressetribunen» kårer deg ikke lenger til vinner når du spilte ligarunden alene.
- [#2712](https://github.com/jdlarssen/golf-app/issues/2712) — Spiller du med en andel av handicapet, står det nå «Spillehandicap» på spillsiden på nett der det før sto «Banehandicap».
- [#2712](https://github.com/jdlarssen/golf-app/issues/2712) — Spiller du med en andel av handicapet, står det nå «spillehandicap» på scorekortet der det før sto «banehandicap».
- [#2712](https://github.com/jdlarssen/golf-app/issues/2712) — Spiller du en ligarunde alene, viser tavla, «Hull for hull» og scorekortet poengene eller slagene dine uten plass, også mens runden pågår. «1. plass», «Du leder» og ledergullet er borte.
- [#2712](https://github.com/jdlarssen/golf-app/issues/2712) — Etter en ligarunde du spilte alene viser resultattavla og delebildet poengene og «Godkjent». Pallen, konfettien og «vant» er borte, i appen og på nett.
- [#2716](https://github.com/jdlarssen/golf-app/issues/2716) — I appen har bannere, sideturneringen og markørkøen samme hjørner og overskrifter som kortene rundt, og markørens godkjenning viser en ventemarkering mens den laster.
- [#2716](https://github.com/jdlarssen/golf-app/issues/2716) — Hull-for-hull-tavla har samme små overskrifter og hjørner som resten av Tørny, på nettsiden og i appen, og blindrunden i appen ser ut som på nettsiden.
- [#2716](https://github.com/jdlarssen/golf-app/issues/2716) — Arrangøren ser «Venter på godkjenning», og putt-statistikken sier rett ut hvor mange hull som mangler putt, uten «Nesten!».
- [#2719](https://github.com/jdlarssen/golf-app/issues/2719) — Kavalkade-kortet sier «1 runde» og «1 spiller», og cup-generatoren sier «Opprett 1 match».
- [#2719](https://github.com/jdlarssen/golf-app/issues/2719) — Resten av nettsiden har samme mål som de tegnede skjermene: bannere og knapper på hullsiden og ved lagringsfeil, små merker, felt og knapper hos arrangøren og på lagpåmeldingen, overskrifter i cup, liga og klubber, og røde kanter som følger mørk modus.
- [#2719](https://github.com/jdlarssen/golf-app/issues/2719) — Vinnerkortet og pallen på tavlene har gullrammen uten gull-glød, «Leder · 1. plass» står stille når spillet er ferdig, og straffepoeng i ligatabellen er lettere å lese.
- [#2725](https://github.com/jdlarssen/golf-app/issues/2725) — E-postene har Tørnys farger, runde hjørner og pilleknapper, og delingsbildet for Tørny viser ordmerket med ballen på T-en.
- [#2725](https://github.com/jdlarssen/golf-app/issues/2725) — «Hvorfor Tørny» bruker Tørnys tegnede ikoner i stedet for emoji og halvfet i stedet for fet skrift, og delingsbildet for en påmelding sier «Tørny» én gang.
- [#2725](https://github.com/jdlarssen/golf-app/issues/2725) — Titlene øverst på skjermene i appen, som «Personvern og konto» og «Nytt spill», står i halvfet som resten av appen.
- [#2728](https://github.com/jdlarssen/golf-app/issues/2728) — Hjem har datoen som tittel og fornavnet i profilknappen. Rekka og bragdene har tegnede merker i stedet for emoji, innboksen har Tørnys ikoner, og feiringene står uten utropstegn.
- [#2728](https://github.com/jdlarssen/golf-app/issues/2728) — Småoverskriftene i hele Tørny står i vanlig setningsstil i stedet for store, sperrede bokstaver, i appen, på nettsiden, i e-postene og på delingsbildene.
- [#2732](https://github.com/jdlarssen/golf-app/issues/2732) — Knapper og lenker står uten pil, rader som kan åpnes har Tørnys tegnede pil, og topplinja og bunnmenyen er hele flater uten glass. Små tekster har normal sperring, og «1 putt» står i entall.
- [#2735](https://github.com/jdlarssen/golf-app/issues/2735) — Hullsiden viser nå bare brutto når du fører slag. Sirkel og firkant følger slagene dine mot par, og du ser ingen poeng før du åpner tavla.
- [#2738](https://github.com/jdlarssen/golf-app/issues/2738) — Stableford, modifisert stableford og patsome viser poengene dine igjen, ikke «mot par», og rekkefølgen går på poeng hele runden.
- [#2746](https://github.com/jdlarssen/golf-app/issues/2746) — Tilbake i appen tar deg dit du kom fra. Et kort du har levert eller en profil du har lagret, dukker ikke opp igjen, og i «Nytt spill» går tilbake ett steg om gangen.
- [#2746](https://github.com/jdlarssen/golf-app/issues/2746) — Når et skjema på nettet sender deg videre, ligger det ikke lenger bak deg når du går tilbake, og «Nytt spill» tar bare én plass i historikken.
- [#2752](https://github.com/jdlarssen/golf-app/issues/2752) — «Angre» står ikke lenger der et trekk fra spillet ikke kan angres, for eksempel i en matchplay-kamp som har startet.
- [#2752](https://github.com/jdlarssen/golf-app/issues/2752) — Avslutter du en cup før alle har levert, sto det at de som ikke hadde levert, ikke teller. Slagene deres teller, og nå står det.
</details>

### 1.243.0 · mandag 26. oktober 2026

<details>
<summary><strong>Premieutdelingen på storskjermen</strong></summary>

[#2298](https://github.com/jdlarssen/golf-app/issues/2298) — Avslutt spillet og vis pallen på TV-en i klubbhuset. Du snur kortene fra mobilen: sidepremiene, 3. plass, 2. plass og til slutt vinneren.
</details>

<details>
<summary><strong>Rediger spillet del for del</strong></summary>

[#2322](https://github.com/jdlarssen/golf-app/issues/2322) — Når du redigerer et planlagt spill, får du først en oversikt over hele oppsettet. «Endre» åpner bare den delen du vil rette på, og når du har lagret, er du tilbake på oversikten.
</details>

<details>
<summary><strong>Tre spørsmål som finner formatet</strong></summary>

[#2328](https://github.com/jdlarssen/golf-app/issues/2328) — Svar på tre spørsmål øverst på Spillformater, så får dere et forslag til format og kan lage runden rett derfra.

↳ /spillformater · «Finn formatet»
</details>

<details>
<summary><strong>Guidene anbefaler et oppsett</strong></summary>

[#2331](https://github.com/jdlarssen/golf-app/issues/2331) — Guidene for firmagolf, vennegjeng og klubbkveld begynner nå med oppsettet vi anbefaler. Trykk «Bruk dette oppsettet», så står formatet ferdig valgt når du lager spillet.

↳ /arranger-golfturnering/firmagolf · «Se oppsettet»
</details>

<details>
<summary><strong>Appen ber deg oppdatere når versjonen er for gammel</strong></summary>

[#2619](https://github.com/jdlarssen/golf-app/issues/2619) — Er appen din for gammel til å virke mot tjenesten, får du nå beskjed om å oppdatere i butikken, i stedet for at ting slutter å virke uten forklaring.
</details>

<details>
<summary><strong>Bli venn rett i appen</strong></summary>

[#2627](https://github.com/jdlarssen/golf-app/issues/2627) — Fra neste versjon åpner QR-koden på bag-taggen og lenken din Tørny-appen på «Bli venn med …». Er kompisen ikke logget inn, kommer skjermen rett etter innloggingen.
</details>

<details>
<summary><strong>QR-kode på bag-taggen</strong></summary>

[#2627](https://github.com/jdlarssen/golf-app/issues/2627) — Vis bag-taggen i appen til en kompis. Kompisen skanner QR-koden med kameraet, og med ett trykk er dere venner. Trykk på koden for å vise den større.
</details>

<details>
<summary><strong>Historien fra pressetribunen i appen</strong></summary>

[#2632](https://github.com/jdlarssen/golf-app/issues/2632) — Har runden fått en historie fra pressetribunen, viser tavla i appen nå første setning øverst og hele historien nederst. «Resultatet er klart»-varselet tar deg rett dit.
</details>

<details>
<summary><strong>Starten av historien i varselet</strong></summary>

[#2632](https://github.com/jdlarssen/golf-app/issues/2632) — Har runden fått en historie fra pressetribunen, viser «Resultatet er klart»-varselet nå starten på den.
</details>

<details>
<summary><strong>Mindre støy når du fører score</strong></summary>

[#2635](https://github.com/jdlarssen/golf-app/issues/2635) — Tasteknappene sier bare birdie, par eller bogey mot hullets par, og netto står ikke lenger der. Scorekortet tegner maks to sirkler eller firkanter. Over knappene ser du med ett blikk om du får eller mister slag på hullet.
</details>

<details>
<summary><strong>Ligaen i appen</strong></summary>

[#2638](https://github.com/jdlarssen/golf-app/issues/2638) — Fra neste versjon av appen står ligaene dine på Hjem. Der ser du tabellen, rundeinnstillingene og hvem som har spilt, og du starter runden rett fra ligaen, også alene i en simulatorliga.
</details>

<details>
<summary><strong>Ligaen sier fra når runden åpner og før fristen</strong></summary>

[#2638](https://github.com/jdlarssen/golf-app/issues/2638) — Er du med i en liga, får du beskjed når en ny runde åpner. Har du ikke spilt den to døgn før fristen, minner Tørny deg på det.

↳ /innboks · «Se varslene»
</details>

<details>
<summary><strong>Liga på simulator</strong></summary>

[#2638](https://github.com/jdlarssen/golf-app/issues/2638) — Spill ligaen på simulator: hver tar runden når det passer, også alene, og alle spiller med de samme Trackman-innstillingene. Velg netto eller brutto når du setter opp ligaen.
</details>

<details>
<summary>12 rettinger</summary>

- [#1954](https://github.com/jdlarssen/golf-app/issues/1954) — Hullsiden og resten av appen slutter nå over navigasjonslinja på Android og hjemindikatoren på iPhone, så de nederste knappene ikke havner bak systemknappene.
- [#1954](https://github.com/jdlarssen/golf-app/issues/1954) — På Hjem og innloggingen ruller innholdet ikke lenger opp under klokka og batteriet.
- [#1954](https://github.com/jdlarssen/golf-app/issues/1954) — På svak dekning står ikke appen lenger og venter: etter 15 sekunder sier den fra, så du kan prøve igjen. Slagene dine sendes når nettet er tilbake.
- [#2352](https://github.com/jdlarssen/golf-app/issues/2352) — På iPad viser Tørny nå hvordan du legger appen på hjem-skjermen og slår på varsler, slik som på iPhone.
- [#2560](https://github.com/jdlarssen/golf-app/issues/2560) — På Android lover Godkjenn ikke lenger beskjed om et kort som ikke er levert. Der står det at kortet vises her når det er levert.
- [#2560](https://github.com/jdlarssen/golf-app/issues/2560) — På Android heter raden og siden for temaet nå «Tema», og innloggingen gir ikke iPhone-tips.
- [#2560](https://github.com/jdlarssen/golf-app/issues/2560) — Hjem i appen ender nå over hjemindikatoren på iPhone og navigasjonslinja på Android. «Opprett spill» og siste kort havner ikke lenger bak dem.
- [#2561](https://github.com/jdlarssen/golf-app/issues/2561) — Delearket på iPhone kan nå lagre bildet i Bilder, for eksempel bag-taggen din.
- [#2561](https://github.com/jdlarssen/golf-app/issues/2561) — Systemtekstene i appen på iPhone, som delearket og «Lim inn», står nå på norsk i stedet for engelsk.
- [#2625](https://github.com/jdlarssen/golf-app/issues/2625) — Plusstegnet på delekortet vises nå riktig. Før så «+3» ut som et minus med en løs strek under tallet.
- [#2625](https://github.com/jdlarssen/golf-app/issues/2625) — I nye runder med best ball, Texas, Ambrose, Florida og shamble rangerer lagtavla nå lagene etter slag mot par på hullene de har spilt. Et lag som har spilt færre hull, havner ikke lenger øverst når det ligger bak.
- [#2625](https://github.com/jdlarssen/golf-app/issues/2625) — I nye runder med stableford, modifisert stableford, patsome og Nassau rangerer tavla nå spillerne og lagene etter hvordan de ligger an mot par på hullene de har spilt. Har du spilt færre hull enn de andre, havner du ikke lenger bak bare derfor.
</details>

### 1.242.0 · mandag 19. oktober 2026

<details>
<summary><strong>Få med gjengen fra vennesiden</strong></summary>

[#2267](https://github.com/jdlarssen/golf-app/issues/2267) — Vennesiden starter med lenken du deler med gjengen. Under hver venn ser du hvor mange runder dere har spilt sammen, og før du fjerner noen, spør siden om du er sikker.

↳ /profile/venner · «Åpne vennene dine»
</details>

<details>
<summary><strong>Storskjermen: tavla på TV-en i klubbhuset</strong></summary>

[#2275](https://github.com/jdlarssen/golf-app/issues/2275) — Trykk «Vis på storskjerm» når live-følg er på, så får TV-en i baren tavla, siste nytt fra runden og en QR-kode folk kan skanne med mobilen.
</details>

<details>
<summary><strong>Følg én spiller hull for hull på live-lenka</strong></summary>

[#2286](https://github.com/jdlarssen/golf-app/issues/2286) — Trykk på et navn på live-lenka, så ser du plassen, totalen og de siste hullene til den du heier på. Telefonen husker valget til neste gang.
</details>

<details>
<summary><strong>Feilsiden har fått golfdrakt</strong></summary>

[#2287](https://github.com/jdlarssen/golf-app/issues/2287) — Peker en lenke på noe som er borte, ser du nå et hull der ballen har havnet utenfor banen, med knappene «Til Hjem» og «Finn turneringer». Går noe annet galt, ligger ballen ved et tre.
</details>

<details>
<summary><strong>Plasser og søknader på påmeldingssiden</strong></summary>

[#2288](https://github.com/jdlarssen/golf-app/issues/2288), [#2291](https://github.com/jdlarssen/golf-app/issues/2291) — Påmeldingssiden viser hvor mange som er med og hvor mange plasser som står ledige. Hver søknad har eget kort med handicap og tidspunkt, og du stenger påmeldingen rett fra siden.

↳ /admin · «Åpne Klubbhuset»
</details>

<details>
<summary><strong>Startlista: flightene side om side</strong></summary>

[#2289](https://github.com/jdlarssen/golf-app/issues/2289) — Startlista viser flightene som kort med antall spillere og snitthandicap. Du flytter en spiller med to trykk: først spilleren, så flighten.

↳ /admin · «Åpne Klubbhuset»
</details>

<details>
<summary><strong>Oppgjøret som kvittering til gruppechatten</strong></summary>

[#2296](https://github.com/jdlarssen/golf-app/issues/2296) — Spiller dere om kroner, står oppgjøret nå som en kvittering under tavla: hvem som betaler hvem, og sluttsummen. Når runden er ferdig, kopierer du alt til gruppechatten med ett trykk.
</details>

<details>
<summary><strong>Runden oppsummert etter hull 18</strong></summary>

[#2299](https://github.com/jdlarssen/golf-app/issues/2299) — Når du har ført alle hullene i appen, starter scorekortet med runden din: tallene, dagens beste hull og det som svidde, og hvem i flighten som fortsatt mangler et hull.
</details>

<details>
<summary><strong>Resultatkortet i gruppechatten, nytt og stående</strong></summary>

[#2319](https://github.com/jdlarssen/golf-app/issues/2319) — Kortet du deler etter en runde er nå et stående bilde på skoggrønn bakgrunn. Overskriften sier hvem som vant, og under står pallen med de tre beste. Alle som henter kortet ser det samme.
</details>

<details>
<summary><strong>Du bestemmer om AI-en skriver om deg</strong></summary>

[#2561](https://github.com/jdlarssen/golf-app/issues/2561) — Tørny spør én gang om språkmodellen kan ha deg med i rundereferatene og Kavalkaden. Sier du nei, står ikke navnet ditt i nye tekster, og du kan ombestemme deg på profilen når som helst.

↳ /profile · «Åpne profilen»
</details>

<details>
<summary><strong>Slik sletter du kontoen din</strong></summary>

[#2561](https://github.com/jdlarssen/golf-app/issues/2561) — En egen side forteller nå hvordan du sletter kontoen i appen og på nettet, hva som slettes og hva som blir igjen. Siden kan leses uten å logge inn.

↳ /legal/slett-konto · «Les om slettingen»
</details>

<details>
<summary><strong>«Hent appen» på nettsiden</strong></summary>

[#2562](https://github.com/jdlarssen/golf-app/issues/2562) — Den dagen appen er i butikken, slår vi på «Hent appen» på påmeldingen, spillsiden før start, live-tavla og demoen. Samtidig forsvinner tekstene som sier at det ikke finnes noen app.
</details>

<details>
<summary><strong>Lag på 3 og 4 i samme scramble-turnering</strong></summary>

[#2569](https://github.com/jdlarssen/golf-app/issues/2569) — Går ikke lagene opp, eller melder noen forfall i siste liten, kan du spille scramble med lag på 3 og 4. Hvert lag får handicap etter hvor mange som faktisk spiller.

↳ /opprett-spill · «Sett opp en turnering»
</details>

<details>
<summary><strong>Del påmeldingslenka fra «Styr spillere»</strong></summary>

[#2570](https://github.com/jdlarssen/golf-app/issues/2570) — Som arrangør kopierer du nå påmeldingslenka og skriver ut plakaten rett fra «Styr spillere», også uten admin-tilgang.
</details>

<details>
<summary><strong>Handicap-andel i shamble og stopp for runder med bare gjester</strong></summary>

[#2570](https://github.com/jdlarssen/golf-app/issues/2570) — I shamble og champagne scramble velger du nå hvor stor del av handicapet som teller. En runde med bare gjester stopper før publisering, for gjester kan ikke logge inn og føre slag: bli med selv, eller legg til en spiller med konto.

↳ /opprett-spill · «Sett opp en runde»
</details>

<details>
<summary><strong>Godkjenning ett kort om gangen</strong></summary>

[#2577](https://github.com/jdlarssen/golf-app/issues/2577) — Etter runden ser du kortene som venter på deg ett om gangen som det signerte scorekortet, og du kan sende et kort tilbake med en kort grunn, nå også på Android.
</details>

<details>
<summary><strong>Avslutt runden i appen, steg for steg</strong></summary>

[#2578](https://github.com/jdlarssen/golf-app/issues/2578) — Når du avslutter runden i appen, ser du med en gang hva som mangler, kårer vinnerne fra en liste og ser over alt på en egen side før noe låses.
</details>

<details>
<summary><strong>Lagtavla i appen for scramble, shamble, lagstableford og best ball</strong></summary>

[#2579](https://github.com/jdlarssen/golf-app/issues/2579) — Lagformatene har fått sin egen tavle i appen. Hvert lag har et kort med plass, navn og sum, og nederst står laget ditt med en knapp til neste hull. I scramble ser du hva laget slo på siste hull. Best ball viser bare de ni første hullene mens runden pågår, og hvem sin ball som talte. Når spillet er ferdig, står vinnerlaget i gull, med lagets handicap der formatet har det.
</details>

<details>
<summary><strong>Den nye tavla i appen for slagspill og stableford</strong></summary>

[#2579](https://github.com/jdlarssen/golf-app/issues/2579) — Resultater i appen viser tavla mens runden pågår: plass, hull, pil opp eller ned og de siste fem hullene, med din runde nederst og knapp til neste hull. Når spillet er ferdig, står vinneren i gull, og ved likt står det hva som avgjorde.
</details>

<details>
<summary><strong>Tell utslag i scramble og shamble</strong></summary>

[#2580](https://github.com/jdlarssen/golf-app/issues/2580) — Slå på «Hvem sitt utslag» når du setter opp en scramble eller shamble, så trykker laget på hvem sitt utslag de brukte, og ingen kan levere før alle har nok.

↳ /opprett-spill · «Sett opp en turnering»
</details>

<details>
<summary><strong>Hvem sitt utslag i appen</strong></summary>

[#2580](https://github.com/jdlarssen/golf-app/issues/2580) — Trykk på hvem sitt utslag laget brukte rett på hullet i appen, også uten nett. Scorekortet sier fra om noen mangler før kortet kan leveres, og den ferdige lagtavla viser hvor mange ganger hver av dere fikk utslaget sitt brukt.
</details>

<details>
<summary>13 rettinger</summary>

- [#2286](https://github.com/jdlarssen/golf-app/issues/2286) — I en shotgun-runde viser tavla, Hjem-kortet og følg-siden nå neste hull og de siste hullene i den rekkefølgen flighten spiller dem.
- [#2286](https://github.com/jdlarssen/golf-app/issues/2286) — Lista over spillere som har trukket seg, står nå på linje med tavla og har ikke lenger det store innrykket.
- [#2561](https://github.com/jdlarssen/golf-app/issues/2561) — Sletter du kontoen før du har spilt, forsvinner nå også invitasjonene som er sendt til e-postadressen din.
- [#2561](https://github.com/jdlarssen/golf-app/issues/2561) — Appen viser ikke kroner lenger. Pengeoppgjøret og feltet «Kroner per …» i «Opprett spill» finner du på nettsiden, og varselet om startkontingent på iPhone nevner ikke beløpet.
- [#2561](https://github.com/jdlarssen/golf-app/issues/2561) — Personvernerklæringen sier nå at vi teller hvem som deler et kort fra Kavalkaden, og hvorfor, og slettesiden sier at tellingen slettes sammen med kontoen. Personvernerklæringen nevner også rundenavnet og grunnen som skrives når et scorekort sendes tilbake.
- [#2561](https://github.com/jdlarssen/golf-app/issues/2561) — Personvernerklæringen sier nå hva Tørny lagrer når du slår på varsler eller lagrer et punkt ved greenen, hvilket rettslig grunnlag vi bruker, og at du kan klage til Datatilsynet.
- [#2566](https://github.com/jdlarssen/golf-app/issues/2566) — Du kan ikke lenger sette lag-handicapet i scramble høyere enn lagets snitt.
- [#2566](https://github.com/jdlarssen/golf-app/issues/2566) — Redigerer du et scramble-spill, står lag-handicapet nå i prosent av lagets snitt, det samme tallet du skrev da du laget spillet.
- [#2567](https://github.com/jdlarssen/golf-app/issues/2567) — Du kan nå generere matchene i cupen selv om spillerne meldte seg på med lenka. I ligaen kan du starte en runde med medlemmer du aldri har spilt med.
- [#2568](https://github.com/jdlarssen/golf-app/issues/2568) — Når du markerer en idé som bygd, velger du nå linja fra de siste lanseringene i stedet for å få et forslag fra idéteksten.
- [#2568](https://github.com/jdlarssen/golf-app/issues/2568) — Når idéen din blir bygget, sier varselet nå hva som er nytt og tar deg rett dit, og e-postknappen sender deg ikke lenger tilbake til idéskjemaet.
- [#2579](https://github.com/jdlarssen/golf-app/issues/2579) — Best ball-tavla og hull-for-hull-siden sier nå det samme når andre halvdel er skjult: «Vi sees ved hull 18» og hvilke hull som vises når arrangøren avslutter spillet.
- [#2579](https://github.com/jdlarssen/golf-app/issues/2579) — Sideturneringen i appen viser lengste drive og nærmest pinnen med hele navnet til vinneren, også under matchplay-duellen.
</details>

### 1.241.0 · mandag 12. oktober 2026

<details>
<summary><strong>Beskjed til arrangøren når runden kan avsluttes</strong></summary>

[#2203](https://github.com/jdlarssen/golf-app/issues/2203) — Du som arrangerer, får nå beskjed når noen leverer og når alle har levert. Står spillet stille i et døgn, minner Tørny deg på å avslutte det.

↳ /innboks · «Åpne innboksen»
</details>

<details>
<summary><strong>Banesiden ser ut som scorekortet i bagen</strong></summary>

[#2277](https://github.com/jdlarssen/golf-app/issues/2277) — Banesiden viser nå slope og CR øverst. Du bytter tee med ett trykk, og under står par og indeks for ut og inn, som på scorekortet. Ser du en feil, trykker du «Stemmer ikke noe? Si fra».

↳ /baner · «Se banene»
</details>

<details>
<summary><strong>Skriv av scorekortet når du legger inn en bane</strong></summary>

[#2278](https://github.com/jdlarssen/golf-app/issues/2278) — Ny bane skriver du av rett fra scorekortet, ni og ni hull. Trykk på par for å bytte, og kortet sier fra om indekser som mangler.

↳ /opprett-bane · «Legg inn en bane»
</details>

<details>
<summary><strong>Demoen med tavla øverst</strong></summary>

[#2281](https://github.com/jdlarssen/golf-app/issues/2281) — Demoen er tegnet om. Tavla står øverst, du taster slaget med ett trykk og ser plassen din flytte seg med en gang.

↳ /demo · «Prøv demoen»
</details>

<details>
<summary><strong>Klubbhuset er tegnet om</strong></summary>

[#2493](https://github.com/jdlarssen/golf-app/issues/2493) — I Klubbhuset lager du nå en ny runde fra ett kort, med kompisene eller for klubben. Under ser du rundene dine, hvor mange medlemmer klubbene har og når neste runde er, og hvor langt cupene dine har kommet.

↳ /admin · «Åpne Klubbhuset»
</details>

<details>
<summary><strong>Klubbhuset for nye spillere</strong></summary>

[#2494](https://github.com/jdlarssen/golf-app/issues/2494) — Er du ny i Tørny, viser Klubbhuset deg tre veier inn: lag en runde, finn en åpen runde på terminlista når det finnes en, eller få klubben din inn med en invitasjonslenke.

↳ /admin · «Åpne Klubbhuset»
</details>

<details>
<summary>2 rettinger</summary>

- [#2201](https://github.com/jdlarssen/golf-app/issues/2201) — Åpner du et spill, et hull, scorekortet, godkjenningen, tavla, vennelista eller historikken i appen, er varslene der lest. Trykker du på et pushvarsel, blir akkurat det varselet lest.
- [#2203](https://github.com/jdlarssen/golf-app/issues/2203) — Åpner du avslutt-skjermen i appen, er «Alle har levert» og påminnelsen om spillet lest.
</details>

### 1.240.0 · mandag 5. oktober 2026

<details>
<summary><strong>Den som fører, leverer for hele flighten</strong></summary>

[#2200](https://github.com/jdlarssen/golf-app/issues/2200) — Har du ført alle hullene for makkerne dine, leverer du kortene deres og ditt eget med ett trykk. Gjester kan også leveres, og arrangøren ser hvem som leverte.
</details>

<details>
<summary><strong>Påminnelsen går til den som fører</strong></summary>

[#2200](https://github.com/jdlarssen/golf-app/issues/2200) — Et kvarter etter siste hull får den som har ført kortene, én påminnelse om å levere dem, også gjestenes. Ingen trenger å åpne spillet for at den skal komme.
</details>

<details>
<summary><strong>Arrangøren ser leaderboardet under runden</strong></summary>

[#2202](https://github.com/jdlarssen/golf-app/issues/2202) — Arrangerer du et spill uten å spille selv, kan du nå følge leaderboardet og hull for hull mens runden pågår, rett fra spillsiden.

↳ /klubbhuset · «Åpne spillene dine»
</details>

<details>
<summary><strong>Arrangøren starter runden selv</strong></summary>

[#2202](https://github.com/jdlarssen/golf-app/issues/2202) — Arrangerer du et spill, kan du nå starte runden selv med «Start runden nå» på spillsiden.

↳ /klubbhuset · «Åpne spillene dine»
</details>

<details>
<summary><strong>Lag konto rett i appen</strong></summary>

[#2216](https://github.com/jdlarssen/golf-app/issues/2216) — Nye spillere kan lage konto rett i appen: skriv e-posten, tast koden og fyll inn navn og handicap.
</details>

<details>
<summary><strong>Knapperaden på hullet i appen</strong></summary>

[#2252](https://github.com/jdlarssen/golf-app/issues/2252) — Hullsiden i appen har fått knapperaden fra nettsiden. Knappene nederst viser hva scoren gir før du trykker, og ett trykk fører scoren og hopper videre til neste spiller. Vil du rette, trykker du på navnet. Bingo Bango Bongo har kortene som før.
</details>

<details>
<summary><strong>Sollys på hullet i appen</strong></summary>

[#2252](https://github.com/jdlarssen/golf-app/issues/2252) — Står du i sola, trykker du «Sollys» øverst på hullet. Da blir siden hvit og svart med tykke kanter, og hullnummeret og knappene blir større. Det virker også når telefonen står i mørk modus. Telefonen husker valget til du slår det av, og det gjelder bare hullsiden.
</details>

<details>
<summary><strong>Startboden på Hjem i appen</strong></summary>

[#2254](https://github.com/jdlarssen/golf-app/issues/2254) — Øverst på Hjem i appen står nå runden du er midt i, med hullet du skal til, plassen din og knappen «Fortsett på hull 8». Under ligger neste runde som en billett med tid og flight, og forrige runde med plass og brutto.
</details>

<details>
<summary><strong>Ny drakt på spillets side i appen</strong></summary>

[#2255](https://github.com/jdlarssen/golf-app/issues/2255) — Spillets side i appen har fått ny drakt. Starttiden står med store tall, du står først blant avatarene med fornavnene ved siden av, og mens du spiller, står tallet ditt fra tavla ved fremdriften. Er live-følging slått på, deler du lenka med knappen øverst til høyre.
</details>

<details>
<summary><strong>Hull for hull for best ball i appen</strong></summary>

[#2255](https://github.com/jdlarssen/golf-app/issues/2255) — Er best ball-runden ferdig, kan du nå se «Hull for hull» i appen med de samme tallene som på nettsiden: lagets ball på hvert hull og hvem som ga den, summen per ni og hvor mange hull laget vant. Nederst blar du til forrige og neste lag.
</details>

<details>
<summary><strong>Hull for hull for Nines, Round Robin, Acey Deucey og Bingo Bango Bongo i appen</strong></summary>

[#2255](https://github.com/jdlarssen/golf-app/issues/2255) — Er runden ferdig, kan du nå se «Hull for hull» i appen også for Nines, Round Robin, Acey Deucey og Bingo Bango Bongo, med de samme tallene som på nettsiden: potten og plassene i Nines, sidene i Round Robin, ace og deuce i Acey Deucey og hvem som tok bingo, bango og bongo.
</details>

<details>
<summary><strong>Hull for hull i appen</strong></summary>

[#2255](https://github.com/jdlarssen/golf-app/issues/2255) — Når runden er ferdig, kan du trykke «Hull for hull» på spillets side i appen og se stillingen, summen per ni og hvem som vant hvert hull, akkurat som på nettsiden. Foreløpig gjelder det stableford og slagspill, og flere formater kommer.
</details>

<details>
<summary><strong>Hull for hull for Wolf i appen</strong></summary>

[#2255](https://github.com/jdlarssen/golf-app/issues/2255) — Når en Wolf-runde er ferdig, kan du se «Hull for hull» i appen: hvem som var ulv, hva ulven valgte, hvem som vant hullet og hvor mange poeng hver fikk, som på nettsiden.
</details>

<details>
<summary><strong>Legg runden inn i kalenderen fra appen</strong></summary>

[#2255](https://github.com/jdlarssen/golf-app/issues/2255) — Før en planlagt runde kan du nå trykke «Legg til i kalender» på billetten i appen. Telefonens egen kalender åpner seg med spillet, banen og starttiden fylt inn, og du lagrer selv.
</details>

<details>
<summary><strong>«Pågår» på spill som er i gang</strong></summary>

[#2255](https://github.com/jdlarssen/golf-app/issues/2255) — Et spill som er i gang, er nå merket «Pågår» i stedet for «Pågående», både i appen og på nettsiden.
</details>

<details>
<summary><strong>Runde knapper i appen</strong></summary>

[#2255](https://github.com/jdlarssen/golf-app/issues/2255) — De vanlige knappene i appen er nå runde i endene, som på nettsiden.
</details>

<details>
<summary><strong>Spillets side i appen er en startbillett</strong></summary>

[#2255](https://github.com/jdlarssen/golf-app/issues/2255) — Spillets side i appen viser nå alt om runden på én billett: når du starter, flighten eller laget ditt, slagene du får, banen og hvem du spiller med. Under står det du skal gjøre nå, som «Fortsett på hull 8», og flisene Tavla, Scorekort og Regler tar deg videre.
</details>

<details>
<summary><strong>Profilen i appen er en bag-tag</strong></summary>

[#2256](https://github.com/jdlarssen/golf-app/issues/2256) — Profilen i appen åpner nå på bag-taggen din med klubb, handicap og sesongen: runder, beste runde og seire. Under «Varsler og tema» velger du lys eller mørk drakt, eller lar appen følge telefonen.
</details>

<details>
<summary><strong>Del bag-taggen</strong></summary>

[#2256](https://github.com/jdlarssen/golf-app/issues/2256) — Under menyen i profilen i appen står nå «Del bag-taggen». Den lager et bilde av kortet ditt, med handicap og sesongkurve, og åpner telefonens delearke, så du kan sende det til hvem du vil.
</details>

<details>
<summary><strong>Handicap-kurven på bag-taggen</strong></summary>

[#2256](https://github.com/jdlarssen/golf-app/issues/2256) — Bag-taggen i appen viser nå en kurve over handicapet ditt denne sesongen og hvor mye det har gått ned eller opp, når det har endret seg minst én gang. Tørny tar vare på hver endring av handicapet fra nå av.
</details>

<details>
<summary><strong>Varsler på iPhone i appen</strong></summary>

[#2256](https://github.com/jdlarssen/golf-app/issues/2256) — Under «Varsler og tema» i appen kan du nå slå på varsler på denne telefonen. Du får de samme varslene som i innboksen, for eksempel invitasjoner, runder som starter, scorekort som venter på deg og venneforespørsler. Trykker du på et spillvarsel, åpner spillet seg i appen.
</details>

<details>
<summary><strong>Venner i appen</strong></summary>

[#2256](https://github.com/jdlarssen/golf-app/issues/2256) — Under «Venner» i profilen i appen godtar og avslår du forespørsler, legger til folk du har spilt med eller på e-post, inviterer nye og deler lenka di.
</details>

<details>
<summary><strong>Runder sammen med vennene dine i appen</strong></summary>

[#2256](https://github.com/jdlarssen/golf-app/issues/2256) — Vennesiden i appen viser hvor mange runder du har spilt med hver venn og når dere spilte sist, med den du spilte med sist øverst. Trykk på en venn for å se tallene eller fjerne vennen.
</details>

<details>
<summary><strong>Shotgun-start på runden</strong></summary>

[#2258](https://github.com/jdlarssen/golf-app/issues/2258) — Huk av «Shotgun-start» når du setter opp eller redigerer en runde, så står det «shotgun» under klokkeslettet i terminlista. Andre runder med starttid viser «første start».

↳ /finn-turneringer · «Se terminlista»
</details>

<details>
<summary><strong>Terminlista med dager, filtre og ledige plasser</strong></summary>

[#2258](https://github.com/jdlarssen/golf-app/issues/2258) — Finn turneringer er blitt terminlista: rundene står dag for dag, med klokkeslett og ledige plasser. Vis bare helga eller klubben din med ett trykk.

↳ /finn-turneringer · «Se terminlista»
</details>

<details>
<summary><strong>Spillformen som passer dere, først</strong></summary>

[#2260](https://github.com/jdlarssen/golf-app/issues/2260) — Når du setter opp et spill og har sagt hvor mange dere er, anbefaler appen en spillform med en gang og viser tre til som passer, med én linje om hvordan hver av dem spilles.

↳ /opprett-spill · «Sett opp et spill»
</details>

<details>
<summary><strong>Forsiden viser tavla med en gang</strong></summary>

[#2261](https://github.com/jdlarssen/golf-app/issues/2261) — Den som kommer til tornygolf.no uten å være logget inn, møter nå en grønn topp med «par» i gull og et tavlekort som oppdaterer seg hull for hull, rett over knappene til demoen og innloggingen.
</details>

<details>
<summary><strong>Scorekortet i appen er et klassisk kort, signert når du leverer</strong></summary>

[#2262](https://github.com/jdlarssen/golf-app/issues/2262) — Scorekortet i appen har UT og INN med poeng eller netto på hvert hull og summene i store tall under. Når du leverer, får kortet et stempel med tidspunktet og hvem som har godkjent det. Godkjenn-skjermen viser samme kort.
</details>

<details>
<summary><strong>Innboksen med det som venter øverst</strong></summary>

[#2263](https://github.com/jdlarssen/golf-app/issues/2263) — Innboksen viser det som venter på deg øverst og samler like varsler på én rad. Påmeldinger godtar eller avslår du rett derfra.

↳ /innboks · «Åpne innboksen»
</details>

<details>
<summary><strong>Skriften som på tegningene</strong></summary>

[#2263](https://github.com/jdlarssen/golf-app/issues/2263) — Overskriftene og teksten på nettsiden har fått formen fra tegningene. Store overskrifter i Fraunces får visningsformen, og Inter bruker de vanlige bokstavformene.
</details>

<details>
<summary><strong>Kavalkaden i appen</strong></summary>

[#2265](https://github.com/jdlarssen/golf-app/issues/2265) — Kavalkaden finnes nå i appen, med de samme kortene og tallene som på nettsiden. Du blar mellom «Ditt år» og «Gjengen», og «Del kortet» sender kortet som bilde. Fra 1. desember står et banner på Hjem, og fra 24. desember kommer du også til Kavalkaden fra Rundedagboka.
</details>

<details>
<summary><strong>Rundedagboka i appen</strong></summary>

[#2265](https://github.com/jdlarssen/golf-app/issues/2265) — Appen har fått Rundedagboka. Kurven i «Formen din» viser de siste hele rundene dine, og bedre runder står høyere. Under står rundene måned for måned, med plassering og poeng. Runder der laget deler én ball, teller ikke lenger i slagtallene dine, verken i appen eller i historikken på nettsiden.
</details>

<details>
<summary><strong>Invitasjonen som et kort</strong></summary>

[#2266](https://github.com/jdlarssen/golf-app/issues/2266) — Trykker du lenken i en invitasjon, ser du runden som et invitasjonskort før du logger inn: dag, tee-off, bane, format og hvor mange som er med. Påmeldingslenka viser det samme kortet.
</details>

<details>
<summary><strong>Arrangørpulten: styr runden mens den pågår</strong></summary>

[#2268](https://github.com/jdlarssen/golf-app/issues/2268) — Mens runden pågår, ser du øverst på arrangørsiden hva som venter på deg: kort som skal godkjennes, spillere som ikke har levert og hull uten slag. Du ser hvor langt hver flight har kommet, og «Avslutt spillet» står fast nederst.

↳ /admin/games · «Åpne spillene»
</details>

<details>
<summary><strong>Påminn om et hull uten slag</strong></summary>

[#2268](https://github.com/jdlarssen/golf-app/issues/2268) — Ser du at en spiller mangler slag på et hull midt i runden, trykker du «Påminn» rett i raden i arrangørpulten. Påminnelsen kommer i innboksen, og som push og på e-post når spilleren ikke er i appen, med lenke rett til hullet.

↳ /admin/games · «Åpne spillene»
</details>

<details>
<summary><strong>Rundene dine, sortert etter hva som skjer</strong></summary>

[#2269](https://github.com/jdlarssen/golf-app/issues/2269) — Rundene du arrangerer står nå sortert etter hva som skjer: hvor mange som har levert i runden som pågår, tid og påmeldte for de neste, og beskjed når en runde ikke starter av seg selv. Fortsetter du på et utkast, åpner det på «Klar?» i veiviseren.

↳ /klubbhuset · «Se rundene dine»
</details>

<details>
<summary><strong>Se invitasjonen før du publiserer</strong></summary>

[#2282](https://github.com/jdlarssen/golf-app/issues/2282) — Siste steg når du lager et spill viser invitasjonen slik gjengen får den, med navnet rett i kortet. Under står en sjekkliste for bane, format, tee-off og spillere, og «Endre» tar deg rett til steget som må rettes.

↳ /opprett-spill · «Lag et spill»
</details>

<details>
<summary><strong>Vennene dine først når du velger hvem som skal spille</strong></summary>

[#2321](https://github.com/jdlarssen/golf-app/issues/2321) — Når du setter opp et spill, står vennene dine som kort med den du spilte med sist øverst, og et brett nederst viser hvor mange som mangler. Lagene fordeler du på en egen skjerm, og du kan invitere noen på e-post som får invitasjonen når spillet publiseres.

↳ /opprett-spill · «Sett opp et spill»
</details>

<details>
<summary><strong>Koden fra mailen, lett å se</strong></summary>

[#2349](https://github.com/jdlarssen/golf-app/issues/2349) — Koden fra mailen står nå i åtte ruter høyt oppe på skjermen. «Send ny kode» teller ned til du kan be om en ny, så du slipper feilmeldingen.
</details>

<details>
<summary><strong>To ting, så er du med</strong></summary>

[#2350](https://github.com/jdlarssen/golf-app/issues/2350) — Fyller du ut profilen fra en runde du er med i, står runden øverst. Mens du skriver, viser siden hvordan de andre vil se navnet og handicapen din.
</details>

<details>
<summary><strong>Gi kapteinsbindet videre</strong></summary>

[#2358](https://github.com/jdlarssen/golf-app/issues/2358) — Som kaptein kan du nå gjøre en lagkamerat til kaptein på lagsiden, og arrangøren kan gjøre det samme i påmeldingsoversikten. Laget og lagnavnet blir som før.
</details>

<details>
<summary><strong>Hele oppsettet av et nytt spill i samme kortstil</strong></summary>

[#2426](https://github.com/jdlarssen/golf-app/issues/2426) — Når du setter opp et spill, ser oppsettet for hver spillform, bane og tidspunkt og cupen nå ut som formatkortene: en liten overskrift over et kort, og valg du trykker på.

↳ /opprett-spill · «Sett opp et spill»
</details>

<details>
<summary><strong>Lagstørrelsen følger antallet</strong></summary>

[#2453](https://github.com/jdlarssen/golf-app/issues/2453) — I en kompis-runde kan du nå bare velge lagstørrelser som går opp med hvor mange dere er. De andre står grå og sier hvorfor. Har formatet bare én lagstørrelse, står den som en linje.

↳ /opprett-spill · «Sett opp et spill»
</details>

<details>
<summary>90 rettinger</summary>

- [#2201](https://github.com/jdlarssen/golf-app/issues/2201) — Åpner du siden et varsel lenker til, eller trykker du på pushvarselet, er varselet lest. Prikken på Innboks viser bare det du ikke har sett.
- [#2201](https://github.com/jdlarssen/golf-app/issues/2201) — Nyheter om Tørny kommer ikke lenger som pushvarsel og tenner ikke prikken på Innboks. Du finner dem fortsatt på Hjem og i innboksen.
- [#2202](https://github.com/jdlarssen/golf-app/issues/2202) — Arrangerer du et spill uten å spille selv, får du nå en egen arrangørside i stedet for «Denne siden finnes ikke». Kampene i cupen og e-posten om nye påmeldinger tar deg også dit du skal.
- [#2204](https://github.com/jdlarssen/golf-app/issues/2204) — Står runden fast, viser spillsiden nå hvorfor i stedet for «Starter snart», og som arrangør ser du hva som må ordnes før tee-off.
- [#2214](https://github.com/jdlarssen/golf-app/issues/2214) — Kamper som aldri ble spilt i en avsluttet cup, starter ikke lenger av seg selv og forsvinner fra hjem-skjermen.
- [#2214](https://github.com/jdlarssen/golf-app/issues/2214) — Retter du et sidepoeng etter at cupen er avsluttet, regnes vinneren på nytt.
- [#2214](https://github.com/jdlarssen/golf-app/issues/2214) — Alle klubbadminer kan nå slette og starte en klubbcup, også når en annen admin satte opp kampene.
- [#2214](https://github.com/jdlarssen/golf-app/issues/2214) — En ligarunde teller bare én gang: har du levert eller er midt i runden, kan ingen legge deg til i en ny flight for den.
- [#2216](https://github.com/jdlarssen/golf-app/issues/2216) — Personvernerklæringen ligger nå under «Du bestemmer» i «Personvern og konto» i appen.
- [#2216](https://github.com/jdlarssen/golf-app/issues/2216) — Er kontoen sperret for sletting fordi du eier en klubb eller arrangerer noe, har appen nå en knapp til siden på nettet der du ordner det.
- [#2219](https://github.com/jdlarssen/golf-app/issues/2219) — I en runde med skjult resultat viser scorekortet i appen ikke lenger netto og tildelte slag før arrangøren avslutter, akkurat som nettsiden.
- [#2219](https://github.com/jdlarssen/golf-app/issues/2219) — Du kan ikke trykke «Lever scorekort» før appen og nettsiden har sjekket at alle slagene dine er sendt, heller ikke de første sekundene etter at siden åpner.
- [#2219](https://github.com/jdlarssen/golf-app/issues/2219) — Appen merker nå selv når runden starter eller slutter. Venterommet teller ned til tee-off og slipper deg inn når runden åpner, og hullsiden låser seg når runden er over. Starter arrangøren et spill uten tee-off, får nettsiden det også med seg uten at du laster siden på nytt.
- [#2225](https://github.com/jdlarssen/golf-app/issues/2225) — Fremgangen på admin-siden står på 100 % når flighten er ferdig, også om en spiller har trukket seg eller runden bare er ni hull. Lag- og flightkortene viser bare dem som spiller.
- [#2255](https://github.com/jdlarssen/golf-app/issues/2255) — Startbilletten i appen følger nå tegningen: del-knappen er et bart ikon uten boble, faktalinja er borte, statusmerket og perforeringen har designets farger og mønster, teen står som «Gul tee», flisene er flate med designets ikoner, og initialene dine står i krem i lys drakt, også på Hjem.
- [#2255](https://github.com/jdlarssen/golf-app/issues/2255) — I «Hull for hull» på nettsiden for Nines og Acey Deucey står spillere med lik score på et hull, og alle spillerne på et hull som ikke er ferdig spilt, nå i samme rekkefølge som i stillingen, slik at nettsiden og appen viser hullene likt.
- [#2255](https://github.com/jdlarssen/golf-app/issues/2255) — Får tavla i appen ikke hentet slagene fra serveren, sier den nå fra. Da vet du at den bare viser slagene som ligger på telefonen.
- [#2255](https://github.com/jdlarssen/golf-app/issues/2255) — Tavla i appen viser ikke lenger «Fikk ikke tak i valgene» et øyeblikk hver gang du åpner en Wolf- eller Bingo Bango Bongo-runde. Den venter til valgene er hentet, og sier bare fra hvis hentingen faktisk feiler.
- [#2255](https://github.com/jdlarssen/golf-app/issues/2255) — I «Hull for hull» for Wolf på nettsiden står ulven nå først på sin side, og spillerne ellers etter stillingen, slik at nettsiden og appen viser hullene i samme rekkefølge.
- [#2256](https://github.com/jdlarssen/golf-app/issues/2256) — Profilen i appen har fått et ryddigere oppsett. Kurven og endringen i sesongen står nederst til høyre på bag-taggen, og «Logg ut» ligger nå under «Personvern og konto». Venner og Varsler har fått samme drakt.
- [#2258](https://github.com/jdlarssen/golf-app/issues/2258) — Lagrer du en runde fra din egen redigeringsside, står «Slipp venner direkte inn» nå på som før, i stedet for å slå seg av.
- [#2261](https://github.com/jdlarssen/golf-app/issues/2261) — Tabber du deg til det valgte alternativet i tema- og språkvelgeren, lagvalget i cup-oppsettet eller en knapp i innboksen, ser du nå hvor fokuset står.
- [#2263](https://github.com/jdlarssen/golf-app/issues/2263) — Innboksen åpner nå også når du har hundrevis av påmeldinger, og en stor gruppe blir lest med ett trykk. En påmelding til et spill som alt har startet, blir ikke lenger stående under «Krever handling».
- [#2265](https://github.com/jdlarssen/golf-app/issues/2265) — Datoer tidlig i måneden står nå som «1. sep», ikke «01. sep», på ligasidene, adminsidene og i Kavalkaden.
- [#2273](https://github.com/jdlarssen/golf-app/issues/2273) — Runder der laget deler én ball, som scramble og foursomes, teller ikke lenger med i handicap-formen din.
- [#2273](https://github.com/jdlarssen/golf-app/issues/2273) — Hjem viser nå «Lagrunde» for runder der laget delte én ball, i stedet for lagets slag som kapteinens egen runde.
- [#2274](https://github.com/jdlarssen/golf-app/issues/2274) — Formatguiden sier nå riktig hvor mange som kan spille Bingo Bango Bongo, Skins og Nassau, og at Texas scramble også spilles med lag på tre. Redigerer du et Texas- eller Ambrose-spill med tremannslag, viser lag-handicap-feltet nå riktig standardprosent.
- [#2276](https://github.com/jdlarssen/golf-app/issues/2276) — Finn turneringer og Hjem viser ikke lenger turneringer der påmeldingen er stengt. Turneringene du arrangerer selv, står heller ikke der.
- [#2279](https://github.com/jdlarssen/golf-app/issues/2279) — Når du legger inn en ny bane, er feltene for indeks, slope og CR tomme til du fyller dem ut. Banen blir ikke lagret med tall ingen har skrevet inn.
- [#2280](https://github.com/jdlarssen/golf-app/issues/2280) — Feltet for handicap i «Fullfør profilen» heter nå «Handicapet ditt».
- [#2280](https://github.com/jdlarssen/golf-app/issues/2280) — Kortet som ber deg sjekke handicapet før runden, følger nå språket ditt.
- [#2280](https://github.com/jdlarssen/golf-app/issues/2280) — Når to seksjoner i Nassau endte delt, står det nå «Front 9 and Back 9» på engelsk, ikke «Front 9 og Back 9».
- [#2280](https://github.com/jdlarssen/golf-app/issues/2280) — Noen knapper og merkelapper som sto på norsk på engelske sider, følger nå språket.
- [#2282](https://github.com/jdlarssen/golf-app/issues/2282) — Lange spillnavn i invitasjonskortet på siste steg krymper eller brytes nå i stedet for å bli kuttet, og sjekklista og knappene under sitter som på tegningen.
- [#2282](https://github.com/jdlarssen/golf-app/issues/2282) — Lagrer du endringer i et planlagt spill, beholder det nå startkontingenten og Vipps-nummeret. Før ble begge nullstilt.
- [#2282](https://github.com/jdlarssen/golf-app/issues/2282) — Toppen i veiviseren for nytt spill er nå heldekkende, så innholdet du ruller forbi, skinner ikke lenger gjennom bak pila og stegtelleren.
- [#2284](https://github.com/jdlarssen/golf-app/issues/2284) — Avslutter du et spill med sidekonkurranse, står ikke spillere som har trukket seg lenger under «mangler levering» eller i vinnerlistene. Trekker noen seg mens du velger vinnere, lagres ingenting, og du blir bedt om å velge på nytt.
- [#2290](https://github.com/jdlarssen/golf-app/issues/2290) — I lagspill følger flighten laget. Du kan ikke lenger flytte én lagspiller alene til en annen flight, og når en spiller bytter lag, følger flighten med.
- [#2292](https://github.com/jdlarssen/golf-app/issues/2292) — Skriver du feil adresse, får du nå Tørnys egen side «Denne siden finnes ikke» på språket ditt i stedet for en engelsk feilside.
- [#2293](https://github.com/jdlarssen/golf-app/issues/2293) — Blir flightvalget ditt ikke lagret, får du nå beskjed.
- [#2293](https://github.com/jdlarssen/golf-app/issues/2293) — Blir det ikke lagret når du flytter en spiller til en annen flight, stenger påmeldingen eller gjenåpner et spill, sier appen nå fra.
- [#2293](https://github.com/jdlarssen/golf-app/issues/2293) — Klarer ikke appen å hente påmeldingene, får du nå en feilside i stedet for «Ingen påmeldinger venter på godkjenning», og Påmelding-kortet viser ikke 0 som venter når tellingen feiler.
- [#2313](https://github.com/jdlarssen/golf-app/issues/2313) — Etter et delt hull viser Wolf-valget nå poengene ganget med innsatsen, slik tavla regner dem, og i en runde med skjult resultat står det ingen poengtall før arrangøren avslutter.
- [#2318](https://github.com/jdlarssen/golf-app/issues/2318) — Deler du førsteplassen med noen, får alle vinnerne gullskiva og «VINNER» på resultatbildet.
- [#2323](https://github.com/jdlarssen/golf-app/issues/2323) — Slettede kontoer står ikke lenger i spillerlista når du redigerer et planlagt spill eller fordeler spillere i en cup.
- [#2324](https://github.com/jdlarssen/golf-app/issues/2324) — Setter du opp best ball, ber veiviseren nå om et partall spillere, ikke 2, 4, 6 eller 8.
- [#2329](https://github.com/jdlarssen/golf-app/issues/2329) — Sletter du en cup eller liga i klubben, sier klubbsiden nå fra med navnet at den er slettet.
- [#2333](https://github.com/jdlarssen/golf-app/issues/2333) — Går noe galt når du laster ned dataene dine, får du en feil og kan prøve igjen, i stedet for en fil der noe mangler. Vennene og klubbene dine er nå med i fila.
- [#2336](https://github.com/jdlarssen/golf-app/issues/2336) — Når du endrer noe i Format-styring, ser veiviseren endringen med en gang.
- [#2337](https://github.com/jdlarssen/golf-app/issues/2337) — Format-styring har ikke lenger Cup-bryteren. Den styrte ingenting, for formatene i en cup velger du når du setter opp cupen.
- [#2339](https://github.com/jdlarssen/golf-app/issues/2339) — Avslutter du en runde like etter midnatt, får den nå riktig dag på rundekortet og i spill-arkivet, og spill-lista og spillerregisteret følger også norsk tid.
- [#2340](https://github.com/jdlarssen/golf-app/issues/2340) — «Siste hendelser» i Klubbhuset viser nå alltid de nyeste startene og avslutningene.
- [#2351](https://github.com/jdlarssen/golf-app/issues/2351) — Bruker du Tørny på engelsk, står slagordet under logoen nå også på engelsk.
- [#2358](https://github.com/jdlarssen/golf-app/issues/2358) — Appen inviterer nå på samme måte som nettsiden: en spiller med konto som du ikke har spilt med, får invitasjonen på e-post, og appen fornyer bare invitasjoner du selv har sendt.
- [#2358](https://github.com/jdlarssen/golf-app/issues/2358) — Trakk arrangøren deg fra et spill, er det bare arrangøren som kan angre det. Er du kaptein og noen på laget har takket ja, gir du kapteinsbindet videre før du trekker deg.
- [#2385](https://github.com/jdlarssen/golf-app/issues/2385) — Toppen på billetten, scorekortet, «Hull for hull», Venner og «Varsler og tema» er ryddet: pila og overskriften står litt lavere, og del-knappen har ikke lenger en grå boble.
- [#2385](https://github.com/jdlarssen/golf-app/issues/2385) — Overskriftene og tallene i appen har fått den formen designet viser. Skriften er tegnet for hver størrelse den brukes i, og titler som sto litt for høyt, står der de skal.
- [#2385](https://github.com/jdlarssen/golf-app/issues/2385) — Hjem i appen er strammet opp. Runden og banen står på én linje øverst i det grønne kortet, bak en grønn prikk ved «Pågår nå», og ringen er litt mindre. Billetten for neste start viser klokkeslettet med store tall, og du står først blant skivene.
- [#2385](https://github.com/jdlarssen/golf-app/issues/2385) — Hjem i appen hilser med «God morgen», «God dag» eller «God kveld» etter klokka, og HCP-pillen øverst til høyre åpner profilen din. «Forrige runde» viser poengene dine når formatet teller poeng, for eksempel stableford og wolf. Lenka til tavla under knappen i det grønne kortet er borte, men tavla finner du fortsatt på spillets side.
- [#2385](https://github.com/jdlarssen/golf-app/issues/2385) — Hullsiden i appen er lagt om. Hullstripa står øverst, og hullnummeret er stort. Radene viser hvor mange slag hver spiller får, og formen rundt scoren regnes av netto. Knappene nederst ligger på et hvitt ark med farge etter resultatet. I sollys bytter du hull ved å sveipe på hullnummeret, og siden går selv videre når alle har fått score.
- [#2385](https://github.com/jdlarssen/golf-app/issues/2385) — Scorekortet i appen ligner nå et ekte scorekort. Hullraden står på et grønt bånd, slagene har farge etter resultatet, og summene står nederst i kortet. Under stempelet viser en sjekkliste hva som er gjort og hva som gjenstår.
- [#2426](https://github.com/jdlarssen/golf-app/issues/2426) — På Mac tegnes teksten nå like kraftig som i designet, ikke tynnere.
- [#2428](https://github.com/jdlarssen/golf-app/issues/2428) — Formatkortene for foursomes og greensome sier nå «annethvert slag», og mangler-lista i veiviseren skriver «lag à 3».
- [#2429](https://github.com/jdlarssen/golf-app/issues/2429) — Feilmeldingen om påmeldingstype nevner nå bare valgene du faktisk har, Individuelt og Lag.
- [#2430](https://github.com/jdlarssen/golf-app/issues/2430) — Teksten om sideturneringen passer nå også formater uten lag, der hver spiller samler poeng for seg.
- [#2431](https://github.com/jdlarssen/golf-app/issues/2431) — Lengste drive og nærmest pinnen heter nå det samme overalt, i veiviseren, premiebordet, tavla, avslutt-siden, cupen og appen.
- [#2432](https://github.com/jdlarssen/golf-app/issues/2432) — Valget som krever at en annen i flighten godkjenner scorekortet, heter nå «Krev godkjenning fra flighten».
- [#2433](https://github.com/jdlarssen/golf-app/issues/2433) — En klubb-turnering kan nå publiseres uten at du velger spillere. Medlemmene i klubben melder seg på selv.
- [#2433](https://github.com/jdlarssen/golf-app/issues/2433) — Gjenopptar du et utkast og velger Klubb-turnering eller en annen klubb, lagres nå klubben du valgte.
- [#2435](https://github.com/jdlarssen/golf-app/issues/2435) — Velger du Texas, Ambrose, Florida eller Shamble i en kompis-runde, starter lagstørrelsen nå på en som går opp med hvor mange dere er. Fire i Texas blir to lag à to.
- [#2436](https://github.com/jdlarssen/golf-app/issues/2436) — Når du fordeler lag i Florida scramble eller sider i Fourball, Foursomes, Greensome, Chapman og Gruesome, står det nå hvor mange spillere du skal velge. I en klubbturnering viser spillervelgeren hvor mange spillere formatet trenger.
- [#2437](https://github.com/jdlarssen/golf-app/issues/2437) — En gjest du legger til på spillersiden, får nå en tee-kategori teen har rating for, så spillet kan starte.
- [#2437](https://github.com/jdlarssen/golf-app/issues/2437) — Legger du til en gjest, kan du bare velge tee-kategorier teen har rating for. Tee per spiller finnes nå også i Wolf, Nassau, Skins, Bingo Bango Bongo, Nines, Round Robin og Acey Deucey.
- [#2438](https://github.com/jdlarssen/golf-app/issues/2438) — Når du lager et nytt spill, står tee-off nå ferdig utfylt med førstkommende lørdag kl. 09:00, også når du kommer fra «Arranger runde her» på en baneside. Du kan endre tidspunktet som før.
- [#2439](https://github.com/jdlarssen/golf-app/issues/2439) — Når du lager en klubb-turnering, velger du klubben først, og uten klubb kan du ikke publisere. Har du bare én klubb, er den valgt fra start.
- [#2440](https://github.com/jdlarssen/golf-app/issues/2440) — Lager du et spill der du godkjenner påmeldingene selv, kan du nå svare på dem. Trykk «Godta» eller «Avslå» i innboksen, eller åpne «Påmeldinger» under «Styr spillere».
- [#2441](https://github.com/jdlarssen/golf-app/issues/2441) — Når du lager en runde i appen, får du nå teen som passer profilen din, ikke alltid herretee.
- [#2441](https://github.com/jdlarssen/golf-app/issues/2441) — I appen kan du nå publisere runden selv om en venn ikke har fullført profilen. Runden starter når alle har fylt inn navn og handicap.
- [#2441](https://github.com/jdlarssen/golf-app/issues/2441) — Du kan nå publisere spillet selv om en venn ikke har fullført profilen sin. Runden starter når profilen er på plass, og spillet viser hvem som venter.
- [#2444](https://github.com/jdlarssen/golf-app/issues/2444) — Hjelpeteksten for handicap-andel i four-ball matchplay og Round Robin sier nå at WHS anbefaler 90, og at 85 bare er Tørnys forslag.
- [#2444](https://github.com/jdlarssen/golf-app/issues/2444) — Redigerer du en fourball-, foursomes-, greensome-, chapman- eller gruesome-match, står handicap-andelen nå på det du valgte, ikke på standardverdien.
- [#2445](https://github.com/jdlarssen/golf-app/issues/2445) — Inviterer du noen på e-post mens spillet er et utkast, får de e-posten først når du publiserer.
- [#2445](https://github.com/jdlarssen/golf-app/issues/2445) — Et utkast er nå bare ditt. Spillerne på lista ser det ikke, og det står ikke i «Finn turneringer» før du publiserer.
- [#2445](https://github.com/jdlarssen/golf-app/issues/2445) — Lagrer du spillet som utkast, får ingen på lista varsel. Når du publiserer, får alle beskjed én gang.
- [#2487](https://github.com/jdlarssen/golf-app/issues/2487) — Åpner du Baner, Spillformater eller en klubb fra Klubbhuset, tar tilbake-pila deg nå dit igjen, ikke til Hjem.
- [#2488](https://github.com/jdlarssen/golf-app/issues/2488) — Når Klubbhuset laster, viser forhåndsbildet nå toppen av rommet du får, ikke Sekretariatets rutenett.
- [#2489](https://github.com/jdlarssen/golf-app/issues/2489) — «Det du arrangerer» i Klubbhuset viser nå bare rundene du har satt opp selv, ikke hver cupkamp og ligaflight.
- [#2490](https://github.com/jdlarssen/golf-app/issues/2490) — Får ikke appen hentet spillene, cupene eller klubbene dine, sier Klubbhuset fra og gir deg «Prøv igjen» i stedet for å late som lista er tom.
- [#2491](https://github.com/jdlarssen/golf-app/issues/2491) — Statusmerkene på spill, cuper og ligaer bruker nå de samme ordene overalt: Utkast, Planlagt, Pågår og Avsluttet.
- [#2492](https://github.com/jdlarssen/golf-app/issues/2492) — Navnene på klubbens ligaer og cuper, e-postlenkene i «Klubbene dine» og lenkene i cup-oppsettet er nå store nok til å treffe med tommelen.
</details>

### 1.239.0 · mandag 28. september 2026

<details>
<summary><strong>HCP-andel når du setter opp runden i appen</strong></summary>

[#1980](https://github.com/jdlarssen/golf-app/issues/1980) — Setter du opp stableford, modifisert stableford, matchplay eller best ball i appen, kan du nå velge hvor stor del av handicapet som teller, eller spille brutto.
</details>

<details>
<summary><strong>Nytt merke med ballen på T-en</strong></summary>

[#1985](https://github.com/jdlarssen/golf-app/issues/1985) — Det nye merket står på app-ikonet, på nettsiden og i e-postene: T-en er en tee, og ballen ligger oppå.
</details>

<details>
<summary><strong>Pengeoppgjøret på resultattavla i appen</strong></summary>

[#2221](https://github.com/jdlarssen/golf-app/issues/2221) — Spiller dere om penger, viser resultattavla i appen nå hvem som er i pluss og minus, og hvem som skal betale hvem. Tallene er de samme som på nettsiden.
</details>

<details>
<summary><strong>Personvernerklæringen i appen</strong></summary>

[#2229](https://github.com/jdlarssen/golf-app/issues/2229) — Profilsiden i appen har fått raden «Personvernerklæring». Trykk på den, så åpner du personvernerklæringen på tornygolf.no.
</details>

<details>
<summary><strong>Scoreskinne i tommelsonen på hullsiden</strong></summary>

[#2251](https://github.com/jdlarssen/golf-app/issues/2251) — Du taster hele flighten fra en skinne nederst på hullsiden. Hver knapp viser poeng eller netto før du trykker, og ett trykk setter scoren og hopper videre til nestemann.
</details>

<details>
<summary><strong>Tavla viser hvem som klatrer mens dere spiller</strong></summary>

[#2253](https://github.com/jdlarssen/golf-app/issues/2253) — Stableford og slagspill har fått en ny tavle mens runden pågår: piler viser hvem som klatrer, prikker viser de fem siste hullene, raden din er merket, og en stripe nederst viser plassen din og neste hull. Nye slagspill rangeres etter netto mot par, så du ser hvem som faktisk leder, også når damer og herrer spiller sammen og flightene har kommet ulikt langt.
</details>

<details>
<summary>69 rettinger</summary>

- [#1980](https://github.com/jdlarssen/golf-app/issues/1980) — Tekst, kanter og feilmeldinger i appens lyse drakt har nå de samme fargene som på nettsiden.
- [#1980](https://github.com/jdlarssen/golf-app/issues/1980) — Når du åpner appen igjen etter en pause, henter den slagene makkeren har ført i mellomtiden.
- [#1980](https://github.com/jdlarssen/golf-app/issues/1980) — Resultatlista i appen sier ikke lenger at den ikke fant vinnerne i sideturneringen mens de fortsatt lastes.
- [#1980](https://github.com/jdlarssen/golf-app/issues/1980) — Når du trykker «Start runden nå», spør appen først om du er sikker, slik nettsiden gjør. En runde som er startet, kan ikke settes tilbake.
- [#1980](https://github.com/jdlarssen/golf-app/issues/1980) — Slag som ikke ble lagret, vises nå i appen med hullnummer. Du kan prøve igjen eller fjerne varselet.
- [#1980](https://github.com/jdlarssen/golf-app/issues/1980) — «Logg ut» i appen virker nå alltid, også når lagringen på telefonen svikter.
- [#1981](https://github.com/jdlarssen/golf-app/issues/1981) — Har arrangøren valgt å avsløre resultatet på slutten, viser appen ikke lenger bruttoslagene underveis i best ball, wolf, skins og lignende spill. Stillingen er skjult til arrangøren avslutter runden, som på nettsiden.
- [#1982](https://github.com/jdlarssen/golf-app/issues/1982) — Har ett lag spilt færre hull enn de andre i best ball eller Texas scramble, ser du nå på resultattavla hvor mange hull hvert lag spilte.
- [#1985](https://github.com/jdlarssen/golf-app/issues/1985) — Resultatkortet, Kavalkade-kortene, bildet som følger med en påmeldingslenke og forhåndsvisningen når noen deler tornygolf.no bruker Tørnys egne skrifter igjen.
- [#1990](https://github.com/jdlarssen/golf-app/issues/1990) — I matchplay viser appen nå hele banen på én skjerm, ni hull per rad, så du slipper å dra sidelengs for å se resten. Hullene som gjenstår, står som tomme ruter, slik de gjør på nettsiden.
- [#1990](https://github.com/jdlarssen/golf-app/issues/1990) — I wolf viser appen nå alle hullene, også dem som ikke er spilt ennå. Har ikke wolfen valgt på et hull, står hullet som en kort linje med hvem som er wolf.
- [#2206](https://github.com/jdlarssen/golf-app/issues/2206) — Når du logger inn via en lenke, sender Tørny deg nå bare videre til sider inne i appen.
- [#2207](https://github.com/jdlarssen/golf-app/issues/2207) — Som arrangør eller medspiller ser du ikke lenger andres fulle e-postadresse i forslagslistene, i lagoversikten eller på lagsida. Der adressen trengs for å skille folk, står den maskert, og i lagoversikten heter spillere uten fullført profil «Invitert spiller».
- [#2209](https://github.com/jdlarssen/golf-app/issues/2209) — Poengsummen nederst på scorekortet i par-stableford regnes nå mot riktig par for hver spiller, så den stemmer med hullene og tavla.
- [#2209](https://github.com/jdlarssen/golf-app/issues/2209) — Damer og juniorer får dame- og juniortee når du velger tee, og når du legger dem til i et spill du redigerer. Det gjelder også Skins, Wolf og Nassau.
- [#2209](https://github.com/jdlarssen/golf-app/issues/2209) — Spillere som melder seg på eller blir lagt til etter at spillet er opprettet, får tee etter profilen sin, ikke herretee.
- [#2210](https://github.com/jdlarssen/golf-app/issues/2210) — Bytter du format etter å ha valgt handicapprosent, bruker spillet nå bare prosenten til det nye formatet. Før kunne fourball og netto-skins gi for få slag.
- [#2210](https://github.com/jdlarssen/golf-app/issues/2210) — Spillere som har meldt seg på et lagspill og ikke har fått lag ennå, blir nå stående når du lagrer spillet.
- [#2210](https://github.com/jdlarssen/golf-app/issues/2210) — Redigeringssiden virker nå også når du arrangerer uten å spille selv. Alle spillerne vises, og best ball-spill gir ikke lenger feilside.
- [#2210](https://github.com/jdlarssen/golf-app/issues/2210), [#2205](https://github.com/jdlarssen/golf-app/issues/2205) — Når du redigerer et spill som ikke har startet, står betalt, bekreftet, tee og startgruppe som før for alle spillerne. De som melder seg på mens du redigerer, blir også med.
- [#2211](https://github.com/jdlarssen/golf-app/issues/2211) — Avslutter arrangøren runden mens en retting fra deg ligger og venter, får du et varsel du kan fjerne, i stedet for et rødt banner som aldri går bort.
- [#2211](https://github.com/jdlarssen/golf-app/issues/2211) — Kortet til en medspiller som har levert, er låst og merket «Levert» på hullsiden. Blir en retting likevel avvist, får du beskjed, og telefonen viser tallet som står på kortet.
- [#2211](https://github.com/jdlarssen/golf-app/issues/2211) — Putte-valgene på leveringssiden rører ikke lenger slagtallet, og «Lever ✓» er klar med én gang.
- [#2212](https://github.com/jdlarssen/golf-app/issues/2212) — Et helt klubbarrangement kan nå melde seg på samme døgn uten at påmeldingen stenger etter 50 deltakere, og flere kan logge inn fra klubbhusets nett samtidig.
- [#2212](https://github.com/jdlarssen/golf-app/issues/2212) — Logger du inn på en invitasjon etter at runden har startet, havner du ikke lenger på lista med banehandicap 0. I stedet får du beskjed om at runden alt var i gang.
- [#2212](https://github.com/jdlarssen/golf-app/issues/2212) — Sender du en invitasjon til en runde på nytt fra spillerlista, beholder den fristen og e-posten som hører til runden.
- [#2212](https://github.com/jdlarssen/golf-app/issues/2212) — Inviterer du en venn på e-post, blir dere venner så snart vennen logger inn.
- [#2213](https://github.com/jdlarssen/golf-app/issues/2213) — Arrangerer du uten å spille selv, ser du nå navnene på avslutt-siden, og spillerne får «Resultatet er klart»-mailen.
- [#2213](https://github.com/jdlarssen/golf-app/issues/2213) — Godkjenner du et kort i scramble, foursomes eller patsome, ser du nå hele lagets slag, også på lagkameratenes kort.
- [#2213](https://github.com/jdlarssen/golf-app/issues/2213) — Sender du tilbake et lagkort, åpnes det for hele laget, så dere kan rette slagene og levere på nytt.
- [#2213](https://github.com/jdlarssen/golf-app/issues/2213) — Spiller du i runden du arrangerer, får du ikke lenger en godkjenn-knapp på ditt eget kort som alltid feilet. Siden sier hvem som kan godkjenne det, og hva du gjør om ingen kan.
- [#2213](https://github.com/jdlarssen/golf-app/issues/2213) — Fremdriften i Sekretariatet teller nå lagets felles slag, så et ferdig lag står som ferdig.
- [#2213](https://github.com/jdlarssen/golf-app/issues/2213) — Åpner arrangøren et lagkort for redigering, åpnes det for hele laget, så laget kan rette og levere på nytt.
- [#2213](https://github.com/jdlarssen/golf-app/issues/2213) — Varselet om at en runde er åpnet igjen lover ikke lenger at alle kan rette slagene. Sekretariatet sier nå at kortene som skal rettes, åpnes under «Leverte scorekort».
- [#2213](https://github.com/jdlarssen/golf-app/issues/2213) — Trekkes en spiller før runden avsluttes på nytt, forsvinner den gamle plasseringen, så spilleren står ikke lenger som vinner i premieutdelingen.
- [#2213](https://github.com/jdlarssen/golf-app/issues/2213) — Arrangerer du runden, står det ikke lenger en «Trekk»-knapp på din egen rad i spillerlista. Den feilet alltid.
- [#2215](https://github.com/jdlarssen/golf-app/issues/2215) — Når du leverer, godkjenner, avviser eller åpner et kort igjen i appen, starter runden eller legger til spillere, får de andre nå samme varsel som fra nettsiden. Nettsiden viser også den nye statusen med én gang.
- [#2217](https://github.com/jdlarssen/golf-app/issues/2217) — Delekortet viser nå riktig vinner for cup-kamper på ni hull og for singlene som henter slag fra best ball-kampen.
- [#2217](https://github.com/jdlarssen/golf-app/issues/2217) — Hull for hull vises nå bare for formatene som har sin egen hullvisning. I matchplay, scramble, shamble, patsome og lag-stableford ser du hullene på tavla eller i scorekortet.
- [#2217](https://github.com/jdlarssen/golf-app/issues/2217) — Best ball på bakre ni skiller nå lag på lik sum med de siste hullene, slik resultatet i historikken gjør.
- [#2217](https://github.com/jdlarssen/golf-app/issues/2217) — Mot par regnes nå bare over hullene som er spilt, på tavla, i hull for hull, i CSV-en og på delekortet. I shamble og champagne teller paren like mange ganger som ballene som teller.
- [#2217](https://github.com/jdlarssen/golf-app/issues/2217) — Hull for hull og CSV-fila holder nå trukne spillere utenfor, slik tavla gjør, og alle som kan se en ferdig tavle, får CSV-en med tall i.
- [#2218](https://github.com/jdlarssen/golf-app/issues/2218) — Appen viser nå de slagene tavla regner med, både på hullet og på scorekortet.
- [#2218](https://github.com/jdlarssen/golf-app/issues/2218) — Hullsiden viser nå de slagene tavla regner med i fourball, round robin og spill uten handicap, så netto på kortet stemmer med resultatet.
- [#2218](https://github.com/jdlarssen/golf-app/issues/2218) — Scorekortet regner nå netto og matchstatus med de samme slagene som tavla, også i fourball og i greensome med egne lag-slag. «Hull for hull» regner med de samme slagene i fourball og i spill uten handicap.
- [#2218](https://github.com/jdlarssen/golf-app/issues/2218) — Stableford gir nå poeng etter golfreglene hele veien ned: netto fire under par gir 6 poeng og fem under gir 7, der det før stoppet på 5.
- [#2220](https://github.com/jdlarssen/golf-app/issues/2220) — Arrangøren kan åpne et levert scorekort igjen i appen, så du kan rette en feiltasting før runden avsluttes.
- [#2220](https://github.com/jdlarssen/golf-app/issues/2220) — Appen ber deg bare godkjenne kort når runden krever det og fortsatt pågår.
- [#2220](https://github.com/jdlarssen/golf-app/issues/2220) — Får du kortet tilbake, går du fra scorekortet rett til hullene for å rette slagene og levere på nytt.
- [#2221](https://github.com/jdlarssen/golf-app/issues/2221) — Har to spilt om penger i skins, Nassau eller Bingo Bango Bongo, viser resultatet på nettsiden nå hvem som skal betale hvem, rett under duellkortet.
- [#2223](https://github.com/jdlarssen/golf-app/issues/2223) — I foursomes lagrer appen nå hvem på laget ditt som slår ut først, også når det ikke var du som satte opp kampen.
- [#2223](https://github.com/jdlarssen/golf-app/issues/2223) — Går noe galt når du blir med på eller forlater et lag, sier appen nå fra i stedet for å late som alt gikk bra.
- [#2227](https://github.com/jdlarssen/golf-app/issues/2227) — «Resultatet er klart», påminnelser, cup-mail og nyhetsbrevet når nå fram til alle, også når mange skal ha mail samtidig.
- [#2227](https://github.com/jdlarssen/golf-app/issues/2227) — Appen henter bare det som er nytt når du går tilbake til runden, så den bruker mindre data og batteri i store spill.
- [#2227](https://github.com/jdlarssen/golf-app/issues/2227) — Sidene laster raskere på svak dekning fordi de har med seg langt mindre tekst.
- [#2232](https://github.com/jdlarssen/golf-app/issues/2232) — Personvernerklæringen sier nå at dataene står i Stockholm og at du kan slette kontoen din selv under «Slett konto».
- [#2234](https://github.com/jdlarssen/golf-app/issues/2234) — Personvernerklæringen sier nå hvem som har ansvaret for dataene dine, og hvilke tjenester Tørny sender dem gjennom.
- [#2240](https://github.com/jdlarssen/golf-app/issues/2240) — På iPhone zoomer siden ikke lenger inn når du trykker i et felt, og tilbakepila, av/på-bryterne og andre små knapper er lettere å treffe med tommelen.
- [#2240](https://github.com/jdlarssen/golf-app/issues/2240) — I lys modus er hjelpetekstene mørkere og lettere å lese, og lange spillernavn på lagsiden og beskjeder om lagring blir ikke lenger kuttet.
- [#2240](https://github.com/jdlarssen/golf-app/issues/2240) — Bruker du mørk modus på telefonen, kan du lese teksten på knappene igjen, og de små hjelpetekstene er ikke lenger så bleke.
- [#2240](https://github.com/jdlarssen/golf-app/issues/2240) — Har du plusshandicap, ser du den nå med pluss foran, både indeksen (+2,0) og banehandicapet (+2), og handicap og CR har fått komma i stedet for punktum.
- [#2240](https://github.com/jdlarssen/golf-app/issues/2240) — Med skjermleser hører du nå beskjeder og feilmeldinger med en gang, teksten under feltet du står i og når scoren er lagret eller en lenke er kopiert, og både +1 og −1 på hullet og knappene i Sekretariatet sier hvem eller hva de gjelder.
- [#2240](https://github.com/jdlarssen/golf-app/issues/2240) — Guidene til spillformatene har færre språkfeil, eksemplene på nassau, chapman og gruesome går nå opp, og mens du venter på start, ser du hva du skal trykke på for å velge flight.
- [#2240](https://github.com/jdlarssen/golf-app/issues/2240) — Når du setter tee per spiller, ser du nå tydelig hvilken av M, D og J som er valgt.
- [#2244](https://github.com/jdlarssen/golf-app/issues/2244) — Trykker du «Fjern» på en påmeldt spiller i en cup, bekrefter du nå på en egen side før spilleren forsvinner fra deltakerlista.
- [#2244](https://github.com/jdlarssen/golf-app/issues/2244) — Fjerner du en spiller fra en liga, bekrefter du det nå på en egen side først, så ingen ryker ut av tabellen etter et feiltrykk. Er ligaen avsluttet, er tabellen låst.
- [#2251](https://github.com/jdlarssen/golf-app/issues/2251) — Arket med alle tallene (1–15) åpner seg nå nederst på skjermen, også når hullsiden er lengre enn skjermen. Før kunne den nederste delen havne utenfor.
- [#2270](https://github.com/jdlarssen/golf-app/issues/2270) — Invitasjonen, påmeldingssiden, plakaten og cup-påmeldingen viser nå starttiden i norsk tid. Før kunne den stå én til to timer for tidlig.
- [#2271](https://github.com/jdlarssen/golf-app/issues/2271) — Har noen ikke skrevet inn navnet sitt ennå, viser Tørny bare en delvis skjult e-postadresse på vennelenka deres og i varslene du får.
</details>

### 1.238.0 · mandag 21. september 2026

<details>
<summary><strong>Tilfeldig lagtrekning i scramble og par-stableford</strong></summary>

[#2012](https://github.com/jdlarssen/golf-app/issues/2012) — Du kan nå trekke lag tilfeldig i Texas scramble, Ambrose, Florida scramble, shamble og par-stableford, og hvert lag får størrelsen du valgte: tolv spillere blir fire lag à tre med ett trykk.

↳ /opprett-spill · «Sett opp et lagspill»
</details>

<details>
<summary><strong>Spill uten Jørgen i nøkkeltallene</strong></summary>

[#2119](https://github.com/jdlarssen/golf-app/issues/2119) — Nøkkeltall i Sekretariatet viser nå fullførte spill per måned det siste året, hvor mange andre arrangerte, og hvor mange som ble spilt helt uten Jørgen.

↳ /admin · «Se nøkkeltallene»
</details>

<details>
<summary><strong>Del kortene fra Kavalkaden</strong></summary>

[#2130](https://github.com/jdlarssen/golf-app/issues/2130) — Hvert kort i Kavalkaden kan nå deles som bilde rett i gruppechatten, med tallene dine og navnene på dem du gikk med.

↳ /kavalkade/2026 · «Åpne Kavalkaden»
</details>

<details>
<summary><strong>Delt-av-tallet for Kavalkaden</strong></summary>

[#2131](https://github.com/jdlarssen/golf-app/issues/2131) — Nøkkeltall i Sekretariatet viser nå hvor mange spillere som har delt et kort fra Kavalkaden, Jørgen holdt utenfor.

↳ /admin · «Se nøkkeltallene»
</details>

<details>
<summary><strong>Kavalkaden finner du fra forsiden</strong></summary>

[#2131](https://github.com/jdlarssen/golf-app/issues/2131) — Fra 1. desember sier forsiden fra at Kavalkaden er på vei, og fra julaften ligger lenken inn i kortstokken både der og i historikken din.

↳ /kavalkade/2026 · «Åpne Kavalkaden»
</details>

<details>
<summary><strong>Appen tar like mange spillere som nettsiden</strong></summary>

[#2148](https://github.com/jdlarssen/golf-app/issues/2148) — Best ball og stableford i appen tar nå opptil 40 spillere, som på nettsiden. Lagknappene under hver spiller blir flere etter hvert som du velger folk, og et lag med to spillere kan ikke velges av en tredje.
</details>

<details>
<summary><strong>Lagspill med opptil 40 spillere</strong></summary>

[#2148](https://github.com/jdlarssen/golf-app/issues/2148) — Scramble, shamble, best ball og patsome er ikke lenger begrenset til fire lag. Opptil 40 spillere kan være med, og lagstørrelsen avgjør hvor mange lag det blir: 20 par, 13 lag à tre eller 10 lag à fire.

↳ /admin/games/new · «Sett opp et lagspill»
</details>

<details>
<summary>59 rettinger</summary>

- [#1880](https://github.com/jdlarssen/golf-app/issues/1880) — I matchplay står du nå på «Side 1» eller «Side 2» i spillet, ikke på et lag. Den faste «Flight 1»-raden er også borte.
- [#1882](https://github.com/jdlarssen/golf-app/issues/1882) — Feilmeldingene om flight og for få spillere i opprett-veiviseren nevner ikke lenger tall som bare gjelder noen formater — samme ordlyd som i appen.
- [#1885](https://github.com/jdlarssen/golf-app/issues/1885) — Blir vinnerne i sideturneringen ikke lagret når du avslutter, står runden åpen og du blir bedt om å prøve igjen i stedet for at den låses uten kåring.
- [#1886](https://github.com/jdlarssen/golf-app/issues/1886), [#1986](https://github.com/jdlarssen/golf-app/issues/1986) — Leverer noen kortet sitt mens du har «Avslutt likevel» åpen, stopper appen og viser deg den oppdaterte lista i stedet for å trekke dem.
- [#1892](https://github.com/jdlarssen/golf-app/issues/1892) — Sluttresultatet slutter å si «18 hull» på hver rad — hull-tallet står bare der noen spilte et annet antall.
- [#1893](https://github.com/jdlarssen/golf-app/issues/1893) — Gir cup-oppsettet flere matcher enn en personlig cup tar, peker varselet nå først på «Matcher per økt» lenger ned, før det foreslår færre økter eller klubb-cup.
- [#1894](https://github.com/jdlarssen/golf-app/issues/1894), [#2050](https://github.com/jdlarssen/golf-app/issues/2050) — Store spill og cuper viser nå alle slagene. Når et spill eller en cup hadde mer enn 1 000 tastede slag, kunne tavla, spillerstatusen, resultatmailen og purringen miste hull uten å si fra. Slettet du en slik cup, kunne en kamp som faktisk var spilt, bli slettet sammen med den.
- [#1901](https://github.com/jdlarssen/golf-app/issues/1901) — Blir en uttaksøkt stående med to leverte uttak og ingen kamper, ser du det nå selv og kan trykke «Prøv igjen», i stedet for å be kapteinen sette opp laget på nytt.
- [#1903](https://github.com/jdlarssen/golf-app/issues/1903) — Får vi ikke sjekket kontoen din når du vil slette den, stopper vi slettingen, så du kan prøve igjen om litt.
- [#1910](https://github.com/jdlarssen/golf-app/issues/1910) — Er du eneste eier av en klubb med andre medlemmer, må du gjøre et annet medlem til eier før du kan slette kontoen, så klubben aldri blir stående uten eier.
- [#1932](https://github.com/jdlarssen/golf-app/issues/1932) — «Marker som trukket» på avslutt-siden virker nå: spillerne du huker av, blir faktisk trukket når du avslutter.
- [#1933](https://github.com/jdlarssen/golf-app/issues/1933) — Setningen under purreknappen sier nå hvorfor hver enkelt ikke kan purres, og kaller ikke lenger en ferdig gjest for en som mangler hull.
- [#1937](https://github.com/jdlarssen/golf-app/issues/1937) — Arrangøren kan ikke lenger fjerne en spiller fra spillerlista i en cupkamp før start. Bytt spilleren på cupsiden i stedet.
- [#1950](https://github.com/jdlarssen/golf-app/issues/1950) — Registrerer du Bingo mens en annen i flighten registrerer Bango på samme hull, blir begge stående i stedet for at den ene forsvinner.
- [#1958](https://github.com/jdlarssen/golf-app/issues/1958) — Er en spiller ute av runden i matchplay, scramble, shamble eller patsome, viser live-tavla nå samme stilling som sluttresultatet.
- [#1959](https://github.com/jdlarssen/golf-app/issues/1959) — Logger noen andre inn på telefonen din, og appen ikke får fjernet slagene som ligger igjen etter deg, sender den ingenting før det er ryddet. Den nye brukeren kan prøve igjen eller logge ut, og slagene dine havner aldri i karantene under feil konto.
- [#1963](https://github.com/jdlarssen/golf-app/issues/1963) — Går «spiller alene»-valget i cup-styringen ikke gjennom fordi cupen ikke er i gang, står det nå nettopp det, ikke en setning om å starte cupen.
- [#1964](https://github.com/jdlarssen/golf-app/issues/1964) — En cupkamp som fortsatt er utkast, viser ikke lenger «Trekk deg fra spillet» før cupen er i gang, eller når du alt har trukket deg.
- [#1965](https://github.com/jdlarssen/golf-app/issues/1965) — Prøver du å bytte spiller i en cupkamp der noen har trukket seg, sier appen nå hvorfor det ikke går, i stedet for «Uventet feil».
- [#1967](https://github.com/jdlarssen/golf-app/issues/1967) — Trekker noen seg fra en fourball i cupen, står det nå «Valg venter» på cup-siden og i venterommet til arrangøren har bestemt om makkeren spiller alene, ikke «Halvert».
- [#1969](https://github.com/jdlarssen/golf-app/issues/1969) — Lenkene for å trekke seg fra cupen, angre et trekk og «Velg for kampen» er nå store nok til å treffe med tommelen på mobilen.
- [#1973](https://github.com/jdlarssen/golf-app/issues/1973) — Appen lagrer ikke lenger serversvar på telefonen, så ingenting fra forrige innlogging blir liggende igjen. I Profil står navnet ditt stille med én gang, i stedet for å bytte fra e-post til navn mens rommet laster.
- [#1987](https://github.com/jdlarssen/golf-app/issues/1987) — Sletter du kontoen din på nettsiden, rydder vi også bort slagene som lå lagret i nettleseren. Den som logger inn etter deg på samme telefon eller maskin, ser dem ikke.
- [#1999](https://github.com/jdlarssen/golf-app/issues/1999) — Spillnavnet du skriver selv står nå der, uansett om du bytter bane eller tee-off etterpå. Navnet er et vanlig felt på siste steg, ikke en tekst du må trykke på, og det du har fylt ut overlever at siden lastes på nytt.
- [#2011](https://github.com/jdlarssen/golf-app/issues/2011), [#1428](https://github.com/jdlarssen/golf-app/issues/1428) — Melder du deg på en lagturnering med åpen påmelding som allerede er full, sier appen fra med en gang i stedet for å slippe deg inn på en plass som ikke finnes.
- [#2017](https://github.com/jdlarssen/golf-app/issues/2017) — Spiller dere scramble, foursomes, greensome, chapman, gruesome eller patsome, ser purringen nå hele laget som ferdig når lagkortet er ført, så du purrer de riktige spillerne.
- [#2018](https://github.com/jdlarssen/golf-app/issues/2018) — Har du venner eller klubbmedlemmer å velge blant, får du ikke lenger «Du har bare 1 registrert spiller» når du setter opp en runde.
- [#2030](https://github.com/jdlarssen/golf-app/issues/2030) — Trekker du en spiller som allerede er trukket, eller angrer et trekk som ikke lenger gjelder, sier appen fra i stedet for å late som det gikk bra.
- [#2031](https://github.com/jdlarssen/golf-app/issues/2031) — Trykker du «Avslutt likevel» i en gammel fane etter at spillet alt er avsluttet, trekker appen ingen spillere og sier fra at spillet ikke er aktivt.
- [#2033](https://github.com/jdlarssen/golf-app/issues/2033) — Trekker makkeren din seg fra en fourball i cupen, finner du nå «Trekk meg fra cupen» på cup-siden mens arrangøren ennå ikke har bestemt om du spiller alene.
- [#2036](https://github.com/jdlarssen/golf-app/issues/2036) — Blir profilen din ikke lagret når du fullfører den, sier appen fra og beholder det du har skrevet, i stedet for å sende deg videre som om alt gikk bra.
- [#2039](https://github.com/jdlarssen/golf-app/issues/2039) — Du treffer nå «Tilbake til hjem» og de små lenkene på cup-sidene lett med tommelen på mobilen.
- [#2041](https://github.com/jdlarssen/golf-app/issues/2041) — Når laget spiller på ett felles kort, ser du nå lagkameraten med lagets hull på «Spillerstatus», og en patsome-makker som har spilt ferdig, får påminnelse om å levere.
- [#2044](https://github.com/jdlarssen/golf-app/issues/2044) — Taster du feil i handicapet, som «12abc» eller «1,2,3», sier appen nå fra i stedet for å lagre et annet handicap enn du mente.
- [#2045](https://github.com/jdlarssen/golf-app/issues/2045) — Når en makker på et felles lagkort har spilt ferdig uten å levere, dukker spillet nå opp under «Krever handling» i Sekretariatet, også etter at kapteinen har levert.
- [#2048](https://github.com/jdlarssen/golf-app/issues/2048), [#2047](https://github.com/jdlarssen/golf-app/issues/2047) — Taster du handicap for en gjest eller retter det i admin, sjekker vi det nå på samme måte som i profilen. En tastefeil som «12abc» gir feilmelding i stedet for å bli lagret som et annet tall. Feilteksten i fullfør-profil stemmer også med feltet.
- [#2051](https://github.com/jdlarssen/golf-app/issues/2051) — En fourball der én spiller på hver side har trukket seg, står nå som halvert, også når arrangøren alt hadde valgt at makkeren skulle spille alene.
- [#2051](https://github.com/jdlarssen/golf-app/issues/2051), [#2052](https://github.com/jdlarssen/golf-app/issues/2052) — Den som har trukket seg fra en cup, ser ikke lenger «Trekk meg fra cupen» når makkeren spiller alene.
- [#2054](https://github.com/jdlarssen/golf-app/issues/2054) — Avmeldingslenken i månedsbrevet sier nå fra når kontoen er slettet, og spillerskjemaet i admin sier ikke lenger «lagret» når ingenting ble lagret.
- [#2057](https://github.com/jdlarssen/golf-app/issues/2057) — Mailen om at spillet er ferdig viser nå samme stilling som resultatsiden. Har noen trukket seg, er de ikke med i rangeringen, og slagene deres teller ikke for laget.
- [#2059](https://github.com/jdlarssen/golf-app/issues/2059), [#2069](https://github.com/jdlarssen/golf-app/issues/2069) — Legger du til spillere eller gjester i scramble, shamble eller patsome, stopper appen nå på samme tak som påmeldingslenka, og en spiller som har trukket seg teller ikke lenger mot «fullt».
- [#2059](https://github.com/jdlarssen/golf-app/issues/2059), [#2063](https://github.com/jdlarssen/golf-app/issues/2063), [#2075](https://github.com/jdlarssen/golf-app/issues/2075) — Veiviseren sier nå «Inntil 4 lag» for alle lagstørrelser, og guidene lover ikke lenger at best ball tar så mange par du vil.
- [#2061](https://github.com/jdlarssen/golf-app/issues/2061), [#2072](https://github.com/jdlarssen/golf-app/issues/2072) — Står du alt på spillerlista og prøver å melde på et eget lag, får du nå beskjed om at du allerede er påmeldt. Tidligere endte laget uten lagnummer.
- [#2061](https://github.com/jdlarssen/golf-app/issues/2061) — Godtar en medspiller laginvitasjonen før arrangøren har godkjent laget, står dere nå på samme lag når laget blir godkjent.
- [#2062](https://github.com/jdlarssen/golf-app/issues/2062), [#2060](https://github.com/jdlarssen/golf-app/issues/2060) — Trykker du og en annen på siste ledige plass samtidig, kommer bare én av dere inn. Melder to lag seg på i samme øyeblikk, får de hvert sitt lagnummer.
- [#2067](https://github.com/jdlarssen/golf-app/issues/2067) — Sletter kapteinen på laget ditt kontoen midt i runden, står hullene dere har ført, fortsatt på tavla og i resultatet, og du kan spille ferdig og levere.
- [#2068](https://github.com/jdlarssen/golf-app/issues/2068) — «Del resultat»-knappen dukker opp med en gang når runden er avsluttet. Spillsiden, resultattavla og cup-sidene viser nå endringer allerede første gang du åpner dem.
- [#2071](https://github.com/jdlarssen/golf-app/issues/2071) — Acey Deucey, Nines, Nassau, Skins og Bingo Bango Bongo starter ikke lenger med for få spillere. Arrangøren får vite hvor mange formatet trenger.
- [#2074](https://github.com/jdlarssen/golf-app/issues/2074) — Etter lag-påmelding står antallet medspillere nå bare én gang.
- [#2079](https://github.com/jdlarssen/golf-app/issues/2079) — Bytter du til mindre lag eller et annet format etter at lagene er fordelt, forsvinner ikke lenger spillere fra lagkortene. De som ikke får plass, kan du velge inn i de tomme plassene.
- [#2086](https://github.com/jdlarssen/golf-app/issues/2086) — Står en uttaksøkt fast som avdekket uten kamper, får du nå vite at den må ryddes, i stedet for å bli bedt om å prøve igjen.
- [#2064](https://github.com/jdlarssen/golf-app/issues/2064) — Klarer ikke Tørny å rydde bort halvferdige cupmatcher, sier appen nå fra om det i stedet for å be deg prøve igjen.
- [#2085](https://github.com/jdlarssen/golf-app/issues/2085) — Er en spiller slettet etter at uttaket ble levert, ber appen deg nå låse opp uttaket i stedet for å fylle alle plassene.
- [#2087](https://github.com/jdlarssen/golf-app/issues/2087), [#2088](https://github.com/jdlarssen/golf-app/issues/2088) — Feiler noe på en uttaksøkt, står meldingen nå på økten du trykket på, og kapteinen ser at begge lag har levert når kampene lar vente på seg.
- [#2082](https://github.com/jdlarssen/golf-app/issues/2082) — Hikker databasen når kapteinen leverer uttaket, får hen nå beskjed om å prøve igjen i stedet for at økten ikke finnes.
- [#2090](https://github.com/jdlarssen/golf-app/issues/2090), [#2091](https://github.com/jdlarssen/golf-app/issues/2091) — Trykker du «Ingen» i Bingo Bango Bongo, sletter du ikke lenger noe en i flighten har registrert uten at du så det. Laster du siden på nytt, ser du det du nettopp registrerte.
- [#2093](https://github.com/jdlarssen/golf-app/issues/2093), [#2092](https://github.com/jdlarssen/golf-app/issues/2092) — Mister du dekningen midt i runden, viser skjermen det de andre har ført så snart forbindelsen er tilbake. Wolf-hullet viser nå alltid det siste valget.
- [#2148](https://github.com/jdlarssen/golf-app/issues/2148) — Stableford og slagspill med flere enn åtte spillere tar nå med alle du velger, opptil 40. Før falt spiller nummer ni og oppover bort uten at noen sa fra.
- [#2164](https://github.com/jdlarssen/golf-app/issues/2164) — Er du den første som åpner spillet etter starttiden, kommer du nå rett inn i runden i stedet for å havne på en feilside.
</details>

### 1.237.0 · mandag 14. september 2026

<details>
<summary><strong>Lag-handicap i scramble settes som prosent av snittet</strong></summary>

[#2009](https://github.com/jdlarssen/golf-app/issues/2009) — Lag-handicapet i scramble, Ambrose og Florida setter du nå som prosent av lagets snitt-handicap, slik klubbene regner det. Hjelpeteksten viser hva valget ditt tilsvarer av summen.

↳ /admin/games/new · «Sett opp scramble»
</details>

<details>
<summary><strong>Tre på laget i scramble og Ambrose</strong></summary>

[#2009](https://github.com/jdlarssen/golf-app/issues/2009) — Du kan nå velge tre på laget i vanlig scramble og Ambrose, og appen foreslår lag-handicapet for størrelsen du velger.

↳ /admin/games/new · «Sett opp scramble»
</details>

<details>
<summary>1 retting</summary>

- [#1863](https://github.com/jdlarssen/golf-app/issues/1863) — Får ikke appen lest deltakerlista når du melder deg på en cup, sier den fra i stedet for å slippe deg inn i en cup som er full.
</details>

### 1.236.0 · mandag 7. september 2026

<details>
<summary><strong>Slutt på falsk alarm om spillermangel</strong></summary>

[#1794](https://github.com/jdlarssen/golf-app/issues/1794) — Beskjeden om at du mangler spillere dukker nå bare opp når du faktisk står alene, ikke hver gang du har under åtte i lista.

↳ /opprett-spill · «Sett opp en runde»
</details>

<details>
<summary><strong>Ett trykk mindre når du setter opp en runde</strong></summary>

[#1794](https://github.com/jdlarssen/golf-app/issues/1794) — Velger du hva slags arrangement det er, hopper veiviseren rett videre til formatet — «Neste» på det første steget er historie.

↳ /opprett-spill · «Sett opp en runde»
</details>

<details>
<summary><strong>Spill-detaljene samlet på færre kort</strong></summary>

[#1795](https://github.com/jdlarssen/golf-app/issues/1795) — Format og bane står nå i ett kort på spillets admin-side, og «Steng påmelding» har flyttet inn i Påmelding-kortet — mindre å scrolle forbi før du finner det du skal gjøre.

↳ /admin/games · «Åpne spillene»
</details>

<details>
<summary><strong>Mine tall samlet i historikken</strong></summary>

[#1800](https://github.com/jdlarssen/golf-app/issues/1800) — «Mine tall» ligger nå øverst i historikken, sammen med resten av statistikken din — og profilen har fått en ryddigere forside med tydelig vei dit.

↳ /profile/historikk · «Se tallene dine»
</details>

<details>
<summary><strong>Trekk deg fra en cup uten å velte kampene</strong></summary>

[#1814](https://github.com/jdlarssen/golf-app/issues/1814) — Blir du syk midt i en cup kan du nå trekke deg: sier du fra i god tid blir kampene dine halvert, er det under en halvtime til start går de som tap — og i fourball kan makkeren spille videre alene.

↳ /admin/cup · «Åpne cupen»
</details>

<details>
<summary><strong>Mørk modus i hele appen</strong></summary>

[#1833](https://github.com/jdlarssen/golf-app/issues/1833) — Appen følger nå mørk modus på alle skjermer — ikke bare på oppstartsbildet.
</details>

<details>
<summary><strong>Velg antall matcher per økt</strong></summary>

[#1883](https://github.com/jdlarssen/golf-app/issues/1883) — Genererings-veiviseren lar deg nå skru ned antall matcher i hver økt — kjør 12 singler selv om lagene har 16 spillere, så står resten over.

↳ /admin/cup · «Sett opp cupen»
</details>

<details>
<summary><strong>Cup i Ryder Cup-størrelse</strong></summary>

[#1883](https://github.com/jdlarssen/golf-app/issues/1883) — Personlige cuper tar nå 40 deltakere og 36 matcher — nok til et fullt Ryder Cup-oppsett med 16 spillere per lag og kapteiner på toppen.

↳ /admin/cup · «Sett opp cupen»
</details>

<details>
<summary><strong>Kapteinene gjør uttaket selv</strong></summary>

[#1884](https://github.com/jdlarssen/golf-app/issues/1884) — Pek ut en kaptein per lag, så setter de laget for hver økt selv. Ingen får se motstanderens oppstilling før begge har levert.

↳ /admin/cup · «Sett opp kapteiner»
</details>

<details>
<summary><strong>Purr på dem som mangler scorekort</strong></summary>

[#1889](https://github.com/jdlarssen/golf-app/issues/1889) — Har noen ikke levert scorekortet når du skal avslutte runden, kan du purre på dem der og da, i stedet for å markere dem som trukket bare for å komme videre.

↳ / · «Åpne runden din»
</details>

<details>
<summary><strong>Poengmålet er klart før første ball slås</strong></summary>

[#1902](https://github.com/jdlarssen/golf-app/issues/1902) — Du sier hvor mange kamper cupen skal ha i alt, og poengmålet følger tallet. En Ryder Cup som starter med 8 av 28 kamper sier «først til 14,5» fra dag én, ikke 4,5.

↳ /admin/cup · «Sett opp cupen»
</details>

<details>
<summary>11 rettinger</summary>

- [#1810](https://github.com/jdlarssen/golf-app/issues/1810) — Cup-påmeldingen og matchgenereringen slipper ikke lenger noen forbi deltaker- og matchtaket hvis databasen svikter midt i tellingen.
- [#1815](https://github.com/jdlarssen/golf-app/issues/1815) — Serveren står nå i Stockholm i stedet for Washington, så hvert sidebytte i appen venter mindre på data.
- [#1836](https://github.com/jdlarssen/golf-app/issues/1836) — Wolf-valget og Bingo-Bango-Bongo-registreringen dukker nå opp hos resten av flighten med en gang — ingen trenger å laste siden på nytt.
- [#1837](https://github.com/jdlarssen/golf-app/issues/1837) — Velger du arrangement i opprett-veiviseren, følger tastaturet og skjermleseren nå med til steg 2 — før havnet de på toppen av siden uten å si at steget hadde byttet.
- [#1838](https://github.com/jdlarssen/golf-app/issues/1838) — «For få spillere»-banneret på admin-sidene dukker nå bare opp når du faktisk står alene — før maste det helt opp til sju spillere.
- [#1842](https://github.com/jdlarssen/golf-app/issues/1842) — Duellkortet på Resultater i appen viser nå hele lagnavnene — lange navn brytes over flere linjer i stedet for å bli klippet.
- [#1852](https://github.com/jdlarssen/golf-app/issues/1852) — Lengste bogey-fri rekke i sideturneringen sier nå «18 på hull 1–18» — før sto ordet «hull» to ganger.
- [#1858](https://github.com/jdlarssen/golf-app/issues/1858) — Stopper publiseringen av et spill, sier appen nå hva som er galt med formatet du faktisk holder på med — ikke «singles matchplay krever nøyaktig 2 spillere» til en wolf-runde med seks.
- [#1876](https://github.com/jdlarssen/golf-app/issues/1876) — Teksten om hva du beholder når du sletter kontoen er delt i to setninger og lettere å lese.
- [#1895](https://github.com/jdlarssen/golf-app/issues/1895) — Trekker du deg fra en runde, kan du fortsatt se ditt eget scorekort på nettsiden, slik du alt kan i appen. Du kan bare ikke levere det.
- [#1909](https://github.com/jdlarssen/golf-app/issues/1909) — Du kan nå slette kontoen din selv om du er med i en runde som pågår — du blir trukket automatisk, og resten av gruppa spiller videre. Bare den som arrangerer noe uavsluttet må avslutte det først.
</details>

### 1.235.0 · mandag 31. august 2026

<details>
<summary><strong>Spillerne melder seg på cupen selv</strong></summary>

[#1490](https://github.com/jdlarssen/golf-app/issues/1490) — Del påmeldingslenken fra Spillere-rommet, så melder spillerne seg på cupen selv. Du får beskjed hver gang noen melder seg på eller av.

↳ /admin/cup · «Del påmeldingslenken»
</details>

<details>
<summary><strong>Påmelding til klubbens cuper rett fra klubbsiden</strong></summary>

[#1491](https://github.com/jdlarssen/golf-app/issues/1491) — Er cupen fortsatt et utkast, står det «Meld deg på» rett i cup-lista i klubben din. Du trenger ikke vente på at noen sender deg lenken. Er du allerede med, står det «Påmeldt» i stedet.

↳ /klubber · «Åpne klubben»
</details>

<details>
<summary><strong>Én ting om gangen på Hjem</strong></summary>

[#1797](https://github.com/jdlarssen/golf-app/issues/1797) — Hjem viser nå maks ett tips om gangen — installer appen først, så push-varsler, nytt i Tørny og Face ID — i stedet for å stable alle øverst på skjermen.

↳ / · «Åpne Hjem»
</details>

<details>
<summary><strong>Strammere funn-liste på Hjem</strong></summary>

[#1798](https://github.com/jdlarssen/golf-app/issues/1798) — «Spill du kan bli med i» på Hjem holder seg nå til tre kort totalt — klubben først, så venner, så åpne turneringer — resten ligger bak «Se alle».

↳ / · «Åpne Hjem»
</details>

<details>
<summary>15 rettinger</summary>

- [#1560](https://github.com/jdlarssen/golf-app/issues/1560) — Når spillerne har sendt inn nye ideer, løftes Ideer-døra opp blant hoveddørene i Sekretariatet med antallet i klartekst — den siste tause tallpillen er borte.
- [#1632](https://github.com/jdlarssen/golf-app/issues/1632) — «Hull for hull»-visningen på ferdige spill viser nå slagene til alle som kan se resultattavla — før fikk cup-tilskuere og klubbmedlemmer bare navn og tomme streker.
- [#1718](https://github.com/jdlarssen/golf-app/issues/1718) — Skjærer det seg når spillerdataene hentes, blir cup-matchene ikke opprettet. Du får beskjed med en gang, i stedet for matcher med feil tee og feil handicap.
- [#1727](https://github.com/jdlarssen/golf-app/issues/1727) — Lag-invitasjonsmailen sendes nå på språket kapteinen bruker i appen — før gikk den alltid ut på norsk.
- [#1733](https://github.com/jdlarssen/golf-app/issues/1733) — Gullstjerna som markerer utvalgt format i formatkatalogen er nå mørk nok til å ses tydelig — også ute i sola.
- [#1735](https://github.com/jdlarssen/golf-app/issues/1735) — Bytter du inn en reserve i en cup-match, havner hun nå på spillerlista med det samme — og den som meldte forfall forsvinner derfra så snart hun ikke står i flere matcher.
- [#1739](https://github.com/jdlarssen/golf-app/issues/1739) — Konfettien på resultatlista dytter ikke lenger siden sidelengs på mobil.
- [#1747](https://github.com/jdlarssen/golf-app/issues/1747) — Tilbake-pila på hull-for-hull-sidene er like stor som på resten av leaderboardet nå, så du treffer den med tommelen første gang.
- [#1765](https://github.com/jdlarssen/golf-app/issues/1765) — Tilbake-pila på resultattavla holder full trykkflate også når spillnavnet er svært langt — navnet klippes med «…» i stedet for å presse pilene sammen.
- [#1790](https://github.com/jdlarssen/golf-app/issues/1790) — Push-varsler virker igjen når du logger inn med en annen konto på samme enhet — og når du logger ut, rydder appen enhetens push-kobling.
- [#1792](https://github.com/jdlarssen/golf-app/issues/1792) — Bli med-siden er ryddet: «Begge»-valget er borte fra oppsettet, lagspill uten fullt lag kan ikke lenger snikes forbi påmeldingen, og hilsen-feltet ligger bak en «Legg til melding»-lenke til du trenger det.
- [#1793](https://github.com/jdlarssen/golf-app/issues/1793) — Har du ført alle hullene, leverer scorekortet uten ekstra «er du sikker?» — spørsmålet kommer bare når hull mangler. Rediger- og Lever-knappene har også fått mer luft mellom seg, så du ikke trykker feil.
- [#1796](https://github.com/jdlarssen/golf-app/issues/1796) — Putter-bryteren i hull-headeren er blitt mye lettere å treffe med tommelen — trykkflaten er nesten doblet uten at pillen ser annerledes ut.
- [#1799](https://github.com/jdlarssen/golf-app/issues/1799) — Innboksen starter nå med varslene dine — månedsbrev-bryteren har flyttet ned til bunnen av siden.
- [#1804](https://github.com/jdlarssen/golf-app/issues/1804) — Spillerbytte i en personlig cup kan ikke lenger sprenge deltaker-taket — appen sier ifra før byttet gjøres.
</details>

### 1.234.0 · mandag 24. august 2026

<details>
<summary><strong>Bytt inn en reserve når noen melder forfall</strong></summary>

[#1473](https://github.com/jdlarssen/golf-app/issues/1473) — Melder noen forfall før cupen sparkes i gang, bytter du inn en reserve rett på matchkortet — uten å generere kampene på nytt.
</details>

<details>
<summary><strong>Sidepoengene hull for hull</strong></summary>

[#1496](https://github.com/jdlarssen/golf-app/issues/1496) — Resultatsiden viser nå hva som skjedde med sidepoengene på hvert hull: hvem som vant nærmest hullet og lengste drive, hvor mange GIR hvert lag klarte, og hvilke som endte uten vinner.
</details>

<details>
<summary>15 rettinger</summary>

- [#1373](https://github.com/jdlarssen/golf-app/issues/1373) — Deler du resultatlenken, havner ingen på innloggingssiden lenger: Netto/Brutto bytter rett på siden, og knappene som krevde konto er borte.
- [#1385](https://github.com/jdlarssen/golf-app/issues/1385) — «Rediger utkast» tar deg nå tilbake til veiviseren på oppsummeringssteget, med alt du hadde fylt ut, i stedet for det lange skjemaet.
- [#1390](https://github.com/jdlarssen/golf-app/issues/1390) — Småtekst på leaderboard, hull-siden og podiene er løftet til 11px, så statusmerker og etiketter er til å lese i sola.
- [#1391](https://github.com/jdlarssen/golf-app/issues/1391) — Du ser nå varselet om slag som ikke ble lagret på alle skjermer, ikke bare inne i runden.
- [#1578](https://github.com/jdlarssen/golf-app/issues/1578) — På en splittet cup-dag markerer hull-stripa nå hullene du hoppet over i den andre halvrunden — før så de ut som ført.
- [#1611](https://github.com/jdlarssen/golf-app/issues/1611) — Endrer en medspiller et tall du har tastet, sier appen fra. Før kom det varselet bare hvis du hadde vært offline.
- [#1621](https://github.com/jdlarssen/golf-app/issues/1621) — Gulltekst som bærer tall og navn — ledertall, poeng og liga-lederens navn — er nå mørk nok til å leses i sola.
- [#1628](https://github.com/jdlarssen/golf-app/issues/1628) — Retter du et handicap etter at cup-matchene er satt opp, men før runden starter, følger greensome-lagets slag med — så lenge du ikke har tastet inn tallet selv.
- [#1643](https://github.com/jdlarssen/golf-app/issues/1643) — Melder du på et lag, varer invitasjonene til medspillerne dine nå i 14 dager i stedet for 7. Samme frist som resten av spill-invitasjonene, så de rekker fram selv om du setter opp laget en uke eller to før første utslag.
- [#1653](https://github.com/jdlarssen/golf-app/issues/1653) — Åpner du en delt banelenke med et gammelt stegnummer i, starter oppsettet nå fra begynnelsen med banen ferdig valgt. Før havnet du rett i «Klar?» med valg du aldri hadde tatt.
- [#1686](https://github.com/jdlarssen/golf-app/issues/1686) — De grønne bekreftelsene — «Betalt», «Levert», suksess-bannerne — er mørkere nå, så de er lesbare i sollys.
- [#1688](https://github.com/jdlarssen/golf-app/issues/1688) — Mangler alle å levere scorekort, står «Se spillerstatus og send påminnelse» én gang i Avslutt-kortet — ikke to.
- [#1695](https://github.com/jdlarssen/golf-app/issues/1695) — Ferdige best ball-runder viser igjen premiene, rundereferatet og hvem som trakk seg — det sto under tavla og forsvant.
- [#1697](https://github.com/jdlarssen/golf-app/issues/1697) — Låner du bort telefonen, dukker ikke lenger forrige spillers ulagrede slag opp i varselet på Hjem.
- [#1723](https://github.com/jdlarssen/golf-app/issues/1723) — Har alle spillerne trukket seg, står Avslutt-kortet uten den tomme gule boksen — det er ingenting å advare om.
</details>

### 1.233.0 · mandag 17. august 2026

<details>
<summary><strong>Hele scoreskalaen i spesifikk score</strong></summary>

[#1354](https://github.com/jdlarssen/golf-app/issues/1354) — Trykk ⋯ på et hull, så får du alle scorer fra 1 til 15 i ett rutenett med par merket. En tier på par 4 er nå ett trykk i stedet for sju på pluss-knappen.

↳ /demo · «Prøv i demoen»
</details>

<details>
<summary><strong>Beskjed når kortet ditt åpnes igjen</strong></summary>

[#1363](https://github.com/jdlarssen/golf-app/issues/1363) — Åpner arrangøren scorekortet ditt eller hele runden igjen, får du beskjed i innboksen med en gang. Tapp varselet, så lander du rett på runden og kan rette og levere på nytt.

↳ /innboks · «Åpne innboksen»
</details>

<details>
<summary><strong>Lagringsvarselet sier hvilke hull det gjelder</strong></summary>

[#1369](https://github.com/jdlarssen/golf-app/issues/1369) — Kunne ikke et slag lagres, sier varselet nå hvilke hull det gjelder og tar deg rett dit så du kan taste på nytt. Feildetaljene ligger et trykk unna, og varselet kan fjernes når du har sett det.
</details>

<details>
<summary><strong>Lag-tildeling etter påmelding</strong></summary>

[#1669](https://github.com/jdlarssen/golf-app/issues/1669) — Melder spillere seg på enkeltvis i et lagspill, kan du nå fordele dem på lag i Sekretariatet før start — og spillet starter ikke før alle har lag.

↳ /admin/games · «Åpne spillene»
</details>

<details>
<summary>70 rettinger</summary>

- [#1352](https://github.com/jdlarssen/golf-app/issues/1352) — Hull-stripa viser nå hvilke hull som mangler score — et hoppet-over hull ser ikke lenger ferdig ut — og ruller automatisk til hullet du står på.
- [#1353](https://github.com/jdlarssen/golf-app/issues/1353) — Hull-velgeren øverst på hull-siden er lettere å treffe — hvert hull har nå full trykkflate, så du bommer ikke på nabohullet med hansker på.
- [#1355](https://github.com/jdlarssen/golf-app/issues/1355) — Lagringsvarslene på banen (feilmeldinger, «slag venter», Prøv igjen) vises nå på engelsk når appen står på engelsk.
- [#1356](https://github.com/jdlarssen/golf-app/issues/1356) — Putts-knappene og lukkekrysset på hull-siden er lettere å treffe — trykkflaten oppfyller nå 44px-kravet uten at noe ser annerledes ut.
- [#1357](https://github.com/jdlarssen/golf-app/issues/1357) — Åpner du score-arket med tastatur eller skjermleser, lander du nå rett inni arket: Tab holder seg der, og fokus hopper tilbake til ⋯-knappen når du lukker. Samme grep i Wolf-valget.
- [#1362](https://github.com/jdlarssen/golf-app/issues/1362) — Arrangøren kan nå gjenåpne et levert eller godkjent scorekort i sitt eget spill, så en tastefeil ikke låses inn i resultatet.
- [#1364](https://github.com/jdlarssen/golf-app/issues/1364) — Varsler og banneret om avvist scorekort snakker nå ditt språk, også når vi mangler navnet på spilleren, spillet eller den som avviste.
- [#1365](https://github.com/jdlarssen/golf-app/issues/1365) — Når du godkjenner et scorekort ligger hele 18-hulls-kortet åpent foran deg — ikke gjemt bak en «Vis»-lenke.
- [#1366](https://github.com/jdlarssen/golf-app/issues/1366) — Live-tavla står ikke lenger fast på gamle tall etter en lang runde eller en tur i lomma: appen kobler seg opp igjen selv og henter inn scorene som kom mens du var borte.
- [#1367](https://github.com/jdlarssen/golf-app/issues/1367) — Slag som venter på lagring sendes nå automatisk så snart du åpner en spillside — ikke bare fra hull-siden.
- [#1368](https://github.com/jdlarssen/golf-app/issues/1368) — Fører du scoren for en medspiller og tallet blir endret fra deres egen enhet, sier appen fra i stedet for å bytte det stille.
- [#1370](https://github.com/jdlarssen/golf-app/issues/1370) — Statusen «slag venter» på hull-siden gjelder nå bare runden du står i, og «Lever ✓» låses ikke lenger av slag som ligger igjen fra en annen runde.
- [#1371](https://github.com/jdlarssen/golf-app/issues/1371) — Er innloggingen utløpt mens du fører score, får du nå en Logg inn-knapp rett i varselet — i stedet for bare «Prøv igjen».
- [#1372](https://github.com/jdlarssen/golf-app/issues/1372) — Deler to spillere førsteplassen, viser podiet og resultatsiden nå begge som vinnere med «Delt 1. plass»-merke — før fikk den ene sølv.
- [#1374](https://github.com/jdlarssen/golf-app/issues/1374) — Vinnertall, «+N slag» og annen gulltekst er nå mørk nok til å leses i skarpt sollys.
- [#1375](https://github.com/jdlarssen/golf-app/issues/1375) — Det låste back 9-kortet sier nå riktig når resten av tavla åpner: når arrangøren avslutter spillet — ikke «når alle scorekort er godkjent».
- [#1376](https://github.com/jdlarssen/golf-app/issues/1376) — Følger du et spill uten å være logget inn, sier banneret nå fra når nettet ryker – og viser klokkeslettet for siste oppdatering så du ser hvor ferske tallene er.
- [#1380](https://github.com/jdlarssen/golf-app/issues/1380) — Tilbake-knappen i veiviseren tar deg nå ett steg tilbake i stedet for rett ut, og det du har fylt ut står der fortsatt om du laster siden på nytt eller telefonen kaster appen ut av minnet.
- [#1381](https://github.com/jdlarssen/golf-app/issues/1381) — Trykker du «Send på nytt» på en invitasjon, får den sju nye dager, og mottakeren slipper gjennom innloggingen selv om den gamle fristen var ute.
- [#1381](https://github.com/jdlarssen/golf-app/issues/1381) — Ventelista under Spillere merker invitasjoner som har passert fristen med «Utløpt», så du ser hvem som trenger en ny sjanse.
- [#1382](https://github.com/jdlarssen/golf-app/issues/1382) — Planlagt-kortene på spillsiden sier nå at runden starter automatisk ved tee-off, med tidspunktet, så du vet når redigering stenger.
- [#1383](https://github.com/jdlarssen/golf-app/issues/1383) — Åpner du en lenke rett inn i et senere steg av veiviseren uten å ha noe påbegynt, starter du nå på steg 1 i stedet for å møte en oppsummering full av valg du aldri har tatt.
- [#1384](https://github.com/jdlarssen/golf-app/issues/1384) — «Lagre utkast»-knappen sier nå fra hvorfor den er grå når spillet mangler navn.
- [#1387](https://github.com/jdlarssen/golf-app/issues/1387) — Skjermlesere og tastatur ser nå +/−-knappene på hvert spillerkort direkte — kortet er ikke lenger én stor «knapp» som gjemmer dem.
- [#1388](https://github.com/jdlarssen/golf-app/issues/1388) — Gule advarsler («venter på godkjenning», «husk å levere», synk-varsler) har fått mørkere tekst som er lesbar også i sol.
- [#1389](https://github.com/jdlarssen/golf-app/issues/1389) — Bruker du skjermleser, sier innboks-fanen nå hvor mange uleste varsler som venter — og prikken har fått en dypere gulltone som synes bedre i sollys.
- [#1392](https://github.com/jdlarssen/golf-app/issues/1392) — Får ikke innboksen kontakt med databasen, sier appen fra og lar deg prøve igjen — i stedet for å påstå at du ikke har varsler.
- [#1393](https://github.com/jdlarssen/golf-app/issues/1393) — Den røde prikken på Innboks kunne henge igjen etter varsler om spill som var slettet — nå forsvinner den når du åpner innboksen.
- [#1394](https://github.com/jdlarssen/golf-app/issues/1394) — Feiler lagringen når du rydder i innboksen eller skrur av månedsbrevet, sier appen fra og setter alt tilbake — i stedet for å late som det gikk bra.
- [#1395](https://github.com/jdlarssen/golf-app/issues/1395) — Trykker arrangøren «Avvis» to ganger på samme scorekort, får spilleren nå ett varsel — ikke to.
- [#1398](https://github.com/jdlarssen/golf-app/issues/1398) — Publiser- og utkast-knappen viser nå at noe skjer mens lagringen kjører, så du ikke trykker to ganger.
- [#1400](https://github.com/jdlarssen/golf-app/issues/1400) — Velger du «Skjul til slutt» og publiseringen feiler, står valget fortsatt der når du prøver igjen.
- [#1402](https://github.com/jdlarssen/golf-app/issues/1402) — Tastaturfokus er nå synlig også i lister og kort som før klippet bort ringen (profil, klubbhus, varsler, rundehistorikk).
- [#1404](https://github.com/jdlarssen/golf-app/issues/1404) — Logger du ut, ryddes slagene dine av enheten når alt er levert til serveren — og logger noen andre inn på samme telefon, starter de alltid med blanke ark.
- [#1422](https://github.com/jdlarssen/golf-app/issues/1422) — Er du invitert til et lag av en kaptein, viser påmeldingssiden nå en knapp rett til laget i stedet for bare «Forespørsel sendt».
- [#1425](https://github.com/jdlarssen/golf-app/issues/1425) — Lag-pekeren på påmeldingssiden dukker nå opp også når både arrangøren og kapteinen har invitert deg, og bare når vi vet hvilket lag det gjelder.
- [#1427](https://github.com/jdlarssen/golf-app/issues/1427) — Wolf-forklaringen staves riktig («roterende»), og den engelske forsiden fikk tilbake gullordet i avslutnings-CTA-en.
- [#1437](https://github.com/jdlarssen/golf-app/issues/1437) — En utløpt lag-invitasjon kan ikke lenger brukes til å bli med på laget — samme frist-regel som innloggingen har hatt siden tidligere.
- [#1444](https://github.com/jdlarssen/golf-app/issues/1444) — Starter du en cup med vektede poeng, får nå også deltakerne som ikke er inne i appen start-mailen — med beskjed om at vinneren kåres når cupen avsluttes.
- [#1523](https://github.com/jdlarssen/golf-app/issues/1523) — Endrer du starttid, bane eller tee i cup-oppsettet etter at matchene er laget, følger matchene med — de som ikke er startet ennå.
- [#1527](https://github.com/jdlarssen/golf-app/issues/1527) — Spillere uten navn vises nå som «Unknown player» i engelsk visning i stedet for norsk «Ukjent spiller».
- [#1537](https://github.com/jdlarssen/golf-app/issues/1537) — Når et handicap rettes etter at en greensome er satt opp, regnes lag-slagene om. Har arrangøren tastet inn sine egne tall, står de.
- [#1538](https://github.com/jdlarssen/golf-app/issues/1538) — Hjem-kortet viser nå riktig fremdrift for hele laget — makkeren sendes til neste hull og levering, ikke tilbake til hull 1.
- [#1547](https://github.com/jdlarssen/golf-app/issues/1547) — Står du på deltakerlista til en klubb-cup, kommer du inn på cup-siden — også mens cupen fortsatt er et utkast.
- [#1550](https://github.com/jdlarssen/golf-app/issues/1550) — Åpner du en kamp i en ferdigspilt cup som du ikke spilte selv, får du nå se hele scorekortet hull for hull.
- [#1567](https://github.com/jdlarssen/golf-app/issues/1567) — Feiler lagringen av sidevinnerne, sier appen nå «prøv igjen» i stedet for å be deg fylle ut felter som allerede er fylt.
- [#1573](https://github.com/jdlarssen/golf-app/issues/1573) — Delt plassering vises nå riktig på podiet i alle spillformer — medvinnere får samme medalje og «Delt plass»-merke, uansett format.
- [#1574](https://github.com/jdlarssen/golf-app/issues/1574) — Patsome-podiet og -lista viser nå laget som vant øverst — samme retting som for lag-stableford.
- [#1574](https://github.com/jdlarssen/golf-app/issues/1574) — Lag-stableford viser nå riktig lag øverst på podiet og i lista — før kunne lag med lavest nummer ta vinnerplassen fra laget som faktisk vant.
- [#1577](https://github.com/jdlarssen/golf-app/issues/1577) — Spiller dere på ett felles lagkort — scramble, foursomes eller patsome — får du nå «Lever scorekort» når kortet er fullt, uansett hvem på laget som tastet inn slagene.
- [#1584](https://github.com/jdlarssen/golf-app/issues/1584) — Pluss og minus i putte-telleren tar imot et større trykk, så du treffer dem med hansken på.
- [#1586](https://github.com/jdlarssen/golf-app/issues/1586) — I Sekretariatet og på spillere-siden kan du nå åpne hvert levert scorekort med ett trykk og se alle hullene før du godkjenner.
- [#1590](https://github.com/jdlarssen/golf-app/issues/1590) — Tastatur og skjermleser lander nå inne i dialogene (installasjonshjelp, avvis påmelding, formatguide), Tab holder seg der, og Escape lukker.
- [#1595](https://github.com/jdlarssen/golf-app/issues/1595) — Er du arrangør uten å spille selv, blir scorekortet faktisk godkjent når du trykker godkjenn. Før fikk du grønt lys uten at noe ble lagret.
- [#1598](https://github.com/jdlarssen/golf-app/issues/1598) — Godkjenner eller gjenåpner arrangøren et scorekort uten å ha navn i profilen, står det nå «Arrangøren» i varselet — ikke «En spiller» eller «Admin».
- [#1602](https://github.com/jdlarssen/golf-app/issues/1602) — Går spillet bare over ni hull, sier hull-for-hull-siden nå hvilke av de hullene som holdes skjult til slutten — ikke hull som hører til søsterspillet.
- [#1613](https://github.com/jdlarssen/golf-app/issues/1613) — Sender du en spill-invitasjon på nytt, får den nå fersk frist — før kunne en utløpt invitasjon sende en mail som ikke lot mottakeren logge inn.
- [#1615](https://github.com/jdlarssen/golf-app/issues/1615) — Klubbhus-flisen og spillerlista teller nå ventende invitasjoner likt.
- [#1624](https://github.com/jdlarssen/golf-app/issues/1624) — Spill-sidens store knapp skjønner nå lagformat: når lagkortet er ferdig tastet, får også du som ikke fører kortet «Gjennomgå og lever».
- [#1629](https://github.com/jdlarssen/golf-app/issues/1629) — Retter du et handicap, viser spillsidene ny banehandicap med en gang.
- [#1631](https://github.com/jdlarssen/golf-app/issues/1631) — Hull for hull viser nå slagene også for singelkampene i en splittet cup-dag — tabellen var tom før.
- [#1661](https://github.com/jdlarssen/golf-app/issues/1661) — På en splittet cup-dag viser tavla riktig hvilke hull som er med før resten avsløres — ikke «hull 18» når runden slutter på 9.
- [#1662](https://github.com/jdlarssen/golf-app/issues/1662) — Klubbhus-flisen og spillerlista teller nå spillere likt.
- [#1665](https://github.com/jdlarssen/golf-app/issues/1665) — Lukker du produktnytt-banneret og lagringen feiler, kommer banneret tilbake med beskjed — i stedet for å dukke opp igjen uten forklaring.
- [#1666](https://github.com/jdlarssen/golf-app/issues/1666) — Score-arket beholder tastaturfokus også mens det venter på lagring.
- [#1669](https://github.com/jdlarssen/golf-app/issues/1669) — «Foreslå inndeling» for flighter virker igjen — knappen har feilet stille siden den ble laget.
- [#1669](https://github.com/jdlarssen/golf-app/issues/1669) — Formatguiden lover ikke lenger et tak på fire par i best ball.
- [#1670](https://github.com/jdlarssen/golf-app/issues/1670) — Gjenåpner en arrangør uten navn i profilen et spill, sier varselet «Arrangøren» — ikke «Admin».
- [#1673](https://github.com/jdlarssen/golf-app/issues/1673) — Tastaturfokus på det valgte spillformatet i veiviseren har fått en tydelig ring.
- [#1677](https://github.com/jdlarssen/golf-app/issues/1677) — Redigerer du en planlagt greensome-kamp i cupen, står lag-slagene du har satt fortsatt der etterpå. Før forsvant de i det du lagret.
</details>

## Før ukeslippene (1.0 – 1.232)

<details>
<summary><strong>Versjon per endring — 1.0 til 1.232</strong></summary>

### Funksjoner

<details>
<summary><strong>1.232 · Hvorfor Tørny?</strong></summary>

[#1419](https://github.com/jdlarssen/golf-app/issues/1419) — Ny side som viser hva du får i Tørny: null kroner, over 20 spillformater, cup og liga, og at alle blir med rett fra nettleseren. Send den til gjengen som lurer på hvorfor dere skal spille her.

↳ /hvorfor-torny · «Se hva du får»
</details>

<details>
<summary><strong>1.231 · Cupene dine samlet på ett sted</strong></summary>

[#1463](https://github.com/jdlarssen/golf-app/issues/1463) — Cup-lista i Klubbhuset viser nå alle cupene du er med i, ikke bare dem du har satt opp selv. Er du satt opp på en spillerliste, eller har du spilt en cup, ligger den der — med hvem som vant på de ferdige. Da finner du fram uten å lete etter varselet i innboksen.

↳ /admin/cup · «Åpne cupene»
</details>

<details>
<summary><strong>1.230 · Ingen kvalifiserte på nærmest hullet</strong></summary>

[#1530](https://github.com/jdlarssen/golf-app/issues/1530) — Traff ingen greenen? Nå kan du svare «Ingen kvalifiserte» på nærmest hullet og lengste drive. Hullet teller som ferdig registrert, gir ingen poeng, og stopper ikke lenger avslutningen av cupen.

↳ /admin/cup · «Åpne cupene»
</details>

<details>
<summary><strong>1.229 · MVP og «dro ned mest»</strong></summary>

[#1508](https://github.com/jdlarssen/golf-app/issues/1508) — Cup-resultatsiden kårer nå cupens MVP, og spilleren som dro mest ned mot eget banehandicap. Deler flere toppen, kåres de sammen.

↳ /admin/cup · «Åpne cupene»
</details>

<details>
<summary><strong>1.228 · Poengregnskap per spiller</strong></summary>

[#1497](https://github.com/jdlarssen/golf-app/issues/1497) — Cup-resultatsiden viser nå hvor mange poeng hver spiller dro inn. Brett ut en rad for å se kamp for kamp og sidepoengene som ga uttelling, og din egen rad er løftet fram.

↳ /admin/cup · «Åpne cupene»
</details>

<details>
<summary><strong>1.227 · Avslutt cupen i ett trykk</strong></summary>

[#1501](https://github.com/jdlarssen/golf-app/issues/1501) — «Avslutt cupen» avslutter nå alle kampene for deg i ett trykk og kårer vinneren, i stedet for at du må innom hver eneste kamp. Mangler noen scorekort, sier appen fra og lar deg avslutte likevel; og et matchkort viser «Scorekort levert» så du ser når en kamp er klar.

↳ /admin/cup · «Åpne cupene»
</details>

<details>
<summary><strong>1.226 · Cup-resultatene på egen side</strong></summary>

[#1468](https://github.com/jdlarssen/golf-app/issues/1468) — Cup-siden viser nå bare kampene mens de spilles, og resultatene får en egen side som åpner når arrangøren avslutter cupen. Da slipper du å få fasiten servert før seremonien.

↳ /admin/cup · «Åpne cupene»
</details>

<details>
<summary><strong>1.225 · Flere sidepoeng-vinnere og GIR</strong></summary>

[#1489](https://github.com/jdlarssen/golf-app/issues/1489) — Nærmest hullet og lengste drive kan nå ha flere vinnerplasser på samme hull (én per flight), og GIR er ny sidepoeng-type: etter runden taster du hvor mange greener hvert lag traff, og poengene legges rett i cup-totalen.

↳ /admin/cup · «Åpne cupene»
</details>

<details>
<summary><strong>1.224 · Cup-oppsettet i tre rom</strong></summary>

[#1472](https://github.com/jdlarssen/golf-app/issues/1472) — Å sette opp en cup er nå delt i tre: du setter bane og format ett sted, melder på spillere et annet, og fordeler lagene til slutt når du genererer matchene.

↳ /admin/cup · «Åpne cupene»
</details>

<details>
<summary><strong>1.220 · Splittet cup-dag: én runde, én levering</strong></summary>

[#1466](https://github.com/jdlarssen/golf-app/issues/1466) — På en splittet cup-dag går du nå rett fra hull 9 til hull 10, og hull-stripa viser alle 18 hullene som ett vanlig scorekort. Du leverer bare én gang — på hull 18 — så begge delspillene blir levert samtidig.

↳ / · «Åpne Hjem»
</details>

<details>
<summary><strong>1.219 · Splittet cup-dag: ett kort inn i runden, ett kort inn i cupen</strong></summary>

[#1449](https://github.com/jdlarssen/golf-app/issues/1449) — På en splittet cup-dag ser du nå ett kort på Hjem som tar deg rett inn i føringen fra hull 1 — ikke tre kort for samme runde. Når dagen er ferdigspilt, samler ett cup-merket kort hele dagen og fører deg rett inn i cupen.

↳ / · «Åpne Hjem»
</details>

<details>
<summary><strong>1.218 · Hele oppskriften på å arrangere golfturnering</strong></summary>

[#1267](https://github.com/jdlarssen/golf-app/issues/1267) — En ny guide tar deg gjennom bane, påmelding, spillform, handicap og premier, og herfra går du videre til en egen side for firmagolfen, vennegjengen eller klubbkvelden med opplegget som passer akkurat din gjeng. Guiden sier også rett ut når du heller bør bruke klubbens eget system.

↳ /arranger-golfturnering · «Les guiden»
</details>

<details>
<summary><strong>1.216 · Splittet cup-dag: 9 + 9 med greensome og best ball</strong></summary>

[#1441](https://github.com/jdlarssen/golf-app/issues/1441) — Sett opp en splittet cup-dag: greensome ute, best ball og to singler inne blir fire cup-konkurranser i én runde. Du vekter poengene selv, legger på sidepoeng for nærmest hullet og lengste drive, og resultatet holdes hemmelig til du avslutter runden.

↳ /opprett-spill · «Sett opp en cup-dag»
</details>

<details>
<summary><strong>1.215 · Feiltastet e-post? Rett den på stedet</strong></summary>

[#1346](https://github.com/jdlarssen/golf-app/issues/1346) — Venter du på en kode som aldri kommer, tar «Feil adresse? Endre e-post» deg rett tilbake til e-postfeltet med adressen klar til retting — også i appen på telefonen, der det ikke finnes noen tilbake-knapp.

↳ /login · «Endre e-post»
</details>

<details>
<summary><strong>1.214 · Åtte spillformer forklart helt ut</strong></summary>

[#1266](https://github.com/jdlarssen/golf-app/issues/1266) — Texas scramble, wolf, skins, nassau, stableford, best ball, greensome og bingo bango bongo har nå fulle regelsider med mellomtitler, en egen bolk om hvordan handicapet regnes, og svar på spørsmålene som går igjen.

↳ /spillformater · «Les reglene»
</details>

<details>
<summary><strong>1.213 · Glemte putter? Fyll dem inn etterpå</strong></summary>

[#1290](https://github.com/jdlarssen/golf-app/issues/1290) — Har du ført putter på nesten hele runden, kan du nå fylle inn hullene du glemte — både på leveringssiden mens runden pågår, og fra resultatlista etter at spillet er avsluttet. Ett trykk per hull, så teller runden i putte-snittet ditt.

↳ Resultatlista · «Før putter»
</details>

<details>
<summary><strong>1.212 · Putte-panelet gir utbytte fra første putt</strong></summary>

[#1290](https://github.com/jdlarssen/golf-app/issues/1290) — Putte-panelet viser nå putter per hull fra første hull du fører, og sier tydelig hvor mange hull som mangler før snittet ditt teller. Har du aldri ført en putt, dukker panelet ikke opp.

↳ /profile/historikk · «Se putte-statistikken»
</details>

<details>
<summary><strong>1.211 · En forside som forteller hva Tørny er</strong></summary>

[#1265](https://github.com/jdlarssen/golf-app/issues/1265) — Åpner du Tørny uten å være logget inn, møter du nå en forside som forteller hva appen er, viser spillformene og en levende tavle, og lar deg prøve demoen eller lage din egen turnering med en gang.

↳ / · «Prøv Tørny»
</details>

<details>
<summary><strong>1.210 · Appikonet tilpasser seg Androids maskering</strong></summary>

[#1278](https://github.com/jdlarssen/golf-app/issues/1278) — Appikonet tilpasser seg nå Androids ikon-maskering, så det ikke lenger blir beskåret eller får svarte kanter når du installerer Tørny på hjemskjermen.
</details>

<details>
<summary><strong>1.209 · Delte turneringslenker som selger seg selv</strong></summary>

[#1268](https://github.com/jdlarssen/golf-app/issues/1268) — Deler du live-lenken til en turnering, viser den nå turneringsnavnet i meldinger og sosiale medier, bærer en diskret Tørny-logo, og gir gjester en «lag din egen»-knapp rett under resultatene.

↳ /login · «Lag din egen turnering gratis»
</details>

<details>
<summary><strong>1.208 · Spillformatene er åpne for alle</strong></summary>

[#1264](https://github.com/jdlarssen/golf-app/issues/1264) — Guiden med alle spillformene kan nå leses uten innlogging, så du kan dele den med hvem som helst. Tørny-lenker får også et skikkelig delingsbilde i meldinger og sosiale medier.

↳ /spillformater · «Se spillformene»
</details>

<details>
<summary><strong>1.206 · Enklere liga-oppsett</strong></summary>

[#1144](https://github.com/jdlarssen/golf-app/issues/1144) — Ligaen kjører nå alltid netto, som resten av appen. Valget mellom netto og brutto er borte, så du blir raskere ferdig med oppsettet.

↳ /admin/liga/new · «Sett opp en liga»
</details>

<details>
<summary><strong>1.205 · Sponsorlogo på premiebordet</strong></summary>

[#1052](https://github.com/jdlarssen/golf-app/issues/1052) — Last opp sponsorens logo per premie, så vises den på premiebordet, tavla og tilskuerlenken i stedet for bare navnet.

↳ /opprett-spill · «Sett opp premiebordet»
</details>

<details>
<summary><strong>1.204 · Enklere sideturnering-oppsett</strong></summary>

[#1139](https://github.com/jdlarssen/golf-app/issues/1139) — Sideturneringen kjører nå alltid full pakke. Forhåndsvalg-menyen og den lange kategori-lista er borte, så du er raskere ferdig med oppsettet.

↳ /opprett-spill · «Sett opp en runde»
</details>

<details>
<summary><strong>1.203 · Opprett klubb på to felt</strong></summary>

[#1137](https://github.com/jdlarssen/golf-app/issues/1137) — Å opprette en klubb spør nå bare om navn og eierens e-post. Medlemstak og varighet setter du på klubbsiden etterpå, når klubben først er oppe.

↳ /admin/klubber/ny · «Opprett klubb»
</details>

<details>
<summary><strong>1.202 · Avstand til green på hullskjermen</strong></summary>

[#1210](https://github.com/jdlarssen/golf-app/issues/1210) — Hullskjermen viser nå «~X m til green» fra din egen GPS-posisjon. Avstanden bygger på punkter dere samler inn selv: etter at du har tastet score ved greenen, lagrer du posisjonen med ett trykk — jo flere som pinner, jo bedre treffer tallet.
</details>

<details>
<summary><strong>1.201 · Bla i åpne turneringer før du logger inn</strong></summary>

[#1185](https://github.com/jdlarssen/golf-app/issues/1185) — Nå trenger du ikke konto for å se hva som er på gang. Kommer du til Tørny uinnlogget, møter du en liste over åpne turneringer du kan bli med i. Trykk deg inn på en for å se den nærmere, og logg inn når du vil melde deg på.

↳ /finn-turneringer · «Finn turneringer»
</details>

<details>
<summary><strong>1.200 · Se hvor stor potten er blitt</strong></summary>

[#1175](https://github.com/jdlarssen/golf-app/issues/1175) — Har runden en startkontingent, ser du nå den innbetalte potten rett ved siden av prisen — «Potten er oppe i 800 kr» — så du ser hva som står på spill, ikke bare hva det koster å bli med.

↳ /finn-turneringer · «Finn turneringer»
</details>

<details>
<summary><strong>1.199 · Se hvem du kjenner som er med</strong></summary>

[#1193](https://github.com/jdlarssen/golf-app/issues/1193) — Før du melder deg på en runde, ser du hvem som alt er med: kjenner du noen av dem, står de med navn — «Jonas og 2 andre du kjenner er med» — ellers et ærlig antall, som «3 har blitt med».

↳ /finn-turneringer · «Finn turneringer»
</details>

<details>
<summary><strong>1.198 · Serien din vokser uke for uke</strong></summary>

[#1194](https://github.com/jdlarssen/golf-app/issues/1194) — Spiller du runder flere uker på rad, teller Tørny nå serien din. Den vises i Statistikk-fanen, som en liten 🔥-chip på hjem-siden mens den er i gang, og du får en vennlig gratulasjon når en ny runde forlenger den. Hopper du over en uke, nullstilles den stille, uten mas eller nedtelling.

↳ /profile/historikk · «Statistikk»
</details>

<details>
<summary><strong>1.197 · Se når invitasjonen går ut</strong></summary>

[#1179](https://github.com/jdlarssen/golf-app/issues/1179) — Blir du invitert til en runde, ser du nå hvor lenge invitasjonen gjelder: en dato i invitasjons-e-posten, og en vennlig nedtelling på innloggingssiden, som «Invitasjonen din utløper om 3 dager».

↳ /login · «Logg inn»
</details>

<details>
<summary><strong>1.196 · Publiser-knappen viser hva du lager</strong></summary>

[#1171](https://github.com/jdlarssen/golf-app/issues/1171) — På siste steg i oppsettet oppsummerer publiser-knappen spillet ditt rett på knappen: «Publiser — 4 spillere · Best ball · Byneset». Du ser hva som blir opprettet før du trykker.

↳ /admin/games/new · «Opprett spill»
</details>

<details>
<summary><strong>1.195 · Tee-off er fylt ut på forhånd</strong></summary>

[#1171](https://github.com/jdlarssen/golf-app/issues/1171) — Når du oppretter et nytt spill, står tee-off allerede på førstkommende lørdag klokka 09:00. Passer det ikke, endrer du det på ett tapp — men du slipper å taste dato og tid fra blanke felt.

↳ /admin/games/new · «Opprett spill»
</details>

<details>
<summary><strong>1.194 · Installer-tipset venter til du er varm</strong></summary>

[#1186](https://github.com/jdlarssen/golf-app/issues/1186) — Installer-tipset på Hjem popper ikke lenger opp med det samme du logger inn første gang. Det venter til ditt andre besøk, så du får kjent litt på appen før den ber deg legge den til på hjemskjermen. Har du alt lukket tipset, eller kjører appen installert, er alt som før.

↳ / · «Legg til på hjemskjerm»
</details>

<details>
<summary><strong>1.193 · Liga-oppsett med utfylte datoer og tydelige deler</strong></summary>

[#1178](https://github.com/jdlarssen/golf-app/issues/1178) — Når du setter opp en liga er sesong-datoene fylt ut på forhånd, med i dag som start og en fornuftig sesongslutt, så rundeoversikten dukker opp med en gang. De seks delene er nummererte «Del 1 av 6» til «Del 6 av 6», så du ser hvor mye som gjenstår. Du endrer alt fritt.

↳ /admin/liga · «Sett opp liga»
</details>

<details>
<summary><strong>1.192 · Se hvor langt du er i runden</strong></summary>

[#1172](https://github.com/jdlarssen/golf-app/issues/1172) — Øverst på hull-siden står det nå «av 18» rett etter hull-nummeret, så du ser med ett blikk hvor langt du er kommet i runden.
</details>

<details>
<summary><strong>1.191 · Kom i gang som arrangør, uten blanke ark</strong></summary>

[#1177](https://github.com/jdlarssen/golf-app/issues/1177) — Som ny arrangør ser du nå en kom-i-gang-liste i Sekretariatet: «Konto opprettet» er allerede huket av, så du har tre steg igjen: lag en bane, opprett første spill og inviter spillere. Lista fyller seg opp etter hvert, og forsvinner når du er i gang.

↳ /admin · «Kom i gang»
</details>

<details>
<summary><strong>1.190 · Ryddigere innboks</strong></summary>

[#1133](https://github.com/jdlarssen/golf-app/issues/1133) — Innboksen har nå én rydde-knapp i stedet for to. Har du uleste varsler sier den «Marker alle som lest»; er alt lest bytter den til «Tøm leste» — ingen to-tapp-rekkefølge å tenke på. Varsel-bjella i toppen er borte; innboks-fanen nederst viser den samme prikken.

↳ /innboks · «Innboks»
</details>

<details>
<summary><strong>1.189 · Sett navnet ditt før du logger inn</strong></summary>

[#1173](https://github.com/jdlarssen/golf-app/issues/1173) — I prøvespillet kan du nå skrive navnet ditt og se det på ditt eget spillerkort og øverst på tavla. Går du videre for å lage konto, ligger navnet allerede klart i skjemaet — du fortsetter der du slapp.

↳ /demo · «Fortsett»
</details>

<details>
<summary><strong>1.188 · Onboardingen starter aldri på null</strong></summary>

[#1170](https://github.com/jdlarssen/golf-app/issues/1170) — Når du skal fullføre profilen ser du nå en liten fremdriftsrad med tre steg: «Konto opprettet» er allerede huket av, så du har to steg igjen. Du starter med driv i stedet for blanke ark.

↳ /complete-profile · «Fullfør profilen»
</details>

<details>
<summary><strong>1.187 · Se spillet før du fyller ut profilen</strong></summary>

[#1176](https://github.com/jdlarssen/golf-app/issues/1176) — En invitert spiller lander nå rett på spillet, ikke på profilskjemaet. Du ser leaderboardet og hvem som er med med en gang; navn og handicap fyller du inn når du skal taste ditt første slag.
</details>

<details>
<summary><strong>1.186 · Invitasjonen viser hva du blir med på</strong></summary>

[#1169](https://github.com/jdlarssen/golf-app/issues/1169) — En invitert spiller ser nå turneringen på innloggingssiden — hvem som inviterte, spillnavn, spillformat, bane og tee-off — før de taster e-posten sin, i stedet for å møte kode-veggen blindt.

↳ /login · «Logg inn»
</details>

<details>
<summary><strong>1.184 · Trakta fra invitasjon til første slag</strong></summary>

[#1192](https://github.com/jdlarssen/golf-app/issues/1192) — Nøkkeltall-kortet i Sekretariatet viser nå hvor mange inviterte som ba om kode, logget inn, fullførte profilen og tastet sitt første slag — så du ser hvor nye spillere faller fra på veien inn.

↳ /admin · «Se nøkkeltallene»
</details>

<details>
<summary><strong>1.183 · Premieutdeling på alle spillformer</strong></summary>

[#1119](https://github.com/jdlarssen/golf-app/issues/1119) — Premieutdelingen ved rundeslutt — premie koblet til vinner — dukker nå opp på alle spillformene, ikke bare slagspill, stableford og best ball: også scramble, shamble, Wolf, Nassau, Skins, Nines og resten av gjengen.

↳ /opprett-spill · «Sett opp en runde»
</details>

<details>
<summary><strong>1.181 · Premiebord og sponsorer</strong></summary>

[#1051](https://github.com/jdlarssen/golf-app/issues/1051) — Du kan nå legge inn et premiebord på spillet: premie og eventuell sponsor for 1.–3. plass og for lengste drive og nærmest flagget. Spillerne ser bordet før start på spill-hjem og påmeldingssiden, sponsorene får en tekststripe på tavla, tilskuerlenken og embed-en, og når runden er ferdig kobles premiene til vinnerne i en egen premieutdeling under podiet — uansett spillform.

↳ /opprett-spill · «Sett opp en runde»
</details>

<details>
<summary><strong>1.179 · Et lettere steg 2 i veiviseren</strong></summary>

[#1065](https://github.com/jdlarssen/golf-app/issues/1065) — Steg 2 er nå bare antall og spillform. Påmeldingsvalget ligger i klartekst på Klar-steget, og handicap-justering og startkontingent bor under «Vis avanserte innstillinger» samme sted — en vanlig kompisrunde settes opp uten å se noen av dem.

↳ /opprett-spill · «Sett opp en runde»
</details>

<details>
<summary><strong>1.178 · Godkjenn scorekort i ett tapp</strong></summary>

[#1067](https://github.com/jdlarssen/golf-app/issues/1067) — Godkjenning av leverte scorekort er nå ett tapp per spiller: bekreft-dialogen er borte, og etter hver godkjenning lander du rett tilbake på scorekort-lista i stedet for øverst på siden.

↳ /admin/games · «Se spillene dine»
</details>

<details>
<summary><strong>1.177 · Du står allerede på spillerlista</strong></summary>

[#1066](https://github.com/jdlarssen/golf-app/issues/1066) — Setter du opp en kompisrunde, står du allerede avhaket som spiller når du kommer til spillervalget — ett tapp mindre for alle som spiller selv, ett tapp å fjerne seg for de få som bare arrangerer.

↳ /opprett-spill · «Sett opp en runde»
</details>

<details>
<summary><strong>1.176 · Onboarding på to felt</strong></summary>

[#1064](https://github.com/jdlarssen/golf-app/issues/1064) — Ny i Tørny? Nå er det bare navn og handicap som skal til før du er klar til å spille — kjønn, spillerklasse og kallenavn kan du sette senere på profilen.

↳ /profile · «Åpne profilen»
</details>

<details>
<summary><strong>1.175 · Videre til neste hull uten å vente på flighten</strong></summary>

[#1058](https://github.com/jdlarssen/golf-app/issues/1058) — Har du tastet din egen score, er «Neste hull» klar med ett tapp — du venter ikke lenger på at medspillernes tall skal komme inn. En liten linje under kortene viser hvor mange scorer som mangler på hullet.
</details>

<details>
<summary><strong>1.174 · Tee-en velger seg selv når banen bare har én</strong></summary>

[#1059](https://github.com/jdlarssen/golf-app/issues/1059) — Velger du en bane med bare én tee i veiviseren, står tee-en klar med en gang — rett på Neste uten å åpne nedtrekkslista.

↳ /opprett-spill · «Sett opp en runde»
</details>

<details>
<summary><strong>1.173 · Ferdig utfylt e-post fra invitasjonsmailen</strong></summary>

[#1056](https://github.com/jdlarssen/golf-app/issues/1056) — Tapper du login-lenken i en invitasjonsmail, står e-postadressen allerede utfylt — bare trykk «Send meg kode».
</details>

<details>
<summary><strong>1.172 · Startkontingent med Vipps</strong></summary>

[#1049](https://github.com/jdlarssen/golf-app/issues/1049) — Ta betalt for runden: sett en startkontingent og legg inn Vipps-nummeret ditt, så ser spillerne beløpet når de melder seg på. Underveis huker du av hvem som har betalt, ser «17 av 24 betalt», og purrer de som mangler med ett trykk.

↳ /admin/games · «Se spillene dine»
</details>

<details>
<summary><strong>1.171 · Prøvespill uten innlogging</strong></summary>

[#1042](https://github.com/jdlarssen/golf-app/issues/1042) — Nå kan hvem som helst prøve Tørny uten å logge inn: åpne prøvespillet, tast noen slag og se deg selv klatre på tavla mot tre motspillere — ingenting lagres, og «Kom i gang» tar deg rett til å lage din egen turnering.

↳ /demo · «Prøv Tørny»
</details>

<details>
<summary><strong>1.170 · Liga-tavla på klubbens nettside</strong></summary>

[#1024](https://github.com/jdlarssen/golf-app/issues/1024) — Slå på «Tavle til klubbsiden» og lim liga-tabellen eller live-leaderboardet inn på klubbens nettside eller infoskjerm — tavla oppdaterer seg selv og lenker tilbake til Tørny.

↳ /admin/liga · «Se ligaene dine»
</details>

<details>
<summary><strong>1.169 · Offentlige banesider</strong></summary>

[#1023](https://github.com/jdlarssen/golf-app/issues/1023) — Banene i Tørny har fått egne offentlige sider med slope, rating og hull for hull — Google finner dem, og «Arranger runde her» tar deg rett inn i veiviseren med banen valgt.

↳ /baner · «Se banene»
</details>

<details>
<summary><strong>1.168 · Offentlig påmeldingsside med plakat</strong></summary>

[#1022](https://github.com/jdlarssen/golf-app/issues/1022) — Påmeldingslenken viser nå en offentlig side med bane, tid og hvem som er med, gir et delebilde i chatten når du deler den, og har en print-klar plakat med QR-kode til oppslagstavla.

↳ /admin · «Skriv ut plakat»
</details>

<details>
<summary><strong>1.166 · Gjestespiller</strong></summary>

[#1009](https://github.com/jdlarssen/golf-app/issues/1009) — Ta med en kompis uten konto: legg til gjest med navn og handicap i veiviseren eller på spillerlista, markøren fører scoren underveis, og etter runden sender du resultatet til gjestens e-post så kontoen blir deres.

↳ /opprett-spill · «Legg til gjest»
</details>

<details>
<summary><strong>1.165 · Nøkkeltall i Sekretariatet</strong></summary>

[#1010](https://github.com/jdlarssen/golf-app/issues/1010) — Klubbhuset viser nå et «Nøkkeltall»-kort med hvor mange spillere og gjenger som har tatt runde nummer to, og hvor mange runder som fullføres per uke — så du ser om rundene sår nye runder.

↳ /admin · «Se tallene»
</details>

<details>
<summary><strong>1.163 · Revansje?</strong></summary>

[#1007](https://github.com/jdlarssen/golf-app/issues/1007) — Avsluttet du en runde, får du nå en «Revansje?»-knapp som åpner opprett-veiviseren ferdig utfylt med samme bane, format, sideturnering og spillerliste. Alle deltakere ser knappen, ikke bare arrangøren — bli med i en runde, og du kan sette opp den neste selv.

↳ /opprett-spill · «Revansje?»
</details>

<details>
<summary><strong>1.161 · Rett en publisert lansering</strong></summary>

[#993](https://github.com/jdlarssen/golf-app/issues/993) — Har en lansering gått ut med en feil i tittel, tekst eller lenke, kan du nå rette den fra «Lanseringer» i Sekretariatet. Rettingen følger med til varslene som alt er sendt ut — uten å dukke opp på nytt hos dem som har lukket det.

↳ /admin/lanseringer · «Rediger»
</details>

<details>
<summary><strong>1.160 · Engelsk delekort</strong></summary>

[#971](https://github.com/jdlarssen/golf-app/issues/971) — Deler du resultatkortet til gruppechatten mens du er på engelsk, får du nå et engelsk kort — «WINNER», «38 points», engelsk dato og tagline — i stedet for norsk tekst.
</details>

<details>
<summary><strong>1.159 · Se runderesultatet rett fra Hjem</strong></summary>

[#986](https://github.com/jdlarssen/golf-app/issues/986) — Avsluttede spill på Hjem vises nå som tette runde-rader med brutto og netto, så du ser hvordan du gjorde det uten å åpne hvert spill.

↳ / · «Se rundene dine»
</details>

<details>
<summary><strong>1.158 · Tell puttene dine</strong></summary>

[#939](https://github.com/jdlarssen/golf-app/issues/939) — Du kan nå telle putter per hull i slag- og stablefordspill. Slå på «Registrer putter» på hull-skjermen, før puttene mens du spiller, og se putte-snittet ditt under Historikk.
</details>

<details>
<summary><strong>1.157 · Foreslå en idé til Tørny</strong></summary>

[#984](https://github.com/jdlarssen/golf-app/issues/984) — Nå kan du sende inn en idé til Tørny rett fra Klubbhuset. Blir den bygd, får du beskjed: «Vi bygde det du foreslo.»

↳ /foreslaa-ide · «Foreslå en idé»
</details>

<details>
<summary><strong>1.156 · Del live-lenke og følg turneringen fra sidelinjen</strong></summary>

[#938](https://github.com/jdlarssen/golf-app/issues/938) — Del en live-lenke så familie og klubbkompiser kan følge turneringen mens den spilles — og se hele feltet på tvers av flights — uten å logge inn. Oppretteren slår funksjonen på i spillet, og lenken virker som en permanent resultatslenke etter at runden er ferdig.
</details>

<details>
<summary><strong>1.155 · Heia medspillerne med emoji</strong></summary>

[#943](https://github.com/jdlarssen/golf-app/issues/943) — Nå kan du kaste en emoji — 👏 🔥 😂 💪 ⛳ 🐦 — på hvem som helst sin rad på resultattavla, både mens dere spiller og etter at runden er ferdig, og reaksjonene dukker opp live for alle i spillet.
</details>

<details>
<summary><strong>1.154 · Feir bragdene fra runden</strong></summary>

[#947](https://github.com/jdlarssen/golf-app/issues/947) — Gjør du en hole-in-one, eagle, turkey eller snowman i en runde, får du nå beskjed om det når spillet avsluttes. På profilen har du også fått en bragd-vegg: alle bragdene dine gjennom årene samlet på ett brett. De du har klart lyser i gull, resten venter på tur.

↳ /profile/historikk · «Statistikk»
</details>

<details>
<summary><strong>1.153 · Følg handicap-formen din</strong></summary>

[#941](https://github.com/jdlarssen/golf-app/issues/941) — Profilen viser nå en handicap-form-graf: score-differansen for hver runde tegnet over tid, så du ser om formen peker rett vei. Lavere er bedre — en kurve som faller betyr at du spiller bedre mot banens vanskelighet. Differansen fryses når runden avsluttes.

↳ /profile/historikk · «Statistikk»
</details>

<details>
<summary><strong>1.152 · Del resultatet i gruppechaten</strong></summary>

[#942](https://github.com/jdlarssen/golf-app/issues/942) — Når runden er ferdig kan du nå dele et pent resultatkort rett i WhatsApp eller Messenger. Kortet viser vinneren, topp 3 og din egen plassering — pluss dine morsomme sideturnering-seire denne runden (Konge av par 3, flest birdier, Snowman …). Ett trykk på «Del resultat» på leaderboardet, ingen skjermdump og beskjæring.
</details>

<details>
<summary><strong>1.151 · Varsler rett på telefonen</strong></summary>

[#24](https://github.com/jdlarssen/golf-app/issues/24) — Slå på varsler i profilen, så plinger telefonen når noen inviterer deg, et kort venter på godkjenning eller resultatet er klart, selv når appen er lukket. Telefonen spør om lov én gang.

↳ /profile · «Slå på varsler»
</details>

<details>
<summary><strong>1.150 · Tee-off rett i kalenderen</strong></summary>

[#945](https://github.com/jdlarssen/golf-app/issues/945) — Har spillet en planlagt tee-off, kan du nå legge den rett i telefonkalenderen. Du får et varsel en time før, så tee-tiden ikke glipper, og «Vis på kart» finner veien til banen.
</details>

<details>
<summary><strong>1.149 · Lettere å taste med hanske</strong></summary>

[#944](https://github.com/jdlarssen/golf-app/issues/944) — Pluss- og minus-knappene på hull-skjermen er større, så de er lette å treffe med hanske og én hånd. Taster du feil, fjerner «Angre» scoren med ett trykk — ingen omvei innom menyen.
</details>

<details>
<summary><strong>1.148 · Din sesong i tall</strong></summary>

[#946](https://github.com/jdlarssen/golf-app/issues/946) — Statistikk-fanen i historikken åpner nå med en sesong-oppsummering. Velg år, så ser du runder, snitt, beste runde og bragdene dine for den sesongen, satt opp mot året før. Snømenn teller vi for seg, for de er ingen bragd.

↳ /profile/historikk · «Se sesongen din»
</details>

<details>
<summary><strong>1.147 · Runder på én linje</strong></summary>

[#962](https://github.com/jdlarssen/golf-app/issues/962) — Runder-fanen i historikken er strammet inn: hver runde er nå én trykkbar rad med brutto stort og resultatet ved siden av, så du skanner hele sesongen i stedet for å scrolle gjennom høye kort.

↳ /profile/historikk · «Se rundene dine»
</details>

<details>
<summary><strong>1.146 · Snitt og beste per bane</strong></summary>

[#940](https://github.com/jdlarssen/golf-app/issues/940) — Historikken din åpner nå på statistikken: formkurven din og et nytt «Baner»-panel med snitt, beste og antall runder per bane. Den gamle runde-for-runde-lista ligger ett trykk unna under «Runder».

↳ /profile/historikk · «Se tallene dine»
</details>

<details>
<summary><strong>1.145 · Penger på spill</strong></summary>

Spiller dere veddemålsformatene om penger, setter du en kroneverdi per skin eller poeng, så regner leaderboardet ut oppgjøret og sier hvem som skylder hvem.

↳ /opprett-spill · «Spill om penger»

[#937](https://github.com/jdlarssen/golf-app/issues/937)
</details>

<details>
<summary><strong>1.144 · Formkurven får tall</strong></summary>

[#949](https://github.com/jdlarssen/golf-app/issues/949) — Formkurven viser nå hvor du startet, hvor du er nå og din beste runde — brutto og netto over de siste 20 rundene, med rekorden markert i gull.
</details>

<details>
<summary><strong>1.143 · Tallene dine</strong></summary>

[#936](https://github.com/jdlarssen/golf-app/issues/936) — Øverst i historikken din ligger nå en formkurve over brutto og netto for hver fullførte runde, så du ser med ett blikk om scoren er på vei opp eller ned.
</details>

<details>
<summary><strong>1.142 · Et ryddigere oppsett</strong></summary>

[#909](https://github.com/jdlarssen/golf-app/issues/909) — Spill-oppsettet ligger i panel du bretter ut når du trenger dem, og et publisert spill viser spillformen som et lite kort.
</details>

<details>
<summary><strong>1.141 · Spillerens klubbhus</strong></summary>

[#892](https://github.com/jdlarssen/golf-app/issues/892) — Klubbhuset møter deg som blir med på spill med en invitasjon til å sette opp en runde, klubbene dine listet rett opp, og spillene og cupene dine hvis du arrangerer.
</details>

<details>
<summary><strong>1.140 · Tall på flisene</strong></summary>

[#914](https://github.com/jdlarssen/golf-app/issues/914) — Klubbhuset viser tallene rett på flisene, og de fire flisene du bruker daglig står stort øverst — resten er samlet under «Mer i Sekretariatet».
</details>

<details>
<summary><strong>1.139 · Klubbhuset som kommandosentral</strong></summary>

[#864](https://github.com/jdlarssen/golf-app/issues/864) — Uleverte scorekort og scorekort som venter på godkjenning ligger i en «Krever handling»-stripe øverst, og ett trykk tar deg rett til spillet.
</details>

<details>
<summary><strong>1.138 · Nærmeste runde øverst</strong></summary>

[#880](https://github.com/jdlarssen/golf-app/issues/880) — Under «Mine spill» på Hjem ligger planlagte runder sortert etter når de starter, og det nærmeste spillet får en tydelig etikett som «I dag kl. 09:00» eller «I morgen».
</details>

<details>
<summary><strong>1.137 · Én dør til vennene</strong></summary>

[#870](https://github.com/jdlarssen/golf-app/issues/870) — Profilen har nå ett «Venner»-kort med et merke når noen har sendt deg en venneforespørsel, og alt om venner bor på Venner-siden.
</details>

<details>
<summary><strong>1.136 · Dine egne tall</strong></summary>

[#865](https://github.com/jdlarssen/golf-app/issues/865) — Profilen viser runder spilt, brutto-snitt og beste runde, pluss bragder som hole-in-one og birdie — og «Klubbstatistikker» heter nå «Toppliste» på Hjem.
</details>

<details>
<summary><strong>1.135 · Funn rett på Hjem</strong></summary>

[#879](https://github.com/jdlarssen/golf-app/issues/879) — Turneringer fra klubbene og vennene dine vises på Hjem også etter at du har fått ditt første spill, med et lite utvalg og en «Se alle»-snarvei.
</details>

<details>
<summary><strong>1.134 · Velg tema selv</strong></summary>

[#876](https://github.com/jdlarssen/golf-app/issues/876) — Du kan nå velge om appen skal være lys, mørk eller følge telefonens innstilling — valget ligger på profilen din og huskes til neste gang du åpner appen.
</details>

<details>
<summary><strong>1.133 · Live resultattavle</strong></summary>

[#679](https://github.com/jdlarssen/golf-app/issues/679) — Resultatlista oppdaterer seg av seg selv mens medspillerne taster, uansett spilleform — stableford, skins, wolf og «Hull for hull» følger med i sanntid.
</details>

<details>
<summary><strong>1.132 · Småfunn fra modus-gjennomgangen</strong></summary>

[#640](https://github.com/jdlarssen/golf-app/issues/640) — Etter en grundig gjennomgang av alle spillformer er en rekke detaljer på plass: banehandicap vises fra første blikk, lag-påmelding virker for alle lag-formater, og veiviseren teller spillere riktig.
</details>

<details>
<summary><strong>1.131 · Klubb-invitasjon på e-post</strong></summary>

[#644](https://github.com/jdlarssen/golf-app/issues/644) — Du kan nå invitere nye medlemmer til klubben på e-post selv om de ikke har Tørny fra før — de blir medlemmer med en gang de logger inn første gang, og du kan trekke tilbake ventende invitasjoner.
</details>

<details>
<summary><strong>1.130 · Lag-matchplay uten cup</strong></summary>

[#634](https://github.com/jdlarssen/golf-app/issues/634) — Fourball, foursomes, greensome, Chapman og gruesome matchplay kan nå settes opp rett i opprett-veiviseren, uten å gå via en cup — bare fordel spillerne på to sider og sett i gang.
</details>

<details>
<summary><strong>1.129 · Rydd i innboksen</strong></summary>

[#616](https://github.com/jdlarssen/golf-app/issues/616) — Du kan nå arkivere et varsel med ✕ eller tømme alle leste i ett trykk, så innboksen ikke bare vokser seg lang over sesongen.
</details>

<details>
<summary><strong>1.128 · Ingen blindveier i innboksen</strong></summary>

[#612](https://github.com/jdlarssen/golf-app/issues/612) — Lander du på en lenke som ikke finnes lenger, møter du en Tørny-side med vei tilbake i stedet for en svart engelsk feilmelding.
</details>

<details>
<summary><strong>1.127 · Sideturnering på matchplay-duellen</strong></summary>

[#585](https://github.com/jdlarssen/golf-app/issues/585) — Du kan nå ha sideturnering på matchplay — lengste drive og nærmest pinnen kåres som vanlig, og vinnerne vises i en liten seksjon under duell-resultatet.
</details>

<details>
<summary><strong>1.126 · Mailene på ditt språk</strong></summary>

[#594](https://github.com/jdlarssen/golf-app/issues/594) — E-postene fra Tørny — invitasjoner, resultater og påminnelser — kommer nå på det språket du har valgt i appen.
</details>

<details>
<summary><strong>1.125 · Spillformene på engelsk</strong></summary>

[#592](https://github.com/jdlarssen/golf-app/issues/592) — Står appen på engelsk, er spillformene nå engelske hele veien: navn, beskrivelser, regler og eksempler i veiviseren, oppslagsverket og på spillsiden.
</details>

<details>
<summary><strong>1.124 · Duell-kortet tilbake med sideturnering</strong></summary>

[#589](https://github.com/jdlarssen/golf-app/issues/589) — Spiller dere én mot én med sideturnering på, får du nå duell-kortet med versus-oppgjør og hull-for-hull-stripe — og sideturneringen i fanen ved siden av.
</details>

<details>
<summary><strong>1.123 · Venner du nylig har invitert i spiller-valget</strong></summary>

[#587](https://github.com/jdlarssen/golf-app/issues/587) — Folk du nettopp har sendt en venneforespørsel til dukker nå opp i «legg til spiller», så du kan sette dem på et spill med en gang uten å vente på svar.
</details>

<details>
<summary><strong>1.122 · Sideturnering på alle poengformater</strong></summary>

[#576](https://github.com/jdlarssen/golf-app/issues/576) — Har du skrudd på sideturnering, vises den nå på leaderboardet for alle poengformater — Wolf, Skins, Nassau, Nines, Bingo Bango Bongo og lag-formatene inkludert.
</details>

<details>
<summary><strong>1.121 · Engelsk hjem, spillformater, personvern og påmelding</strong></summary>

[#581](https://github.com/jdlarssen/golf-app/issues/581) — Bruker du Tørny på engelsk, er hele appens grensesnitt nå oversatt: hjem-skjermen, spillformat-oppslagsverket, personvernsiden og hele påmeldingsflyten.
</details>

<details>
<summary><strong>1.120 · Ditt resultat på avsluttede spill</strong></summary>

[#572](https://github.com/jdlarssen/golf-app/issues/572) — Hvert avsluttet spill-kort viser nå ditt eget resultat — «Du vant», «2. plass av 4» eller «4 skins» — så du ser med ett blikk hvordan det gikk.
</details>

<details>
<summary><strong>1.119 · Spill-arkiv og siste runder</strong></summary>

[#571](https://github.com/jdlarssen/golf-app/issues/571) — «Avsluttede spill» på hjem-siden viser nå bare de fem siste rundene, og en lenke tar deg til et nytt spill-arkiv der hele historikken er samlet og gruppert per måned.
</details>

<details>
<summary><strong>1.118 · Engelsk profil, venner, innboks og finn turneringer</strong></summary>

[#573](https://github.com/jdlarssen/golf-app/issues/573) — Bruker du Tørny på engelsk, er den personlige delen nå oversatt: profilen, vennelista, innboksen og «Finn turneringer».
</details>

<details>
<summary><strong>1.117 · Engelsk i klubb, liga og cup</strong></summary>

[#566](https://github.com/jdlarssen/golf-app/issues/566) — Bruker du Tørny på engelsk, er klubb-livet nå oversatt: klubbrommet, ligaene, cup-styringen og Klubbhuset.
</details>

<details>
<summary><strong>1.116 · Engelsk i Sekretariatet</strong></summary>

[#563](https://github.com/jdlarssen/golf-app/issues/563) — Styrer du turneringer på engelsk, er hele Sekretariatet nå oversatt: resultatprotokollen, spill-styringen, spillere, baner, formater og lanseringer.
</details>

<details>
<summary><strong>1.115 · Engelsk i opprett-flyten</strong></summary>

[#561](https://github.com/jdlarssen/golf-app/issues/561) — Setter du opp spill eller baner på engelsk, er hele flyten nå oversatt: veiviseren steg for steg, hurtig-oppsettet og baneskjemaet.
</details>

<details>
<summary><strong>1.114 · Engelsk i hele kjernesløyfa</strong></summary>

[#554](https://github.com/jdlarssen/golf-app/issues/554) — Spiller du på engelsk, er hele runden nå oversatt: spillsiden, scoreføringen hull for hull, scorekortet og leaderboardet for alle spillformene.
</details>

<details>
<summary><strong>1.113 · Norsk og engelsk i appen</strong></summary>

[#552](https://github.com/jdlarssen/golf-app/issues/552) — Du kan nå bytte mellom norsk og engelsk rett på innloggingssiden — valget huskes, og etter innlogging ligger samme velger under «Språk» på profilen din.
</details>

<details>
<summary><strong>1.112 · Flighter i små spill</strong></summary>

[#543](https://github.com/jdlarssen/golf-app/issues/543) — I singelmatch og spill med inntil fire spillere ser og fører dere scorer for hverandre — uten ekstra oppsett.
</details>

<details>
<summary><strong>1.111 · Planlagt start på tee-tid</strong></summary>

[#502](https://github.com/jdlarssen/golf-app/issues/502) — Planlagte spill starter presis på tee-tid av seg selv, og alle spillere får et «Runden er i gang»-varsel i innboksen.
</details>

<details>
<summary><strong>1.110 · Matchplay · duellkort i resultatlista</strong></summary>

[#546](https://github.com/jdlarssen/golf-app/issues/546) — Resultatlista for matchplay 1 mot 1 ser nå ut som en duell: vunne hull i farge, dragkamp-stripe og stilling hull for hull.
</details>

<details>
<summary><strong>1.109 · Matchplay · åpen påmelding med side-valg</strong></summary>

[#544](https://github.com/jdlarssen/golf-app/issues/544) — Melder du deg på et åpent matchplay-spill, velger du hvilken side du vil spille på — full side er sperret og spillet starter ikke før begge sidene er klare.
</details>

<details>
<summary><strong>1.108 · Cup · alle kan arrangere</strong></summary>

[#526](https://github.com/jdlarssen/golf-app/issues/526) — Du kan nå lage din egen cup: sett opp lagene, plukk vennene dine og kjør en Ryder Cup på opptil fire matcher.
</details>

<details>
<summary><strong>1.107 · Veiviser · klubb for klubber, kompis vokser</strong></summary>

[#525](https://github.com/jdlarssen/golf-app/issues/525) — «Klubb-turnering» dukker bare opp hvis du har en klubb å arrangere for, og kompis-runden tar nå opptil 24 spillere.
</details>

<details>
<summary><strong>1.106 · Klubb-cup</strong></summary>

[#524](https://github.com/jdlarssen/golf-app/issues/524) — Klubben din kan nå kjøre sin egen cup — klubb-admin setter den opp, plukker lagene fra medlemmene og styrer hele runden fra klubb-siden.
</details>

<details>
<summary><strong>1.105 · Hjem · finn turneringer øverst</strong></summary>

[#500](https://github.com/jdlarssen/golf-app/issues/500) — «Finn turneringer» ligger nå rett under spillene dine på hjem-skjermen, og spillformatene har fått sin egen flate i Klubbhuset.
</details>

<details>
<summary><strong>1.104 · Veiviser · kompakte format-kort</strong></summary>

[#498](https://github.com/jdlarssen/golf-app/issues/498) — Format-steget viser nå kompakte kort med bare navn og solo/lag-merke — velger du ett, folder det seg ut med forklaring og en full formatoversikt er ett trykk unna.
</details>

<details>
<summary><strong>1.103 · Stableford · hull for hull</strong></summary>

[#496](https://github.com/jdlarssen/golf-app/issues/496) — Etter en stableford-runde viser «Hull for hull» poeng per spiller hull for hull, med stillingen øverst og hvem som tok flest på hvert hull.
</details>

<details>
<summary><strong>1.102 · Slagspill · hull for hull</strong></summary>

[#496](https://github.com/jdlarssen/golf-app/issues/496) — Etter en slagspill-runde viser «Hull for hull» et klassisk scorekort med brutto og netto per spiller og hvem som hadde lavest netto på hvert hull.
</details>

<details>
<summary><strong>1.101 · Nassau · hull for hull</strong></summary>

[#496](https://github.com/jdlarssen/golf-app/issues/496) — Etter en Nassau-runde viser «Hull for hull» de tre veddemålene hver for seg — For 9, Bak 9 og hele runden — med netto per spiller hull for hull.
</details>

<details>
<summary><strong>1.100 · Bingo Bango Bongo · hull for hull</strong></summary>

[#496](https://github.com/jdlarssen/golf-app/issues/496) — Etter en Bingo Bango Bongo-runde viser «Hull for hull» hvem som tok hver bingo, bango og bongo på hvert hull.
</details>

<details>
<summary><strong>1.99 · Acey-Deucey · hull for hull</strong></summary>

[#496](https://github.com/jdlarssen/golf-app/issues/496) — Etter en Acey-Deucey-runde viser «Hull for hull» alle fire spillerne hull for hull: hvem som tok ace-en og hvem som satt igjen med deuce-en.
</details>

<details>
<summary><strong>1.98 · Round Robin · hull for hull</strong></summary>

[#496](https://github.com/jdlarssen/golf-app/issues/496) — Etter en Round Robin-runde viser «Hull for hull» hvordan makkerne roterer hvert sjette hull og hva hver av dere scoret hull for hull.
</details>

<details>
<summary><strong>1.97 · Nines · hull for hull</strong></summary>

[#496](https://github.com/jdlarssen/golf-app/issues/496) — Etter en Nines-runde viser «Hull for hull» hvem som tok hvert hull og hvor mange poeng hver spiller fikk — lavest score henter mest.
</details>

<details>
<summary><strong>1.96 · Wolf · hull for hull</strong></summary>

[#496](https://github.com/jdlarssen/golf-app/issues/496) — Etter en Wolf-runde viser «Hull for hull» hvem som var Wolf, hva valget ble og hvem som vant hvert hull.
</details>

<details>
<summary><strong>1.95 · Skins · hull for hull og duell</strong></summary>

[#496](https://github.com/jdlarssen/golf-app/issues/496) — Etter en Skins-runde viser «Hull for hull» hvem som vant hvert hull og hvordan potten rullet videre; var dere to, kåres duellen på et eget scoreboard.
</details>

<details>
<summary><strong>1.94 · Liga · stableford</strong></summary>

[#452](https://github.com/jdlarssen/golf-app/issues/452) — Du kan nå velge spillform når du lager en liga: slagspill, stableford eller modifisert stableford — velger du stableford teller sesongen poeng i stedet for slag.
</details>

<details>
<summary><strong>1.93 · Liga · meld deg på selv</strong></summary>

[#452](https://github.com/jdlarssen/golf-app/issues/452) — Er du klubbmedlem kan du nå melde deg på klubbens liga selv så lenge den ikke har startet, og melde deg av igjen frem til første runde.
</details>

<details>
<summary><strong>1.92 · Liga · poeng per plassering</strong></summary>

[#452](https://github.com/jdlarssen/golf-app/issues/452) — Du kan nå la ligaen avgjøres på poeng: vinneren av hver runde får flest poeng ned til ett for sisteplass, og sesongen er summen.
</details>

<details>
<summary><strong>1.91 · Liga · netto, brutto og beste runder</strong></summary>

[#452](https://github.com/jdlarssen/golf-app/issues/452) — Ligaen kan nå kåre vinneren på netto, brutto eller begge side om side, og du kan la sesongen telle bare spillerens beste runder.
</details>

<details>
<summary><strong>1.90 · Veiviser · tydeligere format-valg</strong></summary>

[#477](https://github.com/jdlarssen/golf-app/issues/477), [#478](https://github.com/jdlarssen/golf-app/issues/478) — Når du setter opp et spill ser du med en gang om formatet spilles solo eller på lag, og lagstørrelse-valget viser bare størrelsene formatet faktisk støtter.
</details>

<details>
<summary><strong>1.89 · Venner vokser av seg selv</strong></summary>

[#481](https://github.com/jdlarssen/golf-app/issues/481) — Inviterer du noen på e-post og de blir med i spillet, blir dere automatisk venner — klare i lista neste gang du skal legge til spillere.
</details>

<details>
<summary><strong>1.88 · Klubb-liga · dedikert styringsflate</strong></summary>

[#485](https://github.com/jdlarssen/golf-app/issues/485) — Styrer du en klubb-liga, gjør du det nå fra klubbens egen side: start og avslutt ligaen, legg til runder og deltakere, eller slett den.
</details>

<details>
<summary><strong>1.87 · Klubb-liga · klubb-admin styrer</strong></summary>

[#483](https://github.com/jdlarssen/golf-app/issues/483) — Er du eier eller admin i en klubb kan du nå styre klubb-ligaen selv: start og avslutt den, legg til runder og deltakere, og utvid spillevinduer.
</details>

<details>
<summary><strong>1.86 · Klubb-liga</strong></summary>

[#480](https://github.com/jdlarssen/golf-app/issues/480) — Er du eier eller admin i en klubb kan du nå sette opp en liga rett fra klubb-siden — deltakerlista viser klubbens medlemmer og alle i klubben ser ligaen.
</details>

<details>
<summary><strong>1.85 · Venner i spiller-pickeren</strong></summary>

[#464](https://github.com/jdlarssen/golf-app/issues/464) — Skal du legge til spillere ser du nå bare vennene dine i lista; arrangerer du for en klubb vises klubbens medlemmer.
</details>

<details>
<summary><strong>1.84 · Bekreftet deltakelse</strong></summary>

[#463](https://github.com/jdlarssen/golf-app/issues/463) — Når noen legger deg til i et spill eller en liga, blir du merket «Ikke bekreftet» til du sier ja — merkelappen forsvinner så snart du åpner spillet.
</details>

<details>
<summary><strong>1.83 · Liga</strong></summary>

[#453](https://github.com/jdlarssen/golf-app/issues/453) — Du kan nå sette opp en liga: velg bane, spillfrekvens og hvordan vinneren kåres — spillerne har hele runde-vinduet på seg og tabellen fylles ut etter hvert som flightene leveres.
</details>

<details>
<summary><strong>1.82 · Cup-start-varsel</strong></summary>

[#417](https://github.com/jdlarssen/golf-app/issues/417) — Når en cup settes i gang dukker det opp et «Cupen har startet»-varsel i appen for alle deltakerne — er du ikke innen rekkevidde, får du en mail i stedet.
</details>

<details>
<summary><strong>1.81 · Venner på Tørny</strong></summary>

[#369](https://github.com/jdlarssen/golf-app/issues/369), [#408](https://github.com/jdlarssen/golf-app/issues/408) — Legg til folk du har spilt med, søk dem opp på e-post, eller del en lenke som gjør den som åpner den til venn med deg på flekken.
</details>

<details>
<summary><strong>1.80 · Klubber: eierskap og avtaler</strong></summary>

[#50](https://github.com/jdlarssen/golf-app/issues/50) — Klubber settes nå opp via en avtale — send en e-post til klubb@tornygolf.no, så fikser vi resten.
</details>

<details>
<summary><strong>1.79 · Klubber: opprett og bli med</strong></summary>

[#442](https://github.com/jdlarssen/golf-app/issues/442) — Du kan nå lage din egen klubb i Tørny, bli eier med en gang, og ha den klar under Klubbhuset.
</details>

<details>
<summary><strong>1.78 · Klubbhuset, ett rom for alle</strong></summary>

[#392](https://github.com/jdlarssen/golf-app/issues/392) — Klubbhuset er nå en fast fane nederst, ved siden av Hjem, Innboks og Profil — trykk den for å sette opp runder eller finne admin-verktøy.
</details>

<details>
<summary><strong>1.77 · Styr ditt eget spill</strong></summary>

[#429](https://github.com/jdlarssen/golf-app/issues/429) — Lagde du spillet, bestemmer du hvem som er med: legg til, inviter på e-post, fjern spillere, og godkjenn scorekort på vegne av flighten om nødvendig.
</details>

<details>
<summary><strong>1.76 · Rediger og slett ditt eget spill</strong></summary>

[#428](https://github.com/jdlarssen/golf-app/issues/428) — Du som lagde spillet kan nå redigere bane, tee-off, spillere og innstillinger, og slette utkast eller planlagte runder selv.
</details>

<details>
<summary><strong>1.75 · Lag og styr ditt eget spill</strong></summary>

[#427](https://github.com/jdlarssen/golf-app/issues/427) — Nå kan du lage ditt eget spill rett fra forsiden — du setter opp runden, den starter automatisk ved tee-off, og du avslutter den selv.
</details>

<details>
<summary><strong>1.74 · Baner alle kan legge til</strong></summary>

[#366](https://github.com/jdlarssen/golf-app/issues/366) — Mangler hjemmebanen din? Nå kan du legge den til selv med hull, par og tee-er, så havner den i biblioteket klar til bruk.
</details>

<details>
<summary><strong>1.73 · Misbruksvern før åpen påmelding</strong></summary>

[#365](https://github.com/jdlarssen/golf-app/issues/365) — Et usynlig skjold blokkerer engangs-e-post på innlogging, så ingen kan masseopprette kontoer — bruker du vanlig adresse, merker du ingenting.
</details>

<details>
<summary><strong>1.72 · Avslutningsvarsel for cup</strong></summary>

[#377](https://github.com/jdlarssen/golf-app/issues/377) — Når en cup er ferdigspilt, dukker resultatet opp som varsel i appen — er du borte, får du det på e-post i stedet.
</details>

<details>
<summary><strong>1.71 · Leveringspåminnelse</strong></summary>

[#376](https://github.com/jdlarssen/golf-app/issues/376) — Har du tastet alle 18 hull men glemt å levere, minner appen deg på det — og er du borte, kommer påminnelsen på e-post.
</details>

<details>
<summary><strong>1.70 · Smidigere lagpåmelding</strong></summary>

[#362](https://github.com/jdlarssen/golf-app/issues/362) — Å melde på et lag er mindre styr: feltene sier fra med en gang noe er galt, og du søker opp medspillere du har spilt med før i stedet for å taste e-posten på nytt.
</details>

<details>
<summary><strong>1.69 · Profilen din, ryddigere og smartere</strong></summary>

[#401](https://github.com/jdlarssen/golf-app/issues/401) — Profil-siden har fått nytt ansikt med navn og handicap øverst, plusshandicap med ett trykk, og kjønn og spillerklasse som knapper.
</details>

<details>
<summary><strong>1.68 · Be om plass til private spill</strong></summary>

[#368](https://github.com/jdlarssen/golf-app/issues/368) — Lander du på et privat spill du ikke er invitert til, kan du be arrangøren om plass med ett trykk — de slipper deg inn eller avslår.
</details>

<details>
<summary><strong>1.67 · Finn turneringer</strong></summary>

[#357](https://github.com/jdlarssen/golf-app/issues/357) — Du finner og blir med i nye turneringer rett fra Hjem, også de som krever at arrangøren slipper deg inn.
</details>

<details>
<summary><strong>1.66 · Vedvarende navigasjon</strong></summary>

[#355](https://github.com/jdlarssen/golf-app/issues/355) — En fast meny med Hjem, Innboks og Profil ligger nederst på alle sider, så du når alt med ett trykk.
</details>

<details>
<summary><strong>1.65 · Trekk spiller fra runden</strong></summary>

[#386](https://github.com/jdlarssen/golf-app/issues/386) — Dro noen hjem tidlig? Trekk dem fra spillet — de står som «Trukket» uten plassering, og resten av leaderboardet er upåvirket.
</details>

<details>
<summary><strong>1.64 · Avslutt selv om noen ikke har levert</strong></summary>

[#375](https://github.com/jdlarssen/golf-app/issues/375) — Mangler én spiller levering, kan du nå avslutte likevel — du ser hvem det gjelder, bekrefter, og de blir stående som «ikke levert».
</details>

<details>
<summary><strong>1.63 · Velg antall spillere før format</strong></summary>

[#373](https://github.com/jdlarssen/golf-app/issues/373) — I kompis-runden velger du antall spillere først, og bare formater som passer det antallet vises — så slipper du mismatch to steg senere.
</details>

<details>
<summary><strong>1.62 · Best ball for alle kompislaget</strong></summary>

[#374](https://github.com/jdlarssen/golf-app/issues/374) — Du kan nå spille best ball med 4 eller 6 spillere, ikke bare 8 — velg et partall antall og fordel 2 per lag.
</details>

<details>
<summary><strong>1.61 · Cup-veiviser: generer alle matcher</strong></summary>

[#219](https://github.com/jdlarssen/golf-app/issues/219) — Generer et helt cup-program på sekunder: velg lag, bane, formatoppsett og paringsmetode, forhåndsvis, og opprett alt i ett trykk.
</details>

<details>
<summary><strong>1.60 · Modus-skole: detaljsider</strong></summary>

[#307](https://github.com/jdlarssen/golf-app/issues/307) — Hver spillform har sin egen side med fyldigere forklaring og konkret eksempel — og arrangører kan endre selve forklaringene fra Sekretariatet.
</details>

<details>
<summary><strong>1.59 · Gruesome matchplay + familie-leaderboard</strong></summary>

[#291](https://github.com/jdlarssen/golf-app/issues/291) — Gruesome matchplay er klar: motstander velger hvilken av tee-ballene dere må spille videre, og leaderboardet viser nå ekte matchplay-resultat for hele alternate-shot-familien.
</details>

<details>
<summary><strong>1.58 · Chapman matchplay</strong></summary>

[#290](https://github.com/jdlarssen/golf-app/issues/290) — Chapman matchplay (Pinehurst) er klar for cupen: begge slår ut, bytt til partners ball som andreslag, velg beste, og spill annenhver derfra med lag-handicap etter Chapman-formelen.
</details>

<details>
<summary><strong>1.57 · Greensome matchplay</strong></summary>

[#289](https://github.com/jdlarssen/golf-app/issues/289) — Greensome matchplay er klar for cupen: begge slår ut, velg beste tee-ball, og spill annethvert slag derfra med WHS-greensome-handicap.
</details>

<details>
<summary><strong>1.56 · Patsome</strong></summary>

[#286](https://github.com/jdlarssen/golf-app/issues/286) — Ny spillform: Patsome for lag på to, der runden er delt i tre deler — 4BBB, greensome og foursomes — seks hull av gangen med stableford-poeng fra alle tre.
</details>

<details>
<summary><strong>1.55 · Shamble / Champagne Scramble</strong></summary>

[#285](https://github.com/jdlarssen/golf-app/issues/285) — Ny lagform: Shamble, der alle slår ut, laget tar beste utslag, og alle spiller inn sin egen ball — og i Champagne Scramble velger du selv hvor mange av scorene som teller.
</details>

<details>
<summary><strong>1.54 · Florida Scramble</strong></summary>

[#283](https://github.com/jdlarssen/golf-app/issues/283) — Ny spillform: Florida Scramble, der laget spiller én ball men den som slo det valgte slaget står over neste — slik må hele laget bidra gjennom hullet.
</details>

<details>
<summary><strong>1.53 · Ambrose</strong></summary>

[#284](https://github.com/jdlarssen/golf-app/issues/284) — Ny spillform: Ambrose, der hele laget spiller én ball med felles handicap etter den klassiske Ambrose-formelen — for lag på 2 eller 4.
</details>

<details>
<summary><strong>1.52 · Acey Deucey</strong></summary>

[#279](https://github.com/jdlarssen/golf-app/issues/279) — Ny spillform: Acey Deucey, der lavest score tar tre poeng og høyest score gir tre fra seg på hvert hull — for nøyaktig fire spillere.
</details>

<details>
<summary><strong>1.51 · Round Robin</strong></summary>

[#280](https://github.com/jdlarssen/golf-app/issues/280) — Ny spillform: Round Robin for fire, der partnerne bytter hvert sjette hull — slik har alle spilt med og mot hverandre når runden er ferdig.
</details>

<details>
<summary><strong>1.50 · Nines / Split Sixes</strong></summary>

[#278](https://github.com/jdlarssen/golf-app/issues/278) — Ny spillform: Nines / Split Sixes for tre spillere, der hvert hull deler ut en pottpott etter hvem som spilte det best.
</details>

<details>
<summary><strong>1.49 · Bingo Bango Bongo</strong></summary>

[#277](https://github.com/jdlarssen/golf-app/issues/277) — Ny spillform: Bingo Bango Bongo, der hvert hull gir tre poeng å kjempe om — bingo på green, bango nærmest, bongo først i hull.
</details>

<details>
<summary><strong>1.48 · 4BBB Stableford tydeliggjort</strong></summary>

[#282](https://github.com/jdlarssen/golf-app/issues/282) — Stableford for lag à 2 har fått et tydelig navn — 4BBB — med forklaring rett i spillform-kortet om at den beste poengsummen av dere to teller.
</details>

<details>
<summary><strong>1.47 · Modifisert Stableford</strong></summary>

[#281](https://github.com/jdlarssen/golf-app/issues/281) — Spill med proffskala: birdie og eagle gir mye, dobbeltbogey eller verre trekker fra — poengene kan gå i minus, så det lønner seg å satse.
</details>

<details>
<summary><strong>1.46 · Spillformer forklart for spillere</strong></summary>

[#299](https://github.com/jdlarssen/golf-app/issues/299) — En kort forklaring på spillformen ligger rett på spill-siden — trykk «Slik funker det», og du er i gang uten å måtte Google det.
</details>

<details>
<summary><strong>1.45 · Skins</strong></summary>

[#275](https://github.com/jdlarssen/golf-app/issues/275) — Hvert hull er verdt 1 skin; deler dere hullet ruller det videre og er verdt mer — resultatlista gjør opp hvem som tok hva.
</details>

<details>
<summary><strong>1.44 · Nassau</strong></summary>

[#276](https://github.com/jdlarssen/golf-app/issues/276) — Front 9, back 9 og hele runden er tre separate konkurranser — vinn alle tre og det heter «Hele tavla».
</details>

<details>
<summary><strong>1.43 · Wolf</strong></summary>

[#270](https://github.com/jdlarssen/golf-app/issues/270) — Fire spillere, én er Wolf per hull — velg partner, gå alene som Lone Wolf eller bli Blind Wolf, og like hull bærer potten videre.
</details>

<details>
<summary><strong>1.42 · Foursomes matchplay</strong></summary>

[#289](https://github.com/jdlarssen/golf-app/issues/289) — To og to deler én ball og alternerer slag; appen holder styr på hvem som slår ut per hull med riktig «X slår ut»-hint.
</details>

<details>
<summary><strong>1.41 · Admin format-mapping</strong></summary>

[#270](https://github.com/jdlarssen/golf-app/issues/270) — I Sekretariatet kan du styre hvilke spillformer som vises i wizarden, hva som er primært og hva som er cup-eligible, med endringslogg.
</details>

<details>
<summary><strong>1.40 · Intent-først wizard</strong></summary>

[#272](https://github.com/jdlarssen/golf-app/issues/272) — Velg arrangement først — Kompis-runde, Klubb-turnering, Cup eller Solo — og wizarden viser bare formats som passer, inkludert cup-oppsettet.
</details>

<details>
<summary><strong>1.39 · Netto/brutto på tvers av alle spillmodi</strong></summary>

[#266](https://github.com/jdlarssen/golf-app/issues/266) — Du kan nå spille brutto i alle spillmodi — stableford, slagspill, matchplay, best ball og Texas scramble har fått samme bryter som fourball.
</details>

<details>
<summary><strong>1.38 · Fourball matchplay</strong></summary>

[#266](https://github.com/jdlarssen/golf-app/issues/266) — Sett opp 2-mot-2-matches i cupene dine; laget vinner hullet med den laveste nettoscoren, og du velger handicapandel per cup.
</details>

<details>
<summary><strong>1.37 · Funn-seksjon på hjem-siden</strong></summary>

[#257](https://github.com/jdlarssen/golf-app/issues/257) — Alle åpne turneringer du kan melde deg på vises rett på hjem-siden, og ventende forespørsler dukker opp der så du slipper å lete.
</details>

<details>
<summary><strong>1.36 · Selv-påmelding til turnering</strong></summary>

[#166](https://github.com/jdlarssen/golf-app/issues/166) — Kopier lenken, slipp den i gruppechatten, og spillerne melder seg på selv — med valgfri godkjenning og mulighet til å trekke seg.
</details>

<details>
<summary><strong>1.35 · Trygghetsnett for tee-lengde</strong></summary>

[#236](https://github.com/jdlarssen/golf-app/issues/236) — Appen sier fra hvis banelengden du taster ser uvanlig ut for norske forhold — en hjelpende hånd for å fange åpenbare tastefeil.
</details>

<details>
<summary><strong>1.34 · Per-kjønn-overstyring av hull-par</strong></summary>

[#240](https://github.com/jdlarssen/golf-app/issues/240) — Spillere på dame- eller junior-tee får riktig par-referanse på hull der tee-en er plassert kortere enn herrenes.
</details>

<details>
<summary><strong>1.33 · Sekretariatet, friksjon ryddet</strong></summary>

[#238](https://github.com/jdlarssen/golf-app/issues/238) — En «Tøm dette kjønnet»-lenke i bane-skjemaet rydder slope og CR for ett kjønn med ett trykk.
</details>

<details>
<summary><strong>1.32 · «Sist spilt»-indikator på baner</strong></summary>

[#239](https://github.com/jdlarssen/golf-app/issues/239) — Bane-listen viser når hver bane sist ble brukt i et spill, og et filter plukker ut banene som er i bruk nå.
</details>

<details>
<summary><strong>1.31 · Ryder Cup-stil cuper</strong></summary>

[#47](https://github.com/jdlarssen/golf-app/issues/47) — Bind flere matchplay-runder sammen i én cup — lag møtes over matches, og første lag til poengmålet vinner.
</details>

<details>
<summary><strong>1.30 · Spill-invitasjoner med bell-prikk</strong></summary>

[#182](https://github.com/jdlarssen/golf-app/issues/182) — Spillere som legges til et spill får varsel i appen i tillegg til e-post — bell-prikken lyser så snart du er lagt på.
</details>

<details>
<summary><strong>1.29 · Selv-registrering for nye spillere</strong></summary>

[#22](https://github.com/jdlarssen/golf-app/issues/22) — Nye besøkende kan skrive inn e-posten sin og få kode uten at admin må invitere dem først.
</details>

<details>
<summary><strong>1.28 · Bane-tilgang for kompis-gjengen</strong></summary>

[#198](https://github.com/jdlarssen/golf-app/issues/198) — Trusted creators kan nå legge til og oppdatere baner selv — de ser Sekretariatet med en Baner-flis og kan vedlikeholde katalogen.
</details>

<details>
<summary><strong>1.27 · Arkiv-UI og delbare filter-lenker</strong></summary>

[#223](https://github.com/jdlarssen/golf-app/issues/223) — Arkiverte tees kan gjenåpnes fra bane-redigeringen, og bane-listens søk og filter lagres i URL-en så en filtrert visning kan deles.
</details>

<details>
<summary><strong>1.26 · Vedlikeholds-trygghet og filter</strong></summary>

[#223](https://github.com/jdlarssen/golf-app/issues/223) — Tørny husker nå hvem som endret hva på en bane, tees kan fjernes selv om de brukes i historiske spill, og bane-listen har fått sortering og filter.
</details>

<details>
<summary><strong>1.25 · Mobilbasert bane-admin</strong></summary>

[#223](https://github.com/jdlarssen/golf-app/issues/223) — Å opprette en bane på telefon er tre trykk per hull i stedet for 18 tastatur-popups — par-total regnes ut automatisk.
</details>

<details>
<summary><strong>1.24 · Kjønn og spillerklasse i profilen</strong></summary>

[#48](https://github.com/jdlarssen/golf-app/issues/48) — Sett kjønn og spillerklasse i profilen, og Tørny foreslår riktig tee for deg når noen oppretter et spill du skal være med på.
</details>

<details>
<summary><strong>1.23 · Lanseringer-kanal</strong></summary>

[#202](https://github.com/jdlarssen/golf-app/issues/202) — Nye funksjoner varsles med et lite banner på hjem-siden, en oppføring i innboksen og en månedlig oppsummering på mail.
</details>

<details>
<summary><strong>1.22 · Hurtig-oppsett for nye spill</strong></summary>

[#203](https://github.com/jdlarssen/golf-app/issues/203) — Opprett et spill i fire korte steg — format, bane og tidspunkt, spillere, sammendrag — med avanserte detaljer tilgjengelig bak ett trykk.
</details>

<details>
<summary><strong>1.21 · Sideturnering — 14 nye bragder</strong></summary>

[#19](https://github.com/jdlarssen/golf-app/issues/19) — Sideturneringen har fått 14 nye kategorier å jakte på, fra albatross og hole-in-one til comeback kid og to birdier på rad.
</details>

<details>
<summary><strong>1.20 · Handicap-chip på hjem-siden</strong></summary>

[#168](https://github.com/jdlarssen/golf-app/issues/168) — Handicapen din vises øverst på hjem-siden og får en aksent-farge hvis den er eldre enn fire uker — uten at appen trenger å mase.
</details>

<details>
<summary><strong>1.19 · Handicap-sjekk før runden</strong></summary>

[#168](https://github.com/jdlarssen/golf-app/issues/168) — Er handicapen din eldre enn fire uker, spør appen deg om den fortsatt stemmer før spillet starter.
</details>

<details>
<summary><strong>1.18 · Lag-scorekort</strong></summary>

[#17](https://github.com/jdlarssen/golf-app/issues/17) — I best ball, stableford, matchplay og Texas scramble viser scorekortet deg og partneren side om side per hull — som på papir.
</details>

<details>
<summary><strong>1.17 · Allowlist for trusted creators</strong></summary>

[#22](https://github.com/jdlarssen/golf-app/issues/22) — Som admin kan du gi utvalgte spillere tilgang til å opprette egne turneringer — de får en «Opprett spill»-inngang på forsiden.
</details>

<details>
<summary><strong>1.16 · Texas scramble</strong></summary>

[#44](https://github.com/jdlarssen/golf-app/issues/44) — Opprett Texas scramble-spill med 2- eller 4-mannslag; lag-handicap settes automatisk etter NGF-tabellen og kan justeres.
</details>

<details>
<summary><strong>1.15 · In-app innboks</strong></summary>

[#25](https://github.com/jdlarssen/golf-app/issues/25) — Bell-prikken øverst til høyre samler varslene dine — du ser dem i appen og slipper mail når du allerede er aktiv.
</details>

<details>
<summary><strong>1.14 · Stableford-polish</strong></summary>

Solo stableford lar nå én spiller fungere som marker og taste slag for alle i flighten — akkurat som i best ball.
</details>

<details>
<summary><strong>1.13 · Slagspill</strong></summary>

[#159](https://github.com/jdlarssen/golf-app/issues/159) — Opprett klassiske slagspill-turneringer der hver spiller fører eget kort, og laveste netto-total vinner.
</details>

<details>
<summary><strong>1.12 · Matchplay</strong></summary>

[#155](https://github.com/jdlarssen/golf-app/issues/155) — Opprett matchplay-turneringer mellom to spillere der vinneren av hvert hull får poeng og matchen avgjøres etter golfreglene.
</details>

<details>
<summary><strong>1.11 · Par-stableford (4BBB)</strong></summary>

[#151](https://github.com/jdlarssen/golf-app/issues/151) — Opprett fyrball-turneringer der to og to spiller stableford som lag og lagets beste poeng per hull teller.
</details>

<details>
<summary><strong>1.10 · Stableford end-to-end</strong></summary>

[#4](https://github.com/jdlarssen/golf-app/issues/4) — Stableford-turneringer er nå spillbare fra start til slutt — spillerne taster slag, ser stableford-poeng per hull og et leaderboard.
</details>

<details>
<summary><strong>1.9 · Valgbar spillmodus</strong></summary>

[#41](https://github.com/jdlarssen/golf-app/issues/41) — Opprett-flyten viser nå et tydelig valg mellom Stableford og Best ball netto, med lag-grid kun for format som krever lag.
</details>

<details>
<summary><strong>1.8 · Mørk modus</strong></summary>

[#111](https://github.com/jdlarssen/golf-app/issues/111) — Tørny følger telefonens utseende-innstilling automatisk — mørk iPhone gir mørk klubbhus-palett, uten knapp å trykke.
</details>

<details>
<summary><strong>1.7 · Spillerpicker for klubbskala</strong></summary>

Søkefelt i spillerlisten lar deg filtrere på navn; valgte spillere vises som chips øverst så du ikke mister oversikten.
</details>

<details>
<summary><strong>1.6 · CSV-eksport</strong></summary>

Last ned resultatet som CSV etter et avsluttet spill — åpnes rett i Numbers, Excel og Google Sheets.
</details>

<details>
<summary><strong>1.5 · Klubbstatistikker</strong></summary>

Se hvem som har vunnet flest spill og deltatt flest ganger — toppen markert med champagne-gull på sin egen side.
</details>

<details>
<summary><strong>1.4 · Multi-rating tee-bokser</strong></summary>

Legg inn slope og CR for herrer, damer og junior på samme tee-rad — én gang, ikke tre — og velg kjønn per spiller i spill-formen.
</details>

<details>
<summary><strong>1.3 · Mixed-gender tee-bokser</strong></summary>

[#92](https://github.com/jdlarssen/golf-app/issues/92) — Herrer og damer kan nå spille fra ulike tees i samme runde og alle får riktig banehandicap.
</details>

<details>
<summary><strong>1.2 · Utvidet sideturnering</strong></summary>

[#41](https://github.com/jdlarssen/golf-app/issues/41) — Sideturneringen har fått 12 nye kategorier — fra «flest birdier» og «konge på par-3» til stackbare achievements som Turkey og Snowman.
</details>

<details>
<summary><strong>1.1 · Sideturnering</strong></summary>

Legg til en sideturnering i spillet; lag samler poeng fra seks kategorier og resultatet vises i en egen fane på leaderbordet.
</details>

<details>
<summary><strong>1.0 · Første stabile lansering</strong></summary>

Tørny går fra alpha til 1.0 med reveal-modus, scorekort-former (birdie = sirkel, bogey = firkant) og kallenavn i resultat-visningen.
</details>

### Feilrettinger

<details>
<summary><strong>August 2026 · 41 rettinger</strong></summary>

- `1.232.2` · [#1361](https://github.com/jdlarssen/golf-app/issues/1361) — Feiler avslutningen, slettingen eller redigeringen av et spill du arrangerer, sier spill-siden nå tydelig fra hva som gikk galt — før forsvant feilen stille og spillet ble stående som pågående uten forklaring.
- `1.232.1` · [#1360](https://github.com/jdlarssen/golf-app/issues/1360) — Står avslutningen fast fordi et scorekort venter på godkjenning, viser siden nå veien videre: får du ikke tak i medspillerne, kan du som arrangør godkjenne på vegne av gruppa under «Styr spillere».
- `1.231.3` · [#1559](https://github.com/jdlarssen/golf-app/issues/1559) — Klubbhuset er lettere å lese på mobil: dørene ligger nå som brede rader med teksten sin under navnet, i stedet for firkantede kort der lange navn ble klipt. Det gjelder både arrangørens Spill, Spillere, Baner og Resultatprotokoll, og spillerens Cuper og Verktøy — samme form hele veien. De små gulltallene i hjørnet er borte: de sa bare et tall uten å si hva det gjaldt, og teksten ved siden av sa det allerede med ord.
- `1.231.2` · [#1539](https://github.com/jdlarssen/golf-app/issues/1539), [#1551](https://github.com/jdlarssen/golf-app/issues/1551) — Best ball i en cup gir deg nå de slagene du skal ha. Kampens egen tavle og cup-stillingen regnet ulikt på samme kamp: spillerne med høyest handicap fikk rundt tre slag for lite på ni hull det ene stedet, og fullt handicap det andre.
- `1.231.1` · [#1557](https://github.com/jdlarssen/golf-app/issues/1557) — Cup-inngangen i Klubbhuset ser nå lik ut for spillere og arrangører: samme flis med pokal-ikon og «Cuper», med et tall som viser hvor mange cuper du er med i. Før fikk spillere en enkel tekstlinje uten ikon.
- `1.230.3` · [#1542](https://github.com/jdlarssen/golf-app/issues/1542) — Åpner du en ferdigspilt cup-kamp du ikke selv spilte, står scorekortet ikke lenger tomt. Slagene, hull-for-hull-stillingen og de ekte lagnavnene er på plass — før møtte alle andre enn de fire som spilte kampen «Matchen er ikke startet ennå».
- `1.230.2` · [#1545](https://github.com/jdlarssen/golf-app/issues/1545) — Matchplay-tabellene viser nå slaget ditt slik du skrev det på kortet, med en prikk på hullene du får slag og netto som lite tall under. Lag- og spiller-handicapet sier hvor mange slag du får i akkurat denne matchen og på hvilke hull, og en uavgjort nihulls-match står ikke lenger som «all square etter 18 hull».
- `1.230.1` · [#1540](https://github.com/jdlarssen/golf-app/issues/1540) — Avslutter du en cup du har laget selv, får alle deltakerne nå beskjed om at resultatet er klart. Før gikk varselet bare til deg og de du gikk runden sammen med. Samme retting gjelder varselet når cupen starter.
- `1.229.5` · [#1535](https://github.com/jdlarssen/golf-app/issues/1535) — Splittet cup-dag med flere flighter: hull-stripa viser igjen hele runden 1–18, og på hull 9 tar knappen deg rett videre til hull 10 i neste kamp. Før stoppet runden på hull 9 og du måtte finne den andre kampen selv.
- `1.229.4` · [#1533](https://github.com/jdlarssen/golf-app/issues/1533) — Retter du handicapet ditt mens en runde er i gang — for eksempel et plusshandicap der «+» ble glemt — regnes banehandicapet i spillene du står i nå om med det samme. Før ble det stående på den gamle verdien ut runden, og du fikk feil antall slag.
- `1.229.3` · [#1450](https://github.com/jdlarssen/golf-app/issues/1450) — Starter en splittet cup-dag av seg selv på tee-tid, får du nå ett varsel i stedet for to eller tre, og det tar deg til greensome-kampen du skal føre først.
- `1.229.2` · [#1517](https://github.com/jdlarssen/golf-app/issues/1517) — Tilbake-pila på leaderboardet holder kursen: går du inn på et lag eller bytter mellom netto og brutto, kommer du fortsatt tilbake dit du kom fra — cup-resultatene, historikken eller Hjem.
- `1.229.1` · [#1377](https://github.com/jdlarssen/golf-app/issues/1377) — Kjører du appen på engelsk, står cup-siden og resultatsiden nå på engelsk hele veien. «mot», «Delt (AS)» og «3&2 til Lag Rød» var hardkodet norsk og fulgte ikke med oversettelsen.
- `1.227.9` · [#1434](https://github.com/jdlarssen/golf-app/issues/1434) — Er e-postkvoten for hele appen brukt opp, sier innloggingen nå ærlig at vi ikke får sendt flere koder akkurat nå — før parkerte den deg ved kodefeltet og lovet en kode som aldri ble sendt.
- `1.227.8` · [#1499](https://github.com/jdlarssen/golf-app/issues/1499) — «Resultatet er klart»-mailen røper ikke lenger vinner og stilling — fasiten venter på resultatsiden.
- `1.227.7` · [#1499](https://github.com/jdlarssen/golf-app/issues/1499) — Varselet om ferdigspilt cup i appen tar deg nå rett til resultatsiden, ikke cup-siden som holder fasiten skjult.
- `1.227.6` · [#1488](https://github.com/jdlarssen/golf-app/issues/1488) — «Cupen er avgjort»-mailen tar deg nå rett til resultatsiden der stillingen står, ikke cup-siden som holder totalene skjult til seremonien.
- `1.227.5` · [#1488](https://github.com/jdlarssen/golf-app/issues/1488) — Ser du leaderboardet til en ferdig kamp du ikke var med i, er emoji-reaksjonene nå avslått — før så de ut som de virket, men trykket ble avvist i det stille.
- `1.227.4` · [#1488](https://github.com/jdlarssen/golf-app/issues/1488) — Trekker alle spillerne i en cup-kamp seg, stopper den ikke lenger avslutningen — du slipper å gå via «Avslutt likevel», cupen avsluttes i ett trykk som resten.
- `1.227.3` · [#1488](https://github.com/jdlarssen/golf-app/issues/1488) — Splittet cup-dag: en avledet kamp viser nå «Scorekort levert» så snart verten er levert — før sto den på «Pågår» selv etter at kortene var inne.
- `1.227.2` · [#1458](https://github.com/jdlarssen/golf-app/issues/1458) — Lag-matchplay (greensome, foursomes, fourball m.fl.) som er avgjort før siste hull viser nå «5&4» i stedet for «8up» — samme lukk-ute-form som singles alt hadde.
- `1.227.1` · [#1500](https://github.com/jdlarssen/golf-app/issues/1500) — Kan du se leaderboardet til en ferdig kamp, kan du nå også laste ned CSV-en — tilskuere fikk før en feilfil i stedet for regnearket.
- `1.226.3` · [#1503](https://github.com/jdlarssen/golf-app/issues/1503) — Sidepoeng-lista for GIR sier nå hvor mange poeng laget maks kan hente på hullet («maks 4,5 p per lag») i stedet for et antall det var lett å misforstå.
- `1.218.9` · [#1475](https://github.com/jdlarssen/golf-app/issues/1475) — Samme retting for liga-skjemaet: feiler opprettingen (for eksempel sluttdato før startdato), beholder skjemaet alt du fylte ut i stedet for å tømme seg.
- `1.218.8` · [#1397](https://github.com/jdlarssen/golf-app/issues/1397) — Feiler oppretting av en cup, står feilmeldingen nå rett over knappen og skjemaet beholder alt du fylte ut — cup-navn, lagnavn og poeng — i stedet for å tømme seg.
- `1.218.6` · [#1451](https://github.com/jdlarssen/golf-app/issues/1451) — Setter du opp splittet cup-dag, forklarer oppstillings-steget nå irish greensome-varianten: begge slår ut, bytt ball på andreslaget, velg én ball og spill annenhver gang. Scoringen i appen er som før.
- `1.218.5` · [#1455](https://github.com/jdlarssen/golf-app/issues/1455) — Sidepoeng for nærmest hullet og lengste drive låses nå når cupen starter — er runden i gang, registrerer du bare vinnerne og kan ikke lenger endre oppsettet.
- `1.218.3` · [#1343](https://github.com/jdlarssen/golf-app/issues/1343) — Blir du invitert til et lag på e-post, kobles du nå til laget som faktisk inviterte deg, og lag-siden sier hvem som vil ha deg med før du trykker «Bli med på lag». Er invitasjonen så vag at appen ikke kan vite hvilket lag det er, gjetter den ikke lenger — den sier fra og lar deg spørre kapteinen eller registrere eget lag.
- `1.216.11` · [#1348](https://github.com/jdlarssen/golf-app/issues/1348) — En invitasjon som har gått ut på dato melder deg ikke lenger inn i spillet når du logger inn. Be arrangøren om en ny invitasjon, så er du med igjen.
- `1.216.10` · [#1347](https://github.com/jdlarssen/golf-app/issues/1347) — Du kan be om fem koder per kvarter i stedet for tre, og må du vente, sier appen nå hvor lenge: ett minutt hvis du var litt kjapp, et kvarter hvis du har bedt om mange på rad.
- `1.216.8` · [#1454](https://github.com/jdlarssen/golf-app/issues/1454) — Også den åpne cup-siden sier nå «Delt (AS)» — teksten var hardkodet og fulgte ikke med forrige retting.
- `1.216.7` · [#1447](https://github.com/jdlarssen/golf-app/issues/1447) — Slag-prikkene vises nå også på hemmelig cup-dag — tildelingen er handicap-info, ikke stilling.
- `1.216.6` · [#1457](https://github.com/jdlarssen/golf-app/issues/1457) — Tapper du raskt opp en score mens forrige lagring er underveis, kommer sluttverdien nå alltid fram til serveren — ingen slag forsvinner i farta.
- `1.216.5` · [#1454](https://github.com/jdlarssen/golf-app/issues/1454) — En delt cup-match står nå som «Delt (AS)», ikke «Halvert».
- `1.216.4` · [#1453](https://github.com/jdlarssen/golf-app/issues/1453) — I greensome og andre lagball-former holder det at én på laget leverer scorekortet — hele laget markeres som levert.
- `1.216.3` · [#1452](https://github.com/jdlarssen/golf-app/issues/1452) — På en hemmelig cup-dag holder scorekortet også tett: matchstatus og motstanderlagets totaler kommer først når arrangøren avslutter.
- `1.216.2` · [#1448](https://github.com/jdlarssen/golf-app/issues/1448) — På en hemmelig cup-dag holder også hull-for-hull-visningen tett: lagstillinger vises først når arrangøren avslutter, og 9-hulls-spill viser bare sine egne hull.
- `1.216.1` · [#1447](https://github.com/jdlarssen/golf-app/issues/1447) — Skriver arrangøren egne lag-slag i greensome, viser slag-prikkene på føringssiden nå de tastede slagene — samme tall som avgjør matchen.
- `1.215.2` · [#1351](https://github.com/jdlarssen/golf-app/issues/1351) — Blir runden avsluttet før du rakk å levere scorekortet, havner du på spillsiden med resultatet i stedet for et hull-skjema der ingenting lar seg taste.
- `1.215.1` · [#1349](https://github.com/jdlarssen/golf-app/issues/1349) — Knappen for å be om en ny kode er blitt stor nok til å treffe med tommelen — også med hansker — og har fått farge så du ser hvor den er.
- `1.214.3` · [#1345](https://github.com/jdlarssen/golf-app/issues/1345) — Taster du feil kode, eller ber om en ny litt for kjapt, står du fortsatt på kodesteget med e-posten din i feltet. Invitasjonen du kom fra og siden du var på vei til følger med hele veien.
</details>

<details>
<summary><strong>Juli 2026 · 40 rettinger</strong></summary>

- `1.214.2` · [#1344](https://github.com/jdlarssen/golf-app/issues/1344) — Er du invitert til et lag og må fullføre profilen underveis, kommer du tilbake til laget ditt i stedet for å havne i skjemaet der man melder på et nytt lag. Skulle du likevel komme innom det skjemaet, står det nå en peker øverst som tar deg til laget du er invitert til.
- `1.213.9` · [#1350](https://github.com/jdlarssen/golf-app/issues/1350) — Sidene «Finn turneringer» og «Spillformater» lagres ikke lenger lokalt på telefonen. De viser innholdet ditt når du er innlogget, og da hører de ikke hjemme i et mellomlager som kan overleve til neste person som låner enheten.
- `1.213.8` · [#1350](https://github.com/jdlarssen/golf-app/issues/1350) — Ryker dekningen midt i runden, får du nå en side som sier at du er uten nett og at slagene ligger på telefonen — med «Prøv igjen» som tar deg rett til hullet du var på vei til. Før havnet du på en gammel forside som så ut som om runden var borte.
- `1.213.6` · [#1386](https://github.com/jdlarssen/golf-app/issues/1386) — Styrer du appen med tastatur, ser du nå tydelig hvor du står: en ramme i skogsgrønt om dagen og champagne i mørk modus, rundt knappen eller feltet som har fokus. Den gamle markeringen var så blek at den i praksis var borte. Spiller du med fingeren på telefonen merker du ingen forskjell.
- `1.213.5` · [#1379](https://github.com/jdlarssen/golf-app/issues/1379) — Er «Lagre endringer» grå når du redigerer en planlagt runde, står det nå rett under knappen hva som mangler — for eksempel en spiller som ikke har fullført profilen sin. Før var knappen bare død, uten et ord om hvorfor.
- `1.213.4` · [#1379](https://github.com/jdlarssen/golf-app/issues/1379) — Går noe galt når du publiserer en runde, står veiviseren der du forlot den: bane, tidspunkt, format, spillere og lag er intakt, og feilen står rett over Publiser-knappen. Har du valgt en spiller som ikke har fullført profilen sin, sier veiviseren fra allerede på siste steg i stedet for etter innsending.
- `1.213.3` · [#1358](https://github.com/jdlarssen/golf-app/issues/1358) — Blir scorekortet ditt avvist, får du beskjed med en gang i stedet for å oppdage det neste gang du åpner runden. Varselet sier hvem som avviste og hvorfor, og tar deg rett til runden så du kan rette og levere på nytt.
- `1.213.2` · [#1359](https://github.com/jdlarssen/golf-app/issues/1359) — Varselet om scorekort til godkjenning sier nå at de venter på deg, i stedet for å påstå at spilleren er i flighten din — i singelmatch og lagformater attesterer du for motstanderen.
- `1.213.1` · [#1359](https://github.com/jdlarssen/golf-app/issues/1359) — Godkjenn-siden viser scorekortene du faktisk skal attestere: i singelmatch og lagformater sto du på en tom side selv om varselet sa at makkeren ventet på deg, og runden kunne ikke avsluttes.
- `1.211.2` · [#1293](https://github.com/jdlarssen/golf-app/issues/1293) — Reaksjonene på resultattavla tar mindre plass: bare reaksjonene som er gitt vises som små brikker, og hele emoji-paletten ligger nå bak én «reager»-knapp. Et smalt tre-spiller-podium fylles ikke lenger av seks store emoji-knapper per spiller.
- `1.209.1` · [#1321](https://github.com/jdlarssen/golf-app/issues/1321) — Databasen stopper igjen forsøk på å endre egen trekking eller eget lag/flight utenom appen — vaktene fra tidligere rettinger står på plass.
- `1.208.6` · [#1304](https://github.com/jdlarssen/golf-app/issues/1304) — Planlagte spill starter av seg selv til oppsatt tid igjen — auto-starten fulgte ikke med da nettadressen byttet hovedform.
- `1.208.4` · [#1292](https://github.com/jdlarssen/golf-app/issues/1292) — Rundereferatet og premietavla holder seg nå innenfor sideramma på resultattavler med sideturnering, så hele teksten kan scrolles fram.
- `1.208.3` · [#1289](https://github.com/jdlarssen/golf-app/issues/1289) — Resultattavla på ferdige runder har fått en «Mitt scorekort»-knapp, så du finner hull-for-hull-slagene dine igjen — for eksempel når du skal føre runden inn i Golfbox.
- `1.207.1` · [#1253](https://github.com/jdlarssen/golf-app/issues/1253) — Bakgrunnstegningen på resultattavla sitter nå nederst i ruta slik den skulle, i stedet for midtstilt.
- `1.205.3` · [#1145](https://github.com/jdlarssen/golf-app/issues/1145) — Betaling-siden er ryddet: det doble «X av Y betalt»-kortet øverst er borte. Tallet står på spillsiden du kom fra, og purre-knappen sier hvor mange som mangler.
- `1.205.2` · [#1145](https://github.com/jdlarssen/golf-app/issues/1145) — Trekker du deg fra en runde som pågår, ber ikke appen deg lenger om å betale startkontingenten. Betalingslinja er borte når du er ute.
- `1.205.1` · [#1141](https://github.com/jdlarssen/golf-app/issues/1141) — Sponsor-feltet og logo-opplasteren i premiebordet dukker nå først opp når du har fylt inn premien over dem, så en sponsor du legger inn uten premie ikke lenger forsvinner stille når du lagrer.
- `1.201.5` · [#1136](https://github.com/jdlarssen/golf-app/issues/1136) — Å be om å bli med i en klubb via lenke er ett trykk unna: det valgfrie hilsen-feltet er borte, så du bare trykker «Be om å bli med».
- `1.201.4` · [#1135](https://github.com/jdlarssen/golf-app/issues/1135) — Klubbsiden er ryddigere: «Legg til på e-post» og «Del klubb-lenke» bor nå i samme invitér-kort, og tomme liga- og cup-seksjoner er borte for vanlige medlemmer, så du slipper døde overskrifter mellom medlemslista og «Sett opp runde».
- `1.197.1` · [#1134](https://github.com/jdlarssen/golf-app/issues/1134) — Sitter du i appen når en planlagt runde går live, slipper du nå den overflødige «runden er i gang»-meldingen i innboksen. Den går bare til dem som er ute av appen, så de fanger den opp når de kommer tilbake.
- `1.191.1` · [#1174](https://github.com/jdlarssen/golf-app/issues/1174) — Påminnelsen om å levere scorekortet sier nå rett ut at slagene dine ikke teller før du leverer, i stedet for den gamle nøytrale ordlyden. Samme dytt i innboksen.
- `1.183.1` · [#1126](https://github.com/jdlarssen/golf-app/issues/1126) — Avslutter du en solo-stableford med sideturnering og premiebord, dukker premieutdelingen nå opp under podiet som på de andre formatene. Før manglet den akkurat i den grenen.
- `1.178.1` · [#1068](https://github.com/jdlarssen/golf-app/issues/1068) — Under aktiv runde ligger «Fortsett runden» nå øverst på spillsiden, og kontingent-boksen bor i venterommet — ubetalte ser bare en liten betalingslinje mens runden pågår.
- `1.175.4` · [#1055](https://github.com/jdlarssen/golf-app/issues/1055) — Har du bedt om plass i en runde og den starter før arrangøren rekker å svare, får du nå beskjed i innboksen i stedet for evig venting.
- `1.175.3` · [#1060](https://github.com/jdlarssen/golf-app/issues/1060) — Under og etter runden viser admin-spillsiden de operative seksjonene øverst — påmeldingskortet med de døde dele- og godkjenn-knappene er byttet ut med en liten «Se påmeldingene»-lenke.
- `1.175.2` · [#1062](https://github.com/jdlarssen/golf-app/issues/1062) — Utkast har fått én vei til start: publiser spillet, så starter du derfra. «Start spillet»-snarveien kunne starte runder uten spillere eller flighter og er fjernet.
- `1.175.1` · [#1061](https://github.com/jdlarssen/golf-app/issues/1061) — «Tilpass alle detaljer»-lenken på Klar-steget er borte — veiviseren dekker alt, og trenger du fullskjemaet, lagrer du utkast og åpner Rediger spill.
- `1.172.4` · [#1063](https://github.com/jdlarssen/golf-app/issues/1063) — Steg 2 i veiviseren er kvitt hint-boksen om sideturneringer — de dukker fortsatt opp i Klar-steget som før.
- `1.172.3` · [#1057](https://github.com/jdlarssen/golf-app/issues/1057) — Login-siden gjentar seg ikke lenger: hjelpeteksten under «Send meg kode»-knappen sa det samme som knappen og er fjernet.
- `1.172.2` · [#1054](https://github.com/jdlarssen/golf-app/issues/1054) — Spillermangel-banneret sier nå at best ball trenger et partall spillere (minst 2), ikke den gamle 8-låsen.
- `1.172.1` · [#1053](https://github.com/jdlarssen/golf-app/issues/1053) — Damer får nå dametee når appen setter opp cup-matcher og ligarunder automatisk. Før ble alle satt på herretee, som gir feil banehandicap.
- `1.171.2` · [#1017](https://github.com/jdlarssen/golf-app/issues/1017) — Gamle gjestespillere er nå merket med «Gjest»-chip også i invitér-lista, medspiller-nettverket og spillerlista, ikke bare på spillersida — så du kjenner dem igjen uansett hvor de dukker opp.
- `1.171.1` · [#1045](https://github.com/jdlarssen/golf-app/issues/1045) — Nye baner dukker nå opp på baneoversikten med en gang du har lagret dem, ikke først etter et døgn. Samme når du endrer eller sletter en bane.
- `1.170.3` · [#1043](https://github.com/jdlarssen/golf-app/issues/1043) — Legger du inn en bane, godtar skjemaet nå de høye slope- og rating-tallene fra baneguiden, som Miklagards 157 og 81,9. Før stoppet det deg på 155 og 80.
- `1.170.1` · [#1012](https://github.com/jdlarssen/golf-app/issues/1012) — «Slett konto» virker nå også når du har fullførte runder: profilen anonymiseres og e-posten frigjøres, mens resultatene står igjen i turneringene som «Slettet bruker». Før feilet slettingen stille.
- `1.169.1` · [#1018](https://github.com/jdlarssen/golf-app/issues/1018) — «Avslutt likevel»-siden forklarer igjen hva som skjer med spillere som ikke har levert, i stedet for å vise en kryptisk kodenøkkel.
- `1.169.1` · [#1030](https://github.com/jdlarssen/golf-app/issues/1030) — Vinnervalg-siden for sideturneringer viser igjen forklaringen om manglende leveringer, ikke en rå kodenøkkel.
- `1.168.2` · [#1020](https://github.com/jdlarssen/golf-app/issues/1020) — «Revansje?» ligger nå også nederst på leaderboardet når runden er ferdig, rett ved «Del resultat». Før bodde knappen bare på spillsiden, som du hopper over når du går rett fra Hjem til resultatet.
- `1.162.3` · [#1011](https://github.com/jdlarssen/golf-app/issues/1011) — Setter du opp sideturnering på siste steg og lar «Vis avanserte innstillinger» stå lukket, blir valget nå med ved publisering i stedet for å forsvinne stille.
</details>

<details>
<summary><strong>Juni 2026 · 247 rettinger</strong></summary>

- `1.160.4` · [#991](https://github.com/jdlarssen/golf-app/issues/991) — Velger du Lys eller Mørk på Profil, husker appen valget neste gang du åpner den. Før falt den tilbake til system-temaet selv om bryteren fortsatt viste det du hadde valgt.
- `1.160.3` · [#992](https://github.com/jdlarssen/golf-app/issues/992) — Snowman (blow-up-hull) vises ikke lenger som en bragd noe sted — verken under «Mine tall» på profilen, på Bragd-veggen eller i «Sesongen din». Den var bare negativt ladet.
- `1.160.1` · [#990](https://github.com/jdlarssen/golf-app/issues/990) — Trekker en spiller seg fra runden, vises «Trukne spillere» nå riktig under leaderboardet i stedet for å gjemme seg bak menylinja nederst.
- `1.158.2` · [#987](https://github.com/jdlarssen/golf-app/issues/987) — «Lever ditt scorekort»-knappen på hull-skjermen er nå en avgrenset, avrundet knapp; den grønne flaten flyter ikke lenger ned i skjermkanten på mobil.
- `1.151.1` · [#969](https://github.com/jdlarssen/golf-app/issues/969) — Wolf og Round Robin kan nå opprettes med åpen påmelding: du kan publisere før spillerne har meldt seg på, og rotasjonen trekkes automatisk når runden starter. Får ikke nok meldt seg på, sier appen fra i stedet for å starte halvveis.
- `1.145.2` · [#959](https://github.com/jdlarssen/golf-app/issues/959) — Lanseringer i innboksen har fått et ryddigere oppsett: brødteksten bruker hele bredden i stedet for å klemmes inn i en smal stripe ved siden av tidsstempelet.
- `1.145.1` · [#957](https://github.com/jdlarssen/golf-app/issues/957) — Lanseringer med lenke og knapp viser nå hele teksten i innboksen, så du kan lese ferdig før du eventuelt trykker deg videre.
- `1.142.1` · [#924](https://github.com/jdlarssen/golf-app/issues/924) — Liga-runder med en frist som alt har vært stoppes med en gang.
- `1.141.2` · [#927](https://github.com/jdlarssen/golf-app/issues/927) — Hjelpeteksten for handicap-andelen viser igjen riktig forklaring i stedet for en rå kode som «best_ball».
- `1.141.1` · [#928](https://github.com/jdlarssen/golf-app/issues/928) — Taster du inn en tee-off som har vært, sier appen fra med en gang ved feltet, og «Publiser» er gråa ut til du retter tiden.
- `1.140.9` · [#921](https://github.com/jdlarssen/golf-app/issues/921) — Sikkerhetsherding: en innlogget bruker kan ikke lenger legge en vilkårlig person til sitt eget spill ved å gå utenom appen.
- `1.140.8` · [#902](https://github.com/jdlarssen/golf-app/issues/902) — Setter du opp et spill med tee-off som allerede har passert, sier appen fra og ber deg velge et tidspunkt fra nå av.
- `1.140.7` · [#907](https://github.com/jdlarssen/golf-app/issues/907) — Feiler lagringen av en endret spillerliste, settes lista tilbake slik den var, så du kan prøve på nytt uten å miste noe.
- `1.140.6` · [#906](https://github.com/jdlarssen/golf-app/issues/906) — Lange spillernavn dytter ikke lenger «Legg til»-knappen ut av stilling.
- `1.140.5` · [#908](https://github.com/jdlarssen/golf-app/issues/908) — Avkrysningsbokser og radioknapper er nå i Tørny-grønt i stedet for system-blått.
- `1.140.4` · [#910](https://github.com/jdlarssen/golf-app/issues/910) — Lange kategorinavn i sideturnering-velgeren brytes nå pent i stedet for å krasje inn i poeng-kolonnen.
- `1.140.3` · [#904](https://github.com/jdlarssen/golf-app/issues/904) — Kortet med spillertall heter nå «Oversikt», så to seksjoner ikke lenger deler overskriften «Påmelding».
- `1.140.2` · [#905](https://github.com/jdlarssen/golf-app/issues/905) — Spill som venter på start viser «Påmeldt» i stedet for «Levert 0/N» og en tom banehandicap-kolonne.
- `1.140.1` · [#918](https://github.com/jdlarssen/golf-app/issues/918) — Avsluttede spill maser ikke om å purre; uleverte vises som et rolig «Ikke levert».
- `1.136.1` · [#866](https://github.com/jdlarssen/golf-app/issues/866) — Historikken viser nå netto, spillform-merke og resultat per runde i tillegg til brutto.
- `1.135.7` · [#875](https://github.com/jdlarssen/golf-app/issues/875) — Profilsiden er ryddet: manglende handicap gir en «Sett handicap»-snarvei, og innstillingene er gruppert i fire seksjoner.
- `1.135.6` · [#871](https://github.com/jdlarssen/golf-app/issues/871) — Profilen er mer tilgjengelig: statistikklisten er lettere å lese, og historikk-kort bretter seg pent på smal skjerm.
- `1.135.5` · [#873](https://github.com/jdlarssen/golf-app/issues/873) — Handicap-feilmeldingen viser riktig tallområde, eksport sier hvilket filformat du får, og en aforisme-strek er ryddet bort.
- `1.135.4` · [#883](https://github.com/jdlarssen/golf-app/issues/883) — «Enda» er rettet til «ennå», og du hilses med fornavn både før og etter at du har spill.
- `1.135.3` · [#882](https://github.com/jdlarssen/golf-app/issues/882) — Seksjonene på Hjem er nå ekte overskrifter du kan hoppe mellom, og spill-kortene viser tydelig ramme ved tastaturnavigasjon.
- `1.135.2` · [#881](https://github.com/jdlarssen/golf-app/issues/881) — Hjem viser plassholder-kort i riktig størrelse mens den laster, så siden ikke hopper nedover idet spillene dukker opp.
- `1.135.1` · [#884](https://github.com/jdlarssen/golf-app/issues/884) — Planlagte runder på Hjem har nå en rolig farge som sier «venter», ikke grønt som kan leses som «ferdig».
- `1.134.5` · [#877](https://github.com/jdlarssen/golf-app/issues/877) — Klarer ikke Hjem å laste spillene dine, viser den en «prøv igjen»-skjerm i stedet for en tom velkomst.
- `1.134.4` · [#897](https://github.com/jdlarssen/golf-app/issues/897) — Klubb-siden lastet ikke på grunn av en feil i kontakt-lenken — den åpner nå som normalt igjen.
- `1.134.3` · [#863](https://github.com/jdlarssen/golf-app/issues/863) — Klubbhuset-fanen lyser nå opp også når du er inne på klubb- eller spillformat-sidene, og tellingen viser riktig ved ett spill.
- `1.134.2` · [#887](https://github.com/jdlarssen/golf-app/issues/887) — Vinnerlista i statistikken krediterer nå den som faktisk vant, uansett spilleform.
- `1.134.1` · [#878](https://github.com/jdlarssen/golf-app/issues/878) — «Pågår nå»-kortet vet hvor du er i runden og tar deg rett til neste hull; leverte scorekort og ventende godkjenninger vises tydelig.
- `1.133.85` · [#872](https://github.com/jdlarssen/golf-app/issues/872) — Alle valg-felter i appen støtter nå piltaster, nyttig med tastatur eller skjermleser.
- `1.133.84` · [#869](https://github.com/jdlarssen/golf-app/issues/869) — Klubbstatistikker laster raskt selv med mange ferdige spill bak.
- `1.133.83` · [#867](https://github.com/jdlarssen/golf-app/issues/867) — Krasjer profilen, ser du en fornuftig feilmelding med «Til profil»-knapp i stedet for å bli sendt hjem.
- `1.133.82` · [#846](https://github.com/jdlarssen/golf-app/issues/846) — Banelagring er nå alt-eller-ingenting, og du kan bare endre baner du selv har laget.
- `1.133.81` · [#737](https://github.com/jdlarssen/golf-app/issues/737) — Glipper det under opprettelse av en runde, rydder appen vekk den tomme runden automatisk.
- `1.133.80` · [#737](https://github.com/jdlarssen/golf-app/issues/737) — Glipper noe under opprettelse av en bane, rydder appen vekk hele forsøket automatisk.
- `1.133.79` · [#799](https://github.com/jdlarssen/golf-app/issues/799) — En klubbeier kan ikke lenger melde seg ut og etterlate en eierløs klubb.
- `1.133.78` · [#803](https://github.com/jdlarssen/golf-app/issues/803) — Databasen avviser tidsstempler langt frem i tid eller tilbake, slik at ingen kan fryse et hull for medspillere.
- `1.133.77` · [#802](https://github.com/jdlarssen/golf-app/issues/802) — Bare admin kan sette eller nullstille tilbaketrekking — en spiller kan ikke manipulere sin egen status.
- `1.133.76` · [#817](https://github.com/jdlarssen/golf-app/issues/817) — Tee-bokser med kursrating utenfor WHS-området avvises nå i databasen, ikke bare i skjemaet.
- `1.133.75` · [#804](https://github.com/jdlarssen/golf-app/issues/804) — Databasen avviser ukjente spillformat direkte, også ved direkte API-kall.
- `1.133.74` · [#734](https://github.com/jdlarssen/golf-app/issues/734) — Hullchipen og birdie/bogey-fargen bruker nå riktig par for dame- og juniortee.
- `1.133.73` · [#805](https://github.com/jdlarssen/golf-app/issues/805) — Godkjenner du for mange påmeldinger til formatets kapasitet, sier appen fra med en gang.
- `1.133.72` · [#801](https://github.com/jdlarssen/golf-app/issues/801) — «Skjul til avslutning» skjuler nå faktisk resultatet underveis for alle spilleformer.
- `1.133.71` · [#800](https://github.com/jdlarssen/golf-app/issues/800) — Matchplay-resultater viser alltid den lovlige avgjørelsesformen, «10&8» i stedet for «18up».
- `1.133.70` · [#819](https://github.com/jdlarssen/golf-app/issues/819) — Innloggede sider lagres ikke lenger i nettleser-cachen, slik at andre på samme telefon aldri ser din data.
- `1.133.69` · [#793](https://github.com/jdlarssen/golf-app/issues/793) — «Vis regler»- og «Skjul regler»-knappene i veiviseren vises nå på riktig språk.
- `1.133.68` · [#818](https://github.com/jdlarssen/golf-app/issues/818) — Profil-raden «Installer som app» vises nå på riktig språk for engelske brukere.
- `1.133.67` · [#816](https://github.com/jdlarssen/golf-app/issues/816) — Engelske brukere ser nå riktig apostrof i innboks, profil og venner-flaten.
- `1.133.66` · [#798](https://github.com/jdlarssen/golf-app/issues/798) — Resultatkortet viser igjen plasseringene etter en ferdigspilt runde, og klubbeiere ser igjen innmeldingsforespørsler.
- `1.133.65` · [#754](https://github.com/jdlarssen/golf-app/issues/754) — Grønn hake betyr score på vei til server; uten nett vises en gul dot med forklaring.
- `1.133.64` · [#744](https://github.com/jdlarssen/golf-app/issues/744) — «Lagret nylig» vises ikke lenger på tomme hull før du har tastet noe.
- `1.133.63` · [#770](https://github.com/jdlarssen/golf-app/issues/770) — Knapper i app-banneret og på hull-skjermen er nå lettere å treffe med fingeren.
- `1.133.62` · [#749](https://github.com/jdlarssen/golf-app/issues/749) — Installér-banneret og installasjonsveiviseren vises nå på riktig språk for alle brukere.
- `1.133.61` · [#769](https://github.com/jdlarssen/golf-app/issues/769) — Hurtigvalget under scoring viser nå par+1 og par+2 — bogey og dobbelt-bogey er ett trykk unna.
- `1.133.60` · [#745](https://github.com/jdlarssen/golf-app/issues/745) — Resultattavla fanger nå opp rettede scorer, slik alle tilskuere ser den riktige scoren umiddelbart.
- `1.133.59` · [#740](https://github.com/jdlarssen/golf-app/issues/740) — Allerede leverte ligarunder viser «Levert ✓» i stedet for «Spill».
- `1.133.58` · [#773](https://github.com/jdlarssen/golf-app/issues/773) — Kommende ligarunder viser nå datoen de åpner, slik at du slipper å lure på om du har gått glipp av noe.
- `1.133.57` · [#774](https://github.com/jdlarssen/golf-app/issues/774) — Avsluttede ligaer får et grønt banner øverst som bekrefter at sesongen er over.
- `1.133.56` · [#772](https://github.com/jdlarssen/golf-app/issues/772) — Feilmeldingen ved mislykket spillertillegg i liga er nå norsk og forklarende.
- `1.133.55` · [#782](https://github.com/jdlarssen/golf-app/issues/782) — Forklaringen av slagspill sier ikke lenger at du kappes mot «klokken».
- `1.133.54` · [#781](https://github.com/jdlarssen/golf-app/issues/781) — Spillformat-oppslagsverket er delt i fire tydelige bolker: solo/stableford, lag/scramble, matchplay, og veddemål/dueller.
- `1.133.53` · [#760](https://github.com/jdlarssen/golf-app/issues/760) — «Vis regler»- og «Skjul regler»-knappene på format-kortene vises på riktig språk for engelskspråklige brukere.
- `1.133.52` · [#757](https://github.com/jdlarssen/golf-app/issues/757) — Avslaget i innboksen lyder nå «Du kom ikke med i {spillnavn}» — utfallet er synlig med én gang.
- `1.133.51` · [#767](https://github.com/jdlarssen/golf-app/issues/767) — Aksepter- og Fjern-knappene på lagoversikten oppdaterer seg på stedet uten å blinke.
- `1.133.50` · [#763](https://github.com/jdlarssen/golf-app/issues/763) — Etter å ha invitert noen fra Venner-siden, blir du nå værende der.
- `1.133.49` · [#742](https://github.com/jdlarssen/golf-app/issues/742) — Etter innsendt bli-med-forespørsel kan du gå rett til «Finn turneringer» med ett trykk.
- `1.133.48` · [#741](https://github.com/jdlarssen/golf-app/issues/741) — Hilsenen spilleren skrev i bli-med-skjemaet vises nå for eieren under godkjenning.
- `1.133.47` · [#775](https://github.com/jdlarssen/golf-app/issues/775) — Hjem-velkomsten gjentar ikke «Klubbhuset» to ganger, og klubblista viser en enkel lenke når du allerede er med.
- `1.133.46` · [#776](https://github.com/jdlarssen/golf-app/issues/776) — Under «Eksporter mine data» forklarer appen kort hva filen inneholder, før du laster ned.
- `1.133.45` · [#771](https://github.com/jdlarssen/golf-app/issues/771) — Kjønn- og spillerklasse-knappene er to piksler høyere og lettere å treffe med fingeren.
- `1.133.44` · [#761](https://github.com/jdlarssen/golf-app/issues/761) — «Personvern»-lenken i bunnteksten vises nå på riktig språk uansett om du bruker norsk eller engelsk.
- `1.133.43` · [#758](https://github.com/jdlarssen/golf-app/issues/758) — Alle sider viser nå en nøytral innlastings-animasjon i stedet for en feilformet Hjem-skjelett.
- `1.133.42` · [#756](https://github.com/jdlarssen/golf-app/issues/756) — Tom historikk viser nå én ryddig melding i stedet for to overlappende.
- `1.133.41` · [#783](https://github.com/jdlarssen/golf-app/issues/783) — Uten navn sier appen nå «God morgen.» i stedet for «God morgen, spiller.»
- `1.133.40` · [#780](https://github.com/jdlarssen/golf-app/issues/780) — Én snarvei i bane-skjemaet fyller stroke-indeks 1–18 stigende, slik at du slipper 18 tastatur-popups.
- `1.133.39` · [#779](https://github.com/jdlarssen/golf-app/issues/779) — Uten ventende invitasjoner er invitasjonsskjemaet åpent med én gang — ingen ekstra trykk.
- `1.133.38` · [#778](https://github.com/jdlarssen/golf-app/issues/778) — Spiller-søket filtrerer nå mens du skriver, uten submit-knapp eller side-reload.
- `1.133.37` · [#777](https://github.com/jdlarssen/golf-app/issues/777) — Sekretariat-forsiden hopper ikke lenger når innholdet lastes.
- `1.133.36` · [#751](https://github.com/jdlarssen/golf-app/issues/751) — Feilmeldinger i admin-flaten peker nå mot noe du kan gjøre, ikke mot utilgjengelige logger.
- `1.133.35` · [#753](https://github.com/jdlarssen/golf-app/issues/753) — Purre-knappen vises nå øverst; «Avslutt likevel» er fortsatt der, men lengre nede.
- `1.133.34` · [#750](https://github.com/jdlarssen/golf-app/issues/750) — Admin-flater er nå fullt oversatt i engelsk locale — ingen rå norsk i spill-listen eller på scorekort-raden.
- `1.133.33` · [#762](https://github.com/jdlarssen/golf-app/issues/762) — Cup-listen er nå norsk også i engelsk visning — ingen norsk lekkasje.
- `1.133.32` · [#752](https://github.com/jdlarssen/golf-app/issues/752) — Prøver du å generere matcher uten spillere eller baner, får du en forklaring og en snarvei videre.
- `1.133.31` · [#747](https://github.com/jdlarssen/golf-app/issues/747) — Cup-siden som sendes spillerne er nå norsk fra topp til bunn.
- `1.133.30` · [#764](https://github.com/jdlarssen/golf-app/issues/764) — «Vis alle» i veiviseren viser nå «Viser alle spillformer.» i stedet for et spørsmålstegn.
- `1.133.29` · [#755](https://github.com/jdlarssen/golf-app/issues/755) — Steg 3 og 4 i veiviseren heter nå «Bane og tidspunkt» og «Hvem skal spille?».
- `1.133.28` · [#759](https://github.com/jdlarssen/golf-app/issues/759) — Opprettelsesveiviseren bruker nå «spillformer» konsekvent hele veien.
- `1.133.27` · [#746](https://github.com/jdlarssen/golf-app/issues/746) — Ser du ingen spillformer i veiviseren, forklarer appen hva du kan justere.
- `1.133.26` · [#743](https://github.com/jdlarssen/golf-app/issues/743) — Best ball-veiviseren sier nå «2, 4, 6 eller 8 spillere» — ikke det begrensende «8 spillere».
- `1.133.25` · [#768](https://github.com/jdlarssen/golf-app/issues/768) — «Send ny kode» sender koden med én gang du trykker, uten ekstra steg.
- `1.133.24` · [#766](https://github.com/jdlarssen/golf-app/issues/766) — Under e-postadressen på innloggingssiden vises nå et hint om å sjekke søppelposten.
- `1.133.23` · [#748](https://github.com/jdlarssen/golf-app/issues/748) — Glemmer du ett felt i profilskjemaet, beholder du det du allerede har skrevet.
- `1.133.22` · [#765](https://github.com/jdlarssen/golf-app/issues/765) — Tastaturet er klart med én gang du åpner innloggingssiden — ingen unødvendig tapping.
- `1.133.21` · [#739](https://github.com/jdlarssen/golf-app/issues/739) — iOS korrigerer ikke lenger e-postadressen din på innloggingssiden.
- `1.133.20` · [#731](https://github.com/jdlarssen/golf-app/issues/731) — Et hull i databasen der en innlogget bruker i teorien kunne gitt seg selv admin-tilgang, er tettet.
- `1.133.19` · [#726](https://github.com/jdlarssen/golf-app/issues/726) — Varselprikken forsvinner igjen når du åpner resultattavla eller godkjenner et scorekort.
- `1.133.18` · [#721](https://github.com/jdlarssen/golf-app/issues/721) — Mangler den valgte tee-en rating for junior eller dame, blir kategorien utilgjengelig i veiviseren.
- `1.133.17` · [#698](https://github.com/jdlarssen/golf-app/issues/698) — Bli-med-forespørsler vises nå igjen på påmeldingssiden med hilsenen spilleren skrev.
- `1.133.16` · [#685](https://github.com/jdlarssen/golf-app/issues/685) — Åpner du en lenke til et privat lag-spill du ikke er invitert til, får du en knapp tilbake til forsiden.
- `1.133.15` · [#663](https://github.com/jdlarssen/golf-app/issues/663) — Cup-veiviseren lager nå greensome-, chapman- og gruesome-kamper, og forklarer hvorfor en kombinasjon gir null kamper.
- `1.133.14` · [#704](https://github.com/jdlarssen/golf-app/issues/704) — Scorekort-godkjenning lagres nå faktisk — appen sa «godkjent» mens ingenting ble lagret.
- `1.133.13` · [#676](https://github.com/jdlarssen/golf-app/issues/676), [#481](https://github.com/jdlarssen/golf-app/issues/481) — Melder du deg på et lag-spill via e-postinvitasjon, blir du nå automatisk venn med inviterende kaptein.
- `1.133.12` · [#688](https://github.com/jdlarssen/golf-app/issues/688) — Taster to mobiler samme hull samtidig, mister du ikke lenger din score i det stille.
- `1.133.11` · [#676](https://github.com/jdlarssen/golf-app/issues/676) — E-postinviterte lagkamerater havner nå riktig på laget, ikke som løse solo-spillere.
- `1.133.10` · [#705](https://github.com/jdlarssen/golf-app/issues/705) — En e-postinvitasjon som feiler, rydder nå bort bare den invitasjonen som feilet.
- `1.133.9` · [#661](https://github.com/jdlarssen/golf-app/issues/661) — Melder du deg på et fullt Wolf-, Nines- eller Skins-spill, får du beskjed med én gang.
- `1.133.8` · [#681](https://github.com/jdlarssen/golf-app/issues/681), [#678](https://github.com/jdlarssen/golf-app/issues/678) — Par-asterisken viser riktige kjønnsetiketter på engelsk, og en ventende cup-kamp forteller at arrangøren starter den.
- `1.133.7` · [#687](https://github.com/jdlarssen/golf-app/issues/687) — Liga-runder viser riktig dato og åpner på norsk midnatt, ikke en time på skjeve.
- `1.133.6` · [#689](https://github.com/jdlarssen/golf-app/issues/689) — Du kan nå opprette en cup uten å huke av et match-format i lista.
- `1.133.5` · [#660](https://github.com/jdlarssen/golf-app/issues/660) — Ventende invitasjoner teller med i klubbens plassetak, slik at godkjenning blokkeres når klubben er full.
- `1.133.4` · [#671](https://github.com/jdlarssen/golf-app/issues/671) — Ikke-innloggede kan ikke lenger slå opp om en e-postadresse har en konto.
- `1.133.3` · [#684](https://github.com/jdlarssen/golf-app/issues/684) — Nassau rangerer nå spillere riktig når ikke alle hull er spilt.
- `1.133.2` · [#677](https://github.com/jdlarssen/golf-app/issues/677) — Stableford-ligaen regner dame- og juniorpoeng mot riktig par for tee-en de spiller fra.
- `1.133.1` · [#703](https://github.com/jdlarssen/golf-app/issues/703) — En spiller som aldri stilte til start, sniker seg ikke lenger inn på den aktive lista i Beste-N-ligaer.
- `1.132.15` · [#670](https://github.com/jdlarssen/golf-app/issues/670) — Scorekortet ditt kan ikke lenger godkjennes av deg selv, og banehandicapet ditt låses når spillet er i gang.
- `1.132.14` · [#664](https://github.com/jdlarssen/golf-app/issues/664) — Spillere som aldri stilte til start i en ligarunde vises ikke lenger som aktive i sesongtabellen.
- `1.132.13` · [#686](https://github.com/jdlarssen/golf-app/issues/686) — Varslings-mailen kan sendes på nytt til samme adresse hvis den feilet, og en allerede invitert adresse får meldingen én gang til.
- `1.132.12` · [#683](https://github.com/jdlarssen/golf-app/issues/683) — Pluss-handicap under -18 ga feil nettoscore — matematikken er nå riktig uansett handicap.
- `1.132.11` · [#668](https://github.com/jdlarssen/golf-app/issues/668) — «Lever»-knappen dukker opp som den skal etter 18 hull offline, og appen lagrer eventuelle slag som mangler før kortet låses.
- `1.132.10` · [#668](https://github.com/jdlarssen/golf-app/issues/668) — Et slag som ikke lot seg lagre varsler deg tydelig, slik at du ikke tror kortet er komplett når det ikke er det.
- `1.132.9` · [#675](https://github.com/jdlarssen/golf-app/issues/675) — Feil under generering av cup-matcher eller opprettelse av liga etterlater ikke lenger halvferdige turneringer du ikke kan rydde.
- `1.132.8` · [#680](https://github.com/jdlarssen/golf-app/issues/680) — Nettverksfeil midt i en runde gir nå en norsk side med «Prøv igjen» i stedet for en engelsk feilmelding uten vei videre.
- `1.132.7` · [#669](https://github.com/jdlarssen/golf-app/issues/669), [#667](https://github.com/jdlarssen/golf-app/issues/667) — Wolf lar seg nå opprette med fem spillere, og lag-turneringer med flere enn fire lag lagres uten feil.
- `1.132.6` · [#666](https://github.com/jdlarssen/golf-app/issues/666) — Et lag uten registrerte scorer havner nå sist på resultatlista, ikke øverst.
- `1.132.5` · [#659](https://github.com/jdlarssen/golf-app/issues/659) — Nye Tørny-brukere som inviteres til klubben på e-post kommer nå inn og blir medlemmer med en gang.
- `1.132.4` · [#640](https://github.com/jdlarssen/golf-app/issues/640) — Format uten per-spiller-avkrysning sier nå tydelig at du bare avslutter runden, og at de uten levert står som ikke levert.
- `1.132.3` · [#640](https://github.com/jdlarssen/golf-app/issues/640) — Appen starter nå alltid på norsk som standard — bare ditt eget språkvalg eller en uinnlogget engelsk nettleser endrer språket.
- `1.132.2` · [#640](https://github.com/jdlarssen/golf-app/issues/640) — Lag-påmelding fungerer nå for alle lag-formater: Ambrose, Florida scramble, shamble og patsome i tillegg til best ball og Texas scramble.
- `1.132.1` · [#640](https://github.com/jdlarssen/golf-app/issues/640) — Oppsummeringen i opprett-veiviseren viser ikke lenger antallet spillere to ganger.
- `1.130.10` · [#643](https://github.com/jdlarssen/golf-app/issues/643) — Veiviseren for klubb-runder har ikke lenger et misvisende valg om synlighet — klubbmedlemmene finner runden selv.
- `1.130.9` · [#651](https://github.com/jdlarssen/golf-app/issues/651) — Saksnummeret i admin-visningen følger nå norsk tid, så år og løpenummer stemmer også rundt midnatt på nyttårsaften.
- `1.130.8` · [#638](https://github.com/jdlarssen/golf-app/issues/638) — Feirings-visningen etter avsluttet best ball-runde teller nå faktisk spilte hull, ikke alltid 18.
- `1.130.7` · [#638](https://github.com/jdlarssen/golf-app/issues/638) — Leaderboarden og podiet viser nå faktisk antall spilte hull når en runde avsluttes tidlig.
- `1.130.6` · [#645](https://github.com/jdlarssen/golf-app/issues/645) — Feil ved opprettelse av klubb eller tillegg av medlem tømmer ikke lenger skjemaet — du retter bare feltet som var galt.
- `1.130.5` · [#639](https://github.com/jdlarssen/golf-app/issues/639) — Info-banneret på hull-skjermen ligger nå i hull-headeren og dytter ikke lenger det fjerde spillerkortet under skjermkanten på mobil.
- `1.130.3` · [#646](https://github.com/jdlarssen/golf-app/issues/646) — Hilsekortet i Klubbhuset følger nå norsk tid, så dato, ukenummer og hilsen stemmer også etter midnatt.
- `1.130.2` · [#637](https://github.com/jdlarssen/golf-app/issues/637) — Tee-off-tidspunktet vises nå i norsk tid overalt — veiviseren, spiller-siden og spill-protokollen er samstemte.
- `1.130.1` · [#635](https://github.com/jdlarssen/golf-app/issues/635) — Spillere og lag uten registrerte scorer rangeres nå sist i en ferdig runde.
- `1.129.12` — Patsome lar seg nå opprette: lag-fordelingen i veiviseren er på plass, og du kan fordele spillerne to og to.
- `1.129.11` — Liga-runder åpner og stenger nå på klokkeslettet du faktisk velger, ikke to timer for sent.
- `1.129.10` — Liga er tilbake i drift: runder lar seg starte, og sesong-tabellen laster som den skal.
- `1.129.9` — Generering av cup-matcher legger nå inn spillerne korrekt — ingen match starter tom.
- `1.129.8` — Cup-siden og det offentlige cup-resultatet laster som de skal, også når cupen har matcher.
- `1.129.7` · [#622](https://github.com/jdlarssen/golf-app/issues/622) — Engelske ord som «roster» er byttet ut med «spillerliste» overalt i appen.
- `1.129.6` · [#624](https://github.com/jdlarssen/golf-app/issues/624) — Engelske spillnavn er nå konsekvente på alle spill-sider: slett, avslutt, spillerliste, godkjenning, scorekort, hull-for-hull og lag-påmelding.
- `1.129.5` · [#624](https://github.com/jdlarssen/golf-app/issues/624) — Spillnavnet vises nå riktig på leaderboardet, spill-siden, påmeldinger og i Sekretariatet, med riktig datoformat per språk.
- `1.129.4` · [#621](https://github.com/jdlarssen/golf-app/issues/621) — Handicap på profilen vises med punktum (12.4) i engelsk modus, ikke norsk komma.
- `1.129.3` · [#617](https://github.com/jdlarssen/golf-app/issues/617) — Auto-genererte spillnavn bruker nå riktig månedsnavn per språk — «12 June» på engelsk, «12. juni» på norsk.
- `1.129.2` · [#614](https://github.com/jdlarssen/golf-app/issues/614) — Engelske ord som «Formats», «gross» og «course handicap» er byttet til «Format-styring», «brutto» og «banehandicap» i veiviseren og Klubbhuset.
- `1.129.1` · [#615](https://github.com/jdlarssen/golf-app/issues/615) — Handicap i admin-spillerlista vises nå med komma og pluss foran plusshandicap (+8,0).
- `1.128.1` · [#613](https://github.com/jdlarssen/golf-app/issues/613) — Gamle påmeldingsvarsler som peker til slettede spill vises ikke lenger, og varsler uten destinasjon markeres som lest når du trykker.
- `1.127.6` · [#600](https://github.com/jdlarssen/golf-app/issues/600) — Leaderboarden i to-spiller Bingo Bango Bongo, Nassau og Skins viser duellkortet én gang, ikke to ganger.
- `1.127.5` · [#601](https://github.com/jdlarssen/golf-app/issues/601) — Bingo Bango Bongo-leaderboarden viser nå «10 bingo · 8 bango · 10 bongo» i stedet for «B1 10 · B2 8 · B3 10».
- `1.127.4` · [#605](https://github.com/jdlarssen/golf-app/issues/605) — Leaderboarden bytter fra «Lykke til» til «Vel spilt» når runden er ferdig.
- `1.127.3` · [#602](https://github.com/jdlarssen/golf-app/issues/602) — «Lengste bogeyfrie rekke» og «Verste enkelthull» viser nå hvem som tok dem.
- `1.127.2` · [#604](https://github.com/jdlarssen/golf-app/issues/604), [#603](https://github.com/jdlarssen/golf-app/issues/603) — I solo-spill vises kallenavnet ditt én gang i sideturneringen, og «hele laget» vises ikke der det ikke finnes noe lag.
- `1.127.1` · [#602](https://github.com/jdlarssen/golf-app/issues/602) — Telle- og brutto-baserte kategorier i sideturneringen viser nå navnet på spilleren som tok dem.
- `1.126.1` · [#583](https://github.com/jdlarssen/golf-app/issues/583) — Varsler fra lag-påmelding kommer nå på det språket du har valgt i appen.
- `1.122.1` · [#576](https://github.com/jdlarssen/golf-app/issues/576) — Veiviseren tilbyr ikke lenger sideturnering for matchplay-formater, der resultatet vises som duell-kort.
- `1.121.1` · [#559](https://github.com/jdlarssen/golf-app/issues/559) — Følger du en påmeldingslenke uten å være logget inn, beholdes lenken gjennom innloggingen og du lander på riktig påmelding etterpå.
- `1.120.1` · [#559](https://github.com/jdlarssen/golf-app/issues/559) — En ugyldig eller utløpt påmeldingslenke gir ikke lenger en 404-side — du havner rett på innlogging og tilbake til påmeldingen etterpå.
- `1.117.3` · [#570](https://github.com/jdlarssen/golf-app/issues/570) — Avsluttede spill-kort viser nå spillform og sluttdato, så du ser forskjell på skins, matchplay og stableford med ett blikk.
- `1.117.2` · [#569](https://github.com/jdlarssen/golf-app/issues/569) — Avsluttede spill på hjem-siden vises nå med nyeste runde øverst.
- `1.117.1` — Leaderboardet virker igjen for alle spillformer etter en språk-oppdatering.
- `1.116.1` — Lagring i appen — inkludert oppretting av spill — virker igjen etter en språk-oppdatering.
- `1.113.4` — Handlingsknappen nederst på hull-skjermen fyller hele bunnbaren kant-til-kant uten tom stripe under.
- `1.113.3` — Handlingsknappen på hull-skjermen ligger nå helt ned mot skjermkanten og holder seg klar av home-indikatoren på iPhone.
- `1.113.2` · [#281](https://github.com/jdlarssen/golf-app/issues/281) — Påminnelsen om at poeng kan gå i minus er fjernet fra hull-skjermen i modifisert stableford — forklaringen ligger i spillform-guiden.
- `1.113.1` · [#552](https://github.com/jdlarssen/golf-app/issues/552) — «Neste hull»-knappen er ikke lenger delvis gjemt bak bunnmenyen på hull-skjermen.
- `1.112.7` · [#543](https://github.com/jdlarssen/golf-app/issues/543) — Stengt påmelding gjelder hele laget: medspillere som svarer på lag-invitasjon etter stenging møter samme beskjed som alle andre.
- `1.112.6` · [#543](https://github.com/jdlarssen/golf-app/issues/543) — Du kan stenge påmeldingen mens du gjør de siste justeringene, og åpne den igjen når du vil.
- `1.112.5` · [#543](https://github.com/jdlarssen/golf-app/issues/543) — I venterommet kan du nå velge flight selv og se hvor mange som er i hver gruppe; én flight fylles ikke med mer enn fire spillere.
- `1.112.4` · [#543](https://github.com/jdlarssen/golf-app/issues/543) — Fra Sekretariatet kan du fordele spillere i flighter direkte, med automatisk forslag og fri flytting mellom grupper.
- `1.112.3` · [#543](https://github.com/jdlarssen/golf-app/issues/543) — Motstanderen i en singelmatch kan nå godkjenne scorekortet ditt og får automatisk varsel ved innlevering.
- `1.112.2` · [#543](https://github.com/jdlarssen/golf-app/issues/543) — I singelmatch ser begge spillerne hverandres scorer direkte og motstanderen kan godkjenne scorekortet — uten ekstra oppsett.
- `1.112.1` · [#543](https://github.com/jdlarssen/golf-app/issues/543) — Store spill med mer enn fire spillere kan ikke lenger starte automatisk ved tee-tid før alle er fordelt i flighter.
- `1.110.2` · [#546](https://github.com/jdlarssen/golf-app/issues/546) — Svært lange navn eller lagnavn på duellkortet brytes over flere linjer i stedet for å sprenge bredden.
- `1.110.1` · [#546](https://github.com/jdlarssen/golf-app/issues/546) — Lagmatchene har fått samme duellvisning: fourball, foursomes og varianter viser lagene mot hverandre med vunne hull og stilling hull for hull.
- `1.109.3` · [#544](https://github.com/jdlarssen/golf-app/issues/544) — Admin kan ikke lenger starte matchplay med tomme eller skjeve sider — den manuelle start-knappen sjekker samme regler som automatisk tee-tidstart.
- `1.109.2` · [#544](https://github.com/jdlarssen/golf-app/issues/544) — Venter-varselet fra side-valget sier nå «1 spiller» eller «2 spillere» og bruker vanlig norsk i stedet for «booket»-formuleringer.
- `1.109.1` · [#544](https://github.com/jdlarssen/golf-app/issues/544) — Etter tee-tid vises et varsel som forteller hvilken side som mangler spillere, så du vet hvorfor spillet ikke har startet.
- `1.108.6` · [#538](https://github.com/jdlarssen/golf-app/issues/538) — Appen svarer raskere ved kald åpning: rammen rundt innholdet leveres fra et lynraskt lager og selve innholdet strømmer inn rett etterpå.
- `1.108.5` · [#539](https://github.com/jdlarssen/golf-app/issues/539) — Åpner du et avsluttet spill fra hjem-skjermen blinker det ikke lenger tre ulike lasteskjermer — én rolig plassholder venter til resultatene er klare.
- `1.108.4` · [#416](https://github.com/jdlarssen/golf-app/issues/416) — Scorekort, spillerliste og resultatside laster raskere ved å hente det de trenger samtidig i stedet for én ting av gangen.
- `1.108.3` · [#412](https://github.com/jdlarssen/golf-app/issues/412), [#413](https://github.com/jdlarssen/golf-app/issues/413), [#414](https://github.com/jdlarssen/golf-app/issues/414) — Leaderboarden henter resultater raskere: databasen sjekker tilganger én gang per oppslag i stedet for én gang per rad.
- `1.108.2` · [#413](https://github.com/jdlarssen/golf-app/issues/413) — Leaderboard og spillsider laster raskere: databasen slipper å skanne hele tabeller ved oppslag av spillere og resultater.
- `1.108.1` · [#526](https://github.com/jdlarssen/golf-app/issues/526) — Lager du en cup plukker du spillere fra vennelista di, og veiviseren sier fra med en gang du nærmer deg firematch-taket.
- `1.107.1` · [#525](https://github.com/jdlarssen/golf-app/issues/525) — Kompis-runden tar nå opptil 24 spillere, ikke bare 16, så en større gjeng får plass uten å måtte være en klubb.
- `1.105.4` · [#515](https://github.com/jdlarssen/golf-app/issues/515) — Ambrose-kortet beskriver nå det som faktisk skiller det fra Texas scramble: et lag-handicap som jevner ut sterke og svake spillere.
- `1.105.3` · [#516](https://github.com/jdlarssen/golf-app/issues/516) — Format-kortene sier «Vis regler» når de er lukket og «Skjul regler» når de er åpne, med en ren pil i stedet for et råtegn.
- `1.105.2` · [#520](https://github.com/jdlarssen/golf-app/issues/520) — «Finn turneringer» får en rolig velkomst med flagg-ikon og invitasjon når lista er tom, i stedet for en blank skjerm.
- `1.105.1` · [#518](https://github.com/jdlarssen/golf-app/issues/518) — «Finn turneringer» er ikke lenger en blindvei når lista er tom — du får en knapp som fyrer opp din egen turnering rett der.
- `1.104.1` · [#498](https://github.com/jdlarssen/golf-app/issues/498) — «Solo»-merket på Stableford-kortene i veiviseren legger seg ikke lenger oppå navnet — alle format-kortene leser nå rent.
- `1.103.1` · [#496](https://github.com/jdlarssen/golf-app/issues/496) — I en modifisert stableford-duell med minuspoeng leser taper-scoren nå «4 mot −3» i stedet for «4--3».
- `1.97.1` · [#496](https://github.com/jdlarssen/golf-app/issues/496) — Et Nines-hull utroper ikke lenger en for tidlig leder — plasseringen vises først når alle tre har levert på hullet.
- `1.94.1` · [#499](https://github.com/jdlarssen/golf-app/issues/499) — I et spill med fire eller færre kan alle nå taste inn score for hverandre og se hverandres scorer live underveis.
- `1.86.1` · [#480](https://github.com/jdlarssen/golf-app/issues/480) — Etter at du har satt opp en klubb-liga, lander du tilbake på klubb-siden der den nye ligaen står i lista.
- `1.83.15` · [#465](https://github.com/jdlarssen/golf-app/issues/465) — Wolf kan nå spilles med tre, fire eller fem spillere — ulven velger partner eller går alene mot resten.
- `1.83.14` · [#460](https://github.com/jdlarssen/golf-app/issues/460) — Skins, Nassau og Bingo Bango Bongo tar nå opptil 16 spillere, slik at du kan kjøre en stor pott på klubbkvelden.
- `1.83.13` — Et sjeldent feiloppsett som ga blindvei i stedet for påmeldingsknapp er tettet — du kommer alltid frem til å melde deg på.
- `1.83.12` — Shamble vises nå først fra seks spillere, slik at det faktisk er mulig å stille to lag.
- `1.83.11` — Scramble-formatene vises nå først når dere er mange nok: fire for Texas og Ambrose, seks for Florida.
- `1.83.10` — Spill uten lag viser ikke lenger tomme «Lag»- og «Flight»-rader i venterommet — bare det som faktisk gjelder vises.
- `1.83.9` — Dato- og tidsfeltene på iPhone strekker seg ikke lenger utenfor kortet når du oppretter spill eller redigerer liga-runder.
- `1.83.8` — Antall-velgeren i kompis-runden starter nå på 4, og veiviseren viser med en gang formatene som passer for fire spillere.
- `1.83.7` · [#453](https://github.com/jdlarssen/golf-app/issues/453) — Dato-feltene i liga-oppsettet er smale nok til å stå pent side om side innenfor rammen.
- `1.83.6` — Den unødvendige «lagstørrelse»-velgeren er borte fra Acey Deucey-oppsettet — formatet er solo og valget hadde ingen mening.
- `1.83.5` — Bingo Bango Bongo, Nassau og Skins kan nå opprettes uten at «Neste» låser seg på spiller-steget.
- `1.83.4` · [#453](https://github.com/jdlarssen/golf-app/issues/453) — Spillerlisten i liga-oppsettet viser nå deg selv og vennene dine, ikke alle på Tørny.
- `1.83.3` · [#453](https://github.com/jdlarssen/golf-app/issues/453) — Veiviseren viser nå med en gang hvor mange runder datoene og frekvensen gir, så du ser antallet før du oppretter.
- `1.83.2` · [#453](https://github.com/jdlarssen/golf-app/issues/453) — Du kan nå legge til runder manuelt på en liga — én etter én med egen start og frist, og «Egendefinert» frekvens fungerer.
- `1.83.1` · [#453](https://github.com/jdlarssen/golf-app/issues/453) — «Start ligaen»-knappen krever nå minst to deltakere, slik at du ikke får en uforklarlig feil ved oppstart med én.
- `1.82.1` · [#446](https://github.com/jdlarssen/golf-app/issues/446) — Knapper som lagrer, sender eller avslutter viser nå at de jobber og låses, så du ikke trykker to ganger ved et uhell.
- `1.81.2` · [#369](https://github.com/jdlarssen/golf-app/issues/369) — Venners egne spill vises under «Fra vennene dine», og venner slipper forbi godkjenning på åpne-for-venner-spill.
- `1.81.1` · [#408](https://github.com/jdlarssen/golf-app/issues/408) — Tørny foreslår nå venner i tillegg til folk du har spilt med, når du fyller et lag.
- `1.80.5` · [#50](https://github.com/jdlarssen/golf-app/issues/50) — Sluttdato-feltet i klubb-avtalen dukker bare opp når det trengs, har riktig bredde på mobil, og viser datoen dempet til du har valgt en.
- `1.80.4` · [#50](https://github.com/jdlarssen/golf-app/issues/50) — «For hvilken klubb?» vises bare ved klubb-turneringer, og er forhåndsvalgt når du starter fra en klubb-side.
- `1.80.3` · [#50](https://github.com/jdlarssen/golf-app/issues/50) — Fulle klubber sier fra, og utløpte klubber fryses — pågående runder spilles ferdig som normalt.
- `1.80.2` · [#50](https://github.com/jdlarssen/golf-app/issues/50) — Klubbeiere kan nå endre andre medlemmers rolle; den siste eieren kan ikke settes ned.
- `1.80.1` · [#50](https://github.com/jdlarssen/golf-app/issues/50) — Administratorer oppretter nå klubber fra Sekretariatet med eiervalg, medlemstak og varighet.
- `1.79.4` · [#442](https://github.com/jdlarssen/golf-app/issues/442) — Er du med i en klubb, dukker klubbens runder opp under «Finn turneringer» og kan meldes på direkte.
- `1.79.3` · [#442](https://github.com/jdlarssen/golf-app/issues/442) — Runder knyttet til en klubb er synlige for alle klubbmedlemmer under «Finn turneringer».
- `1.79.2` · [#442](https://github.com/jdlarssen/golf-app/issues/442) — Del en lenke for å la folk be om å bli med i klubben; du godkjenner eller avslår med ett trykk.
- `1.79.1` · [#442](https://github.com/jdlarssen/golf-app/issues/442) — Inne på en klubb ser du nå medlemmene, og eiere og admins kan legge til, fjerne eller dele invitasjonslenke.
- `1.78.2` · [#387](https://github.com/jdlarssen/golf-app/issues/387) — Har du trukket deg fra en runde, sendes du tilbake til spill-hjem om du prøver å levere eller åpne scorekortet.
- `1.78.1` · [#435](https://github.com/jdlarssen/golf-app/issues/435) — Oppsettet sender ikke lenger med e-postadressene til medspillere; ikke-fullførte profiler vises som «Invitert spiller».
- `1.77.1` · [#429](https://github.com/jdlarssen/golf-app/issues/429) — Klubbhuset gir samlet oversikt over spillene du arrangerer, med direktelenke inn på hvert spill.
- `1.76.2` · [#428](https://github.com/jdlarssen/golf-app/issues/428) — Feiler lagringen under redigering, havner du nå tilbake på rediger-siden i stedet for på forsiden.
- `1.76.1` · [#428](https://github.com/jdlarssen/golf-app/issues/428) — Du kan nå slette egne utkast og planlagte runder selv, med bekreftelse først.
- `1.73.1` · [#422](https://github.com/jdlarssen/golf-app/issues/422) — Prøver du å invitere noen med en engangs-e-post, får du nå beskjed om å bruke en vanlig adresse.
- `1.71.1` · [#376](https://github.com/jdlarssen/golf-app/issues/376) — Som arrangør får du nå en spillerstatus-side der du kan purre de som mangler levering med ett trykk.
- `1.70.1` · [#362](https://github.com/jdlarssen/golf-app/issues/362) — Invitasjoner til lag forklarer nå om du er med med en gang eller om arrangøren må godkjenne laget først.
- `1.69.3` · [#401](https://github.com/jdlarssen/golf-app/issues/401) — Av/på-bryteren for månedsbrev i Innboks er fikset og lå ikke lenger utenfor sporet.
- `1.69.2` · [#401](https://github.com/jdlarssen/golf-app/issues/401) — Månedsbrev-innstillingen er flyttet fra Profil til Innboks.
- `1.69.1` · [#401](https://github.com/jdlarssen/golf-app/issues/401) — Plusshandicap kan nå markeres allerede når du fullfører profilen for første gang.
- `1.68.4` · [#393](https://github.com/jdlarssen/golf-app/issues/393) — Profil-skjemaet er kortere: sjeldne innstillinger er samlet under «Flere innstillinger», og «Invitér en venn» har fått kompakt layout.
- `1.68.2` · [#393](https://github.com/jdlarssen/golf-app/issues/393) — Profil-siden er kortere å scrolle, og «Logg ut» er nå en synlig knapp i stedet for en blek lenke.
- `1.68.1` · [#363](https://github.com/jdlarssen/golf-app/issues/363) — Pågående runde vises nå øverst på Hjem som «Pågår nå», og banesletting krever en egen bekreftelsesside.
- `1.67.1` · [#367](https://github.com/jdlarssen/golf-app/issues/367) — Påmeldingsvalget er nå merket «Oppdagbar» eller «Privat» så du ser med en gang om turneringen er synlig i Finn turneringer.
- `1.66.1` · [#346](https://github.com/jdlarssen/golf-app/issues/346) — «Sekretariatet» nås nå med ett tydelig trykk fra Hjem igjen.
- `1.65.1` · [#360](https://github.com/jdlarssen/golf-app/issues/360) — Venter ett scorekort på godkjenning, viser «Avslutt spillet»-kortet nå tydelig at du kan godkjenne på vegne av flighten.
- `1.64.1` · [#375](https://github.com/jdlarssen/golf-app/issues/375) — Spillere som spilte men ikke leverte, vises nå som «ikke levert» i stedet for «ikke fullført».
- `1.61.3` · [#361](https://github.com/jdlarssen/golf-app/issues/361) — Feil e-post på innlogging gir nå forklarende melding; utløpt invitasjon og død påmeldingslenke har egne feilsider med vei videre.
- `1.61.2` · [#356](https://github.com/jdlarssen/golf-app/issues/356) — Inviterte som logger inn for første gang, havner nå rett på spillet etter profilutfylling.
- `1.61.1` · [#372](https://github.com/jdlarssen/golf-app/issues/372) — «Åpen påmelding» forklares nå på vanlig norsk i oppsettet, uten tekniske kodenavn.
</details>

<details>
<summary><strong>Mai 2026 · 83 rettinger</strong></summary>

- `1.60.4` · [#344](https://github.com/jdlarssen/golf-app/issues/344) — Inviterer du noen som alt er invitert, får du beskjed med en gang i stedet for at de mottar en ny invitasjon.
- `1.60.3` · [#344](https://github.com/jdlarssen/golf-app/issues/344) — «Opprett spill» ser nå likt ut overalt og er nøyaktig den samme handlingen uansett hvor du er i appen.
- `1.60.2` · [#344](https://github.com/jdlarssen/golf-app/issues/344) — Cup-deltakere ser «Se cup-stillingen» direkte på match-siden, og tilbake-knappen tar arrangøren til cup-lista.
- `1.60.1` · [#344](https://github.com/jdlarssen/golf-app/issues/344) — Cup settes nå opp via samme oppsett-veiviser som alt annet — én vei inn.
- `1.59.6` · [#325](https://github.com/jdlarssen/golf-app/issues/325) — Wolf, Nassau, Skins, Modified Stableford og Acey Deucey har nå egne ikoner i oppsettsveiviseren.
- `1.59.5` · [#309](https://github.com/jdlarssen/golf-app/issues/309) — Invitasjonsmailen forteller nå kort hvilken spillform det er, med lenke til oversikten over alle spillformer.
- `1.59.4` · [#337](https://github.com/jdlarssen/golf-app/issues/337) — Round Robin-spill kan nå redigeres uten at handicap-andelen settes tilbake til standard.
- `1.59.3` · [#327](https://github.com/jdlarssen/golf-app/issues/327) — Florida Scramble vises ikke lenger som cup-format og oppfører seg nå likt Texas Scramble og Ambrose.
- `1.59.2` · [#322](https://github.com/jdlarssen/golf-app/issues/322) — Wolf, Nassau, Skins, Nines og Shamble kan nå redigeres uten at spilloppsettet forsvinner ved lagring.
- `1.59.1` · [#331](https://github.com/jdlarssen/golf-app/issues/331) — Greensome-matcher teller nå riktig på cup-tabellen og gir vinnerlaget poengene de fortjener.
- `1.54.1` · [#217](https://github.com/jdlarssen/golf-app/issues/217) — Fourball matchplay har fått en ryddigere norsk beskrivelse i oppsettet, i samme stil som de andre spillformene.
- `1.46.1` · [#303](https://github.com/jdlarssen/golf-app/issues/303) — Delte hull i Skins viser nå at skinsene ikke ble vunnet i stedet for å forsvinne fra resultatlista.
- `1.44.2` · [#198](https://github.com/jdlarssen/golf-app/issues/198) — Spillere med tilgang til å opprette turneringer kan endelig gjøre det uten å møte «Klarte ikke å lagre spillet».
- `1.44.1` · [#240](https://github.com/jdlarssen/golf-app/issues/240) — Leveringssiden, godkjenning og leaderboardets hull-fane viser din egen par når dame- eller junior-par avviker fra herre-par.
- `1.39.1` · [#270](https://github.com/jdlarssen/golf-app/issues/270) — Interne forberedelser for utvidet format-katalog er på plass; ingen synlig endring ennå.
- `1.37.1` · [#257](https://github.com/jdlarssen/golf-app/issues/257) — Velkomst-teksten bytter til «Velg en turnering under» når det faktisk finnes åpne turneringer å melde seg på.
- `1.36.1` · [#199](https://github.com/jdlarssen/golf-app/issues/199) — Påmeldings-lenken bruker nå ren engelsk i URL-en så å-tegnet ikke skaper trøbbel ved deling via SMS eller e-post.
- `1.33.1` · [#223](https://github.com/jdlarssen/golf-app/issues/223) — Endrer du par eller stroke-indeks på en bane med aktive spill, får du nå en bekreftelsesdialog før lagring.
- `1.31.1` · [#223](https://github.com/jdlarssen/golf-app/issues/223) — Kopier herrer-rating til damer og junior med ett klikk på «Kopier til alle kjønn» i bane-redigeringen.
- `1.30.1` · [#223](https://github.com/jdlarssen/golf-app/issues/223) — Typiske norske verdier for slope og CR vises når du taster inn for en tee, så du lettere oppdager tastefeil.
- `1.28.1` · [#223](https://github.com/jdlarssen/golf-app/issues/223) — Lanseringer er nå lett tilgjengelig rett fra Sekretariatet via en ny flis ved siden av Resultatprotokoll.
- `1.27.2` · [#223](https://github.com/jdlarssen/golf-app/issues/223) — Gjenåpner du en arkivert tee og lagrer rett etterpå, forblir tee-en aktiv også etter andre lagring.
- `1.27.1` · [#228](https://github.com/jdlarssen/golf-app/issues/228) — Gjenåpning av en arkivert tee re-arkiverer den ikke lenger ved påfølgende lagring.
- `1.26.1` · [#223](https://github.com/jdlarssen/golf-app/issues/223) — Lagring av bane-endringer fungerer igjen — save-knappen stoppet feilaktig med «Minst én tee-boks må legges til».
- `1.24.1` · [#222](https://github.com/jdlarssen/golf-app/issues/222) — Dame- og junior-merker på spillere beholdes nå når du bytter bane under spill-oppsettet.
- `1.16.4` · [#44](https://github.com/jdlarssen/golf-app/issues/44) — Admin-flaten for Texas scramble viser kun lag med spillere og dropper Flights-seksjonen siden den speiler lagene.
- `1.16.3` · [#44](https://github.com/jdlarssen/golf-app/issues/44) — Avslutter du et Texas scramble-spill får hver spiller mail med lagets plassering og lagkameratenes navn.
- `1.16.2` · [#3](https://github.com/jdlarssen/golf-app/issues/3) — Alle lag ser sanntids-plasseringen mens spillet pågår, og vinner-laget feires på podiet med konfetti.
- `1.16.1` · [#44](https://github.com/jdlarssen/golf-app/issues/44) — Hullsiden viser nå ett scorekort per lag; alle på laget ser samme stepper og hvem som helst kan taste.
- `1.15.4` · [#25](https://github.com/jdlarssen/golf-app/issues/25) — Aktiv-sjekken og mail-vinduet bruker nå samme fem-minutters-terskel, så ingen aktiv bruker får unødvendig mail.
- `1.15.3` · [#25](https://github.com/jdlarssen/golf-app/issues/25) — Dobbelt-trykk på «Lever scorekort» sender ikke lenger flere varsler eller mail til admin.
- `1.15.2` · [#25](https://github.com/jdlarssen/golf-app/issues/25) — Har du vært i Tørny de siste fem minuttene, kommer varselet kun i innboksen — ikke som mail i tillegg.
- `1.15.1` · [#25](https://github.com/jdlarssen/golf-app/issues/25) — Innboksen gir varsel når noen leverer scorekort, godkjenner ditt kort eller avslutter et spill du er med i.
- `1.14.5` — «Bonuser som stables» og «Lag-bonus» er nå konsekvent norsk på alle brukerflater i sideturnerings-flyten.
- `1.14.4` — Engelske ord i norske setninger er ryddet — «Achievements», «Penalty» og «Skill og rarity» heter nå «Bragder», «Minuspoeng» og «Ferdighet og sjeldenhet».
- `1.14.3` · [#25](https://github.com/jdlarssen/golf-app/issues/25) — Feilmeldinger, banner-tekster, mail-maler og knapp-tekster er strammet for AI-tells og engelske kalker.
- `1.14.2` — Sideturnering vises nå som en egen fane på leaderbordet etter at et stableford-spill avsluttes.
- `1.14.1` — «Fortsett runden» sender deg nå til første tomme hull i stedet for alltid hull 1.
- `1.13.2` · [#46](https://github.com/jdlarssen/golf-app/issues/46) — Spillerne får mail med plassering og totalt antall nettosteg når slagspillet avsluttes.
- `1.13.1` · [#3](https://github.com/jdlarssen/golf-app/issues/3) — Spillerne ser et leaderboard sortert på laveste netto-total under runden, og topp 3 feires på podiet med konfetti.
- `1.12.2` · [#45](https://github.com/jdlarssen/golf-app/issues/45) — Begge spillere får mail med matchresultatet i golf-standardformat («3&2», «1up», «AS») når matchen avsluttes.
- `1.12.1` · [#3](https://github.com/jdlarssen/golf-app/issues/3) — Begge spillere ser sanntids match-status under runden og vinneren feires med resultat i golf-standardformat.
- `1.11.2` · [#43](https://github.com/jdlarssen/golf-app/issues/43) — Spillerne får korrekt par-stableford-mail med lagets plassering og poeng når runden avsluttes.
- `1.11.1` — Par-stableford viser lag-leaderboard med begge partnernes poeng, og topp 3 feires på podiet med konfetti.
- `1.10.5` — «Du trenger 8 spillere»-banneret vises ikke lenger i stableford-flyten der det var misvisende.
- `1.10.4` — Bane-listen i admin viser nå datoer i samme korte format som resten av appen.
- `1.10.3` — Tom «Lag»-seksjon og Lag/Flight-kolonner vises ikke lenger i admin for stableford-spill uten lag.
- `1.10.2` — Admin-listen viser nå modus per spill, og admin-flyten støtter stableford side om side med best ball.
- `1.10.1` — Avsluttede stableford-spill viser topp 3 på podiet med konfetti, og vinnerne får tilpasset mail med plassering og poeng.
- `1.8.12` · [#129](https://github.com/jdlarssen/golf-app/issues/129) — Admin-listene over baner og spill har fått en designpass med Sekretariatet-paletten gjennomført.
- `1.8.11` · [#27](https://github.com/jdlarssen/golf-app/issues/27) — Leaderbordet etter en ferdigspilt runde har nå en subtil fairway-vinje med flaggstang i bakgrunnen.
- `1.8.10` · [#128](https://github.com/jdlarssen/golf-app/issues/128) — Profil-utfylling etter første innlogging er pusset opp med varmere velkomst og roligere typografi.
- `1.8.9` · [#113](https://github.com/jdlarssen/golf-app/issues/113) — Admin-listene bruker nå samme top-bar som resten av appen for konsistent navigasjon.
- `1.8.7` · [#113](https://github.com/jdlarssen/golf-app/issues/113) — «+ Nytt»-knappen er fjernet fra Resultatprotokoll-arkivet, og sideturnering-toggle kan aktiveres uavhengig av lag-status.
- `1.8.6` · [#117](https://github.com/jdlarssen/golf-app/issues/117) — Tilbake-pilen fra leaderbordet tar deg tilbake til Min historikk når du kom derfra.
- `1.8.5` — Replay-knappen for jubelscenene skjules når «Reduser bevegelse» er på, siden konfetti-animasjonen allerede er det.
- `1.8.4` · [#117](https://github.com/jdlarssen/golf-app/issues/117) — Tilbake-pilen fra en ferdigspilt leaderboard går tilbake til spillets hjemside uten å skape loops i PWA-modus.
- `1.8.2` — Knappene rundt scorekort og leaderboard er roet ned — primærknapper kun for hovedhandlinger.
- `1.8.1` — Du kan nå spille av jubelscenene igjen via replay-ikonet over leaderbordet.
- `1.5.2` — Tee-off-tidspunktet i admin bruker nå korrekt «nb-NO» locale-kode for konsistent datovisning.
- `1.5.1` — Innlogging- og invitasjonsskjemaene har fått en usynlig honeypot mot bot-trafikk.
- `1.4.2` — Innholdet fader inn når du bytter hull i stedet for å poppe på plass.
- `1.4.1` — Bane-redigering lagrer nå alle tee-bokser — tee 6 og 7 gikk tapt om du fylte ut mer enn fem rader.
- `1.1.10` — Tomme admin-flater for invitasjonskøen og spill-lista har nå et ikon og et hint om hva som skjer videre.
- `1.1.9` — Sensitive admin-handlinger skrives til en intern audit-log med hvem som gjorde hva og når.
- `1.1.8` — Invitasjons-flyten har nå rate-limiting som stopper burstvis utsending ved feil eller kompromittert konto.
- `1.1.7` · [#3](https://github.com/jdlarssen/golf-app/issues/3) — Du kan nå bytte mellom netto og brutto på det avsluttede leaderbordet; Total-tallet oppdaterer seg.
- `1.1.6` — Netto-tallet per hull vises nå på scorekort-oversikten også mens runden pågår.
- `1.1.5` · [#76](https://github.com/jdlarssen/golf-app/issues/76) — Når tee-off-tiden passerer og runden starter automatisk, kommer du rett inn på hull-skjermen.
- `1.1.4` — Netto-tallet per hull vises diskret under hull-navnet på hullsiden — også for plus-golfere.
- `1.1.3` — Sideturneringen viser nå hvem som er på hvert lag og hvilke kategorier som ga dem poengene.
- `1.1.2` — Initialer på scorekort bruker nå første bokstav i fornavn og etternavn i stedet for kallenavnet.
- `1.1.1` — I reveal-modus ser alle deltakere live brutto-leaderboardet på tvers av flights.
- `1.0.10` — Hjem-siden hilser deg uten emoji, og kicker-overskriften i toppbaren er ekte sentrert.
- `1.0.9` — Hull-for-hull-oversikten viser per-spiller vs-par-pille ved siden av nettoscoren, og mot-par vises ved totalsummen.
- `1.0.8` — Hull-for-hull-oversikten er ryddet: nettotall tett ved brutto, og lagets hull-score med E/+1/−1-pille til høyre.
- `1.0.7` — Hull-for-hull-oversikten har ny layout med én rad per spiller og initial foran scoren — ingen horisontal scroll.
- `1.0.6` — Scorekortet passer nå på vanlig iPhone — +slag-kolonnen er flyttet til fotnoten.
- `1.0.5` — Hull-for-hull-leaderbordet viser brutto, ekstraslag og netto i ett stack per spiller med fargefylt «Brukt netto».
- `1.0.4` — Leaderbordet oppdaterer seg automatisk når admin avslutter spillet — ingen manuell refresh.
- `1.0.3` — En «Leaderboard»-knapp på spill-hjem-siden lar deg se brutto-stillingen mens du venter på avslutning.
- `1.0.2` — Live brutto-leaderbordet viser nå under/over par ved siden av brutto-totalen.
- `1.0.1` — Par-scorene er nå korrekt plassert i samme kolonne som birdies og bogeys på hullsiden.
</details>

</details>

## Før 1.0 — alfa-historikk

<details>
<summary><strong>Pre-stabil historikk — 9 serier</strong></summary>

<details>
<summary><strong>0.10.x — Resultat-mail og closing-the-loop (28 oppføringer)</strong></summary>

Mail begge veier rundt godkjennings-flyten: admin får mail når en spiller leverer, spillere får mail når admin avslutter. Ingen polling av appen for å vite om det er noe nytt å gjøre. Pilot-polish underveis: ærligere feilmeldinger i admin når noe går galt med å lese spillerlisten, og første pass på personvern-siden.

### [0.10.27] - 2026-05-14

> Live brutto-leaderboard for reveal-spill: du ser hvordan lagene ligger an på brutto, men vinneren er fortsatt skjult. Nytt: når et spill er ferdig vises navnene som «Karl "Knølkis" Jensen», med kallenavnet midt i fullt navn som en del av reveal-en. Og du kan nå hoppe direkte til leaderboardet fra hull-skjermen via en liten knapp i toppen.

<details>
<summary>Teknisk</summary>

#### Added
- `RevealBruttoView` for `state === 'reveal-active'` på leaderboard-siden — lag-totaler basert på brutto best-ball med ingen handicap-info
- Hull-skjerm-leaderboard-ikon (pokal) i headeren med `?return=hole&n=N` for return-to-hole
- Leaderboard-side respekterer `?return=hole&n=N`-param for back-knapp i alle view-states

#### Changed
- Leaderboard 'full'-view (State4View) bruker `formatRevealName(name, nickname)` for både leder-kortet og rad-listen, både i live-mode-finished og reveal-mode-finished
- Hull-leaderboard (`/leaderboard/holes`) bruker `formatRevealName` for spillerlinjen når spillet er ferdig (mid-round beholder den kompakte first-name + HCP-formen)

</details>

---

### [0.10.26] - 2026-05-14

> Reveal-modus er nå klar: admin kan velge om netto-tallene skjules under runden og avsløres på slutten. Funker overalt — hull-skjerm, scorekort, leaderboard, godkjenning.

<details>
<summary>Teknisk</summary>

#### Added
- `/admin/games/new` og `/admin/games/[id]/edit` — fieldset «Synlighet under runden» med radio-valg `live` / `reveal`
- Server-action validering på `score_visibility` med lås mot `active`/`finished` status

#### Changed
- Hull-skjerm (`ScoreCard`) — `+N SLAG`-badge skjult når `score_visibility = reveal` og spillet er aktivt
- Scorekort-oversikt — `+slag`-kolonne skjult i reveal-aktiv; ny `Netto`-kolonne i reveal-finished med ScoreShape og netto-totalt-fotnote
- Lever-skjerm + approve-skjerm — samme oppførsel som scorekort-oversikt
- Hull-leaderboard (`/leaderboard/holes`) — tvinger brutto-modus i reveal-aktiv, ingen netto-fargekoding

</details>

---

### [0.10.25] - 2026-05-14 · #3

> Scorekort-formene følger nå med over alt der tallene står — scorekort-oversikt, lever-skjerm, godkjenning og hull-leaderboard. Samtidig krymper «HULL»-kolonnen til kun «#» for å frigjøre plass på smale skjermer.

<details>
<summary>Teknisk</summary>

#### Changed
- `app/games/[id]/scorecard/page.tsx` — slag-kolonnen pakker tallene i `ScoreShape` (size `sm`), kolonneoverskrift `HULL` → `#`
- `app/games/[id]/submit/page.tsx` — samme behandling som scorekort-oversikten
- `app/games/[id]/approve/page.tsx` — samme behandling i det utvidbare 18-hulls-kortet
- `app/games/[id]/leaderboard/holes/page.tsx` — per-spiller-grossen i hull-griden pakkes i `ScoreShape` (size `sm`)

#### Notes
- `app/games/[id]/leaderboard/page.tsx` (state #3.5/#4) og `app/profile/historikk/page.tsx` rendrer ikke per-hull-tall, så `ScoreShape` ble bevisst hoppet over der

</details>

---

### [0.10.24] - 2026-05-14

> Tre justeringer på hull-skjermen etter første pilot-test: trippel-sirkel for albatross, dobbeltfirkant utvides til kvadruppel-firkant for blow-up-hull, og spesifikk-score-arket forenkles til kun eagle/birdie/par + X for å fjerne en score helt.

<details>
<summary>Teknisk</summary>

#### Changed
- `lib/scoring/scoreShape.ts` — utvidet shape-mapping: `triple-circle` for albatross (≤−3), `triple-square` for triple bogey, `quadruple-square` for quad bogey eller verre
- `components/scoring/ScoreShape.tsx` — rendrer 3 og 4 nestede former; sentrering fikset (lineHeight matcher shape-høyde, ikke flex)
- `components/hole/ScoreCard.tsx` — `numberFontSize` skalerer ned dynamisk basert på form-kompleksitet og siffer-antall så tallene aldri klipper innerste form
- `components/hole/SpecificValueSheet.tsx` — fra 8 til 4 knapper: eagle/birdie/par + X (fjerner score)

#### Added
- `onClear` callback i `SpecificValueSheet` som skriver `null` til scores via `writeScore`

</details>

---

### [0.10.23] - 2026-05-14

> Score-tallene på hull-skjermen får scorekort-former rundt seg — sirkel for birdies, firkant for bogeys, dobbel for eagle og double bogey.

<details>
<summary>Teknisk</summary>

#### Added
- `lib/games/visibility.ts` — `revealState` og `shouldHideNetto` helpers (foundation for kommende reveal-mode)
- `lib/scoring/scoreShape.ts` — mapper score til shape-kategori
- `lib/names/formatRevealName.ts` — full-format navn for grand-reveal moment
- `components/scoring/ScoreShape.tsx` — SVG-pakker rundt score-tall (sirkel/firkant/dobbel)
- Migrasjon 0021 — `games.score_visibility` enum-kolonne med CHECK-constraint

#### Changed
- `components/hole/ScoreCard.tsx` — delta-pillen ved siden av stortallet er fjernet og erstattet av en SVG-form rundt selve tallet (sirkel for birdie, firkant for bogey, dobbel for eagle/double-bogey)

</details>

---

### [0.10.22] - 2026-05-14

> Tilbake-knappen på personvern-siden returnerer deg nå til siden du kom fra, ikke alltid til hjem-siden.

<details>
<summary>Teknisk</summary>

#### Added

- **`components/ui/HistoryBackLink.tsx`** — client component som bruker `router.back()` når `document.referrer` er same-origin, og faller tilbake til en statisk `fallbackHref` (typisk `/`) når referrer mangler (deep link, bokmerke, eller direkte URL-tasting). Visuelt identisk med `BackLink`.
- **`TopBar` får ny `back?: 'link' | 'history'`-prop** (default `'link'`). `back="history"` bytter chevronen fra ren `<Link>` til `HistoryBackLink`. Egnet for sider som kan nås fra hvor som helst i appen.

#### Changed

- **`/legal/privacy`** bruker nå `back="history"` siden den linkes fra AppVersionFooter på praktisk talt hver side — brukeren skal returnere dit de kom fra, ikke alltid til `/`.

</details>

---

### [0.10.21] - 2026-05-14 · bug

> Personvern-siden er nå faktisk lesbar uten å logge inn — tidligere ble du sendt til /login fordi auth-gaten ikke gjorde unntak.

<details>
<summary>Teknisk</summary>

#### Fixed

- **`proxy.ts`-matcheren manglet `legal/`-unntak.** Den globale auth-gate-middleware-en redirecter alle ikke-matchende ruter til `/login?next=...` hvis bruker er uautentisert. `/legal/privacy` (og fremtidige legal-sider) skal være offentlige — særlig viktig for invitéer som skal lese personvern *før* de logger inn. La til `legal/` i matcherens negative-lookahead, parallelt med `login`, `register` og `auth/callback`.

</details>

---

### [0.10.20] - 2026-05-14

> «Personvern» er nå klikkbar fra bunnen av hver side ved siden av versjons-stempelet — også på login-siden, så invitéer kan lese den før de logger inn.

<details>
<summary>Teknisk</summary>

#### Changed

- **`AppVersionFooter`** viser nå `v0.10.20 · Personvern` i stedet for bare versjonsnummer. Lenken peker til `/legal/privacy` med samme muted-styling som footer-en. Bruker plain `<a>` (ikke SmartLink) for å unngå viewport-prefetch av personvern-siden på hver side-visning — link-en klikkes sjeldent og fortjener ikke bundle-cost. Footer rendres av AppShell på de fleste sider; game-i-progress-sider (approve/submit/scorecard) bruker `showVersion={false}` og påvirkes ikke.

</details>

---

### [0.10.19] - 2026-05-14

> Personvern-siden er nå nådbar fra profilen — liten muted-tekst med lenke rett under «Mine data»-seksjonen.

<details>
<summary>Teknisk</summary>

#### Added

- **Personvern-lenke i `/profile/page.tsx`** under GdprSection: «Les hvordan vi behandler og lagrer dataene dine i [personvernerklæringen](/legal/privacy).» Discret muted-text-stil, ingen visuell konkurranse med GDPR-kortene. Siden var allerede live på `/legal/privacy` men kunne ikke nås uten å skrive URL-en direkte — nå har den en faktisk inngang.

</details>

---

### [0.10.18] - 2026-05-14

> Hver side har nå en tydelig overskrift i den sticky top-baren — som «Sekretariatet» gjør på admin-sidene. Tidligere var det bare en chevron der med en tom plass i midten.

<details>
<summary>Teknisk</summary>

#### Changed

- **Kicker lagt til på 8 player-facing sider** i TopBar — fyller den tomme midtre slot'en med en konsekvent uppercase-section-label:
  - `/profile` → «Profil»
  - `/profile/historikk` → «Historikk»
  - `/profile/slett-konto` → «Slett konto»
  - `/legal/privacy` → «Personvern»
  - `/games/[id]` (default) → «Turnering»
  - `/games/[id]/approve` → «Godkjenning»
  - `/games/[id]/scorecard` → «Scorekort»
  - `/games/[id]/submit` → «Lever scorekort»

#### Removed

- **Dupliserte page-titler** fjernet under TopBar siden kicker'en nå bærer samme info: `PageHeader title="Min profil"` på `/profile`, `PageHeader title="Min historikk"` på historikk, `PageHeader title="Godkjenn scorekort"` på approve, `PageHeader title="Mitt scorekort"` på scorecard, `PageHeader title="Gjennomgå før levering"` på submit, `PageHeader title="Personvern"` på legal, og det custom-rendrede «Faresone» + «Slett konto»-block'en på slett-konto.
- **`/games/[id]` beholder PageHeader** med spillets navn — det er ekte sideinnhold (turneringsnavnet), ikke duplikat av kicker'en «Turnering».
- **«N fullførte runder»-subtitle** på historikk-siden er bevart som en liten muted-line rett under TopBar (den bærer faktisk informasjon — telling).

</details>

---

### [0.10.17] - 2026-05-14

> Tilbake-knappen klistrer seg nå til toppen av skjermen på alle lange admin- og profil-sider — du slipper å scrolle helt opp for å komme tilbake.

<details>
<summary>Teknisk</summary>

#### Added

- **`components/ui/TopBar.tsx`** — ny gjenbrukbar komponent som rendrer en sticky-top header med `BackLink` chevron til venstre, valgfri uppercase-kicker (f.eks. «Sekretariatet», «Spill · protokoll») i midten, og en 80 px placeholder til høyre for visuell balanse. Bruker `sticky top-0 z-30 -mx-5 px-5 bg-bg/90 backdrop-blur-sm -mt-8 pt-5 pb-2 mb-4` slik at baren strekker seg ut til AppShell-kantene og scroll-innholdet glir gjennomsiktig under.

#### Changed

- **19 sider migrert** fra inline `<div className="-mt-3 ...">`-wrapper rundt BackLink til `<TopBar />`-komponenten: alle profil-sider, alle legal-sider, alle admin-undersider unntatt de to liste-sidene med `+ Ny`-action-knapp, og fire game-undersider (approve, scorecard, submit, default-state av game-detalj). Sticky header gir også backdrop-blur-effekt så scrolling-innhold ses dempet gjennom baren — iOS-aktig følelse.

#### Skipped (med begrunnelse)

- `app/admin/courses/page.tsx` + `app/admin/games/page.tsx` — list-sider med «+ Ny»-action-knapp i topbar-høyre. Migreres senere når TopBar evt. får støtte for action-slot.
- `app/games/[id]/page.tsx` (scheduled-state) + `app/games/[id]/leaderboard/page.tsx` — bruker en `<header>`-custom-layout med `<Kicker>` i senter; matcher ikke TopBar-mønsteret.
- `app/page.tsx` — hjem-siden bruker `<BrandMark />` i stedet for en tilbake-knapp; ikke aktuelt.

</details>

---

### [0.10.16] - 2026-05-14

> Innloggings-flyten føles nå raskere og mindre forvirrende: «Send kode»-knappen viser «Sender kode …» mens den jobber, og koden logger deg inn automatisk så snart den er fylt inn — du trenger ikke trykke «Logg inn» selv.

<details>
<summary>Teknisk</summary>

#### Fixed

- **Mangler visuell tilbakemelding på «Send meg kode»-knappen.** Klikket ga ingen lokal feedback før Supabase + Resend round-trip (1–2 sek) returnerte. På mobil opplevde brukeren det som at appen ikke registrerte trykket. Skjemaet bytter nå til en sentrert «Sender kode til [email]»-state med spinner mens action'en er i flight (drevet av `useFormStatus().pending`).
- **«Koden er utløpt»-feil ved første forsøk (iOS Safari).** Når Mail.app foreslår OTP-koden over tastaturet og brukeren trykker på forslaget, fylles input'en uten visuell bekreftelse. Brukeren trykket ofte forslaget en gang til, eller trykket «Logg inn» mens iOS samtidig auto-submittet — dobbel-submission konsumerte OTP-en to ganger, og andre forsøk fikk «code expired». Skjemaet auto-submitter nå idet koden er full (8 sifre), og en `useRef`-guard pluss `useFormStatus().pending` blokkerer videre submit-forsøk fra samme komponent — selv om iOS-auto-submission fyrer parallelt.

#### Changed

- **Verify-skjemaet auto-submitter når koden er 8 sifre.** Spilleren trenger ikke trykke «Logg inn» — verken etter manuell tasting eller iOS-auto-fill fra Mail-forslag. Hvis Supabase i fremtiden konfigureres for kortere koder må `OTP_LENGTH`-konstanten i `app/(auth)/login/_components/VerifyCodeForm.tsx` oppdateres.
- **Kode-inputen strippes for ikke-sifre on-the-fly** (mail-malen formaterer koden som «1234 5678», og Safari har av og til vært observert å ta med mellomrommet ved auto-fill).
- **Kode-inputen får `autoFocus`** så virtuell tastatur åpner seg automatisk når man kommer til verify-steget.
- **Begge skjemaer ble flyttet til client components** i `app/(auth)/login/_components/` slik at vi kan bruke `useFormStatus` og `useRef` for pending-state og dobbel-submit-guard. Server-action-importer er uendret.

</details>

---

### [0.10.15] - 2026-05-14 · bug

> Du kan nå slette et spill helt uavhengig av status — også aktive spill der ikke alle har levert scorekort, og avsluttede spill. Slettesiden viser sterkere advarsel for aktive spill men blokkerer ikke handlingen.

<details>
<summary>Teknisk</summary>

#### Fixed

- **Fjernet active-blokken fra `/admin/games/[id]/slett`.** Tidligere ble admin sittende fast: `endGame` krever at alle har levert scorekort, men hvis en spiller har droppet midt i runden er det aldri tilfellet — og slett-flyten blokkerte aktive spill med beskjeden «avslutt det først». Slettsiden lar nå handlingen gå gjennom på alle statuser. Bruk-case-en var åpenbar (test-spill, avbrutte runder, etc.).
- **Status-bevisst advarsel** erstatter blokken: `draft` (ingen advarsel), `scheduled` («spillerne får ingen melding om at det er kansellert»), `active` (rød `tone="error"` banner: «slettingen fjerner alle slag som er registrert så langt»), `finished` («leaderboard og resultater forsvinner permanent — spillere som har bokmerket lenken vil få 404»).
- **Knappetekst varierer** med status: «Slett pågående spill for alltid» når status er `active`, ellers «Slett spillet for alltid» — gjør destruktiviteten mer eksplisitt på det mest risikable case'et.
- **Server-action `deleteGame`** mistet sin parallel-blokk. Kommentar dokumenterer hvorfor.

</details>

---

### [0.10.14] - 2026-05-14

> Ny «Installer Tørny som app»-knapp på hjem-siden og i profilen. Du trenger ikke lenger lete etter «Legg til på hjem-skjerm» i Safari-menyen — Tørny tilbyr installasjonen selv.

<details>
<summary>Teknisk</summary>

#### Added

- **Plattform-bevisst install-system** under `lib/pwa/` + `components/pwa/`:
  - `lib/pwa/install-state.ts` — modul-singleton som fanger `beforeinstallprompt`-event'en (Chromium-baserte nettlesere + desktop Edge) tidlig i app-livssyklus så banner/knapp kan trigge native install-dialog senere.
  - `lib/pwa/detect.ts` — SSR-trygge plattform-helpers (`isStandalone`, `isIos`, `isIosSafari`, `isIosNonSafari`).
  - `hooks/useInstallPrompt.ts` — React-hook som returnerer `status` (`loading | standalone | native | ios-safari | ios-other | unsupported`) + `install()`-funksjon. Lytter på `appinstalled`-event for å flippe til standalone-state.
  - `components/pwa/InstallPromptCapture.tsx` — montert i root layout, fanger eventen og lagrer den i singletonen.
  - `components/pwa/InstallInstructionsModal.tsx` — modal med tre varianter: iOS Safari (3 nummerte trinn med Safari-del-ikon SVG), iOS non-Safari («bytt til Safari»), og unsupported (generisk fallback).
  - `components/pwa/InstallBanner.tsx` — banner øverst på `/` med champagne-aksent. Lukker via X (localStorage: `torny-install-banner-dismissed=1`). Skjules hvis allerede installert.
  - `components/pwa/InstallButton.tsx` — permanent kort i `/profile` (over «Mine data») så brukere kan re-summe install-flyten hvis de lukket banneret.
- **Plattform-flyt:**
  - **Android Chrome / desktop Chrome+Edge:** «Installer»-klikk trigger native install-dialog via `beforeinstallprompt.prompt()`.
  - **iOS Safari:** «Installer»-klikk åpner modal med trinn-for-trinn-instruksjoner.
  - **iOS Chrome/Firefox/Edge:** modal forklarer at brukeren må bytte til Safari for å installere.
  - **Allerede installert (standalone-mode):** banner + knapp skjules helt.

#### Removed

- **`components/IosInstallHint.tsx`** — gammelt fixed-bottom-banner som bare dekket iOS Safari med én linje instruksjon. Erstattet av det nye system'et som dekker Android + iOS + desktop og har bedre instruksjoner.

</details>

---

### [0.10.13] - 2026-05-14 · bug

> Defensiv sikkerhetsstramming: innloggede brukere kan ikke lenger SELECTe vilkårlige invitasjons-rader fra `public.invitations` — kun sine egne.

<details>
<summary>Teknisk</summary>

#### Fixed

- **`invitations select by token using (true)`-policy droppet** (migrasjon `0020`) og erstattet med en smal policy `using (lower(email) = lower(auth.jwt() ->> 'email'))`. Den gamle policyen lot enhver innlogget bruker lese ALLE invitasjons-rader — app-laget filtrerte på token, men det var ikke RLS-enforced. Med magic-link-flyten retired (v0.4.0) har token-URL-er ikke vært relevant lenger.
- **Audit av kall-sites** før endring: alle `/admin/*`-paths går via `is_admin()`-gated «invitations admin write»-policy (FOR ALL); `app/invite/actions.ts` + `lib/invitations/quota.ts` bruker «invitations select own outgoing» (0008, filtrerer på `invited_by`); `app/profile/export/route.ts` bruker den nye «invitations select own incoming» (filtrerer på `email = auth.jwt()->>email`). Alle dekket.
- **Tester:** 180/180 grønne etter endring.

</details>

---

### [0.10.12] - 2026-05-14

> Ny «Min historikk»-side på profilen lar deg se alle dine fullførte runder med dato, brutto sum og snitt per hull.

<details>
<summary>Teknisk</summary>

#### Added

- **Ny rute `/profile/historikk`** — Server Component som viser brukerens fullførte runder (`games.status = 'finished'`) sortert nyeste først. Per runde: spillnavn, tee-off-dato (norsk format), brutto sum, snitt per hull, og lenke til den spesifikke leaderboarden.
- **Lenke fra `/profile`** — ny «Historikk»-seksjon med en `Card` over «Mine data» med «Se runder»-knapp som peker til `/profile/historikk`.

#### Implementation notes

- **2 round-trips totalt:** først `game_players` med `games!inner`-filter på `status='finished'` for å hente alle relevante spill, deretter ett `scores`-kall med `.in('game_id', gameIds)` + `.eq('user_id', me)` for alle scores samtidig. Aggregering skjer in-process.
- **Empty state:** «Du har ingen fullførte runder ennå. Bli med på et spill først.»
- **Date-fallback:** bruker `scheduled_tee_off_at`, faller tilbake til `ended_at` hvis NULL, dropper rad hvis begge er NULL.

</details>

---

### [0.10.11] - 2026-05-14

> Admin kan nå endre e-postadressen til en registrert spiller, og se sist innlogget + antall spill på spiller-detaljen.

<details>
<summary>Teknisk</summary>

#### Added

- **`users.last_seen_at timestamptz`** — ny kolonne (migrasjon `0019`) med index. Stamps fra `proxy.ts`-middleware på hver autentiserte request, debounced via WHERE-clause så Postgres no-op'er hvis verdien er ferskere enn 30 minutter. Best-effort, fire-and-forget via `void (async () => ...)` — feiler aldri requesten.
- **«Aktivitet»-seksjon på `/admin/spillere/[id]`** — viser «Sist innlogget: {relativeTime}» og «Antall spill: N». Null `last_seen_at` rendres som «Aldri».
- **E-post-felt i edit-formen** på samme side. Validering: må være gyldig e-post-format. Sjekker konflikt mot både `public.users` (via `email_is_registered`-RPC) og `auth.users` (via `email_is_in_auth_users`-RPC fra v0.10.6). Block: nekter å oppdatere hvis spilleren er med i et aktivt spill.

#### Changed

- **E-post-oppdatering går via service-role-klient** (`auth.admin.updateUserById`) først; bare hvis det lykkes oppdateres `public.users.email` i samme transaksjon-pakke. Sikrer at de to tabellene ikke kommer ut av synk ved feil.

</details>

---

### [0.10.10] - 2026-05-14

> Du kan nå slette et spill helt fra admin — nyttig hvis du opprettet noe ved et uhell eller vil rydde opp etter en test.

<details>
<summary>Teknisk</summary>

#### Added

- **Ny rute `/admin/games/[id]/slett`** — dedikert bekreftelses-side (per destruktiv-handling-mønsteret) som viser spillets navn, tee-off, status og hvor mye som blir slettet (game_players, scores, invitasjoner). Block-betingelse: hvis `game.status === 'active'` vises et rødt banner — admin må avslutte spillet først.
- **Server-action `deleteGame`** i `app/admin/games/[id]/slett/actions.ts` — re-sjekker admin + block-betingelsen, deretter `DELETE FROM games` (FK ON DELETE CASCADE rydder game_players, scores og invitasjoner automatisk). På suksess: redirect til `/admin/games?status=deleted&name=<spillet>` med bekreftelses-banner.
- **«Faresone»-seksjon** nederst på `/admin/games/[id]` med rødtonet ramme + lenke til slett-flyten, samme mønster som `/admin/spillere/[id]`.

</details>

---

### [0.10.9] - 2026-05-14

> Admin ser nå om en ventende invitasjon faktisk har bedt om innloggings-kode, så du vet om mailen ble lest eller bare ligger der.

<details>
<summary>Teknisk</summary>

#### Added

- **`invitations.opened_at timestamptz`** — ny kolonne (migrasjon `0018`) som stamps når invitéen ber om en OTP-kode på `/login`. Default NULL.
- **Hook i `sendCode`-actionen** i `app/(auth)/login/actions.ts` — etter `signInWithOtp` lykkes, oppdaterer service-role-klient `invitations.opened_at = now()` for rader med matching `email` (case-insensitive) der `accepted_at IS NULL AND opened_at IS NULL`. Service-role brukes fordi brukeren er pre-auth på dette punktet og RLS ville blokkert. Best-effort: feil logges men blokkerer aldri OTP-sendingen.
- **Admin-indikator i `PendingInvitations.tsx`** — under hver «Venter»-rad: «Har bedt om kode {timeAgo}» i forest-grønn hvis `opened_at IS NOT NULL`, eller «Mail sendt, men ikke åpnet ennå» i muted grå hvis NULL. `timeAgo`-helper gir norsk relativ tid («akkurat nå», «3 min siden», «i går», «5 dager siden»).

</details>

---

### [0.10.8] - 2026-05-14

> To nye GDPR-kontroller på profil-siden: du kan laste ned alt Tørny vet om deg som en JSON-fil, og du kan slette kontoen din selv (med mindre du er med i et pågående spill).

<details>
<summary>Teknisk</summary>

#### Added

- **`/profile/export`** — ny Route Handler (`app/profile/export/route.ts`) som returnerer JSON-fil med dataene Tørny har lagret om innlogget bruker. Krever auth (returnerer 401 ellers). Filnavn `torny-data-YYYY-MM-DD.json`. Eksporten inkluderer brukerens egen `users`-rad, alle `game_players`-rader, scores der `user_id` ELLER `entered_by` matcher (kun deres egne scores — ikke medspillere/motstandere, slik GDPR Article 20 tilsier), og invitasjoner der `email` matcher eller `invited_by` matcher. UI-trigger: «Last ned»-knapp i ny «Mine data»-seksjon nederst på `/profile`.
- **`/profile/slett-konto`** — ny dedikert bekreftelses-side (`app/profile/slett-konto/page.tsx`) per destruktiv-handling-mønsteret. Viser hva som slettes (profil, e-post, turnerings-tilknytninger) og hva som beholdes (scoring-data — tilhører turneringen). Block-betingelse: hvis brukeren har `game_players`-rader i et spill med `status IN ('active', 'scheduled')` vises et rødt banner i stedet for slett-knappen — kontoen kan ikke slettes mens man er med i et pågående eller planlagt spill. Server-action (`app/profile/slett-konto/actions.ts`) re-sjekker block-betingelsen før den kaller `auth.admin.deleteUser(userId)` via service-role-klient. `public.users` cascade-slettes via FK. Bruker redirectes til `/login?melding=konto_slettet` etter slettingen.
- **«Mine data»-seksjon** på `/profile/page.tsx` med to kort (eksport + slett) under «Invitér en venn». Slett-kortet bruker `#a04040`-akcent for å signalisere faresone.

#### Fixed

- **Privacy: eksport-endepunktet returnerer ikke lenger medspillere/motstanderes scores.** Første utkast av export-route returnerte ALLE scores for ALLE spill brukeren var med i — det ville lekket andre spilleres personlige data via GDPR-endepunktet. Strammet `.in('game_id', gameIds)` til `.or('user_id.eq...,entered_by.eq...')` så kun brukerens egne scores eksporteres.

</details>

---

### [0.10.7] - 2026-05-14

> Du kan nå legge til opptil 7 tee-bokser per bane i admin (var 5).

<details>
<summary>Teknisk</summary>

#### Changed

- **`MAX_TEE_BOXES` bumpet fra 5 til 7** i `app/admin/courses/CourseForm.tsx`. Norske baner har ofte 5 farger (hvit, gul, blå, rød, gull) pluss eventuelt championship-tees for herrer og damer — totalt 7 dekker den vanlige normen. Ingen DB-constraints blokkerer (verifisert mot `0001_initial_schema.sql` — `tee_boxes` har bare value-range CHECKs på slope og par_total).

</details>

---

### [0.10.6] - 2026-05-14

> Vennsinvitasjoner blokkeres nå korrekt hvis mottakeren allerede har startet en innlogging hos Tørny, ikke bare hvis de har fullført profilen.

<details>
<summary>Teknisk</summary>

#### Fixed

- **Friend-invite-gate i `app/invite/actions.ts`** sjekket bare `public.users` via `email_is_registered`-RPC-en. Brukere som var igjen i `auth.users` etter den retired magic-link-flyten (uten å fullføre `/complete-profile`) slapp gjennom — invitasjons-mailen ble sendt, og det påfølgende `signInWithOtp`-kallet overskrev deres `user_metadata.inviter_name`. Lagt til ny `email_is_in_auth_users(text)`-RPC som sjekker `auth.users` direkte, og gate-en kjører nå begge RPC-ene parallelt i `Promise.all`. Hvis enten returnerer true, blokkeres invitasjonen med samme «Denne personen er allerede på Tørny»-melding.

#### Added

- **Migrasjon `0017_email_in_auth_users_rpc.sql`** — ny SECURITY DEFINER-funksjon `public.email_is_in_auth_users(email_to_check text)` som returnerer bool. Eksplisitt `search_path = public, auth, pg_catalog` for å unngå search-path-injection. GRANT EXECUTE til anon + authenticated for defensiv symmetri med `email_is_invited`. Applied til prod via Supabase MCP.

</details>

---

### [0.10.5] - 2026-05-14 · bug

> Kontakt-lenken på personvern-siden går nå til en faktisk e-postadresse (`personvern@tornygolf.no`) i stedet for en admin-bare side spilleren ikke kunne nå.

<details>
<summary>Teknisk</summary>

#### Fixed

- **Kontakt-seksjonen på `app/legal/privacy/page.tsx`** pekte til `https://tornygolf.no/admin/spillere`, som er auth-gated til admin-brukere. En vanlig spiller som klikket for å utøve GDPR-rettighetene sine endte på en innloggingsvegg de ikke kom forbi. Erstattet med `mailto:personvern@tornygolf.no`. Domeneshop-aliaset må settes opp manuelt for at adressen skal motta mail.

</details>

---

### [0.10.4] - 2026-05-14

> Ny personvern-side på `/legal/privacy` forklarer hvilke data Tørny lagrer om deg, hvor de lagres, og hvilke rettigheter du har.

<details>
<summary>Teknisk</summary>

#### Added

- **Ny rute `app/legal/privacy/page.tsx`** — server-rendret Server Component, ingen auth-gate (offentlig tilgjengelig). Bruker eksisterende `AppShell` + `PageHeader` + `BackLink`-primitives. Norske bokmål-tekst, Fraunces serif for h1/h2 og Inter sans for body. Dekker: (1) hvilke data Tørny lagrer (navn, e-post, kallenavn, handicap, scorekort, invitasjoner), (2) hvor de lagres (Supabase EU/Frankfurt), (3) hvem som ser dem (medspillere ser navn/kallenavn/handicap/resultater, admin ser e-post), (4) hvor lenge (inntil sletting), (5) GDPR-rettigheter (innsyn, retting, sletting, portabilitet), (6) kontakt-info.
- **`export const metadata`** setter `<title>`-tag for siden.

</details>

---

### [0.10.3] - 2026-05-14

> Hvis admin-handlinger feiler på å lese spillerlisten fra databasen, sier banneret nå «Klarte ikke å lese» i stedet for misvisende «Klarte ikke å lagre».

<details>
<summary>Teknisk</summary>

#### Fixed

- **Splittet `db_players`-feilkoden i to.** Tidligere brukte alle databasefeil i admin/games-flyten samme `db_players`-key, så bruker så «Klarte ikke å lagre spillerne. Prøv igjen.» selv når det egentlige problemet var en SELECT-feil på roster. Innført ny `db_roster: 'Klarte ikke å lese spillerlisten fra databasen.'`-key som emit-es fra read-paths i tre server-actions: `app/admin/games/new/actions.ts` (publish-mode roster read), `app/admin/games/[id]/edit/actions.ts` (publish/update_scheduled roster read), og `app/admin/games/[id]/actions.ts` (start-game gamePlayers + roster reads). Write-paths (INSERT/UPDATE/DELETE på `game_players`) beholder `db_players`-meldingen.

#### Changed

- **Konsolidert duplisert `ERROR_MESSAGES` og `buildErrorMessage`-helper.** Tre admin/games-sider (`new/page.tsx`, `[id]/edit/page.tsx`, `[id]/page.tsx`) deklarerte hver sin egen kopi av samme error-message-objekt og helper. Trukket ut til `lib/admin/gameErrorMessages.ts` med to eksporterte map-er: `ERROR_MESSAGES_NEW_GAME` (brukt av new + edit, sier «kan publiseres») og `ERROR_MESSAGES_EXISTING_GAME` (brukt av detail-siden, sier «kan startes»). JSDoc dokumenterer denne kopi-variasjonen så fremtidig refaktor ikke uniformerer den ved et uhell.

</details>

---

### [0.10.2] - 2026-05-13

> SyncBanner viser nå norsk, lesbar forklaring («Mistet nett-tilkoblingen», «Innloggingen er utløpt») i stedet for tekniske Safari-feilmeldinger som «TypeError: Load failed».

<details>
<summary>Teknisk</summary>

#### Changed

- **`SyncBanner` — friendly error-mapping.** Raw `lastError` fra Supabase RPC mappes nå til norsk forklaring spilleren kan forstå og handle på:
  - `Load failed` / `Failed to fetch` / `NetworkError` → «Mistet nett-tilkoblingen»
  - `JWT` / `expired` / `session` / `401` / `unauthorized` → «Innloggingen er utløpt — logg inn på nytt»
  - `permission` / `forbidden` / `row-level` / `403` → «Tillatelse manglet»
  - `rate limit` / `429` / `too many` → «For mange forespørsler — vent litt»
  - Catch-all: «Lagring mislyktes»
- **Banneret går fra to-linjet (heading + raw-error subtext) til én-linjet** («Mistet nett-tilkoblingen. N slag venter.»). Renere på smale skjermer, ingen jargon.
- **Raw error bevares som `title`-attribute** på banner-elementet — admin kan long-press/hover for å se den eksakte underliggende meldingen til feilsøking, men spilleren ser ikke jargon-en før de eksplisitt graver i den.

</details>

---

### [0.10.1] - 2026-05-13

> Du får nå en mail hver gang en spiller leverer scorekortet sitt — du slipper å åpne appen for å sjekke om det er noe å godkjenne.

<details>
<summary>Teknisk</summary>

#### Added

- **`lib/mail/scorecardSubmittedNotification.ts`** — Resend-mail-helper med samme brand-stil som de andre mail-malene. Subject: `Scorekort levert: <playerName> — <gameName>`. CTA-button til `https://tornygolf.no/admin/games/<id>`.
- **`submitScorecard`-action** ([app/games/[id]/submit/actions.ts](app/games/[id]/submit/actions.ts)) fyrer mail til alle admin-brukere etter at submit-update lykkes. Henter submitter's navn + admin-emails i parallell (Promise.all) etter DB-update, filtrer ut submitter selv (slik at en player-admin ikke mailer seg selv), og sender via Promise.allSettled. Feil logges, blokkerer aldri.

#### Changed

- **Initial game-fetch i `submitScorecard`** inkluderer nå `name`-feltet (trengs som mail-subject).

</details>

---

### [0.10.0] - 2026-05-13

> Når du avslutter et spill får alle spillerne automatisk en mail med «Resultatet er klart» og lenke til leaderboard — du trenger ikke lenger sende beskjeden manuelt.

<details>
<summary>Teknisk</summary>

#### Added

- **`lib/mail/gameFinishedNotification.ts`** — ny Resend-mail-helper med brand-stilet HTML + plaintext-fallback. Subject: `Resultatet er klart — <gameName>`. Body: «Hei <fornavn>!» + kort hook + grønn CTA-button til `https://tornygolf.no/games/<id>/leaderboard`. Bruker samme palette + struktur som `inviteNotification.ts`.
- **`endGame`-action** ([app/admin/games/[id]/actions.ts](app/admin/games/[id]/actions.ts)) sender nå mail til alle spillere etter status-flippen til `finished`. Henter spillerne sammen med de eksisterende `submitted_at` / `approved_at`-validerings-queriene (én query, ikke to), filtrer på `users.email` ikke-tom, og fyrer `Promise.allSettled` over alle send-kall. Feil logges til Vercel via `console.error` og blokkerer aldri actionen — leaderboard er nådd in-app uavhengig av om mailen kom fram.

#### Changed

- **Initial game-fetch i `endGame`** inkluderer nå `name`-feltet (trengs som subject + body i mailen). Marginal data-overhead, sparer en re-fetch.

</details>
</details>

<details>
<summary><strong>0.9.x — Sync-feedback under runden (5 oppføringer)</strong></summary>

Hvis et slag ikke kommer fram til serveren, sier appen ifra. Ny sticky banner viser hvor mange slag som mangler synk, surface'r faktiske feilmeldinger fra Supabase, og lar deg manuelt prøve igjen — i stedet for at sync-køen stille henger i bakgrunnen. Pilot-polish underveis: scorekort wiper ikke lenger settet score hvis du tilfeldigvis trykker på det igjen.

### [0.9.4] - 2026-05-13

> Game-hjem-sidens to gate-queries kjører nå parallelt, og audit av leaderboard/submit/scorecard bekrefter at de allerede gjorde det.

<details>
<summary>Teknisk</summary>

#### Changed

- **`app/games/[id]/page.tsx` — game + me i Promise.all.** Sekvensiell awaits (`game` deretter `me`) er nå én parallel-bølge. Sparer én Supabase round-trip per load. Side-en treffes på app-åpning, fra hjem-tile, fra hver «Hjem»-tap fra hull-pages, og fra leaderboard/submit-tilbakeknappen — ofte. Estimert ~200ms spart per load.
- **Pilot-instrumentering** lagt til samme sted (`game.page game=X · gate`), parallel med hole-page-instrumenteringen.

#### Audit

- **`app/games/[id]/leaderboard/page.tsx`** — allerede parallel (Promise.all på game + profile, deretter Promise.all på players + holes + scores i suspended body). Ingen endring trengs.
- **`app/games/[id]/submit/page.tsx`** — allerede parallel (Promise.all på game + me, deretter Promise.all på holes + scores i suspended body). Ingen endring trengs.
- **`app/games/[id]/scorecard/page.tsx`** — allerede parallel (Promise.all på game + me). Ingen endring trengs.

</details>

---

### [0.9.3] - 2026-05-13

> Hull-bytte er ~60% raskere — server-rundene som tidligere kjørte sekvensielt går nå parallelt, og to av dem er slått sammen til én.

<details>
<summary>Teknisk</summary>

#### Changed

- **Hull-page server-fetch-grafen refaktorert fra 7 sekvensielle awaits til 2 parallel-bølger.** Måling på production via instrumentering fra v0.9.2 viste at hver hull-bytte kostet 1.2–2.1s server-side med median fetch ~150–200ms og outliers opp i 800ms+ (Supabase round-trip-overhead, ikke query-kompleksitet). Nye struktur ([app/games/[id]/holes/[holeNumber]/page.tsx](app/games/[id]/holes/[holeNumber]/page.tsx)):
  - **Runde 1 (Promise.all):** `games`, ALL `game_players` for spillet (med users-join), `scoreCount`. Tre uavhengige queries fyres samtidig — max-tid er den tregeste enkelt-queryen i stedet for summen.
  - **In-memory:** finn `me` blant alle game_players, derive flight ved å filtrere `flight_number === me.flight_number`. Dette fjerner én helt round-trip (tidligere kjørte vi en separat `me`-query, deretter en flight-query med WHERE flight_number=X).
  - **Runde 2 (Promise.all):** `course_holes` for gjeldende hull + `scores` for flight-medlemmer på gjeldende hull. Begge avhenger av runde 1 men er uavhengige av hverandre.
- **Estimert speedup:** fra ~1.5s gjennomsnitt til ~600ms (–60%). Trade-off: allGamePlayers-queryen returnerer 8 rader i stedet for 4 fra den gamle flight-queryen — marginal data-overhead, men én round-trip spart. RLS er upåvirket: brukere ser fortsatt kun det `game_players`-policy-en allerede tillater.
- **Instrumentering oppdatert:** logger nå `round1`, `round2` og total i stedet for syv enkelt-fetches. Verifiserer at parallellisering faktisk skjer i prod.

</details>

---

### [0.9.2] - 2026-05-13

> Skjermlesere identifiserer nå ventende invitéer korrekt i opprett-spill-flyten, og lange e-postadresser dytter ikke lenger «Venter»-pillen ut av synsfeltet.

<details>
<summary>Teknisk</summary>

#### Fixed

- **A11y på `/admin/games/new` spiller-picker.** Checkboxen får nå `aria-label={`${playerLabel(p)}${p.pending ? ' — venter på å fullføre profil' : ''}`}` slik at skjermlesere annonserer status semantisk koblet til raden i stedet for å rapportere «Venter»-pillen som flytende tekst etter check-boxen. Pillen får `aria-hidden="true"` for å unngå dobbel-annonsering.
- **Truncation på `/admin/games/new` spiller-picker label-spannet.** La til `min-w-0 truncate` så patologisk lange e-postadresser (over container-bredde) klippes med ellipsis i stedet for å dytte «Venter»-pillen ut av viewportet på smale skjermer (iPhone SE 320px).

#### Changed

- **Server-side timing instrumentering på hull-siden** ([app/games/[id]/holes/[holeNumber]/page.tsx](app/games/[id]/holes/[holeNumber]/page.tsx)). `console.time/timeEnd` rundt hver av de syv server-side awaitsene (auth, game, me, hole, flight, scores, scoreCount) + en total-wrapper, med label-prefix `hole.page game=X hole=N · <step>`. Loggene fanges av Vercel og kan pulles etter pilot-runden for å bestemme om hull-bytte-latency dominans er på Supabase-runden, RSC-serialisering, eller cold-start. Ingen brukerflate-effekt — kun observasjon. Fjernes (eller gates bak dev-flag) når arkitektur-valget i TODO.md er gjort.

</details>

---

### [0.9.1] - 2026-05-13 · bug

> Et score du har justert med + eller − blir ikke lenger nullstilt til par hvis du tilfeldigvis trykker på kortet igjen — og onboarding-banneret beskriver knappene som faktisk finnes.

<details>
<summary>Teknisk</summary>

#### Fixed

- **`ScoreCard.onCardClick` no-op'er når score allerede er satt.** Tidligere kalte tap-på-kort-body alltid `onSetScore(par)` uansett current score, så et tilfeldig touch-event etter at brukeren hadde brukt + / − wipet justeringen tilbake til par. Card-tap er nå en first-entry-snarvei kun: hvis `score == null` setter den par som baseline, ellers er kortet en no-op-flate. +/− og «…» er fortsatt full-spektrum-redigerings-overflater. Ny test (`ScoreCard.test.tsx`) verifiserer at tap når `score` er satt ikke kaller `onSetScore`.
- **Onboarding-banner-copy speiler virkeligheten.** Tidligere tekst: «Klikk det øverste kortet for å sette par. Klikk-og-dra opp eller ned for +1/−1.» — men klikk-og-dra finnes ikke i koden (kun + / − / ⋯-knapper). Ny tekst: «Trykk det øverste kortet for å sette par. Bruk + og − for å justere.»

</details>

---

### [0.9.0] - 2026-05-13

> Hvis et slag ikke kommer fram til serveren, sier appen ifra — og du kan trykke «Prøv igjen» i stedet for å lure på om scoren ble lagret.

<details>
<summary>Teknisk</summary>

#### Added

- **`SyncBanner`-komponent ([components/sync/SyncBanner.tsx](components/sync/SyncBanner.tsx))** mounted i `app/games/[id]/layout.tsx`. Sticky-top på alle game-sider (hull, leaderboard, submit, approve, scorecard, venterom). Observerer `localDb.syncQueue` via `useLiveQuery` og rendrer kun når køen har items som enten har hatt minst ett feilet forsøk (`attemptCount > 0` eller `lastError != null`) ELLER har stått i køen > 30 sekunder. Inneholder «Prøv igjen»-knapp som kaller `drainQueue()` direkte — bruker eksisterende sync-listener-disiplin, krever ingen RLS- eller migrasjonsendringer.
- **Bruker-synlig feilmelding** når Supabase RPC `upsert_score_if_newer` feiler. Banneret ekstraherer `lastError`-feltet fra første queue-item med feil og viser det som sekundær-tekst under tagline-en (eks. «Failed to fetch» ved offline, «JWT expired» ved utløpt session). Hjelper Jørgen feilsøke under pilot uten å åpne devtools.
- **«X slag venter på lagring»**-banner med 30-sekunders threshold. Internal `setInterval(1000)`-tick reaktiv-evaluerer alder på eldste queue-item slik at banneret dukker opp uten å vente på neste sync-drain.

#### Changed

- **Retry-knapp**: minimum 500ms feedback-tid via `Promise.all([drainQueue(), sleep(500)])` så «Sender…»-state ikke flasher forbi når retry blir no-op'et av `inFlight`-guarden i syncWorker. Brukeren får visuell bekreftelse på at klikket ble registrert.

</details>
</details>

<details>
<summary><strong>0.8.x — Sletting og «trekk tilbake»-flyt (27 oppføringer)</strong></summary>

Dedikert slett-side for spillere, fulgt av tre iterasjoner på «trekk tilbake»-bekreftelsen for å få den robust på iPhone-PWA. Pilot-polish på topp: tydeligere tekst utendørs i sol.

### [0.8.5] - 2026-05-13

> Hull-nummer og sekundær-tekst er nå tydeligere å lese på telefon utendørs — viktig før pilot-runden.

<details>
<summary>Teknisk</summary>

#### Changed

- **Bumpet `--text-muted` (#5C5347 → #4A3F30)** i light mode. Token brukes av tournament-name i hull-headeren, sync-status-linja, score-kort-helpere og ~20 admin-kickers — alle får en touch mer kontrast mot linen-bg (#F8F6F0). Hierarkiet bevares (#4A3F30 er fortsatt klart sekundært mot #1A2E1F text), men perseptuell vekt øker nok til at uppercase-tight-labels og 10–12px sekundær-tekst leses bedre i direkte sollys. Dark mode-tokenet er urørt.
- **`HoleStrip` future-state nummer: font-weight 500 → 600.** Hull som ikke er spilt enda (typisk 17 av 18 ved runde-start) hadde tynne 13px serif-tall som forsvant i sol. Bumpen fra 500 → 600 sharpenser nummer-rendering uten å endre farge eller hierarki — current og completed er fortsatt visuelt distinkte.

</details>

---

### [0.8.4] - 2026-05-13 · bug

> Du kan nå trekke tilbake en invitasjon fra iPhone uten at knappene oppfører seg rart.

<details>
<summary>Teknisk</summary>

#### Fixed

- **«Trekk tilbake»-flyten fungerer nå på iPhone-PWA.** Forrige fix (v0.8.3) erstattet `<details>`-popouten med en URL-toggle inline (Bekreft + Avbryt på samme rad), men brukeren rapporterte at Bekreft-knappen ikke var trykkbar på iPhone, og at Avbryt-knappen i stedet utløste tilbaketrekkingen — antagelig på grunn av en kollisjon mellom server-action form-submit og SmartLink-prefetch på samme touch-event. Bytter nå til samme mønster som slett-bruker (`/admin/spillere/[id]/slett`): «Trekk tilbake»-lenken navigerer til en dedikert bekreftelses-side på `/admin/spillere/invitations/[id]/trekk-tilbake/` med stor Bekreft-knapp og separat Avbryt-lenke. Ingen knapper deler tap-target, ingen flyktige toggle-tilstander.

</details>

---

### [0.8.3] - 2026-05-13 · bug

> Forsøk på å fikse «trekk tilbake»-bekreftelsen for iPhone — viste seg å ikke fungere helt, og ble erstattet av løsningen i 0.8.4.

<details>
<summary>Teknisk</summary>

#### Fixed

- **«Trekk tilbake»-bekreftelsen fungerte ikke på iPhone-PWA.** Den brukte `<details>`/`<summary>` for inline-popout, men iOS Safari håndterer tap-events inni open-state-popouten upålitelig (tap kan boble til summary og lukke popouten før Bekreft-knappen registrerer klikket). I tillegg ble popouten klippet av kortets `overflow-hidden`, og kunne overlappe nabo-radens knapper slik at et klikk for «Bekreft» traff «Send på nytt» på raden under. Erstattet med en server-rendret URL-toggle: trykk på «Trekk tilbake» legger til `?confirm=<id>` i URL-en, og den raden rendres i confirm-modus inline med tydelige Bekreft + Avbryt-knapper. Ingen JS, ingen popout-quirks, fungerer likt på alle nettlesere og PWA-shells.

</details>

---

### [0.8.2] - 2026-05-13 · bug

> Ventende invitéer dukker ikke lenger opp dobbelt i admin-spillerlista, og «trekk tilbake» frigjør e-postadressen som forventet.

<details>
<summary>Teknisk</summary>

#### Fixed

- **Spillerliste på `/admin/spillere` viser ikke lenger ventende invitéer dobbelt.** Etter at migrasjon `0014_pending_users` begynte å auto-opprette `public.users`-rader for hver `auth.users`, dukket ventende invitéer (de uten `profile_completed_at`) opp som «registrerte spillere» i tillegg til å være i ventende-invitasjoner-seksjonen. Spillerlista filtrerer nå på `profile_completed_at IS NOT NULL`, og «X registrert»-tellingen matcher.
- **«Trekk tilbake»-orphan-cleanup tilpasset trigger-baserte `public.users`-rader.** Sjekken var «hvis `public.users`-raden mangler, slett `auth.users`» — men siden trigger nå alltid oppretter raden, ble den sjekken alltid usann. Logikken bruker nå `profile_completed_at IS NULL` som signal på «invitéen fullførte aldri profil», så `auth.users` ryddes som forventet.
- **Null-safe visning av navn** på spiller-detalj og slett-bekreftelses-sider — invitéer uten utfylt navn vises med e-postadressen i stedet for en tom overskrift.

</details>

---

### [0.8.1] - 2026-05-13 · bug

> Hvis sletting av en spiller mislykkes, sier appen nå hvorfor — i stedet for å se ut som om ingenting skjedde.

<details>
<summary>Teknisk</summary>

#### Fixed

- **Silent banner-feil ved feilet sletting.** Detalj-siden (`/admin/spillere/[id]`) viste ingen tilbakemelding når slett-flyten feilet eller ble blokkert av self-protect — den manglet meldinger for `self_delete_forbidden`, `still_has_games` og `auth_delete_failed` i sin `ERROR_MESSAGES`-tabell. Nå viser banneret en ærlig forklaring i alle tre tilfeller, inkludert hint om mulige FK-grunner («data knyttet til seg — invitasjoner sendt, baner opprettet eller scores skrevet»).
- **Ærligere kode-kommentar om FK-cascade-grensene** i `deleteUser`-action: dokumenterer at `public.users`-cascaden kun cleaner opp én rad, og at andre FK-er (`scores.entered_by`, `invitations.invited_by` osv.) er trygt dekket i dagens admin-modell men må sjekkes eksplisitt når arrangør-rollen lander.

</details>

---

### [0.8.0] - 2026-05-13

> Du kan slette en spiller fra admin — nyttig hvis du sendte invitasjon til feil e-postadresse.

<details>
<summary>Teknisk</summary>

#### Added

- **Slett-flyt for spillere på `/admin/spillere/[id]/slett`.** Dedikert bekreftelses-side viser navn, e-post og forklaring. Slett-knappen kaller `auth.admin.deleteUser` via service-role-klienten — `auth.users`-raden slettes, `public.users` cascade-slettes automatisk, og e-posten frigjøres for ny invitasjon.
- **Block-betingelser** på server-side: kan ikke slette deg selv (self-protect), kan ikke slette en spiller som har en eller flere `game_players`-rader.

</details>
</details>

<details>
<summary><strong>0.7.x — Bruker-detalj-redigering (1 oppføring)</strong></summary>

Klikk på en spiller i admin for å redigere navn, kallenavn og handicap. Faresone-seksjon på detalj-siden forbereder slett-flyten som lander i 0.8.0.

### [0.7.0] - 2026-05-13

> Klikk på en spiller i admin for å redigere navn, kallenavn og handicap-indeks.

#### Added

- **Bruker-detalj på `/admin/spillere/[id]`.** Klikkbar rad i spillerlista åpner form for å redigere navn, kallenavn og handicap-indeks. Lagre-knapp gir ærlig success/feil-banner.
- **Faresone-seksjon** på detalj-siden viser slett-lenken som disabled inntil neste leveranse aktiverer den. Forklarende tekst hvis spilleren har historikk eller hvis det er deg selv.

#### Changed

- **RLS:** Ny policy `users admin update` lar admin oppdatere andre bruker-rader (tidligere kun egen rad). Migrasjonen heter `0015_admin_user_management` (filnavn-kollisjon med `0014_pending_users` ble rensket opp ved merge).
</details>

<details>
<summary><strong>0.6.x — Samlet spilleradministrasjon (1 oppføring)</strong></summary>

Erstatter den gamle `/admin/invitations`-flata med `/admin/spillere`, som samler registrerte spillere, ventende invitasjoner og invitasjons-form på ett sted og legger til «Send på nytt» og «Trekk tilbake»-actions.

### [0.6.0] - 2026-05-13

> Ny «Spillere»-side i admin samler registrerte spillere, ventende invitasjoner og invitasjons-form på ett sted, og du kan re-sende eller trekke tilbake invitasjoner derfra.

#### Added

- **Ny samlet spilleradministrasjon på `/admin/spillere`.** Erstatter gamle `/admin/invitations`. Tre seksjoner i én flate: registrerte spillere (med søk på navn/kallenavn/e-post), ventende invitasjoner, og en sammenfoldet «Inviter ny spiller»-form nederst.
- **«Send på nytt»-knapp på ventende invitasjoner.** Trigger ny notifikasjons-mail via Resend til samme adresse. Ingen ny DB-rad.
- **«Trekk tilbake»-knapp på ventende invitasjoner** med inline to-trinn-bekreft. Sletter `invitations`-raden; hvis invitéen hadde bedt om kode men aldri fullført profil (`profile_completed_at IS NULL`), ryddes også `auth.users`-raden via service-role slik at e-posten er ledig igjen.

#### Changed

- **Admin-hjemmeside-tile «Invitasjoner» erstattet av «Spillere»** med kombinert telling («12 registrert · 4 venter»).
- **Lenker fra «Opprett spill» og «Rediger spill»** når man trenger flere spillere peker nå til `/admin/spillere` i stedet for `/admin/invitations`.

#### Removed

- **Rute `/admin/invitations`** — funksjonaliteten finnes nå på `/admin/spillere`.
</details>

<details>
<summary><strong>0.5.x — Pending-invitees-integrasjon (11 oppføringer)</strong></summary>

Ventende invitéer kan nå velges til lag og flight før de selv har logget inn. Ti patch-bumps fulgte for å rydde fallouten fra migrasjon 0014, som auto-oppretter `public.users`-rader for hver `auth.users` og som dermed brøt onboarding-gate, picker-filter, draft-validering og start-spill-guard.

### [0.5.10] - 2026-05-13 · bug

> «Akseptert»-statusen på en invitasjon stemmer nå med om spilleren faktisk har fullført profilen sin.

#### Fixed
- `Akseptert`-pille på `/admin/invitations` reflekterer nå faktisk onboarding (`profile_completed_at IS NOT NULL`), ikke bare at invitasjons-raden ble markert akseptert ved OTP-verify. Stoppet misvisende «Akseptert»-status for brukere som klikket gammel magic-link-mail uten å fullføre profil.

### [0.5.9] - 2026-05-13 · bug

> Beskytter mot at en bruker blir hengende som «Venter» selv etter at de har lagret profilen sin.

#### Fixed
- Profil-oppdateringen stamper nå `profile_completed_at` som defence-in-depth, så en bruker som havner på `/profile` uten å ha fullført onboarding (deploy-vindu-race i tidligere release) blir ikke sittende fast som «Venter» i picker-en.

### [0.5.8] - 2026-05-13 · bug

> Du kan ikke starte et planlagt spill hvis noen av deltakerne fortsatt mangler å fullføre profilen.

#### Fixed
- «Start spillet» (draft → aktiv) blokkeres nå hvis ikke alle valgte spillere har fullført profil — samme guard som scheduled-pathen.
- Invitér-en-venn-actionen sjekker `profile_completed_at` i stedet for "rad finnes ikke" som ble dødt etter migrasjon 0014.

### [0.5.7] - 2026-05-13 · bug

> Ventende invitéer uten utfylt navn vises med e-postadressen i stedet for tom plass.

#### Fixed
- Rendring av ventende invitéer (uten utfylt navn) faller tilbake til e-postadressen i stedet for å vise tom tekst — gjelder admins spill-detaljside (lag/flight-oversikt) og spillernes venterom-visning av draft-spill.

### [0.5.6] - 2026-05-13 · bug

> Nye brukere sendes igjen til onboarding-skjermen ved første innlogging.

#### Fixed
- Nye brukere ble ikke sendt til onboarding på `/` og `/profile` etter at trigger-en fra migrasjon 0014 begynte å pre-opprette `public.users`-rader. Gate-en sjekker nå `profile_completed_at` i stedet for "rad finnes ikke".

### [0.5.5] - 2026-05-13 · bug

> Førstegangs-onboarding fungerer igjen for nye brukere — var midlertidig brutt etter en bakgrunnsendring.

#### Fixed
- `complete-profile` oppdaterer nå den auto-opprettede `public.users`-raden i stedet for å forsøke å sette inn på nytt. Uten denne ville migrasjon 0014 brutt all ny brukerregistrering.

### [0.5.4] - 2026-05-13 · bug

> Feilmeldingen for ventende spillere på opprett-spill-siden viser nå e-postadressene i stedet for «{LIST}».

#### Fixed
- Feilmelding for ventende spillere viste `{LIST}`-plassholderen bokstavelig på opprett-spill-siden. Bruker nå samme `buildErrorMessage`-helper som rediger-spill og spill-detalj.

### [0.5.3] - 2026-05-13 · bug

> Ekstra sikkerhets-sjekk: et publisert spill kan ikke startes med ventende spillere selv om databasen blir manuelt redigert.

#### Fixed
- Start spill blokkeres også (defence-in-depth) hvis et publisert spill noensinne skulle få ventende spillere via direkte DB-redigering.

### [0.5.2] - 2026-05-13 · bug

> Du kan ikke endre et eksisterende spill til publisert hvis det fortsatt har ventende invitéer.

#### Fixed
- Publisering/oppdatering fra rediger-spill blokkeres med tydelig e-postliste hvis ventende invitasjoner står på rosteret.

### [0.5.1] - 2026-05-13 · bug

> Du kan ikke publisere et nytt spill hvis noen av deltakerne ikke har fullført profilen sin.

#### Fixed
- Publisering av nytt spill blokkeres nå hvis ikke alle valgte spillere har fullført profil.

### [0.5.0] - 2026-05-13

> Du kan nå velge ventende invitéer til lag og flight før de selv har logget inn.

#### Added
- Inviterte spillere som ikke har logget inn ennå dukker opp i game-picker-en med en gul `Venter`-pille. Admin kan velge dem til lag og flight og lagre utkast.
</details>

<details>
<summary><strong>0.4.x — OTP-kode-innlogging (4 oppføringer)</strong></summary>

Bytte fra magic-link til 6–8-sifret kode i mail, som fjernet to iOS-PWA-blokkerings-bugs samtidig. Inkluderer ærligere admin-invitasjons-banner ved Resend-feil og forberedelse for pending-invitees-sporing i 0.5.x.

### [0.4.3] - 2026-05-13

> Tørny vet nå hvilke spillere som har fullført profilen — forberedelse for å vise ventende invitéer riktig i spill-pickeren.

#### Added

- Inviterte spillere som ikke har fullført registrering blir nå sporet via `profile_completed_at`. Forberedelse for å vise dem i game-picker-en.

### [0.4.2] - 2026-05-13 · bug

> Hvis «Du er invitert»-mailen ikke kommer fram, sier admin-banneret det ærlig i stedet for å lyve «Invitasjon sendt».

#### Fixed

- **Admin-invitasjons-banneret lyver ikke lenger om mail-utsending.** Tidligere viste `/admin/invitations` alltid «✓ Invitasjon sendt»-banner etter at raden var lagret, selv om Resend-utsendingen faktisk feilet — feilen ble bare stille logget i Vercel-runtime-loggene. Hvis Resend kaster nå, vises et ærlig feil-banner: «Invitasjonen ble lagret, men «Du er invitert»-mail kom ikke ut. Sjekk Vercel-loggene for detaljer.» Raden i `invitations`-tabellen bevares fortsatt (admin kan re-sende manuelt når mail-konfigen er fikset).

### [0.4.1] - 2026-05-13 · bug

> Innloggings-kode-feltet godtar nå 8-sifrede koder, som er Supabase' faktiske standard.

#### Fixed

- **Kode-input godtar nå 6–8 sifre, ikke bare 6.** Supabase' default OTP-lengde er 8 sifre (endret i mai 2024) — vi hardkodet 6 sifre i kode-feltet, så brukere som fikk en 8-sifret kode kunne kun skrive inn de første 6 og fikk feilmelding. Pattern og maxLength er nå fleksible, hjelpe-tekst sier «kode» i stedet for «6-sifret kode».

### [0.4.0] - 2026-05-13

> Du logger inn med en 6–8-sifret kode du taster inn, i stedet for å klikke en lenke i mailen. Inviterte spillere får først en notifikasjons-mail og må be om innloggings-kode selv etterpå.

#### Changed

- **Innlogging går nå via 6-sifret kode i mail i stedet for å klikke lenke.** Du skriver inn e-post som før, men i stedet for å klikke en lenke i mailen mottar du en kode (f.eks. `482 619`) som du taster inn på samme side. Fjerner to pre-existing problemer som blokkerte PWA-innlogging på iPhone: (a) magic-link åpnet seg i Safari i stedet for PWA-en og brøt PKCE-handoff-en, (b) mail-scannere konsumerte engangs-token-en før brukeren faktisk klikket. Begge problemene forsvinner når det ikke finnes noen URL å konsumere — bare en kode som leses med øynene og tastes inn.
- **Invitasjons-mailen er ny.** Når admin inviterer en kompis sender Tørny nå en kort notifikasjons-mail («Du er invitert. Gå til tornygolf.no og logg inn med din e-post.») via Resend. Selve innloggings-koden får invitéen først når de kommer til /login og taster e-posten sin der. To mailer per invitasjon (notifikasjon + kode), men én og samme innloggings-flyt for alle.

#### Removed

- **Magic-link-URL-flyten.** `/auth/callback`-route-en redirecter alle gamle klikk til `/login?error=link_expired` i en 30-dagers overgangsperiode. Etter 2026-06-13 fjernes route-en helt (tracked in TODO.md).
</details>

<details>
<summary><strong>0.3.x — Logo og pre-OTP-fixes (4 oppføringer)</strong></summary>

Tørny fikk sin egen visuelle identitet (wordmark med champagne-prikk på login og app-ikoner), pluss tre fixes som ryddet opp før OTP-omleggingen: invitasjoner som sto som «VENTER» etter aksept, tee-off-tider som lå 1–2 timer feil, og «lagre utkast» som låste seg på native HTML5-validering.

### [0.3.3] - 2026-05-13 · bug

> Invitasjoner flippes nå korrekt til «Akseptert» når mottakeren logger inn første gang — før dette sto alle som «Venter» uansett.

#### Fixed

- **Invitasjoner sto som «VENTER» selv etter aksept.** Hele tabellen `public.invitations` hadde `accepted_at = NULL` på alle 8 rader — ingen kode skrev til kolonnen noensinne. Auth-callback (`app/auth/callback/route.ts`) markerer nå alle ventende invitasjoner for innlogget brukers e-post som akseptert etter vellykket `exchangeCodeForSession`. Best-effort: feil i side-effekten blokkerer aldri innloggingen. Ny RLS-policy (`migration 0012`) lar bruker UPDATEe sin egen invitasjon — kun `accepted_at`-flippen er tillatt, alle andre kolonner må forbli identiske. Backfill kjørt mot 4 stranded rader som hadde `auth.users.confirmed_at` satt.

### [0.3.2] - 2026-05-13 · bug

> Tee-off-tider viser nå riktig tid på alle skjermer — var av med 1–2 timer i et kort vindu rett etter sideinnlasting.

#### Fixed

- **Tee-off-tider rendret 1–2 timer feil under hydration.** `lib/format/teeOff.ts` brukte lokal-TZ `Date.getHours/getMinutes/getDate/getMonth` — på Vercel-serveren (UTC) ga det feil tid i HTML-en før hydration på iPhone (Europe/Oslo) tok over. Rammet hjem-skjermen, runde-siden og leaderboarden. Bytter til `Intl.DateTimeFormat` med eksplisitt `timeZone: 'Europe/Oslo'`, så server og klient nå renderer identiske strenger uavhengig av host-TZ. DST håndteres riktig (UTC → Oslo sommer +02, vinter +01). 11 nye tester verifiserer oppførselen under flere host-TZ-er.

### [0.3.1] - 2026-05-13 · bug

> Du kan lagre et halvferdig spill-utkast uten at bane- og handicap-feltene må fylles ut først.

#### Fixed

- **«Lagre utkast» låste seg på native HTML5-validering.** Knappen blokkerte sending så snart et `<select required>`-felt (bane/tee/handicap-allowance) var tomt, selv om hele poenget med utkast er å lagre delvis utfylt skjema. Lagt til `formNoValidate` på utkast-knappen — publiser-knappen validerer fortsatt normalt, og server-siden tar fortsatt vare på `name` som eneste obligatoriske felt for utkast.

### [0.3.0] - 2026-05-13

> Tørny har fått sin egen logo — wordmark med champagne-prikk på login-skjermen og som app-ikon.

#### Changed

- **Visuell identitet — Tørny-logoen.** Login-skjermen viser nå hovedlogoen (wordmark «Tørny» + champagne-prikk + tagline *«Fyr opp golfturneringen på et par minutter»*) over innloggings-kortet, sentrert på linen-bakgrunnen. Den ekstra T-flisen og den dekorative medallion-en er fjernet — de duplikerte logoen og bråket mot brand-mark.svg-spec-en.
- **BrandMark-låsen i øverste venstre hjørne** (hjem, profil, admin) er strippet til kun wordmark «Tørny» med en liten champagne-prikk. Den mørke T-flisen og «TURNERING»-undertittelen er fjernet.
- **Tagline-formuleringen** *«Fyr opp golfturneringen på et par minutter»* (med wordplay-«par») er nå canonical i `CLAUDE.md`. Tidligere kortform uten «et par» er erstattet.

#### Added

- **App-ikoner (192×192, 512×512, 180×180)** og `brand-mark-icon-only.svg` har fått en champagne-prikk til høyre for T-en, slik at hjemskjerm-ikonet på iOS/Android og favicon-en bærer samme brand-aksent som logoen i appen.

#### Removed

- «Logg inn»-overskriften på `/login`. Hero-en + «Send meg lenke»-knappen + hjelpeteksten gir nok kontekst.

## [0.2.0] - 2026-05-12

> Innfører versjonerings-disiplin: hver bruker-synlig endring skal bumpe versjonen og legge til CHANGELOG-oppføring i samme commit.

<details>
<summary>Teknisk</summary>

#### Added

- Versjonerings-disiplin: hver commit som endrer bruker-synlig oppførsel bumper `package.json` og legger til oppføring i denne fila. Reglene står i `CLAUDE.md`.

#### Notes

- Versjonen som vises i app-footeren (`AppVersionFooter.tsx`) er allerede koblet til `package.json` via `next.config.ts` — fra og med dette bumpet vil footeren reflektere reell release-versjon istedenfor en konstant `v0.1.0`.

</details>

---

## Pre-disiplin (`0.1.0`)

Versjonen `0.1.0` dekker all utvikling fra Phase 0 til og med Phase 12.5. Ingen detaljerte lanseringsnotater ble ført i denne perioden. Et grovt sammendrag:

- **Phase 0–4**: prosjektoppsett, datamodell, Supabase + RLS, scoring-bibliotek (`lib/scoring/`) med 40 unit-tester
- **Phase 5–8**: auth-flyt (magic link), invitasjons-system, admin-flate for baner og spill, hull-skjerm med score-input
- **Phase 9–10**: offline-sync via Dexie, realtime-oppdateringer, peer-godkjenning og admin-overstyring
- **Phase 11–12**: PWA-oppsett, premium-stil med forest-and-champagne palett, leaderboard og scorekort
- **Phase 12.5**: draft-mode på venterom med progressive disclosure, fargeharmonisering for status-bannere

Full historikk: `git log` mellom prosjektstart og commit `02cf8c0`.
</details>
</details>
