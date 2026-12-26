// native/app/src/lib/profileCopy.test.ts
// Native #1906: copyen og tallformateringen i profil-rommet.
//
// Fire jobber, samme mønster som `accountCopy.test.ts`.
//
//  1. **Ingen tekst uten setning.** Hver verdi skal være lesbar norsk — ikke
//     tom, ikke en igjenglemt `{plassholder}`.
//  2. **Paritetsport mot webben.** Alt som også står på `/profile` hentes fra
//     `messages/no.json` og sammenlignes tegn for tegn. Rettes en rad på web
//     uten at appen følger etter, blir denne rød.
//  3. **Tallformateringen kan ikke drifte fra webbens.** Appen bygger
//     handicap-strengen lokalt fordi Hermes mangler ICU. Testen kjører i node,
//     der Intl finnes, og krever at hver verdi gir NØYAKTIG det webbens
//     `formatHcpDisplay(x, 'no')` gir. Det er denne todelingen — lokal
//     implementasjon, Intl-fasit i testen — som holder de to i takt.
//  4. **Advarselen ved utlogging leser riktig for ett og for mange slag.**
//  5. **Ingen lagrings-kode uten setning.** Hver verdi i `ProfileSaveFailure`
//     skal gi en lesbar norsk linje. `tsc` sikrer at switch-en er uttømmende;
//     denne sikrer at det som kommer ut faktisk er tekst — og at de fire
//     valideringskodene sier NØYAKTIG det webbens skjema sier, siden det er
//     samme regel som avviste deg. Kartet bærer webbens nøkkel per kode, og
//     hver nøkkel under `profile.errors` må ha en kode som viser den (#1904):
//     en ny kode eller en ny web-nøkkel gir rødt til noen har tatt stilling.
//
// `ProfileSaveFailure` hentes som ren TYPE fra `data/profile.ts`. Det er
// bevisst: en verdi-import derfra ville dratt inn `../supabase`, som kaster
// uten `EXPO_PUBLIC_SUPABASE_*` — og denne suiten mocker ingenting.
import source from '../../../../messages/no.json';
import { formatHcpDisplay } from '../../../../lib/handicap/signFormat';
import { HANDICAP_STALENESS_MS } from '../../../../lib/handicap/staleness';
import { HCP_MAX } from '../../../../lib/users/profileInput';
import type { DataExportFailure } from '../data/dataExport';
import type { ProfileSaveFailure } from '../data/profile';
import { isFinishedSentence } from '../test/copy';
import {
  DATA_ROWS,
  DATA_TEXT,
  ONBOARDING_TEXT,
  describeDataExportFailure,
  PROFILE_TEXT,
  describeHandicapAge,
  describeOnboardingSaveFailure,
  describeProfileSaveFailure,
  formatHcpNb,
  handicapSeasonChange,
  handicapSeasonChangeSpoken,
  hcpUpdatedLine,
  isHandicapAgeStale,
  memberSinceLine,
  pushOnLabel,
  PUSH_GROUP_LABEL,
  onboardingGameDate,
  onboardingGameLine,
  onboardingGameTitle,
  onboardingPreviewHcp,
  seasonTileRoundsLabel,
  seasonTileSpoken,
  seasonTileWinsLabel,
  unsentStrokesWarning,
} from './profileCopy';
import { PUSH_GROUPS } from '../../../../lib/notifications/pushGroups';
import { QUIET_HOURS } from '../../../../lib/notifications/pushPreferences';

const web = source.profile;
const webForm = web.form;
const webErrors: Record<string, string> = web.errors;

type WebErrorKey = keyof typeof web.errors;

// Kartet, ikke lista, er porten: en ny kode i unionen uten rad her gir rød `tsc`.
// Verdien er webbens feilnøkkel for samme utfall, eller `null` for de app-egne
// nett- og oppsett-grenene.
const SAVE_FAILURE_MAP = {
  offline: null,
  'no-web-base-url': null,
  network: null,
  unauthorized: null,
  name_required: 'name_required',
  hcp_invalid: 'hcp_invalid',
  gender_required: 'gender_required',
  level_invalid: 'level_invalid',
  // #3019: ordfilteret og lengdetaket i databasen (0259).
  blocked_word: 'blocked_word',
  text_too_long: 'text_too_long',
  // Ruta svarer `update_failed`; webbens copy-nøkkel for samme utfall heter
  // `unknown`. Kartet står her, ikke i datalaget.
  update_failed: 'unknown',
} as const satisfies Record<ProfileSaveFailure, WebErrorKey | null>;

