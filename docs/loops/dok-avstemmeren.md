# Dok-avstemmeren — sannhet mot terreng (#1078, epic #1073)

Ukentlig read-only loop som avstemmer styringsdokumentene mot virkeligheten
(live DB, repo, hooks) og retter *etterprøvbare fakta* — aldri regler. Kjøres av
en planlagt cloud-routine, eller manuelt («kjør dok-avstemmeren»).

## Harde rammer

- **Read-only mot databasene:** kun SELECT (mot prod er det sanksjonert og
  logges av prod-brannmuren som `allow-prod-readonly`). Aldri skriv.
- **Normative skal/må-regler endres ALDRI automatisk.** Bare fakta som kan
  bevises med en kommando (stier, tall, kommandoer som virker/ikke virker).
  Regel-avvik (samme grense med ulike verdier i flere hjem) → issue med label
  `needs-brainstorming` eller vanlig bug + milestone, aldri stille harmonisering.
- **Fail-closed:** MCP nede, tom respons eller assertion rød → issue «Dok-avstemmeren
  fikk ikke verifisert» med detaljer. Aldri stille grønn skip.
- **Utfall per kjøring:** maks ÉN docs-PR (alle fakta-fikser samlet) + issues.
  `git diff --stat` i PR-en skal kun vise `.md`-filer. Commit-bodies siterer
  bevis-spørringen/kommandoen for hvert fikset faktum.

## Steg 1 — Skjema-snapshot (prod + staging)

