// native/app/src/lib/syncBannerCopy.test.ts
// Native #1980: paritetsport mot webben. Rettes en SyncBanner-tekst i
// `messages/no.json` uten at appen følger etter, blir denne rød.
import source from '../../../../messages/no.json';
import type { ConflictRecord } from '../data/db';
import {
  SYNC_BANNER_TEXT,
  lostCardTexts,
  lostRoundTexts,
  replacedText,
  teamDeliveredText,
  formatHoleList,
  quarantineHolesText,
  quarantineOtherGameText,
  refusedPlayerText,
} from './syncBannerCopy';

const WEB = source.SyncBanner;

type WebKey = keyof typeof WEB;

// Regnskapet (#1904-mønsteret): hver app-tekst peker på webbens nøkkel, eller
// på en ICU-nøkkel der appen bærer grenene hver for seg.
const TEXT_MAP = {
  quarantineHoles: 'quarantineHoles',
  quarantineOtherGameOne: 'quarantineOtherGame',
  quarantineOtherGameOther: 'quarantineOtherGame',
  abandonedMessage: 'abandonedMessage',
  quarantineRecoveryHint: 'quarantineRecoveryHint',
  quarantineLockedHint: 'quarantineLockedHint',
  quarantineDetailsTitle: 'quarantineDetailsTitle',
  quarantineDismiss: 'quarantineDismiss',
  quarantineDismissConfirm: 'quarantineDismissConfirm',
  retry: 'retry',
  retrying: 'retrying',
  lostTitleOwn: 'lostTitleOwn',
  lostTitle: 'lostTitle',
  lostLine: 'lostLine',
  lostLineFor: 'lostLineFor',
  lostTyped: 'lostTyped',
  lostTypedCleared: 'lostTypedCleared',
  lostCardHas: 'lostCardHas',
  lostCardEmpty: 'lostCardEmpty',
  lostNowHas: 'lostNowHas',
  lostNowEmpty: 'lostNowEmpty',
  lostWithdrawnOwn: 'lostWithdrawnOwn',
  lostWithdrawn: 'lostWithdrawn',
  lostUnknownName: 'lostUnknownName',
  quarantineDismissOffline: 'quarantineDismissOffline',
  conflictTeamDeliveredHint: 'conflictTeamDeliveredHint',
  conflictDismiss: 'conflictDismiss',
  refusedPlayer: 'refusedPlayer',
  refusedPlayerHint: 'refusedPlayerHint',
  refusedUnknownPlayer: 'refusedUnknownPlayer',
  refusedUnknownHint: 'refusedUnknownHint',
  refusedStrokes: 'refusedStrokes',
  refusedPuttsOne: 'refusedPutts',
  refusedPuttsOther: 'refusedPutts',
  refusedCleared: 'refusedCleared',
} as const satisfies Record<keyof typeof SYNC_BANNER_TEXT, WebKey>;

/** ICU-flertall: appens tekst er én gren av webbens melding. */
const PLURAL_BRANCH: Partial<Record<keyof typeof SYNC_BANNER_TEXT, 'one' | 'other'>> = {
  quarantineOtherGameOne: 'one',
  quarantineOtherGameOther: 'other',
  refusedPuttsOne: 'one',
  refusedPuttsOther: 'other',
};

/** Nøkler under `SyncBanner` appen med vilje IKKE viser, med grunnen. */
const WEB_ONLY: Partial<Record<WebKey, string>> = {
  errorNetwork: 'aktiv-kø-varianten (slag som fortsatt prøver) er ikke med i appen (#1980 del 1)',
  errorAuth: 'aktiv-kø-varianten',
  errorPermission: 'aktiv-kø-varianten',
  errorRateLimit: 'aktiv-kø-varianten',
  errorGeneric: 'aktiv-kø-varianten',
  errorWithQueue: 'aktiv-kø-varianten',
  queueWaiting: 'aktiv-kø-varianten',
  loginAction: 'aktiv-kø-varianten; appen logger inn på sin egen skjerm',
  quarantineGlobalGame: 'den globale varianten; appens banner er alltid knyttet til ett spill',
  lostGlobalGame: 'den globale varianten; appen sier det på Hjem (`HOME_LOST_TEXT`)',
  refusedGlobal: 'den globale varianten; appens banner er alltid knyttet til ett spill',
  quarantineOpenHole: 'lenker til hullene; appen navngir hullene uten lenke',
  quarantineOpenGame: 'lenke til en annen runde; appen navngir den uten lenke',
  ownerWipeFailed: 'speilet i ownerGateCopy.ts (eier-porten)',
};

const MIRRORED = Object.entries(TEXT_MAP) as [keyof typeof SYNC_BANNER_TEXT, WebKey][];