const SAVE_FAILURES = Object.keys(SAVE_FAILURE_MAP) as readonly ProfileSaveFailure[];

/** The web keys the map really uses (not every key under `profile.errors`). */
type MirroredWebKey = NonNullable<(typeof SAVE_FAILURE_MAP)[ProfileSaveFailure]>;

const MIRRORED_SAVE_FAILURES = Object.entries(SAVE_FAILURE_MAP).filter(
  (entry): entry is [ProfileSaveFailure, MirroredWebKey] => entry[1] !== null,
);

/** Nøkler under `profile.errors` appen med vilje IKKE viser. Ingen i dag. */
const WEB_ONLY_ERRORS: Partial<Record<WebErrorKey, string>> = {};

describe('PROFILE_TEXT', () => {
  it.each(Object.entries(PROFILE_TEXT))('«%s» er en ferdig tekst', (_key, text) => {
    // `hcpUpdatedPrefix` er med vilje en halv setning (datoen settes inn av
    // `hcpUpdatedLine`), men den skal likevel ikke bære en plassholder.
    expect(isFinishedSentence(text)).toBe(true);
  });

  it.each([
    ['heading', PROFILE_TEXT.heading, web.kicker],
    ['backToProfile', PROFILE_TEXT.backToProfile, web.historikk.backLabel],
    ['displayNameFallback', PROFILE_TEXT.displayNameFallback, web.displayNameFallback],
    ['sectionAccount', PROFILE_TEXT.sectionAccount, web.sectionAccount],
    ['setHandicap', PROFILE_TEXT.setHandicap, web.setHandicap],
    ['hcpStaleShort', PROFILE_TEXT.hcpStaleShort, web.hcpStaleShort],
    ['logout', PROFILE_TEXT.logout, web.logoutButton],
    ['logoutPending', PROFILE_TEXT.logoutPending, web.logoutPending],
    ['logoutAnyway', PROFILE_TEXT.unsentStrokesConfirm, web.logoutAnyway],
    ['logoutCancel', PROFILE_TEXT.unsentStrokesCancel, web.logoutCancel],
    ['deleteRow', PROFILE_TEXT.deleteRow, web.deleteRow],
    ['updatedBanner', PROFILE_TEXT.updatedBanner, web.updatedBanner],
    // Skjemaet: samme felt, samme ord, to flater.
    ['nameLabel', PROFILE_TEXT.nameLabel, webForm.nameLabel],
    ['nicknameLabel', PROFILE_TEXT.nicknameLabel, webForm.nicknameLabel],
    ['nicknamePlaceholder', PROFILE_TEXT.nicknamePlaceholder, webForm.nicknamePlaceholder],
    ['handicapLabel', PROFILE_TEXT.handicapLabel, webForm.handicapLabel],
    ['plusHandicapLabel', PROFILE_TEXT.plusHandicapLabel, webForm.plusHandicapAriaLabel],
    ['savedAsPrefix', PROFILE_TEXT.savedAsPrefix, webForm.savedAsPrefix],
    ['savedAsSuffix', PROFILE_TEXT.savedAsSuffix, webForm.savedAsSuffix],
    ['emailLine', PROFILE_TEXT.emailLine, webForm.emailLine],
    ['golfProfileLabel', PROFILE_TEXT.golfProfileLabel, webForm.golfProfileLabel],
    ['genderLegend', PROFILE_TEXT.genderLegend, webForm.genderLegend],
    ['genderHint', PROFILE_TEXT.genderHint, webForm.genderHint],
    ['genderMale', PROFILE_TEXT.genderMale, webForm.genderMale],
    ['genderFemale', PROFILE_TEXT.genderFemale, webForm.genderFemale],
    ['levelLegend', PROFILE_TEXT.levelLegend, webForm.levelLegend],
    ['levelHint', PROFILE_TEXT.levelHint, webForm.levelHint],
    ['levelJunior', PROFILE_TEXT.levelJunior, webForm.levelJunior],
    ['levelAdult', PROFILE_TEXT.levelAdult, webForm.levelAdult],
    ['levelSenior', PROFILE_TEXT.levelSenior, webForm.levelSenior],
    ['saveButton', PROFILE_TEXT.saveButton, webForm.saveButton],
    ['savePending', PROFILE_TEXT.savePending, webForm.savePending],
    ['saveHint', PROFILE_TEXT.saveHint, webForm.saveHint],
    // #2256: temavalget bruker webbens ord for det samme.
    ['themeHeading', PROFILE_TEXT.themeHeading, web.theme.rowLabel],
    ['themeLight', PROFILE_TEXT.themeLight, web.theme.options.light],
    ['themeDark', PROFILE_TEXT.themeDark, web.theme.options.dark],
    ['friendsRow', PROFILE_TEXT.friendsRow, web.friendsRow],
  ])('«%s» er webbens streng tegn for tegn', (_key, appText, webText) => {
    expect(appText).toBe(webText);
  });

  it('setter «Oppdatert {dato}» sammen igjen til nøyaktig webbens streng', () => {
    // Webben rendrer ICU-strengen med next-intl; appen klipper plassholderen av
    // og setter datoen inn selv. Byttes plassholderen inn igjen, skal det være
    // samme streng — ellers har den ene siden fått et komma eller et
    // mellomrom den andre ikke har.
    expect(hcpUpdatedLine('{dato}')).toBe(web.hcpUpdatedShort);
  });

  it('leser som en hel linje når datoen settes inn', () => {
    expect(hcpUpdatedLine('12. mai')).toBe('Oppdatert 12. mai');
  });

  it('setter handicap-ekkoet sammen til en hel linje', () => {
    // «Lagres som +1,5 · plusshandicap» — delene står hver for seg fordi
    // tallet skal midt inn og suffikset bare henger på for plusshandicap.
    expect(
      `${PROFILE_TEXT.savedAsPrefix} ${formatHcpNb(-1.5)} ${PROFILE_TEXT.savedAsSuffix}`,
    ).toBe('Lagres som +1,5 · plusshandicap');
  });

  it('skiller raden inn til skjemaet fra tittelen på skjemaet', () => {
    // Like i dag, to nøkler likevel — samme grunn som `deleteRow` og
    // `ACCOUNT_TEXT.heading`: den ene er veien inn, den andre er stedet.
    expect(PROFILE_TEXT.editRow).toBe('Rediger profil');
    expect(PROFILE_TEXT.editHeading).toBe('Rediger profil');
  });
});

