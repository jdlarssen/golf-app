#!/usr/bin/env node
/**
 * Provisjonerer review-kontoen for én butikk (#1284, #2561) med demo-data, så
 * revieweren ser kjernen i appen uten å sette opp noe selv.
 *
 *   REVIEW_ACCOUNT_EMAIL=… REVIEW_ACCOUNT_PASSWORD=… \
 *     node scripts/provision-review-account.mjs [--env staging|prod] [--store apple|google] [--rotate-password] [--vis]
 *
 * Default er staging. `--env prod` må skrives eksplisitt, og skriptet printer
 * hvilken Supabase-URL det skriver til FØR første skriv.
 *
 * Én konto per butikk (#2561). Apple-revieweren skal kunne slette kontoen sin
 * (5.1.1(v)), mens Google krever at innloggingen virker til enhver tid, og de
 * to vurderingene kan gå samtidig. `--store` (default `apple`) velger kontoens
 * env-variabler og demo-rundene: `apple` leser `REVIEW_ACCOUNT_EMAIL` og
 * `REVIEW_ACCOUNT_PASSWORD` og bruker «Demo Round — Tørny» og «Demo Scramble —
 * Tørny», `google` leser `REVIEW_ACCOUNT_EMAIL_GOOGLE` og
 * `REVIEW_ACCOUNT_PASSWORD_GOOGLE` og bruker egne runder. Hver butikk får to
 * runder: stableford og en Texas scramble med «Hvem sitt utslag» (#2561), og en
 * liga («Demo League …») med en åpen runde der kontoen er medlem (#2561).
 * Egne variabler og egne runder er poenget: en kjøring for den ene butikken
 * roterer aldri passordet til den andre og feier aldri dens rosterrader,
 * scores eller utslag.
 *
 * #3019 (Apple 1.2): stableford-runden har også demo-spilleren Sam Parker, en
 * ekte konto uten passord (gjester kan ikke blokkeres), som er venn med
 * review-kontoen. Hver kjøring sletter review-kontoens blokkeringer og
 * vilkårs-svar og lager vennskapet på nytt, så neste reviewer møter
 * vilkårsspørsmålet og kan blokkere ham.
 *
 * #3041: sletter også det kontoen har laget selv, og stopper før første skriv hvis andre
 * er med (review-account-cleanup.mjs). `--vis` viser lista og endrer ingenting.
 * Kontoen og passordet ligger ALDRI i repoet: begge leses fra prosess-env, og
 * passordet skrives aldri til logg. Se docs/native/app-store-review-konto.md.
 *
 * Idempotent — kjør så mange ganger du vil. Andre kjøring finner alt som
 * finnes og resetter demo-spillet til kjent tilstand («frisk demo før hver
 * innsending»). Passordet til en konto som finnes, beholdes (#2561): det står i
 * App Store Connect eller Play Console, og en tilbakestilling skal ikke gjøre det
 * ugyldig der. `--rotate-password` setter det nye passordet fra miljøet. Lages
 * kontoen på nytt (revieweren slettet den), får den passordet fra miljøet, så
 * miljøet må alltid ha passordet som står i butikken.
 *
 * Kjøringen tåler også at revieweren har SLETTET kontoen sin — det skal gå an
 * (App Store 5.1.1(v), #1909). Derfor er det ADMIN-kontoen som står som
 * arrangør av demo-runden, ikke review-kontoen: runden overlever slettingen,
 * og en ny kjøring lager kontoen på nytt, rydder bort den anonymiserte raden i
 * rosteret og seeder demoen om igjen. Finnes det flere (eller ingen)
 * admin-kontoer, må REVIEW_DEMO_ORGANIZER_EMAIL peke ut arrangøren.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createClient } from '@supabase/supabase-js';
import { cleanupLines, deleteOwned, loadCleanup, ok, turnOffRareShots } from './review-account-cleanup.mjs';

const PROD_ENV = '.env.local';
const STAGING_ENV = '.env.staging.local';

// The whole host must match — a ref somewhere in the URL is not enough. The refs
// are copies of lib/supabaseTarget.ts (plain JS cannot import it);
// tests/supabaseTarget.test.ts locks them together.
const PROD_REF = 'glofubopddkjhymcbaph';
const STAGING_REF = 'snwmueecmfqqdurxedxv';

/** Stops before the first call when an env file points at the wrong project. */
function assertTarget(env, file, expectedRef, role) {
  const url = env.NEXT_PUBLIC_SUPABASE_URL ?? '';
  let host = '';
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    // empty host → refused below
  }
  if (host !== `${expectedRef}.supabase.co`) {
    throw new Error(
      `${file} peker ikke på ${role} (${expectedRef}) — avbryter før noe leses eller skrives. Fikk «${host || url || 'tom URL'}».`,
    );
  }
}

/** Runbookens krav (steg 1 genererer 28 tegn). Porten under er fail-closed. */
const MIN_PASSWORD_LENGTH = 24;

/**
 * Kontoen og demo-runden per butikk. Rundenavnet er gjenkjennbart, så
 * gjenkjøringer finner spillet igjen, og engelsk, fordi revieweren leser det.
 */
const STORES = {
  apple: {
    name: 'apple',
    emailVar: 'REVIEW_ACCOUNT_EMAIL',
    passwordVar: 'REVIEW_ACCOUNT_PASSWORD',
    demoGameName: 'Demo Round — Tørny',
    scrambleGameName: 'Demo Scramble — Tørny',
    leagueName: 'Demo League — Tørny',
    demoPlayerEmail: 'review-demo-player@example.test',
    signIn: '/en/review-login, eller langtrykk på tittelen i appen',
  },
  google: {
    name: 'google',
    emailVar: 'REVIEW_ACCOUNT_EMAIL_GOOGLE',
    passwordVar: 'REVIEW_ACCOUNT_PASSWORD_GOOGLE',
    demoGameName: 'Demo Round (Google Play) — Tørny',
    scrambleGameName: 'Demo Scramble (Google Play) — Tørny',
    leagueName: 'Demo League (Google Play) — Tørny',
    demoPlayerEmail: 'review-demo-player-google@example.test',
    signIn: 'langtrykk på tittelen i appen',
  },
};

/** Formatet stableford-runden spilles i. Speiles av `DEMO_MODE_CONFIG`. */
const DEMO_GAME_MODE = 'stableford';

/**
 * Formatoppsettet for demo-runden (#1976).
 *
 * Skriptet skrev tidligere `{}` her. Kolonnen er `not null default '{}'::jsonb`,
 * så det så uskyldig ut — og nettsiden viste da også en helt vanlig
 * stableford-tavle, fordi motoren ruter på `games.game_mode`. Appen krevde
 * derimot `mode_config.kind`, og ga blindveien «Formatet er ikke satt opp for
 * denne runden.» uten vei videre. Nøyaktig den runden er den Apples anmelder
 * blir bedt om å åpne.
 *
 * Appen faller nå tilbake på `game_mode` som webben gjør, men den ekte
 * configen skal uansett stå: en demo-rad skal se ut som en rad veiviseren
 * ville laget. Formen er hentet fra `GameModeConfig` i
 * `lib/scoring/modes/types.ts` og fra ekte rader i prod.
 */
const DEMO_MODE_CONFIG = { kind: DEMO_GAME_MODE, team_size: 1, points_table: 'standard' };
// Fornavnet brukes i hilsener («Hi, Alex.») — må lese som et ekte navn.
const REVIEW_USER_NAME = 'Alex Reviewer';
const REVIEW_HCP_INDEX = 18;
const REVIEW_COURSE_HANDICAP = 18;