describe('paritet med SyncBanner i messages/no.json', () => {
  it.each(MIRRORED)('%s er webbens «%s» tegn for tegn', (appKey, webKey) => {
    const branch = PLURAL_BRANCH[appKey];
    if (branch) {
      expect(WEB[webKey]).toContain(`${branch} {${SYNC_BANNER_TEXT[appKey]}}`);
    } else {
      expect(SYNC_BANNER_TEXT[appKey]).toBe(WEB[webKey]);
    }
  });

  it('hver nøkkel under SyncBanner er speilet eller står på WEB_ONLY', () => {
    const accounted = new Set<string>([
      ...Object.values(TEXT_MAP),
      ...Object.keys(WEB_ONLY),
    ]);
    expect(Object.keys(WEB).sort()).toEqual([...accounted].sort());
  });
});

describe('utfylling', () => {
  it('lister hullene som webbens norske liste', () => {
    expect(formatHoleList([3])).toBe('3');
    expect(formatHoleList([3, 7])).toBe('3 og 7');
    expect(formatHoleList([3, 7, 12])).toBe('3, 7 og 12');
    expect(quarantineHolesText([3, 7])).toBe('Hull 3 og 7 ble ikke lagret.');
  });

  it('bøyer antallet slag fra andre runder', () => {
    expect(quarantineOtherGameText(1)).toBe('Ett slag fra en annen runde ble ikke lagret.');
    expect(quarantineOtherGameText(3)).toBe('3 slag fra en annen runde ble ikke lagret.');
  });

  it('nevner alle hullene med tall, putter og tømte hull', () => {
    const ola = {
      userId: 'ola',
      strokes: [
        ...[1, 2, 3, 4, 5, 6].map((n) => ({ holeNumber: n, strokes: 4, putts: null })),
        { holeNumber: 7, strokes: null, putts: null },
        { holeNumber: 8, strokes: null, putts: 1 },
        { holeNumber: 9, strokes: null, putts: 2 },
      ],
    };
    expect(refusedPlayerText(ola, [{ userId: 'ola', name: 'Ola', locked: false }])).toEqual({
      message:
        'Du kan ikke lenger føre for Ola. Ikke sendt: 4 på hull 1, 4 på hull 2, 4 på hull 3, 4 på hull 4, ' +
        '4 på hull 5, 4 på hull 6, tomt på hull 7, 1 putt på hull 8 og 2 putter på hull 9.',
      hint: 'Gi tallene til den som fører for Ola nå.',
    });
    expect(refusedPlayerText(ola, []).hint).toBe('Gi tallene til arrangøren.');
  });

  it('laget har levert: hullene i én melding', () => {
    expect(teamDeliveredText([3, 7])).toBe(`Hull 3 og 7: ${WEB.conflictTeamDeliveredHint}`);
  });

  describe('tall som ikke kom med', () => {
    const people = [{ userId: 'nina', name: 'Nina $&', locked: true }];
    const lost = (holeNumber: number, localStrokes: number | null, serverStrokes: number | null, over: Partial<ConflictRecord> = {}): ConflictRecord => ({
      id: `g:nina:${holeNumber}`, gameId: 'g', userId: 'nina', holeNumber, localStrokes, serverStrokes,
      resolvedAt: '2026-12-26T10:00:00.000Z', forOwnScore: false, locked: 'closed', ...over,
    });

    it('ett kort: hullet, det du førte og det kortet har', () => {
      const records = [lost(5, 6, 4), lost(7, null, 5), lost(14, 5, null)];
      expect(lostCardTexts({ userId: 'nina', own: false, records }, people)).toEqual({
        title: 'Kom ikke med på kortet til Nina $&',
        lines: [
          'Hull 5: du førte 6. Kortet har 4.',
          'Hull 7: du tømte hullet. Kortet har 5.',
          'Hull 14: du førte 5. Kortet er tomt der.',
        ],
        withdrawn: null,
      });
      expect(lostCardTexts({ userId: 'nina', own: true, records }, people).title).toBe('Kom ikke med på kortet ditt');
    });

    it('trukket spiller', () => {
      const records = [lost(5, 6, 4, { locked: 'withdrawn' })];
      expect(lostCardTexts({ userId: 'nina', own: false, records }, people).withdrawn).toBe('Nina $& er trukket fra runden, så endringen kom ikke med.');
      expect(lostCardTexts({ userId: 'nina', own: true, records }, people).withdrawn).toBe('Du er trukket fra runden, så endringen kom ikke med.');
      expect(lostCardTexts({ userId: 'nina', own: false, records }, []).withdrawn).toBe('Spilleren er trukket fra runden, så endringen kom ikke med.');
    });

    it('byttet ut av en annen telefon', () => {
      expect(replacedText(lost(5, 6, 4), people)).toBe('Nina $&, hull 5: du førte 6. Nå står det 4.');
      expect(replacedText(lost(5, 6, null, { forOwnScore: true }), people)).toBe('Hull 5: du førte 6. Nå er hullet tomt.');
    });

    it('linjene på Hjem', () => {
      expect(lostRoundTexts({ gameId: 'g', lost: 5, refused: 3 }, 'Lørdagsrunden').map((l) => `${l.message} ${l.action}`)).toEqual([
        'Lørdagsrunden: 5 slag kom ikke med. Se hvilke.',
        'Lørdagsrunden: 3 slag er ikke sendt. Se hvilke.',
      ]);
    });
  });
});