// #2332: «Dine data» sier hvem som ser hva. Nettsiden og appen skal si det
// samme, så hele objektet sammenlignes med webbens `profile.data`: en ny,
// fjernet eller endret setning på én flate gir rødt til den andre følger etter.
describe('DATA_TEXT', () => {
  const leaves = (value: unknown, path: string): [string, string][] =>
    typeof value === 'string'
      ? [[path, value]]
      : Object.entries(value as Record<string, unknown>).flatMap(([key, child]) =>
          leaves(child, path ? `${path}.${key}` : key),
        );

  it('er webbens profile.data tegn for tegn', () => {
    expect(DATA_TEXT).toEqual(web.data);
  });

  it.each(leaves(DATA_TEXT, ''))('«%s» er en ferdig tekst', (_path, text) => {
    expect(isFinishedSentence(text)).toBe(true);
  });

  it('har én rad per id i DATA_ROWS, og ingen andre', () => {
    expect(Object.keys(DATA_TEXT.rows)).toEqual([...DATA_ROWS]);
  });
});

// #2332 PR C: hver grunn til at nedlastingen stoppet, gir en setning spilleren
// kan gjøre noe med. Kartet er porten: en ny grunn i unionen gir rød `tsc`.
describe('describeDataExportFailure', () => {
  const REASONS = {
    offline: true,
    network: true,
    'no-web-base-url': false,
    unauthorized: false,
    failed: false,
  } as const satisfies Record<DataExportFailure, boolean>;

  it.each(Object.keys(REASONS) as DataExportFailure[])('gir en ferdig setning for «%s»', (reason) => {
    expect(isFinishedSentence(describeDataExportFailure(reason))).toBe(true);
  });

  it('sier at nett er kravet i begge nett-grenene, og bare der', () => {
    for (const [reason, needsNet] of Object.entries(REASONS)) {
      expect([reason, /nett|tilkobling/i.test(describeDataExportFailure(reason as DataExportFailure))]).toEqual([
        reason,
        needsNet,
      ]);
    }
  });

  it('holder grunnene fra hverandre', () => {
    const sentences = (Object.keys(REASONS) as DataExportFailure[]).map(describeDataExportFailure);
    expect(new Set(sentences).size).toBe(sentences.length);
  });
});