Skjema-snapshotet krever pg_catalog-tilgang mot prod+staging. Den finnes bare via
Supabase MCP (interaktivt) eller Management-API med `SUPABASE_ACCESS_TOKEN` — en
token som **aldri skal inn i routine-miljøer**. Derfor er selve spørringen +
regenereringen flyttet til en ukentlig Actions-jobb (#1122), og hvem som gjør hva
avhenger av hvor du kjører:

- **Sky-routine (Nattkjøreren/Dok-avstemmeren har ikke tokenen):** IKKE spør
  databasene. Les i stedet siste kjøring av dok-skjema-jobben og verifiser
  ferskhet — regenereringen skjer der:

  ```bash
  gh run list --workflow dok-skjema.yml --limit 1 \
    --json conclusion,updatedAt,url --jq '.[0]'
  ```

  Ferskhet: siste vellykkede kjøring **< 8 dager** gammel → steget er dekket,
  noter «skjema-snapshot dekket av dok-skjema-jobben (<dato>)» i heartbeaten.
  Eldre enn 8 dager, eller siste kjøring rød → varsel-issue «Dok-avstemmeren:
  skjema-snapshot er utdatert» (milestone 9), aldri stille grønn. Selve
  regenererings-diffen kommer som en egen docs-PR fra jobben (`claude/dok-skjema-*`)
  som eieren merger — ikke bland den inn i dok-avstemmerens egen docs-PR.

- **Interaktiv økt (du har MCP):** kjør den kanoniske spørringen selv mot BEGGE
  miljøer (prod `glofubopddkjhymcbaph`, staging `snwmueecmfqqdurxedxv`) via
  Supabase MCP `execute_sql`, med assertions og regenerering som før. Dette er
  fortsatt sannheten som Actions-jobben automatiserer.

Den kanoniske spørringen (delt mellom MCP og `.github/scripts/dok-skjema.sh` —
hold dem byte-identiske):

```sql
select json_build_object(
  'rls', (select json_agg(json_build_object('tbl', relname, 'rls', relrowsecurity, 'policies', (select count(*) from pg_policies p where p.schemaname='public' and p.tablename=c.relname)) order by relname)
          from pg_class c join pg_namespace n on n.oid=c.relnamespace
          where n.nspname='public' and c.relkind='r'),
  'checks_total', (select count(*) from pg_constraint where connamespace='public'::regnamespace and contype='c'),
  'checks_by_tbl', (select json_object_agg(tbl, n) from (select conrelid::regclass::text tbl, count(*) n from pg_constraint where connamespace='public'::regnamespace and contype='c' group by 1) s),
  'checks', (select json_agg(json_build_object('tbl', conrelid::regclass::text, 'name', conname, 'def', md5(pg_get_constraintdef(oid))) order by conrelid::regclass::text, conname) from pg_constraint where connamespace='public'::regnamespace and contype='c'),
  'triggers', (select json_agg(json_build_object('tbl', t.tgrelid::regclass::text, 'name', t.tgname) order by t.tgrelid::regclass::text, t.tgname)
               from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace
               where n.nspname='public' and not t.tgisinternal),
  'secdef', (select json_agg(proname order by proname) from pg_proc where pronamespace='public'::regnamespace and prosecdef)
) as snapshot;
```

**Assertions (rød = hele kjøringen eskalerer, aldri «tomt = OK» — håndheves både
av Actions-jobben og i interaktiv kjøring):**

- Kjernetabellene `games`, `scores`, `users`, `game_players` finnes, har
  `rls=true` og `policies > 0`.
- Tabell-antall ≥ 30 (guard mot å ha truffet feil skjema/prosjekt).
- **Idempotens:** kjør spørringen to ganger mot prod — data-identisk (kanonisk,
  nøkkel-sortert; `json_object_agg` er uordnet, så byte-rekkefølge sammenlignes ikke).

Regenerer så den markør-avgrensede seksjonen i `docs/schema-ground-truth.md`
(mellom `GENERERT-SEKSJON-START/-SLUTT`) fra prod-resultatet. Actions-jobben gjør
dette deterministisk (sortert, flate lister) og åpner en docs-PR ved diff;
interaktive økter kan regenerere manuelt i samme format. Prod↔staging-avvik →
eget issue per avvik (ikke docs-fiks — skjema-avvik er DB-arbeid); Actions-jobben
filer et dedupet issue automatisk for avvik utover det kjente (`rls_auto_enable`).
CHECK-regler sammenlignes per regel (tabell, navn og md5 av definisjonen), ikke bare
på total: «kun i prod», «kun i staging» eller «ulik definisjon». Finnes det allerede
et åpent avvik-issue og lista er en annen enn den sist meldte, legger jobben den nye
lista som kommentar. Snapshots uten `checks` faller tilbake til `CHECK-total`.

## Steg 2 — Claims-manifest

Verifiser hver påstand med kommandoen; avvik → fiks i docs-PR-en. Manifestet
utvides når nye målbare claims dukker opp i styringsdokumentene.

| # | Påstand (hjem) | Bevis-kommando | Sist verifisert |
|---|---|---|---|
| C1 | CLAUDE.md → Datamodell: tabell-antall og peker til generert seksjon | Steg 1-spørringen (`tables_total`) | 2026-11-30 (**drift fikset:** CLAUDE.md sa 50 tabeller målt 2026-11-22; generert seksjon (dok-skjema-kjøring #23, 2026-11-29) viser **53** tabeller → CLAUDE.md oppdatert til 53 / 2026-11-29) |
| C2 | CLAUDE.md → Scoring: tall-løs formulering + fasit-kommando | `npx vitest run lib/scoring` | 2026-11-30 (grønt: 61 filer / 1895 tester; CLAUDE.md-formuleringen fortsatt tall-løs) |
| C3 | docs/collaboration.md → Samarbeidsmodell: SQL-tilgang beskriver MCP + staging-først + prod-luke | grep «Supabase MCP» CLAUDE.md docs/collaboration.md; `.claude/hooks/mcp-guard.sh` finnes | 2026-11-30 (2 treff «Supabase MCP» — 1 i CLAUDE.md, 1 i collaboration.md; mcp-guard.sh finnes) |
| C4 | forge-workflow.md: primær kontrakt-søkemetode er per-issue-iterasjon | `gh search issues ... in:comments` returnerer tomt (kjent); per-issue `gh api .../comments` virker | 2026-11-30 (doc-innhold uendret, `forge-workflow.md:11`; gh-quirk ikke re-testbar fra sky — ingen `gh` CLI i routine-miljøet) |
| C5 | schema-ground-truth.md: generert seksjon < 15 dager gammel | dato i seksjons-headeren vs `date -u` | 2026-11-30 (seksjon målt 2026-11-29 = 1 dag) |
| C6 | docs/test-discipline.md-terskler vs pre-commit-hook: kjent tre-tall-avvik (3/5/10) er ENTEN uendret ELLER løst per eierbeslutning | grep toContain i begge filer | 2026-11-30 (3/>5/>10-trapp konsistent; hook warner `-gt 10` på `.githooks/pre-commit:97`) |
| C7 | Levende styringsdokumenter (CLAUDE.md, AGENTS.md, docs/user-flows.md, docs/test-discipline.md, docs/agent-discipline/, docs/loops/ — men IKKE `docs/loops/logg/`, som er #1110-tavlas månedsarkiv) siterer kun fil-stier som finnes | `node scripts/check-doc-paths.mjs` (skanneren eier dokumentlista og filtrerings-reglene, #1554; historiske dokumenter — `docs/plans/`, `docs/audits/`, `docs/superpowers/specs/`, CHANGELOG — er punkt-i-tid-arkiv og skannes IKKE; `.forge/` er ute av repoet siden #1931) | 2026-11-30 (**drift fikset:** 1 brutt sti — `docs/user-flows.md` siterte `components/moderation/ReportOrBlockSheet.tsx`, fila bor i `native/app/src/components/moderation/` → rettet; etter fiks: `sjekket 334, brutt 0, gitignorert 6`) |
| C8 | docs/pr-workflow.md → Branch + PR-flyt: hook-inventaret beskriver hva vaktene faktisk gjør | grep `emit_deny`/`emit_ask` i `.claude/hooks/bash-guard.sh`; grep main-vakt i `.githooks/pre-push`; grep `Refs` i `.githooks/commit-msg` | 2026-11-30 (`pr-workflow.md:7` samsvarer: pre-push blokkerer main ✓, commit-msg krever `Refs #N` ✓, `--no-verify` +`--squash` = DENY ✓, `--force`/`-f` = DENY (`emit_deny "force-push"`, `bash-guard.sh:729`) ✓) |
| C9 | CLAUDE.md → intro + hosting: «over 20 spillemodi» og Vercel-region `arn1` | tell medlemmer i `GameMode`-unionen (`lib/scoring/modes/types.ts`); `grep regions vercel.json` | 2026-11-30 (22 modi → «over 20» ✓; `vercel.json:3` = `["arn1"]` ✓) |

## Steg 3 — Memory-drift-flagg (best effort — kun lokale kjøringer)

Agent-memoryen ligger på eierens maskin
(`~/.claude/projects/-Users-jdl-Dokumenter-GitHub-golf-app/memory/`) og finnes
IKKE i sky-kloner. **Dokumentert SKIP-utfall (#1115):** finnes ikke katalogen,
noter «steg 3 hoppet over (cloud — memory er lokal)» i heartbeaten og gå
videre — det er forventet, ikke en feil. Memory-drift dekkes da av interaktive
økter og consolidate-memory-skillet; funn derfra mates inn i claims-manifestet
som alt annet.

Når katalogen finnes (lokal kjøring): grep for «out of date», «stale»,
«utdatert», «drift». Hvert treff som peker på et repo-dokument → verifiser og
ta fiksen med i docs-PR-en. Memory-filene selv røres ikke av loopen.

## Steg 4 — Lever

1. Én docs-PR («docs: dok-avstemmeren <dato>») med alle fakta-fikser + regenerert
   seksjon. Bevis-kommando i hver commit-body.
2. Issues for: skjema-avvik prod↔staging, regel-avvik (eierbeslutning),
   uverifiserbare claims. Alltid med milestone (9 = Backlog hvis ingen passer).
3. Ingen funn → én linje («alt avstemt») — det er suksess.
4. **Heartbeat (ALLTID):** avslutt hver kjøring med én kommentar på det pinnede
   Loop-drift-issuet **#1110**: `📋 Dok-avstemmeren <dato>: <utfall>` (docs-PR
   åpnet / alt avstemt / fikk ikke verifisert). Morgenbriefen bruker den som
   liveness-signal.
