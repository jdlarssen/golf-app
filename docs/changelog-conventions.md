# CHANGELOG-konvensjoner

Format-regler for `CHANGELOG.md`. Når-regler og hook-håndheving står i [`.changes/README.md`](../.changes/README.md) under «Versjonering / CHANGELOG — regelen».

Trigger: HTML-kommentaren øverst i `CHANGELOG.md` peker hit. `.githooks/commit-msg` og [`.changes/README.md`](../.changes/README.md) peker også hit. **Les denne fila før du skriver et notat.**

> **Du redigerer ikke `CHANGELOG.md` selv.** Fra #1562 skriver du i stedet én notatfil under `.changes/` per bruker-synlig commit, og ukerutinen rendrer oppføringen mandag morgen. Formatreglene under er fortsatt fasiten — de beskriver hva notatet ditt blir til.

## Hva changeloggen er (og ikke er)

Changeloggen er et tynt, lesbart **hva-er-nytt-feed** for deg som eier og for app-brukerne — ikke et utviklerarkiv. Den tekniske historikken (hvilke filer, hvilken approach) bor i **issue-ets closing-kommentar** (`## Teknisk`) og i **commit-meldingene** (`Refs #N`). Ikke dupliser den her — det var nettopp den duplikatet som gjorde fila uleselig (10 000+ linjer). Én linje per endring, det er alt.

## Veien inn: notatfil → ukesslipp

Commiten din legger igjen `.changes/<issue>-<slug>.md`. Mandag tidlig morgen (cron `0 3 * * 1` UTC) leser
ukerutinen alle notatene, velger ÉN versjon for hele uka (et notat med `major`
→ den hovedversjonen, ellers minst ett `feat`-notat → minor, ellers patch) og
skriver oppføringene inn i fila:

| Notat-`type` | Blir til |
|---|---|
| `feat` | En Funksjon-rad i ukas blokk under `## Ukeslipp` |
| `fix` / `perf` | En linje i ukas rettinger-skuff, i samme blokk |

Begge havner altså i **samme** blokk — ukas. Versjonen står én gang, i
blokk-overskriften, og gjentas ikke på hver oppføring.