// #2256: bag-taggen setter året inn selv, som «Oppdatert {dato}» over.
describe('bag-taggens linjer', () => {
  it('setter året inn i sublinja', () => {
    expect(memberSinceLine(2026)).toBe('med siden 2026');
  });

  it('leser en flis som én setning', () => {
    expect(seasonTileSpoken(PROFILE_TEXT.tileWinsSpoken, 2026, '2')).toBe('Seire i 2026: 2');
  });

  // #2700: «1 seire» under flisa. Etiketten følger tallet; mens sesongen
  // lastes, står flertall som før.
  it.each([
    [null, 'runder i år', 'seire'],
    [0, 'runder i år', 'seire'],
    [1, 'runde i år', 'seier'],
    [2, 'runder i år', 'seire'],
    [14, 'runder i år', 'seire'],
  ])('etiketten under %s følger tallet', (count, rounds, wins) => {
    expect(seasonTileRoundsLabel(count)).toBe(rounds);
    expect(seasonTileWinsLabel(count)).toBe(wins);
  });

  it('sier «gammelt» for det samme som describeHandicapAge viser påminnelsen for', () => {
    const now = new Date('2026-09-29T12:00:00.000Z');
    const cases = [
      null,
      'ikke en dato',
      new Date(now.getTime() - HANDICAP_STALENESS_MS).toISOString(),
      new Date(now.getTime() - HANDICAP_STALENESS_MS + 60_000).toISOString(),
      new Date(now.getTime() - 86_400_000).toISOString(),
    ];
    for (const updatedAt of cases) {
      expect(isHandicapAgeStale(updatedAt, now)).toBe(
        describeHandicapAge(updatedAt, now) === PROFILE_TEXT.hcpStaleShort,
      );
    }
    expect(cases.map((c) => isHandicapAgeStale(c, now))).toEqual([true, true, true, false, false]);
  });
});

describe('describeProfileSaveFailure', () => {
  it.each(SAVE_FAILURES)('gir en ferdig setning for «%s»', (reason) => {
    const text = describeProfileSaveFailure(reason);
    expect(text).toBeDefined();
    expect(isFinishedSentence(text)).toBe(true);
  });

  it.each(MIRRORED_SAVE_FAILURES)(
    'viser webbens feilmelding for «%s»',
    (reason, webKey) => {
      expect(describeProfileSaveFailure(reason)).toBe(webErrors[webKey]);
    },
  );

  it('sier at lagring krever nett i BEGGE nett-grenene', () => {
    // Eier-tapptesten på slette-flyten (Wi-Fi av, mobildata på: enheten er
    // «online», men når ikke serveren) viste at «prøv igjen» alene ikke
    // forteller hva som skal være annerledes neste gang.
    for (const reason of ['offline', 'network'] as const) {
      expect(describeProfileSaveFailure(reason)).toMatch(/nett|tilkobling/i);
      expect(describeProfileSaveFailure(reason)).toContain('lagre');
    }
  });

  it('lover ikke at lagringen skjer av seg selv senere', () => {
    // Profil-lagring legges ALDRI i sync-køen — regelen kjøres på serveren.
    // En setning som lover levering ville vært usann.
    expect(describeProfileSaveFailure('offline')).not.toMatch(/sendes|går det gjennom/);
  });

  it('sier hva som mangler når appen ikke vet hvilken server den skal spørre', () => {
    expect(describeProfileSaveFailure('no-web-base-url')).toContain('administrator');
  });

  it('hver nøkkel under profile.errors har en kode som viser den, eller står på WEB_ONLY_ERRORS (#1904)', () => {
    const accounted = new Set<string>([
      ...MIRRORED_SAVE_FAILURES.map(([, webKey]) => webKey),
      ...Object.keys(WEB_ONLY_ERRORS),
    ]);
    expect(Object.keys(webErrors).sort()).toEqual([...accounted].sort());
  });

  it('holder valideringskodene fra hverandre', () => {
    // Fire ulike grunner til at skjemaet ble avvist. Slås to av dem sammen,
    // står spilleren med en setning som peker på feil felt.
    const sentences = SAVE_FAILURES.map(describeProfileSaveFailure);
    expect(new Set(sentences).size).toBe(SAVE_FAILURES.length);
  });
});