/** Gjeste-medspillere. Samme plassholder-domene som lib/games/createGuestPlayer.ts. */
const GUEST_EMAIL_DOMAIN = 'guest.tornygolf.no';
const CO_PLAYERS = [
  { name: 'Emma', hcpIndex: 8.4, courseHandicap: 10 },
  { name: 'Jonas', hcpIndex: 20.1, courseHandicap: 22 },
  { name: 'Nora', hcpIndex: 6.7, courseHandicap: 8 },
];

/**
 * #3019: én ekte medspiller per butikk, så revieweren kan prøve «Blokker»
 * (Apple 1.2). Gjestene over har ingen konto og kan ikke blokkeres. Adressen
 * står i `STORES` og er på `example.test` (RFC 2606: ingen post kommer fram), og
 * kontoen har ikke noe passord, så ingen kan logge inn som ham. Han er venn med
 * review-kontoen og spiller «Demo Round — Tørny». Navnet er oppdiktet.
 */
const DEMO_PLAYER = { name: 'Sam Parker', hcpIndex: 12.3, courseHandicap: 14 };

/**
 * Demo-tilstanden revieweren møter: medspillerne har spilt hull 1–6, kontoen
 * selv hull 1–3. Da står «fortsett på hull 4» klart, og leaderboardet har
 * ekte tall i seg. Tallene er avvik fra par per hull — par + offset gir slag.
 */
const SCORE_OFFSETS = {
  review: [0, 1, -1],
  Emma: [0, 1, 0, 2, 0, -1],
  Jonas: [1, 0, 2, 1, 0, 1],
  Nora: [0, -1, 1, 0, 1, 2],
  [DEMO_PLAYER.name]: [1, 0, 0, 1, -1, 0],
};

/**
 * Scramble-runden (#2561): Texas scramble, to lag à to spillere, med «Hvem sitt
 * utslag» slått på (`min_tee_shots`). Bilde 4 (utslagsvelgeren) og bilde 8
 * (lagtavla) i butikksettet viser en slik runde, og revieweren kan ikke lage
 * den selv i appen. Formen er den samme som veiviseren skriver
 * (`GameModeConfig`, `lib/scoring/modes/types.ts`); 25 % er 2-mannslagenes
 * standard lag-handicap. CHECK `games_min_tee_shots_valid` krever
 * `min_tee_shots × team_size ≤ 18`.
 */
const SCRAMBLE_GAME_MODE = 'texas_scramble';
const SCRAMBLE_MODE_CONFIG = {
  kind: SCRAMBLE_GAME_MODE,
  team_size: 2,
  teams_count: 2,
  team_handicap_pct: 25,
  min_tee_shots: 3,
};
/** Lag per spiller. Revieweren og Emma er lag 1, Jonas og Nora lag 2. */
const SCRAMBLE_TEAMS = { review: 1, Emma: 1, Jonas: 2, Nora: 2 };
/**
 * Lag-score per hull som avvik fra par. Lag 1 (revieweren) har spilt hull 1–3,
 * lag 2 hull 1–6, som i stableford-runden: revieweren fortsetter på hull 4.
 */
const SCRAMBLE_TEAM_OFFSETS = { 1: [-1, 0, -1], 2: [0, -1, 0, -1, 1, 0] };
/** Hvem sitt utslag laget brukte per spilt hull. Hver spiller får minst ett. */
const SCRAMBLE_TEE_SHOTS = {
  1: ['review', 'Emma', 'review'],
  2: ['Jonas', 'Nora', 'Jonas', 'Nora', 'Nora', 'Jonas'],
};

/** Rundene hver review-konto får: stableford (den opprinnelige) og scramble. */
function demoRounds(store) {
  return [
    {
      name: store.demoGameName,
      mode: DEMO_GAME_MODE,
      modeConfig: DEMO_MODE_CONFIG,
      guests: CO_PLAYERS,
      // #3019: demo-spilleren revieweren kan blokkere, bare i denne runden.
      demoPlayer: true,
      teams: null,
      scoreOffsets: SCORE_OFFSETS,
      teeShots: null,
    },
    {
      name: store.scrambleGameName,
      mode: SCRAMBLE_GAME_MODE,
      modeConfig: SCRAMBLE_MODE_CONFIG,
      guests: CO_PLAYERS,
      demoPlayer: false,
      teams: SCRAMBLE_TEAMS,
      scoreOffsets: SCRAMBLE_TEAM_OFFSETS,
      teeShots: SCRAMBLE_TEE_SHOTS,
    },
  ];
}

/**
 * Ligaen (#2561): en vanlig slagspill-liga (ikke simulator) der review-kontoen og
 * de tre gjestene er med, så revieweren ser sesongtabellen, den åpne runden og
 * «Start round» i appen. Butikkteksten lover ligaen, og revieweren kan ikke
 * lage en selv: ligaer settes opp på nettsiden av en admin. En vanlig liga
 * trenger to spillere i flighten, derfor er Emma, Jonas og Nora med.
 *
 * Runde 1 er åpen i hele vurderingen (fra i går til om 90 dager), runde 2 ligger
 * etter, så rundelisten har mer enn ett kort. Vinduet regnes ut på nytt ved hver
 * kjøring, så en «frisk demo før hver innsending» aldri har en utløpt runde.
 * Tabellen er tom til noen har levert en runde, og appen har en egen tomtilstand
 * for det; skriptet seeder ingen ferdige flights.
 */
const DAY_MS = 86_400_000;
const LEAGUE_ROUNDS = [
  { sequence: 1, label: 'Round 1', opensInDays: -1, closesInDays: 90 },
  { sequence: 2, label: 'Round 2', opensInDays: 90, closesInDays: 120 },
];