Når ukes-PR-en er merget, gir `ukeslipp-release.yml` versjonen en git-tag
(`v1.236.0`) og et innslag på [slipp-sida](https://github.com/jdlarssen/golf-app/releases)
med blokka ordrett som tekst (#2019).

Notatets frontmatter bærer de fire lanserings-feltene (`title`, `link`, `cta` +
brødteksten); feltgrensene og malen står i [`.changes/README.md`](../.changes/README.md).
Brødteksten er changelog-linja ordrett — skriv den ferdig i notatet.

**Versjonssemantikken etter omleggingen:** ett nummer per uke *med innhold*, og
det nummeret bærer blokk-overskriften: `### 1.233.0 · mandag 17. august 2026`.
En tom uke gir ingen versjon og ingen blokk. Flere funksjoner samme uke får hver
sin rad under samme overskrift. Mellom to mandager viser footeren forrige ukes
nummer selv om nytt er deployet — det er meningen. Versjonen er et ukestempel,
ikke et deploystempel.

## Strukturen i fila

Tre seksjoner, nyeste øverst:

1. **`## Ukeslipp`** — én blokk per slipp, nyeste øverst. Blokka er en `###`-overskrift med ukas fulle versjon og slippdatoen på norsk langform, så ukas funksjoner som sammenleggbare rader, og til slutt én `<details>`-skuff med alle rettingene («70 rettinger»). Uke uten funksjoner gir overskrift + skuff; uke uten rettinger gir overskrift + rader.
2. **`## Før ukeslippene (1.0 – 1.232)`** — historikken fra da hver endring hadde sin egen versjon, foldet bort i gammelt format (`### Funksjoner` med `versjon · tittel`-rader, `### Feilrettinger` med måneds-skuffer). Røres ikke.
3. **`## Før 1.0 — alfa-historikk`** — 0.x-historikken, foldet bort. Røres ikke.

## Funksjon-oppføring (de fire Lanserings-feltene)

En funksjon bærer de samme fire feltene som `/admin/lanseringer`-skjemaet (`product_updates`), så den kan limes rett inn og publiseres som en in-app-lansering:

```
<details>
<summary><strong>Et ryddigere oppsett</strong></summary>

[#909](https://github.com/jdlarssen/golf-app/issues/909) — Spill-oppsettet ligger i panel du bretter ut når du trenger dem, og et publisert spill viser spillformen som et lite kort.

↳ /opprett-spill · «Sett opp en runde»
</details>
```

| Felt | Lansering-felt | Grense | Hentes fra |
|------|----------------|--------|------------|
| Tittel (i `<summary>`) | `title` | ≤120 | endringens tema, kort substantiv-frase |
| Brødtekst (etter `[#N] —`) | `body` | ≤400 (sikt på én setning) | hva du nå kan gjøre, invitérende |
| `↳ /lenke` | `link` | intern, starter med `/` | **forventet** — dyplenke dit featuren vises |
| `«cta»` (etter lenka) | `cta_label` | ≤40, kun med lenke | **forventet** — knapp-tekst, action-verb |

**Ta alltid med `↳ /lenke · «cta»` på en ny funksjon.** Det er det som gjør oppføringen klar til å publiseres som in-app-lansering med ett klikk — uten lenke + cta må du finne dem på nytt når du senere vil lansere featuren. Standard er at hver ny funksjon får `↳`-linja, pekende dit brukeren ser det nye (`/profile/historikk`, `/opprett-spill`, …).

**Unntak (da utelater du `↳`-linja bevisst):** funksjonen har ingen naturlig destinasjon å lenke til — f.eks. en ren visuell eller under-panseret-endring uten egen side. Historiske funksjoner (før omleggingen, #952) har kun tittel + brødtekst og etterfylles ikke.

`[#N] —`-prefikset er kun changelog-proveniens; det blir **ikke** med i Lansering-`body`-en — der limer du inn setningen etter `—`.

## Feilrettings-oppføring

Én linje i ukas rettinger-skuff:

```
- [#924](https://github.com/jdlarssen/golf-app/issues/924) — Liga-runder med en frist som alt har vært stoppes med en gang.
```

- Issue-lenke, så `—` og **én kort setning** som beskriver den forbedrede tilstanden («Lange navn dytter ikke lenger …»), ikke «Fikset at …». Ingen versjon på linja — den står i blokk-overskriften.
- Issue-løs retting (sjelden, pre-issue-æra): dropp lenka — `- …`.
- Skuffa åpnes av ukesrutinen med tellinga i sammendraget: `<summary>N rettinger</summary>` (uten `<strong>`, i motsetning til funksjonsradene — det er den forskjellen Utroperen leser for å holde rettinger utenfor lanseringskøen).

## Hvem havner hvor

Notatets `type` avgjør formen: `feat` → en **Funksjon-rad**; `fix`/`perf` → en linje i **rettinger-skuffa**. Begge i ukas blokk. En patch som la til en liten capability hører likevel i skuffa — radene skal være det du faktisk ville lansert. Vil du headline en spesielt stor patch-funksjon, løft den manuelt opp som egen Funksjon-rad.

## Bare det en bruker ville merke

Skriv kun en oppføring for endringer en bruker faktisk merker. Rene interne fikser (test-only, refactor som shippes som `fix`, åpenbar tooling) får **ingen** linje — bruk `[no-changelog]` i commit-body-en så hooken slipper deg forbi. Sliter du med å skrive linja på Jørgen-språk, er det et tegn på at endringen ikke fortjener en oppføring.

## Stemme

Brand-stemme: sporty kompis-energi, action-verb, du-form, presens. Funksjon = «her er hva som er nytt»; retting = «dette er bedre nå». Norske idiomer, «»-anførsel, ingen særskriving, behold Tørny-termene (banehandicap, slagspill, stableford, sideturnering, scorekort). Humanizer-skillet er **ikke** lenger påkrevd på oppføringer — én ren setning trenger det ikke.

## Den gamle Teknisk-historikken

Før denne omleggingen bar hver oppføring en `<details><summary>Teknisk</summary>`-blokk. Den er fjernet fra fila, men ikke tapt: den ligger i git-historikken (commit før omleggingen, [#952](https://github.com/jdlarssen/golf-app/issues/952)) og i issue-enes closing-kommentarer. Trenger du den, `git show` den gamle fila.