// #3019: «Fullfør profilen» viser bare navnet. Ordfilteret og lengdetaket får
// webbens `onboarding.errors`, resten er profilskjemaets setning.
describe('describeOnboardingSaveFailure', () => {
  const webOnboarding: Record<string, string> = source.onboarding.errors;

  it.each(['blocked_word', 'text_too_long'] as const)('viser webbens onboarding-melding for «%s»', (reason) => {
    expect(describeOnboardingSaveFailure(reason)).toBe(webOnboarding[reason]);
  });

  it.each(['name_required', 'hcp_invalid', 'update_failed', 'offline'] as const)(
    'deler resten med profilskjemaet («%s»)',
    (reason) => {
      expect(describeOnboardingSaveFailure(reason)).toBe(describeProfileSaveFailure(reason));
    },
  );
});

describe('formatHcpNb', () => {
  // Fasiten er webbens egen funksjon, ikke en håndskrevet forventning: den
  // andre kolonnen dokumenterer bare hva de to blir enige om.
  it.each([
    [0, '0,0'],
    [12.4, '12,4'],
    [-1.5, '+1,5'],
    [54, '54,0'],
    [-10, '+10,0'],
    [8, '8,0'],
  ])('formaterer %p som «%s»', (signed, expected) => {
    expect(formatHcpNb(signed)).toBe(expected);
    expect(formatHcpNb(signed)).toBe(formatHcpDisplay(signed, 'no'));
  });

  it('setter aldri plusstegn på scratch', () => {
    // `-0` finnes som lagret verdi hvis noe har regnet seg fram til den.
    // «+0,0» er ikke et handicap.
    expect(formatHcpNb(-0)).toBe('0,0');
  });

  it('bruker norsk desimalkomma, aldri punktum', () => {
    expect(formatHcpNb(12.4)).not.toContain('.');
  });
});

describe('unsentStrokesWarning', () => {
  it('bøyer setningen riktig for ett slag og for flere', () => {
    expect(unsentStrokesWarning(1)).toBe(
      '1 slag er ikke lagret i Tørny. Logger du ut nå, blir det liggende på telefonen til du logger inn igjen, med mindre noen andre logger inn før deg.',
    );
    expect(unsentStrokesWarning(3)).toBe(
      '3 slag er ikke lagret i Tørny. Logger du ut nå, blir de liggende på telefonen til du logger inn igjen, med mindre noen andre logger inn før deg.',
    );
    expect(unsentStrokesWarning(1)).not.toBe(unsentStrokesWarning(3));
  });

  it.each([1, 3])('er webbens setning for %s slag', (count) => {
    expect(web.logoutUnsent).toContain(`{${unsentStrokesWarning(count).replace(String(count), '#')}}`);
  });

  it('lover ikke at slagene blir sendt', () => {
    // Regelen bak setningen, ikke ordlyden: `logOut` teller karantene-rader
    // (#668) med i tallet, og de hoppes over av hver eneste senere drain — de
    // går ALDRI opp. Logger dessuten en annen bruker inn på telefonen, tømmer
    // eier-vakten (#1942) radene før første drain. Et løfte om levering ville
    // altså vært usant i to av tre tilfeller, og spilleren tar valget «Logg ut
    // likevel» på nettopp den setningen.
    for (const count of [1, 3]) {
      expect(unsentStrokesWarning(count)).not.toMatch(/sendes|blir sendt|går opp/);
    }
  });
});

describe('describeHandicapAge', () => {
  const NOW = new Date('2026-05-12T10:00:00Z');

  it('viser datoen når handicapet er ferskt', () => {
    const yesterday = new Date(NOW.getTime() - 24 * 60 * 60 * 1000).toISOString();
    expect(describeHandicapAge(yesterday, NOW)).toBe('Oppdatert 11. mai');
  });

  it('ber om en oppdatering når det er for gammelt', () => {
    const old = new Date(NOW.getTime() - HANDICAP_STALENESS_MS - 1).toISOString();
    expect(describeHandicapAge(old, NOW)).toBe(PROFILE_TEXT.hcpStaleShort);
  });

  it('ber om en oppdatering når tidsstempelet mangler', () => {
    expect(describeHandicapAge(null, NOW)).toBe(PROFILE_TEXT.hcpStaleShort);
  });

  it('viser aldri «Invalid Date» på et ulesbart tidsstempel', () => {
    // `isHandicapStale` leser NaN-differansen som «ikke gammelt», så uten den
    // egne vakten hadde denne havnet i dato-grenen.
    expect(describeHandicapAge('tull', NOW)).toBe(PROFILE_TEXT.hcpStaleShort);
  });
});