/** Minimal dotenv-leser — vi trenger bare URL + service-role-nøkkelen. */
function loadEnv(file) {
  let raw;
  try {
    raw = readFileSync(resolve(process.cwd(), file), 'utf8');
  } catch {
    throw new Error(
      `Fant ikke ${file} i ${process.cwd()} — kjør skriptet fra rota av worktreet.`,
    );
  }
  const out = {};
  for (const line of raw.split('\n')) {
    if (line.trim().startsWith('#')) continue;
    const m = /^\s*([A-Za-z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (!m) continue;
    let value = m[2];
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    out[m[1]] = value;
  }
  return out;
}

function client(env, label) {
  const url = env.NEXT_PUBLIC_SUPABASE_URL;
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    throw new Error(
      `${label}: mangler NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY`,
    );
  }
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/**
 * Lik JSON uavhengig av nøkkelrekkefølge. Postgres lagrer `jsonb` i sin egen
 * nøkkelrekkefølge (kortere nøkler først), så `JSON.stringify` på det som leses
 * tilbake, er aldri lik det vi skrev inn for en config med flere nøkler.
 */
function sameJson(a, b) {
  const canonical = (value) =>
    JSON.stringify(value, (_key, v) =>
      v && typeof v === 'object' && !Array.isArray(v)
        ? Object.fromEntries(Object.entries(v).sort(([x], [y]) => (x < y ? -1 : x > y ? 1 : 0)))
        : v,
    );
  return canonical(a) === canonical(b);
}

/**
 * E-postadresse til utskrift: bare domenet. Repoet er offentlig, og utskriften
 * fra en prod-kjøring kan havne i en PR-kommentar eller et issue.
 */
function maskEmail(address) {
  const at = String(address ?? '').lastIndexOf('@');
  return at < 0 ? '(ingen adresse)' : `***@${address.slice(at + 1)}`;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const nowIso = () => new Date().toISOString();

/**
 * Poll på `public.users`-raden triggeren `on_auth_user_created` lager. Samme
 * 5 × 200 ms som `createGuestUser` (lib/games/createGuestPlayer.ts) — raden
 * finnes normalt umiddelbart, pollingen absorberer replikerings-lag.
 */
async function waitForUsersRow(db, userId) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const rows = ok(
      'les users',
      await db.from('users').select('id').eq('id', userId),
    );
    if (rows.length > 0) return true;
    await sleep(200);
  }
  return false;
}

/**
 * Oppdater `public.users` og BEKREFT at én rad ble truffet. PostgREST svarer
 * `error == null` på en update som ikke traff noe (AGENTS.md trap 2), så
 * `.select('id')` + radtelling er det eneste ekte suksess-signalet.
 */
async function updateUserRow(db, userId, patch, label) {
  const rows = ok(label, await db.from('users').update(patch).eq('id', userId).select('id'));
  if (rows.length !== 1) {
    throw new Error(`${label}: traff ${rows.length} rader, forventet 1`);
  }
}

/** Finn auth-brukeren for adressen. `public.users` først, så GoTrue-paging. */
async function findAuthUserId(db, email) {
  // `ilike` tolker `%` og `_` som jokertegn, og begge er lovlige i en e-post
  // (`a_b@x.no` ville matchet `aXb@x.no`). Vi henter derfor kandidatene og
  // filtrerer på eksakt likhet i JS, slik `resolveOrganizer` gjør — treffet her
  // får skrevet navn, hcp og `deleted_at: null`, så feil bruker er dyrt.
  const rows = ok(
    'slå opp users på e-post',
    await db.from('users').select('id, email').ilike('email', email).limit(20),
  );
  const exact = rows.filter(
    (r) => (r.email ?? '').toLowerCase() === email.toLowerCase(),
  );
  if (exact.length > 0) return exact[0].id;

  // Fallback: auth-raden kan finnes uten users-rad (avbrutt tidligere kjøring).
  for (let page = 1; page <= 10; page++) {
    const { data, error } = await db.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw new Error(`listUsers: ${error.message}`);
    const users = data?.users ?? [];
    const hit = users.find(
      (u) => (u.email ?? '').toLowerCase() === email.toLowerCase(),
    );
    if (hit) return hit.id;
    if (users.length < 200) break;
  }
  return null;
}

/** Opprett en gjeste-medspiller: auth-bruker → users-rad → profilfelt. */
async function createGuest(db, profile) {
  const placeholderEmail = `gjest+${crypto.randomUUID()}@${GUEST_EMAIL_DOMAIN}`;
  const { data, error } = await db.auth.admin.createUser({
    email: placeholderEmail,
    email_confirm: true,
  });
  if (error || !data?.user) {
    throw new Error(`createUser (gjest ${profile.name}): ${error?.message ?? 'ingen bruker'}`);
  }
  const userId = data.user.id;

  if (!(await waitForUsersRow(db, userId))) {
    throw new Error(`users-raden for gjest ${profile.name} dukket aldri opp`);
  }
  const stamp = nowIso();
  await updateUserRow(
    db,
    userId,
    {
      name: profile.name,
      hcp_index: profile.hcpIndex,
      handicap_updated_at: stamp,
      profile_completed_at: stamp,
      gender: 'mens',
      level: 'normal',
      is_guest: true,
    },
    `oppdater gjesteprofil ${profile.name}`,
  );
  return userId;
}

/**
 * Finn arrangøren for demo-runden: admin-kontoen, ikke review-kontoen.
 *
 * Hvorfor det er sånn: revieweren skal kunne slette kontoen sin, og sperren i
 * `lib/users/deleteAccount.ts` stopper den som arrangerer noe som ikke er
 * avsluttet. Eide review-kontoen demo-runden, ville sperren vært permanent —
 * nøyaktig omveien Apple avviser. Som deltaker slipper revieweren alltid
 * gjennom, og runden blir stående når kontoen forsvinner.
 *
 * Nøyaktig én admin → den brukes. Ingen eller flere → skriptet nekter å gjette,
 * og REVIEW_DEMO_ORGANIZER_EMAIL må si hvem det er. Er env-varen satt, vinner
 * den uansett: en adresse noen har skrevet inn skal aldri bli stille ignorert.
 */
/**
 * #3019: demo-spilleren (`DEMO_PLAYER`), funnet på adressen eller laget uten
 * passord. Profilen settes hver gang, så en reviewer som har endret noe, får
 * den tilbake. Er kontoen slettet, er adressen skrubbet, og en ny lages.
 */
async function ensureDemoPlayer(db, store) {
  let userId = await findAuthUserId(db, store.demoPlayerEmail);
  if (!userId) {
    const { data, error } = await db.auth.admin.createUser({
      email: store.demoPlayerEmail,
      email_confirm: true,
    });
    if (error || !data?.user) {
      throw new Error(`createUser (demo-spilleren): ${error?.message ?? 'ingen bruker'}`);
    }
    userId = data.user.id;
  }
  if (!(await waitForUsersRow(db, userId))) {
    throw new Error('users-raden for demo-spilleren dukket aldri opp');
  }
  const stamp = nowIso();
  await updateUserRow(
    db,
    userId,
    {
      name: DEMO_PLAYER.name,
      hcp_index: DEMO_PLAYER.hcpIndex,
      handicap_updated_at: stamp,
      profile_completed_at: stamp,
      gender: 'mens',
      level: 'normal',
      locale: 'en',
      is_guest: false,
      deleted_at: null,
    },
    'oppdater demo-spilleren',
  );
  return userId;
}

/**
 * #3019: et godtatt vennskap mellom to kontoer, uansett hvem som spurte. En
 * blokkering fjerner vennskapet (trigger i 0259), så dette kjøres etter at
 * blokkeringene er slettet: sperren `guard_friendships_block` ville ellers sagt nei.
 */
async function ensureFriendship(db, a, b) {
  const rows = ok(
    'les vennskapet',
    await db
      .from('friendships')
      .select('id, status')
      .or(`and(requester_id.eq.${a},addressee_id.eq.${b}),and(requester_id.eq.${b},addressee_id.eq.${a})`),
  );
  if (rows.some((r) => r.status === 'accepted')) return 'fantes';
  const stamp = nowIso();
  if (rows.length > 0) {
    const updated = ok(
      'godta vennskapet',
      await db
        .from('friendships')
        .update({ status: 'accepted', responded_at: stamp })
        .eq('id', rows[0].id)
        .select('id'),
    );
    if (updated.length !== 1) throw new Error(`godta vennskapet: traff ${updated.length} rader, forventet 1`);
    return 'godtatt';
  }
  const inserted = ok(
    'lag vennskapet',
    await db
      .from('friendships')
      .insert({ requester_id: b, addressee_id: a, status: 'accepted', responded_at: stamp })
      .select('id'),
  );
  if (inserted.length !== 1) throw new Error(`lag vennskapet: traff ${inserted.length} rader, forventet 1`);
  return 'laget';
}

async function resolveOrganizer(db, store) {
  const override = (process.env.REVIEW_DEMO_ORGANIZER_EMAIL ?? '').trim().toLowerCase();
  if (override) {
    // `ilike` fanger store/små bokstaver, men behandler `%` og `_` som
    // jokertegn — og `_` er lovlig i en e-postadresse. Derfor filtreres treffene
    // på eksakt likhet etterpå: aldri feil arrangør på grunn av et mønster.
    const candidates = ok(
      'slå opp arrangør på e-post',
      await db.from('users').select('id, name, email').ilike('email', override).limit(10),
    );
    const rows = candidates.filter((u) => (u.email ?? '').toLowerCase() === override);
    if (rows.length === 0) {
      throw new Error(
        `REVIEW_DEMO_ORGANIZER_EMAIL peker på «${maskEmail(override)}», men ingen bruker i dette miljøet har den adressen.`,
      );
    }
    if (rows.length > 1) {
      throw new Error(
        `REVIEW_DEMO_ORGANIZER_EMAIL «${maskEmail(override)}» treffer ${rows.length} brukere — adressen må være entydig.`,
      );
    }
    return { ...rows[0], source: 'REVIEW_DEMO_ORGANIZER_EMAIL' };
  }

  const admins = ok(
    'slå opp admin-kontoer',
    await db.from('users').select('id, name, email').eq('is_admin', true),
  );
  if (admins.length === 1) {
    return { ...admins[0], source: 'users.is_admin' };
  }

  const why =
    admins.length === 0
      ? 'Fant ingen admin-konto (users.is_admin = true) som kan stå som arrangør for demo-runden.'
      : `Fant ${admins.length} admin-kontoer — skriptet gjetter ikke på hvem som skal arrangere demo-runden.`;
  throw new Error(
    `${why}\n` +
      '  Sett REVIEW_DEMO_ORGANIZER_EMAIL til e-postadressen til den som skal stå som\n' +
      '  arrangør, og kjør på nytt:\n' +
      `    REVIEW_DEMO_ORGANIZER_EMAIL=… ${store.emailVar}=… ${store.passwordVar}=… \\\n` +
      `      node scripts/provision-review-account.mjs --store ${store.name}`,
  );
}

/**
 * Node 22+ kreves: `supabase-js` bruker den innebygde WebSocket-en, som kom i
 * Node 22. På Node 20 stopper kjøringen uansett — men da med bibliotekets egen
 * WebSocket-feil, og den leser ikke som «feil Node-versjon» for den som ikke
 * kjenner stacken. Sjekken står først i main() så beskjeden kommer på norsk,
 * før alt annet.
 */
function requireNode22() {
  const major = Number(process.versions.node.split('.')[0]);
  if (Number.isFinite(major) && major < 22) {
    throw new Error(
      `Node ${process.versions.node} er for gammel — skriptet krever Node 22 eller nyere.\n` +
        '  Kjør dette først, i samme terminalvindu:\n' +
        '    source ~/.nvm/nvm.sh && nvm use 22',
    );
  }
}

/**
 * Plassholdere som har sneket seg inn fra en kopiert instruksjon. Sjekkes
 * uavhengig av lengde: `<et-langt-plassholder-passord>` er langt nok til å
 * passere lengdekravet og likevel helt feil.
 */
const PASSWORD_PLACEHOLDERS = [
  '…',
  '...',
  '<passord>',
  '<passordet>',
  '<passordet-fra-steg-1>',
  'passord',
  'password',
  'paste_her',
  'lim_inn_her',
  'changeme',
];

/** Runbookens steg 1 — samme kommando, så beskjeden er kopier-lim-klar. */
const PASSWORD_GENERATOR_HINT =
  '  Lag et ekte passord med kommandoen fra steg 1 i\n' +
  '  docs/native/app-store-review-konto.md:\n' +
  "    LC_ALL=C tr -dc 'A-Za-z0-9!@#%^&*-_' < /dev/urandom | head -c 28; echo";

/**
 * Passord-porten. Fail-closed (#1989): den advarte tidligere og skrev likevel.
 *
 * Sikkerhetsmodellen i runbooken sier det selv — appen har ingen adresse-port,
 * inngangen kaller `/auth/v1/token?grant_type=password` rett fram, og
 * passordstyrken er den bærende sperren. Da kan ikke et for kort passord være
 * en advarsel midt i en lang logg; den blir ikke lest.
 */
function assertStrongPassword(password, passwordVar) {
  const bare = password.trim().toLowerCase();
  if (PASSWORD_PLACEHOLDERS.includes(bare)) {
    throw new Error(
      `${passwordVar} ser ut som en plassholder («${password.trim()}»), ikke et passord.\n` +
        PASSWORD_GENERATOR_HINT,
    );
  }
  if (password.length < MIN_PASSWORD_LENGTH) {
    throw new Error(
      `${passwordVar} er ${password.length} tegn. Runbooken ber om minst ${MIN_PASSWORD_LENGTH} — ` +
        'denne kontoen er den ene som kan angripes utenfra.\n' +
        PASSWORD_GENERATOR_HINT,
    );
  }
}

async function main() {
  requireNode22();

  // ------------------------------------------------------------- argumenter
  const args = process.argv.slice(2);
  let target = 'staging';
  let storeName = 'apple';
  let rotatePassword = false;
  let showOnly = false;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--env') {
      target = args[i + 1];
      i++;
    } else if (args[i].startsWith('--env=')) {
      target = args[i].slice('--env='.length);
    } else if (args[i] === '--store') {
      storeName = args[i + 1];
      i++;
    } else if (args[i].startsWith('--store=')) {
      storeName = args[i].slice('--store='.length);
    } else if (args[i] === '--rotate-password') {
      rotatePassword = true;
    } else if (args[i] === '--vis') {
      showOnly = true;
    } else {
      throw new Error(
        `Ukjent argument: ${args[i]} (bruk --env staging|prod, --store apple|google og eventuelt --rotate-password eller --vis)`,
      );
    }
  }
  if (target !== 'staging' && target !== 'prod') {
    throw new Error(`--env må være staging eller prod (fikk «${target ?? ''}»)`);
  }
  const store = Object.hasOwn(STORES, storeName ?? '') ? STORES[storeName] : null;
  if (!store) {
    throw new Error(`--store må være apple eller google (fikk «${storeName ?? ''}»)`);
  }

  const email = (process.env[store.emailVar] ?? '').trim().toLowerCase();
  const password = process.env[store.passwordVar] ?? '';
  if (!email || (!password && !showOnly)) {
    throw new Error(
      `${store.emailVar} og ${store.passwordVar} må settes i miljøet.\n` +
        `  ${store.emailVar}=… ${store.passwordVar}=… node scripts/provision-review-account.mjs --store ${storeName}`,
    );
  }
  if (!showOnly) assertStrongPassword(password, store.passwordVar);
  // To butikker, to kontoer: samme adresse ville rotert den andre butikkens
  // passord og slått sammen to vurderinger som kan gå samtidig.
  const otherStore = storeName === 'apple' ? STORES.google : STORES.apple;
  const otherEmail = (process.env[otherStore.emailVar] ?? '').trim().toLowerCase();
  if (otherEmail && otherEmail === email) {
    throw new Error(
      `${store.emailVar} og ${otherStore.emailVar} er samme adresse. Hver butikk skal ha sin egen review-konto.`,
    );
  }
  if (!otherEmail) {
    // Første oppsett av den ene butikken før den andre finnes, er lovlig, men da
    // kan ikke vakta over sjekke noe. Si det, så det ikke ser ut som en sjekk.
    console.warn(
      `⚠ ${otherStore.emailVar} er ikke satt, så skriptet kan ikke sjekke at de to butikkene har ulik adresse.`,
    );
  }

  const envFile = target === 'prod' ? PROD_ENV : STAGING_ENV;
  const env = loadEnv(envFile);

  // Målvakt: env-fila må peke på nøyaktig det prosjektet --env sier. En
  // .env.staging.local som peker på prod (eller omvendt) stoppes FØR noe skrives,
  // også på en maskin som mangler den andre fila.
  if (target === 'prod') assertTarget(env, envFile, PROD_REF, 'prod');
  else assertTarget(env, envFile, STAGING_REF, 'staging');

  const db = client(env, envFile);

  console.log(`Miljø:        ${target}  (${envFile})`);
  console.log(`Butikk:       ${storeName}  (demo-rundene «${store.demoGameName}» og «${store.scrambleGameName}», ligaen «${store.leagueName}»)`);
  console.log(`${showOnly ? 'Leser fra:   ' : 'Skriver til: '} ${env.NEXT_PUBLIC_SUPABASE_URL}`);
  console.log(`Konto:        ${maskEmail(email)}`);

  // Arrangøren løses FØR første skriv — mangler den, skal ingenting være
  // halvveis gjort når skriptet stopper.
  const organizer = await resolveOrganizer(db, store);
  const organizerLabel = `${organizer.name ?? '(uten navn)'} <${maskEmail(organizer.email)}>`;
  console.log(`Arrangør:     ${organizerLabel}  [${organizer.source}]`);
  if (target === 'prod' && !showOnly) {
    console.log('⚠️  PRODUKSJON — dette skriver til den ekte databasen.');
  }
  console.log('');

  // ------- 0. det kontrolløren har laget selv (#3041), lest før første skriv
  let reviewUserId = await findAuthUserId(db, email);
  const cleanup = reviewUserId
    ? await loadCleanup(db, {
        reviewUserId,
        demoPlayerId: await findAuthUserId(db, store.demoPlayerEmail),
        organizerId: organizer.id,
        demoNames: [store.demoGameName, store.scrambleGameName, store.leagueName],
      })
    : null;
  for (const line of cleanup ? cleanupLines(cleanup) : ['Kontoen finnes ikke ennå.']) console.log(`0. ${line}`);
  if (showOnly) return;
  if (cleanup?.plan.stops.length) throw new Error('Stoppet før noe ble skrevet. Rydd radene over for hånd.');

  // ------------------------------------------------------- 1. auth-brukeren
  let created = false;
  if (reviewUserId) {
    const { error } = await db.auth.admin.updateUserById(
      reviewUserId,
      rotatePassword ? { password, email_confirm: true } : { email_confirm: true },
    );
    if (error) throw new Error(`updateUserById: ${error.message}`);
    console.log(
      rotatePassword
        ? '1. Auth-bruker fantes — passordet er byttet (--rotate-password). Lim det nye inn i butikken.'
        : '1. Auth-bruker fantes — passordet er beholdt.',
    );
  } else {
    const { data, error } = await db.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
    });
    if (error || !data?.user) {
      throw new Error(`createUser: ${error?.message ?? 'ingen bruker'}`);
    }
    reviewUserId = data.user.id;
    created = true;
    console.log('1. Auth-bruker opprettet.');
  }

  // ---------------------------------------------------------- 2. profilrad
  if (!(await waitForUsersRow(db, reviewUserId))) {
    throw new Error('users-raden for review-kontoen dukket aldri opp');
  }
  const stamp = nowIso();
  await updateUserRow(
    db,
    reviewUserId,
    {
      name: REVIEW_USER_NAME,
      hcp_index: REVIEW_HCP_INDEX,
      handicap_updated_at: stamp,
      profile_completed_at: stamp,
      gender: 'mens',
      level: 'normal',
      // Engelsk UI: revieweren leser ikke norsk.
      locale: 'en',
      is_guest: false,
      // Nulles fordi en tidligere reviewer kan ha rukket å slette seg. Det kan
      // bare treffe raden vi nettopp har identifisert SOM review-kontoen: en
      // fullført sletting obfuskerer adressen i både public.users (scrubben i
      // anonymize_user) og GoTrue (soft delete), så oppslaget over finner
      // ingenting og vi havner i createUser-grenen med en fersk rad i stedet.
      deleted_at: null,
    },
    'oppdater review-profil',
  );
  console.log(`2. Profil satt (${REVIEW_USER_NAME}, hcp ${REVIEW_HCP_INDEX}, locale en).`);

  // ------------------------------------------------- 2b. AI-spørsmålet (#2561)
  // Revieweren skal møte spørsmålet om AI-tekster ved første innlogging (App
  // Review 5.1.2(i)), så et svar fra en tidligere review slettes. Null rader er
  // ingen feil: kontoen kan være ny eller aldri ha svart.
  const consentRows = ok(
    'slett AI-svaret',
    await db.from('ai_consents').delete().eq('user_id', reviewUserId).select('user_id'),
  );
  console.log(
    consentRows.length > 0
      ? '2b. AI-svaret slettet, så revieweren får spørsmålet igjen.'
      : '2b. Ikke noe AI-svar å slette.',
  );

  // ------------------------------------ 2c–2e. blokkering og vilkår (#3019)
  // Revieweren skal møte vilkårsspørsmålet og kunne blokkere demo-spilleren
  // igjen, så det en tidligere review blokkerte og godtok, slettes. Rapportene
  // står: de er ekte rapporter admin har fått på e-post.
  const blocksGone = ok(
    'slett blokkeringene',
    await db.from('user_blocks').delete().eq('blocker_id', reviewUserId).select('blocked_id'),
  );
  console.log(`2c. ${blocksGone.length} blokkering(er) slettet.`);
  const termsGone = ok(
    'slett vilkårs-svaret',
    await db.from('terms_acceptances').delete().eq('user_id', reviewUserId).select('user_id'),
  );
  console.log(
    termsGone.length > 0
      ? '2d. Vilkårs-svaret slettet, så revieweren får spørsmålet igjen.'
      : '2d. Ikke noe vilkårs-svar å slette.',
  );
  const demoPlayerId = await ensureDemoPlayer(db, store);
  const friendship = await ensureFriendship(db, reviewUserId, demoPlayerId);
  console.log(`2e. Demo-spilleren ${DEMO_PLAYER.name} er klar; vennskapet ${friendship}.`);
  await turnOffRareShots(db, [reviewUserId, demoPlayerId]);
  if (cleanup) await deleteOwned(db, cleanup.plan, reviewUserId);
  console.log('2f. «Del sjeldne slag med alle» er av, og det kontrolløren laget selv, er slettet.');

  // ----------------------------------------------------------- 3–5. rundene
  // Hver butikk får to runder (#2561): stableford og scramble. Hver runde har
  // eget navn, så en gjenkjøring finner akkurat sine egne rader.
  const summaries = [];
  // Banen og teen til første runde. Scramble-runden bruker den samme, så en
  // kjøring aldri gir to ulike baner (og aldri en tilfeldig bane uten 18 hull).
  let shared = null;
  // Gjestene fra første runde er også ligaens medlemmer (steg 6).
  let leagueGuestIds = null;
  for (const round of demoRounds(store)) {
    const teamOf = (key) => (round.teams ? round.teams[key] : null);
    console.log(`── Runde: ${round.name} ──`);
    // -------------------------------------------------------- 3. demo-spillet
    // Oppslag på NAVN, ikke på creator: arrangøren kan ha blitt flyttet (og et
    // spill fra før #1909 står fortsatt på review-kontoen). Nyeste vinner.
    const existingGames = ok(
      'les games',
      await db
        .from('games')
        .select('id, short_id, course_id, tee_box_id, created_by, game_mode, mode_config')
        .eq('name', round.name)
        .order('created_at', { ascending: false })
        .limit(1),
    );

    let game = existingGames[0] ?? null;
    if (game) {
      // Eierskapsgard. Uten creator-filteret i oppslaget over er navnet det
      // eneste som peker ut spillet, og «Demo Round — Tørny» er ikke reservert:
      // en ekte bruker kan kalle runden sin det samme. Steg 4-5 under sletter
      // alle scores og feier rosteret, så et feiltreff er uopprettelig. Vi
      // godtar derfor bare et spill som ALT tilhører review-kontoen eller
      // arrangøren — alt annet stopper med en melding som ber om opprydding for
      // hånd, i stedet for å skrive blindt.
      if (
        game.created_by !== organizer.id &&
        game.created_by !== reviewUserId
      ) {
        throw new Error(
          `Fant et spill som heter «${round.name}» (${game.id}), men det eies ` +
            `verken av review-kontoen eller arrangøren. Skriptet rører det ikke — ` +
            `det ville slettet scorene og rosteret til noen andre. Sjekk spillet i ` +
            `databasen og rydd opp for hånd, eller gi demo-spillet et annet navn.`,
        );
      }
      console.log(`3. Demo-spillet fantes (${game.id}).`);
      if (game.created_by !== organizer.id) {
        // PostgREST svarer error == null på en update som ikke traff noe
        // (AGENTS.md trap 2) — radtellingen er det eneste ekte suksess-signalet.
        const reparented = ok(
          'flytt demo-spillet til arrangøren',
          await db
            .from('games')
            .update({ created_by: organizer.id })
            .eq('id', game.id)
            .select('id'),
        );
        if (reparented.length !== 1) {
          throw new Error(
            `flytt demo-spillet til arrangøren: traff ${reparented.length} rader, forventet 1`,
          );
        }
        game.created_by = organizer.id;
        console.log(`   Arrangør flyttet til ${organizerLabel}.`);
      }

      // Formatoppsettet repareres på gjenkjøring (#1976). Runden i prod ble
      // opprettet med `mode_config: {}` av en eldre versjon av dette skriptet,
      // og reuse-grenen ville ellers latt den stå slik for alltid — «reset før
      // hver innsending» må også rette det som var galt fra før.
      const configIsCanonical =
        game.game_mode === round.mode &&
        sameJson(game.mode_config ?? null, round.modeConfig);
      if (!configIsCanonical) {
        const repaired = ok(
          'reparer demo-spillets formatoppsett',
          await db
            .from('games')
            .update({ game_mode: round.mode, mode_config: round.modeConfig })
            .eq('id', game.id)
            .select('id'),
        );
        if (repaired.length !== 1) {
          throw new Error(
            `reparer demo-spillets formatoppsett: traff ${repaired.length} rader, forventet 1`,
          );
        }
        console.log(
          `   Formatoppsett satt: ${round.mode} ${JSON.stringify(round.modeConfig)} ` +
            `(var ${game.game_mode} ${JSON.stringify(game.mode_config)}).`,
        );
        game.game_mode = round.mode;
        game.mode_config = round.modeConfig;
      }
    } else {
      const tees = ok(
        'les tee_boxes',
        await db
          .from('tee_boxes')
          .select('id, course_id')
          .not('par_total_mens', 'is', null)
          .is('archived_at', null)
          .limit(20),
      );
      // Velg første tee hvis bane har hull registrert — uten course_holes får
      // demo-runden ingen par å regne mot.
      let picked = shared ? { id: shared.tee_box_id, course_id: shared.course_id } : null;
      for (const tee of picked ? [] : tees) {
        const holes = ok(
          'les course_holes',
          await db
            .from('course_holes')
            .select('hole_number')
            .eq('course_id', tee.course_id)
            .limit(1),
        );
        if (holes.length > 0) {
          picked = tee;
          break;
        }
      }
      if (!picked) throw new Error('Fant ingen tee_box med herre-rating og registrerte hull');

      const inserted = ok(
        'opprett demo-spill',
        await db
          .from('games')
          .insert({
            name: round.name,
            course_id: picked.course_id,
            tee_box_id: picked.id,
            game_mode: round.mode,
            mode_config: round.modeConfig,
            registration_mode: 'invite_only',
            registration_type: 'solo',
            // «draft» til alt er seedet: den siste `reset game-status` under setter
            // runden til «active». Feiler kjøringen midtveis, blir en halvferdig
            // runde aldri hovedkortet på hjem-skjermen.
            status: 'draft',
            created_by: organizer.id,
          })
          .select('id, short_id, course_id, tee_box_id, created_by'),
      );
      if (inserted.length !== 1) throw new Error('Insert av demo-spill traff 0 rader');
      game = inserted[0];
      console.log(`3. Demo-spill opprettet (${game.id}).`);
    }

    // Samme bane og tee i alle rundene, også når runden alt finnes på en annen
    // (laget før banen ble delt). Slagene og utslagene sås på nytt under, mot
    // banens par. Radtellingen er det eneste ekte suksess-signalet (trap 2).
    if (shared && (game.course_id !== shared.course_id || game.tee_box_id !== shared.tee_box_id)) {
      const moved = ok(
        'flytt runden til den delte banen',
        await db
          .from('games')
          .update({ course_id: shared.course_id, tee_box_id: shared.tee_box_id })
          .eq('id', game.id)
          .select('id'),
      );
      if (moved.length !== 1) {
        throw new Error(`flytt runden til den delte banen: traff ${moved.length} rader, forventet 1`);
      }
      game.course_id = shared.course_id;
      game.tee_box_id = shared.tee_box_id;
      console.log('   Banen og teen flyttet til samme som første runde.');
    }
    shared ??= { course_id: game.course_id, tee_box_id: game.tee_box_id };

    // ------------------------------------------------------- 4. medspillerne
    // Scorene ryddes her, før roster-radene: en rad som skal bort kan ha scores,
    // og hele settet seedes uansett på nytt i steg 5.
    ok('slett scores', await db.from('scores').delete().eq('game_id', game.id));
    // Utslagene (`team_tee_shots`) hører til samme utgangstilstand som scorene.
    ok('slett utslag', await db.from('team_tee_shots').delete().eq('game_id', game.id));

    const roster = ok(
      'les game_players',
      await db.from('game_players').select('user_id').eq('game_id', game.id),
    );
    const rosterIds = roster.map((r) => r.user_id);
    const rosterNames = new Map();
    if (rosterIds.length > 0) {
      const users = ok(
        'les roster-profiler',
        await db.from('users').select('id, name').in('id', rosterIds),
      );
      for (const u of users) rosterNames.set(u.name, u.id);
    }

    // Rydd alt som ikke er review-kontoen eller en av de tre gjestene. Har en
    // reviewer slettet seg, står den gamle raden igjen som «Slettet bruker» — og
    // en kjøring fra før #1909 kan ha lagt arrangøren i rosteret. Begge ut.
    const keepIds = [reviewUserId];
    for (const profile of round.guests) {
      const known = rosterNames.get(profile.name);
      if (known) keepIds.push(known);
    }
    if (round.demoPlayer) keepIds.push(demoPlayerId);
    const swept = ok(
      'rydd roster',
      await db
        .from('game_players')
        .delete()
        .eq('game_id', game.id)
        .not('user_id', 'in', `(${keepIds.join(',')})`)
        .select('user_id'),
    );
    if (swept.length > 0) {
      console.log(`   Fjernet ${swept.length} rad(er) som ikke hører hjemme i demo-rosteret.`);
    }

    const acceptedAt = nowIso();

    // Review-kontoens egen rad. `accepted_at` MÅ settes — uten den står kontoen
    // som «ikke bekreftet» og ser ikke ut som en ekte deltaker.
    if (rosterIds.includes(reviewUserId)) {
      ok(
        'oppdater review-roster',
        await db
          .from('game_players')
          .update({
            flight_number: teamOf('review') ?? 1,
            team_number: teamOf('review'),
            course_handicap: REVIEW_COURSE_HANDICAP,
            tee_gender: 'mens',
            accepted_at: acceptedAt,
          })
          .eq('game_id', game.id)
          .eq('user_id', reviewUserId)
          .select('user_id'),
      );
    } else {
      ok(
        'legg review-kontoen i roster',
        await db
          .from('game_players')
          .insert({
            game_id: game.id,
            user_id: reviewUserId,
            flight_number: teamOf('review') ?? 1,
            team_number: teamOf('review'),
            course_handicap: REVIEW_COURSE_HANDICAP,
            tee_gender: 'mens',
            accepted_at: acceptedAt,
          })
          .select('user_id'),
      );
    }

    const coPlayerIds = {};
    for (const profile of round.guests) {
      const existingId = rosterNames.get(profile.name);
      if (existingId) {
        coPlayerIds[profile.name] = existingId;
        ok(
          `oppdater roster ${profile.name}`,
          await db
            .from('game_players')
            .update({
              flight_number: teamOf(profile.name) ?? 1,
              team_number: teamOf(profile.name),
              course_handicap: profile.courseHandicap,
              tee_gender: 'mens',
              accepted_at: acceptedAt,
            })
            .eq('game_id', game.id)
            .eq('user_id', existingId)
            .select('user_id'),
        );
        continue;
      }
      const guestId = await createGuest(db, profile);
      coPlayerIds[profile.name] = guestId;
      const rows = ok(
        `legg ${profile.name} i roster`,
        await db
          .from('game_players')
          .insert({
            game_id: game.id,
            user_id: guestId,
            flight_number: teamOf(profile.name) ?? 1,
            team_number: teamOf(profile.name),
            course_handicap: profile.courseHandicap,
            tee_gender: 'mens',
            accepted_at: acceptedAt,
          })
          .select('user_id'),
      );
      if (rows.length !== 1) throw new Error(`Roster-insert for ${profile.name} traff 0 rader`);
    }
    leagueGuestIds ??= Object.values(coPlayerIds);

    // #3019: demo-spilleren, med egen konto, så revieweren kan blokkere ham.
    // Etter ligagjestene over: ligaen har bare gjestene.
    if (round.demoPlayer) {
      const demoRow = {
        flight_number: 1,
        team_number: null,
        course_handicap: DEMO_PLAYER.courseHandicap,
        tee_gender: 'mens',
        accepted_at: acceptedAt,
      };
      const demoRows = rosterIds.includes(demoPlayerId)
        ? ok(
            'oppdater roster demo-spilleren',
            await db
              .from('game_players')
              .update(demoRow)
              .eq('game_id', game.id)
              .eq('user_id', demoPlayerId)
              .select('user_id'),
          )
        : ok(
            'legg demo-spilleren i roster',
            await db
              .from('game_players')
              .insert({ game_id: game.id, user_id: demoPlayerId, ...demoRow })
              .select('user_id'),
          );
      if (demoRows.length !== 1) throw new Error(`Roster for demo-spilleren traff ${demoRows.length} rader`);
      coPlayerIds[DEMO_PLAYER.name] = demoPlayerId;
    }
    const rosterLabel = [...round.guests.map((p) => p.name), ...(round.demoPlayer ? [DEMO_PLAYER.name] : [])];
    console.log(`4. Roster: review-kontoen (deltaker) + ${rosterLabel.join(', ')}.`);

    // --------------------------------------------------- 5. scores + tilstand
    // Scorene ble tømt i steg 4; her legges utgangstilstanden inn igjen, uansett
    // hvor langt forrige reviewer rakk å spille.
    const holes = ok(
      'les course_holes',
      await db
        .from('course_holes')
        .select('hole_number, par_mens')
        .eq('course_id', game.course_id)
        .order('hole_number'),
    );
    const parByHole = new Map(holes.map((h) => [h.hole_number, h.par_mens]));

    const scoreRows = [];
    const stampScores = nowIso();
    const pushScores = (userId, offsets) => {
      offsets.forEach((offset, idx) => {
        const holeNumber = idx + 1;
        const par = parByHole.get(holeNumber);
        if (par == null) return;
        scoreRows.push({
          game_id: game.id,
          user_id: userId,
          hole_number: holeNumber,
          strokes: par + offset,
          // Alt er tastet av review-kontoen: gjestene har ingen innlogging, så
          // en flightkamerat fører slagene deres — som i ekte bruk.
          entered_by: reviewUserId,
          client_updated_at: stampScores,
        });
      });
    };
    const teeShotRows = [];
    const userIdOf = (key) => (key === 'review' ? reviewUserId : coPlayerIds[key]);
    if (round.teams) {
      // Lagformat (scramble): ÉN score per lag per hull, og raden eies av
      // kapteinen, lexicographically minste userId på laget. Samme regel som
      // `pickTeamCaptain` i lib/games/teamCaptain.ts, som scoringen leser radene
      // etter. Skriptet er .mjs og kan ikke importere fila.
      for (const [teamNumber, offsets] of Object.entries(round.scoreOffsets)) {
        const memberIds = Object.keys(round.teams)
          .filter((key) => round.teams[key] === Number(teamNumber))
          .map(userIdOf);
        pushScores(memberIds.reduce((min, id) => (id < min ? id : min)), offsets);
        // «Hvem sitt utslag ble brukt?»: ett utslag per spilt hull, så velgeren
        // har noe å vise og laget har noe å fylle opp mot minimum.
        (round.teeShots?.[teamNumber] ?? []).forEach((key, idx) => {
          teeShotRows.push({
            game_id: game.id,
            team_number: Number(teamNumber),
            hole_number: idx + 1,
            tee_shot_by: userIdOf(key),
            entered_by: reviewUserId,
            client_updated_at: stampScores,
          });
        });
      }
    } else {
      pushScores(reviewUserId, round.scoreOffsets.review);
      for (const profile of round.guests) {
        pushScores(coPlayerIds[profile.name], round.scoreOffsets[profile.name]);
      }
      if (round.demoPlayer) pushScores(demoPlayerId, round.scoreOffsets[DEMO_PLAYER.name]);
    }
    if (scoreRows.length > 0) {
      ok('sett demo-scores', await db.from('scores').insert(scoreRows));
    }
    if (teeShotRows.length > 0) {
      ok('sett demo-utslag', await db.from('team_tee_shots').insert(teeShotRows));
    }

    // Spillet tilbake til «pågår», og hver spiller tilbake til «ikke levert».
    ok(
      'reset game-status',
      await db
        .from('games')
        .update({
          status: 'active',
          started_at: stampScores,
          ended_at: null,
          round_report: null,
          // Stale-game-cronen (app/api/cron/stale-game-reminder) plukker aktive
          // runder som er eldre enn 24 t og aldri har fått påminnelsen. Stemplet
          // her, og aldri nullet, så demo-rundene aldri gir arrangøren en
          // påminnelse.
          organizer_stale_reminder_sent_at: stampScores,
        })
        .eq('id', game.id)
        .select('id'),
    );
    ok(
      'reset leveringer',
      await db
        .from('game_players')
        .update({
          submitted_at: null,
          approved_at: null,
          approved_by_user_id: null,
          result_summary: null,
          score_differential: null,
          deliver_reminder_sent_at: null,
          withdrawn_at: null,
          withdrawn_by_user_id: null,
        })
        .eq('game_id', game.id)
        .select('user_id'),
    );

    const finalRoster = ok(
      'tell roster',
      await db.from('game_players').select('user_id').eq('game_id', game.id),
    );
    const finalScores = ok(
      'tell scores',
      await db.from('scores').select('id').eq('game_id', game.id),
    );

    console.log('5. Scores resatt, spillet står som pågående.\n');
    summaries.push({
      gameId: game.id,
      shortId: game.short_id,
      name: round.name,
      players: finalRoster.length,
      scores: finalScores.length,
      teeShots: teeShotRows.length,
    });
  }

  // ------------------------------------------------------------- 6. ligaen
  console.log(`── Liga: ${store.leagueName} ──`);
  const leagueNow = Date.now();
  const isoAt = (days) => new Date(leagueNow + days * DAY_MS).toISOString();
  const leagueFields = {
    name: store.leagueName,
    season_start: isoAt(-7).slice(0, 10),
    season_end: isoAt(180).slice(0, 10),
    format: 'stroke',
    scoring: 'net',
    standings_model: 'total',
    missed_round_policy: 'penalty',
    penalty_kind: 'worst_plus_one',
    // Banen og teen er den samme som i demo-rundene (`shared`), og ligaen låser
    // begge, så runde 2 arver dem.
    course_scope: 'single_course_single_tee',
    course_id: shared.course_id,
    tee_box_id: shared.tee_box_id,
    is_simulator: false,
    status: 'active',
    started_at: isoAt(-7),
    finished_at: null,
    created_by: organizer.id,
  };

  // Oppslag på NAVN som for rundene, med samme eierskapsgard: stegene under
  // sletter flightene i ligaen og feier medlemslista.
  const existingLeagues = ok(
    'les leagues',
    await db
      .from('leagues')
      .select('id, created_by')
      .eq('name', store.leagueName)
      .order('created_at', { ascending: false })
      .limit(1),
  );
  let league = existingLeagues[0] ?? null;
  if (league) {
    if (league.created_by !== organizer.id && league.created_by !== reviewUserId) {
      throw new Error(
        `Fant en liga som heter «${store.leagueName}» (${league.id}), men den eies ` +
          `verken av review-kontoen eller arrangøren. Skriptet rører den ikke — ` +
          `det ville slettet flightene og medlemmene til noen andre. Sjekk ligaen i ` +
          `databasen og rydd opp for hånd, eller gi demo-ligaen et annet navn.`,
      );
    }
    const updated = ok(
      'oppdater demo-ligaen',
      await db.from('leagues').update(leagueFields).eq('id', league.id).select('id'),
    );
    if (updated.length !== 1) {
      throw new Error(`oppdater demo-ligaen: traff ${updated.length} rader, forventet 1`);
    }
    console.log(`6. Demo-ligaen fantes (${league.id}) — satt tilbake til aktiv.`);
  } else {
    const insertedLeague = ok(
      'opprett demo-liga',
      await db.from('leagues').insert(leagueFields).select('id, created_by'),
    );
    if (insertedLeague.length !== 1) throw new Error('Insert av demo-liga traff 0 rader');
    league = insertedLeague[0];
    console.log(`6. Demo-liga opprettet (${league.id}).`);
  }

  // Flightene en tidligere reviewer startet, ryddes bort før vinduene settes
  // om: rundene skal stå uten spill (en simulatorrunde låser innstillingene
  // fra første spill, og en levert flight ville fylt tabellen med review-data).
  const leagueRoundRows = ok(
    'les league_rounds',
    await db.from('league_rounds').select('id, sequence').eq('league_id', league.id),
  );
  if (leagueRoundRows.length > 0) {
    const flights = ok(
      'slett liga-flighter',
      await db
        .from('games')
        .delete()
        .in('league_round_id', leagueRoundRows.map((r) => r.id))
        .select('id'),
    );
    if (flights.length > 0) console.log(`   Fjernet ${flights.length} flight(er) fra ligaen.`);
  }

  for (const def of LEAGUE_ROUNDS) {
    const fields = {
      label: def.label,
      opens_at: isoAt(def.opensInDays),
      closes_at: isoAt(def.closesInDays),
      original_closes_at: isoAt(def.closesInDays),
      course_id: null,
      tee_box_id: null,
      window_overridden_by: null,
      window_overridden_at: null,
      sim_settings: null,
      sim_frozen_default: null,
      // Stemplet, så rundevarslene (cron) aldri pusher til review-kontoen.
      opening_notice_sent_at: isoAt(0),
      closing_reminder_sent_at: isoAt(0),
    };
    const existingRound = leagueRoundRows.find((r) => r.sequence === def.sequence);
    const rows = existingRound
      ? ok(
          `oppdater ${def.label}`,
          await db.from('league_rounds').update(fields).eq('id', existingRound.id).select('id'),
        )
      : ok(
          `opprett ${def.label}`,
          await db
            .from('league_rounds')
            .insert({ ...fields, league_id: league.id, sequence: def.sequence })
            .select('id'),
        );
    if (rows.length !== 1) {
      throw new Error(`${def.label}: traff ${rows.length} rader, forventet 1`);
    }
  }

  // Medlemmene: review-kontoen og de tre gjestene. Alt annet ut (en reviewer
  // som slettet seg, eller en deltaker fra en tidligere versjon av demoen).
  const memberIds = [reviewUserId, ...leagueGuestIds];
  const sweptMembers = ok(
    'rydd liga-medlemmer',
    await db
      .from('league_players')
      .delete()
      .eq('league_id', league.id)
      .not('user_id', 'in', `(${memberIds.join(',')})`)
      .select('user_id'),
  );
  if (sweptMembers.length > 0) {
    console.log(`   Fjernet ${sweptMembers.length} medlem(mer) som ikke hører hjemme i demoen.`);
  }
  const members = ok(
    'sett liga-medlemmer',
    await db
      .from('league_players')
      .upsert(
        memberIds.map((userId) => ({
          league_id: league.id,
          user_id: userId,
          // Bekreftet, som en deltaker som har sagt ja: ingen ventende invitasjon.
          accepted_at: nowIso(),
        })),
        { onConflict: 'league_id,user_id' },
      )
      .select('user_id'),
  );
  if (members.length !== memberIds.length) {
    throw new Error(`sett liga-medlemmer: traff ${members.length} rader, forventet ${memberIds.length}`);
  }
  console.log(
    `   Ligaen har ${LEAGUE_ROUNDS.length} runder (runde 1 åpen) og ${members.length} medlemmer.\n`,
  );
  const leagueSummary = { id: league.id, name: store.leagueName, members: members.length };

  console.log(created ? '✅ Provisjonert.' : '✅ Allerede provisjonert — resatt til frisk demo.');
  console.log(`   Liga:     ${leagueSummary.id} (${leagueSummary.name}), medlemmer: ${leagueSummary.members}`);
  for (const r of summaries) {
    console.log(`   Spill:    ${r.gameId} (${r.name})`);
    console.log(`   Kortnavn: ${r.shortId}`);
    console.log(
      `   Spillere: ${r.players}, scores: ${r.scores}` + (r.teeShots > 0 ? `, utslag: ${r.teeShots}` : ''),
    );
  }
  console.log(`   Arrangør: ${organizerLabel}`);
  console.log(`   Innlogging: ${store.signIn} (passordet står ikke her og skal ikke logges)`);
}

main().catch((err) => {
  console.error(`\n❌ ${err.message}`);
  process.exit(1);
});