describe('handicap-kurven på bag-taggen', () => {
  it.each([
    [-2.6, '−2,6 denne sesongen', 'ned 2,6 denne sesongen'],
    [1.2, '+1,2 denne sesongen', 'opp 1,2 denne sesongen'],
    [-3, '−3,0 denne sesongen', 'ned 3,0 denne sesongen'],
    [0, 'Uendret denne sesongen', 'uendret denne sesongen'],
  ])('sier %p som «%s»', (change, shown, spoken) => {
    expect(handicapSeasonChange(change)).toBe(shown);
    expect(handicapSeasonChangeSpoken(change)).toBe(spoken);
  });
});

// #2216/#2350: «Fullfør profilen» i appen og på nettsiden er bygget etter
// samme design (Profilstart-forslag), så hver tekst sammenlignes tegn for tegn
// med webbens nøkkel. Webbens Golfbox-hint har handicap-taket som
// plassholder; appen skriver tallet rett inn.
describe('ONBOARDING_TEXT', () => {
  const webOnboarding = source.onboarding;

  const SHARED: Record<keyof typeof ONBOARDING_TEXT, string> = {
    kicker: webOnboarding.kicker,
    heading: webOnboarding.heading,
    nameLabel: webOnboarding.nameLabel,
    nameHint: webOnboarding.nameHint,
    hcpLabel: webOnboarding.hcpLabel,
    plusHandicapLabel: webOnboarding.hcpPlusLabel,
    hcpHint: webOnboarding.hcpGolfboxHelper.replace('{max}', String(HCP_MAX)),
    previewKicker: webOnboarding.preview.kicker,
    previewNamePlaceholder: webOnboarding.preview.namePlaceholder,
    submitButton: webOnboarding.submitButton,
    submitPending: webOnboarding.submitPending,
    footnote: webOnboarding.footnote,
  };

  it('hver tekst er ferdig', () => {
    for (const [key, text] of Object.entries(ONBOARDING_TEXT)) {
      expect([key, isFinishedSentence(text)]).toEqual([key, true]);
    }
  });

  it('hver tekst er webbens streng tegn for tegn', () => {
    for (const [key, webText] of Object.entries(SHARED)) {
      expect([key, ONBOARDING_TEXT[key as keyof typeof ONBOARDING_TEXT]]).toEqual([key, webText]);
    }
  });

  it('setter spillets navn inn i kortets tittel, som webben', () => {
    expect(onboardingGameTitle('Lørdagsrunden')).toBe(
      webOnboarding.game.title.replace('{name}', 'Lørdagsrunden'),
    );
  });
});

// «Slik ser de andre deg»: handicapet slik det vil stå hos de andre, eller
// streken mens tallet ikke er gyldig. Grensene er de samme som serveren
// lagrer under (`HCP_MIN`/`HCP_MAX` i `lib/users/profileInput.ts`), og tallet
// formateres som overalt ellers i appen (`formatHcpNb`).
describe('onboardingPreviewHcp', () => {
  it.each<[string, boolean, string]>([
    ['18,4', false, 'HCP 18,4'],
    ['18.4', false, 'HCP 18,4'],
    ['54', false, 'HCP 54,0'],
    ['2,5', true, 'HCP +2,5'],
    ['0', true, 'HCP 0,0'],
    ['', false, 'HCP –'],
    ['  ', false, 'HCP –'],
    ['abc', false, 'HCP –'],
    ['54,1', false, 'HCP –'],
    ['10,5', true, 'HCP –'],
    ['-3', false, 'HCP –'],
  ])('«%s» (pluss: %s) → «%s»', (typed, isPlus, expected) => {
    expect(onboardingPreviewHcp(typed, isPlus)).toBe(expected);
  });
});

// Spillkortet i «Fullfør profilen». Suiten går i UTC (`jest.config.js`), så
// klokkeslettet her er UTC; på telefonen er det enhetens egen tid.
describe('spillkortet', () => {
  it('dato-ruta har dagen og månedsforkortelsen', () => {
    expect(onboardingGameDate('2026-10-04T07:20:00Z')).toEqual({ day: '4', month: 'Okt' });
  });

  it.each([null, 'ikke en dato'])('ingen dato-rute uten gyldig tee-off (%p)', (teeOffAt) => {
    expect(onboardingGameDate(teeOffAt)).toBeNull();
  });

  it('linja har bane, klokkeslett og format', () => {
    expect(
      onboardingGameLine({
        courseName: 'Byneset',
        teeOffAt: '2026-10-04T07:20:00Z',
        gameMode: 'stableford',
      }),
    ).toBe('Byneset · kl. 07:20 · Stableford');
  });

  it('en Dubai-runde (#3099): klokka og dagen på rundens klokke, med «lokal tid»', () => {
    const teeOffAt = '2026-12-20T06:00:00.000Z';
    expect(
      onboardingGameLine({ courseName: 'Emirates GC', teeOffAt, timezone: 'Asia/Dubai', gameMode: 'stableford' }),
    ).toBe('Emirates GC · kl. 10:00 lokal tid · Stableford');
    // 21:00 UTC lørdag er allerede søndag i Dubai.
    expect(onboardingGameDate('2026-12-19T21:00:00.000Z', 'Asia/Dubai')).toEqual({ day: '20', month: 'Des' });
    expect(onboardingGameDate('2026-12-19T21:00:00.000Z')).toEqual({ day: '19', month: 'Des' });
  });

  it('hopper over det som mangler', () => {
    expect(
      onboardingGameLine({ courseName: null, teeOffAt: null, gameMode: 'ukjent-format' }),
    ).toBe('');
    expect(
      onboardingGameLine({ courseName: 'Byneset', teeOffAt: null, gameMode: 'stableford' }),
    ).toBe('Byneset · Stableford');
  });
});


// #2758: kortet på Hjem bruker nettsidens egen tekst, så ingen ny copy.
describe('kortet på Hjem', () => {
  it('har samme tekst som nettsiden', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- bare denne testen leser hele filen
    const web = (require('../../../../messages/no.json') as { pushSettings: Record<string, string> }).pushSettings;
    expect(PROFILE_TEXT.pushPromptTitle).toBe(web.nudgeTitle);
    expect(PROFILE_TEXT.pushPromptBody).toBe(web.nudgeBody);
    expect(PROFILE_TEXT.pushPromptEnable).toBe(web.enable);
    expect(PROFILE_TEXT.pushPromptLater).toBe(web.nudgeLater);
    expect(PROFILE_TEXT.pushPromptDoneTitle).toBe(web.nudgeDoneTitle);
    expect(PROFILE_TEXT.pushPromptDoneBody).toBe(web.nudgeDoneBody);
  });
});

// #2315 (felle 4): tidene i teksten og gruppene på skjermen har hvert sitt hjem
// i regelen, og teksten må si det samme som regelen gjør.
describe('Varsler-D2', () => {
  it('«22:00–07:00» er de faste tidene i regelen', () => {
    const hh = (hour: number) => `${String(hour).padStart(2, '0')}:00`;
    expect(PROFILE_TEXT.quietTimes).toBe(`${hh(QUIET_HOURS.start)}–${hh(QUIET_HOURS.end)}`);
  });

  it('har et navn for hver gruppe, i regelens rekkefølge', () => {
    expect(Object.keys(PUSH_GROUP_LABEL)).toEqual(PUSH_GROUPS.map((group) => group.id));
  });
});

// #2758: statuslinja sier hvilken telefon varslene står på.
describe('pushOnLabel', () => {
  it('sier iPhone på iPhone og Android på Android', () => {
    expect(pushOnLabel('ios')).toBe('På · iPhone');
    expect(pushOnLabel('android')).toBe('På · Android');
  });
});

// #3042 K7-9: raden i «Personvern og konto» heter det nettets vilkårsside heter.
describe('PROFILE_TEXT.termsRow', () => {
  it('er tittelen på nettets vilkårsside', () => {
    expect(PROFILE_TEXT.termsRow).toBe(source.legal.terms.metaTitle);
  });
});
