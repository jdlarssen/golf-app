// #2752: ordlyden er nettets der de to sier det samme, og hver kode har en setning.
import type { AppCupWithdrawalMatch } from '../../../../lib/cup/appCupManageView';
import { girBoxView, slotBoxView } from '../../../../lib/cup/cupSideReports';
import { CUP_GIR_BOX_CASES, CUP_REPORTED_FIXED, CUP_SLOT_BOX_CASES } from '../../../../lib/cup/cupSideReportsCopyCases';
import { MAX_PERSONAL_CUP_PLAYERS } from '../../../../lib/cup/limits';
import {
  FINISH_APP_TEXT,
  FINISH_TEXT,
  MANAGE_TEXT,
  SIDE_AWARD_TEXT,
  SWAP_TEXT,
  WITHDRAW_TEXT,
  cupFinishFailureText,
  manageLoadFailureText,
  MATCHES_FINISH_TEXT,
  UNDECIDED_TEXT,
  matchFinishFailureText,
  matchesFinishLines,
  unstartedText,
  missingAwardsLine,
  reportedGirBox,
  reportedSlotBox,
  sideAwardFailureText,
  sideAwardTitle,
  manageNoticeText,
  swapFailureText,
  withdrawFailureText,
  withdrawalMatchLine,
} from './cupManageCopy';
import { CUP_TEXT } from './cupCopy';
import source from '../../../../messages/no.json';

// De ekte avgjørelsene, pakket inn så testen kan se at appen kaller dem og tegner svaret (som `endGamePlan.test.ts`).
jest.mock('../../../../lib/cup/cupSideReports', () => {
  const actual = jest.requireActual('../../../../lib/cup/cupSideReports');
  return { ...actual, slotBoxView: jest.fn(actual.slotBoxView), girBoxView: jest.fn(actual.girBoxView) };
});

const web = source.cup;

describe('ordlyden er nettets', () => {
  it.each<[keyof typeof WITHDRAW_TEXT, string]>([
    ['kicker', web.withdraw.kicker],
    ['headingAdmin', web.withdraw.headingAdmin],
    ['headingSelf', web.withdraw.headingSelf],
    ['warning', web.withdraw.warningAdmin],
    ['warning', web.withdraw.warningSelf],
    ['matchesHeading', web.withdraw.matchesHeading],
    ['untouchedHeading', web.withdraw.untouchedHeading],
    ['untouchedNote', web.withdraw.untouchedNote],
    ['outcomeHalved', web.withdraw.outcomeHalved],
    ['outcomeWalkover', web.withdraw.outcomeWalkover],
    ['outcomePlayOn', web.withdraw.outcomePlayOn],
    ['teeOffMissing', web.withdraw.teeOffMissing],
    ['playOnLegend', web.withdraw.playOnLegend],
    ['playOnYes', web.withdraw.playOnYes],
    ['playOnNo', web.withdraw.playOnNo],
    ['playOnHelp', web.withdraw.playOnHelp],
    ['nothingPending', web.withdraw.nothingPending],
    ['alreadyWithdrawnSelf', web.withdraw.alreadyWithdrawnSelf],
    ['withdrawButtonAdmin', web.withdraw.withdrawButtonAdmin],
    ['withdrawButtonSelf', web.withdraw.withdrawButtonSelf],
    ['withdrawPending', web.withdraw.withdrawPending],
    ['cancelButton', web.withdraw.cancelButton],
    ['selfNote', web.withdraw.selfNote],
    ['sharedRoundNote', web.withdraw.sharedRoundNote],
    ['undoHeading', web.withdraw.undoHeading],
    ['undoBody', web.withdraw.undoBody],
    ['undoDecidedHeading', web.withdraw.undoDecidedHeading],
    ['undoDecidedNote', web.withdraw.undoDecidedNote],
    ['undoButton', web.withdraw.undoButton],
    ['undoPending', web.withdraw.undoPending],
  ])('trekk: %s', (key, text) => {
    expect(WITHDRAW_TEXT[key]).toBe(text);
  });

  it.each<[keyof typeof SWAP_TEXT, string]>([
    ['heading', web.swap.openButton],
    ['outLabel', web.swap.outLabel],
    ['inLabel', web.swap.inLabel],
    ['submitButton', web.swap.submitButton],
    ['submitPending', web.swap.submitPending],
    ['cancelButton', web.swap.cancelButton],
    ['noReserves', web.swap.noReserves],
    ['otherGroup', web.swap.otherGroup],
    ['otherStarted', web.swap.otherStarted],
    ['otherWithdrawal', web.swap.otherWithdrawal],
    ['alsoPlays', web.swap.alsoPlays],
  ])('bytte: %s', (key, text) => {
    expect(SWAP_TEXT[key]).toBe(text);
  });

  it.each<[keyof typeof MANAGE_TEXT, string]>([
    ['withdrawnChip', web.manage.withdrawnChip],
    ['withdrawLink', web.manage.withdrawLink],
    ['undoWithdrawLink', web.manage.undoWithdrawLink],
    ['playOnPendingHeading', web.manage.playOnPendingHeading],
    ['playerSwapped', web.manage.statusMessages.player_swapped],
    ['playerWithdrawn', web.manage.statusMessages.player_withdrawn],
    ['playerWithdrawnPartial', web.manage.statusMessages.player_withdrawn_partial],
    ['withdrawalUndone', web.manage.statusMessages.withdrawal_undone],
    ['withdrawalUndonePartial', web.manage.statusMessages.withdrawal_undone_partial],
    ['playOnSaved', web.manage.statusMessages.play_on_saved],
  ])('styringen: %s', (key, text) => {
    expect(MANAGE_TEXT[key]).toBe(text);
  });

  it('spillerens lenke og banner', () => {
    expect(CUP_TEXT.withdrawSelfLink).toBe(web.public.withdrawSelfLink);
    expect(CUP_TEXT.withdrawnBanner).toBe(web.public.withdrawnBanner);
  });

  it.each(Object.entries(web.withdraw.errors).filter(([code]) => code !== 'not_authed'))(
    'trekkets feil %s',
    (code, text) => {
      expect(withdrawFailureText(code)).toBe(text);
    },
  );

  it.each(
    Object.entries(web.swap.errors).filter(([code]) => !['too_many_players', 'unexpected'].includes(code)),
  )('byttets feil %s', (code, text) => {
    expect(swapFailureText(code)).toBe(text);
  });

  it('taket i en personlig cup kommer fra regelens eget hjem', () => {
    expect(swapFailureText('too_many_players')).toBe(
      web.swap.errors.too_many_players.replace('{cap}', String(MAX_PERSONAL_CUP_PLAYERS)),
    );
  });
});

describe('koder som ikke er kjent', () => {
  it('et trekk faller til nettets «prøv igjen», og aldri til koden selv', () => {
    expect(withdrawFailureText('noe_nytt')).toBe(web.withdraw.errors.withdraw_failed);
    expect(swapFailureText('noe_nytt')).toBe(web.swap.errors.swap_failed);
  });

  it('uten nett sier begge det samme', () => {
    expect(withdrawFailureText('offline')).toBe(swapFailureText('offline'));
    expect(withdrawFailureText('offline')).toContain('nett');
  });

  it('hva skjermen sier når den ikke får lest', () => {
    expect(manageLoadFailureText('not_found')).toContain('Fant ikke cupen');
    expect(manageLoadFailureText('not_manager')).toBe('Det er arrangøren som styrer cupen.');
    expect(manageLoadFailureText('load_failed')).toBe('Fikk ikke tak i cupen. Prøv igjen.');
    expect(manageLoadFailureText('offline')).toContain('Sjekk nettet');
  });
});

describe('linjene', () => {
  const match = (over: Partial<AppCupWithdrawalMatch>): AppCupWithdrawalMatch => ({
    gameId: 'g',
    label: 'Singel 1',
    when: 'man. 2. nov',
    outcome: { kind: 'halved' },
    canPlayOn: false,
    playOn: false,
    partnerName: null,
    ...over,
  });

  it('konsekvensen, ordrett som på nettsiden', () => {
    expect(withdrawalMatchLine(match({}))).toBe('Singel 1 · man. 2. nov → halveres');
    expect(withdrawalMatchLine(match({ outcome: { kind: 'walkover', teamName: 'Team Sør' } }))).toBe(
      'Singel 1 · man. 2. nov → walkover til Team Sør — under 30 minutter før start',
    );
    expect(withdrawalMatchLine(match({ outcome: { kind: 'playOn', partnerName: 'Kari' } }))).toBe(
      'Singel 1 · man. 2. nov → Kari spiller alene',
    );
  });

  it('uten navn og uten tid', () => {
    expect(withdrawalMatchLine(match({ label: null, when: null }))).toBe('Match · uten klokkeslett → halveres');
  });

  it('kvitteringene', () => {
    expect(manageNoticeText('player_swapped')).toBe(web.manage.statusMessages.player_swapped);
    // Nettet har ikke «Føringslenker», så der står det «i appen».
    expect(manageNoticeText('player_swapped_links_off')).toBe(
      web.manage.statusMessages.player_swapped_links_off.replace(' i appen', ''),
    );
    expect(manageNoticeText('player_withdrawn_partial')).toBe(web.manage.statusMessages.player_withdrawn_partial);
  });
});

describe('sidepoeng og avslutning (#2752)', () => {
  it.each<[keyof typeof FINISH_TEXT, string]>([
    ['button', web.manage.finishButton],
    ['pending', web.manage.finishPending],
    ['sideAwardsHint', web.manage.finishSideAwardsHint],
    ['notSubmitted', web.manage.finishNotSubmitted],
    ['unstarted', web.manage.finishUnstarted],
    ['unstartedMany', web.manage.finishUnstartedMany],
    ['anywayButton', web.manage.finishAnywayButton],
    ['anywayPending', web.manage.finishAnywayPending],
    ['failed', web.manage.finishFailed],
    ['failedPlain', web.manage.errors.finish_failed],
    ['alreadyFinished', web.manage.errors.already_finished],
    ['finishedNotice', web.manage.statusMessages.finished],
  ])('avslutningen: %s er nettets', (key, value) => {
    expect(FINISH_TEXT[key]).toBe(value);
  });

  it.each<[keyof typeof SIDE_AWARD_TEXT, string]>([
    ['heading', web.sideAwards.heading],
    ['empty', web.sideAwards.emptyLocked],
    ['finishedHint', web.sideAwards.finishedHint],
    ['none', web.sideAwards.winnerNoneOption],
    ['register', web.sideAwards.registerButton],
    ['registerPending', web.sideAwards.registeringPending],
    ['registered', web.sideAwards.registered],
    ['registeredNone', web.sideAwards.registeredNone],
    ['girCount', web.sideAwards.girTeamCountLabel],
    ['girRegistered', web.sideAwards.girRegistered],
  ])('sidepoengene: %s er nettets', (key, value) => {
    expect(SIDE_AWARD_TEXT[key]).toBe(value);
  });

  it('slagene til den som ikke har levert, teller, så det sier appen (#2752)', () => {
    expect(FINISH_APP_TEXT.matchNotSubmitted).toContain('Slagene deres teller fortsatt.');
    expect(FINISH_TEXT.notSubmitted).toContain('Slagene til dem som ikke har levert, teller fortsatt.');
    expect(FINISH_APP_TEXT.matchNotSubmitted).not.toContain('teller ikke');
    expect(FINISH_TEXT.notSubmitted).not.toContain('teller ikke');
  });

  it('matchene uten resultat (#3174): nettets ord', () => {
    expect(UNDECIDED_TEXT).toEqual(web.undecided);
  });

  it('matchene som følger runden (#3174): nettets ord', () => {
    expect(MATCHES_FINISH_TEXT.finishToo).toBe(source.admin.game.cta.matchesFinishToo);
    expect(MATCHES_FINISH_TEXT.neverStarted).toBe(source.admin.game.cta.matchesNeverStarted);
    expect(matchesFinishLines({ playing: 3, neverStarted: ['Singel 3'] })).toEqual([
      'De 3 matchene på runden avsluttes samtidig.',
      'Denne matchen startet aldri og gir ingen poeng: Singel 3. Skal den telle, må du starte den først.',
    ]);
    expect(matchesFinishLines({ playing: 0, neverStarted: [] })).toEqual([]);
  });

  it('kampene som ikke er startet (#3174): fem navn, eller bare antallet over fem', () => {
    const names = (count: number) => Array.from({ length: count }, (_, i) => `Singel ${i + 1}`);
    expect(unstartedText(names(5))).toContain('Singel 1, Singel 2, Singel 3, Singel 4, Singel 5.');
    expect(unstartedText(names(6))).toBe('6 matcher er ikke startet ennå. Avslutter du cupen nå, gir de ingen poeng.');
    expect(unstartedText([null])).toContain('Ikke startet ennå: ');
    expect(unstartedText([])).toBeNull();
    expect(unstartedText(undefined)).toBeNull();
  });

  it('sidepoeng-feilene er nettets', () => {
    expect(sideAwardFailureText('not_found')).toBe(web.sideAwards.errors.notFound);
    expect(sideAwardFailureText('not_a_participant')).toBe(web.sideAwards.errors.notParticipant);
    expect(sideAwardFailureText('save_failed')).toBe(web.sideAwards.errors.saveFailed);
    expect(sideAwardFailureText('invalid_counts', 4)).toBe('Tallet må være mellom 0 og 4.');
    expect(sideAwardFailureText('noe_nytt')).toBe(web.sideAwards.errors.saveFailed);
  });

  it('en kamp som ikke ble avsluttet, sier hvorfor', () => {
    expect(matchFinishFailureText('not_all_approved')).toContain('godkjenning');
    expect(matchFinishFailureText('not_active')).toContain('ikke i gang');
    expect(matchFinishFailureText('offline')).toContain('nett');
    expect(matchFinishFailureText('noe_nytt')).toBe('Klarte ikke å avslutte kampen. Prøv igjen.');
  });

  it('en cup som ikke ble avsluttet, navngir kampene', () => {
    expect(cupFinishFailureText('match_finish_failed', 'Singel 1, Singel 2')).toBe(
      'Disse kampene lot seg ikke avslutte: Singel 1, Singel 2. Prøv igjen — kampene som allerede er avsluttet, står.',
    );
    expect(cupFinishFailureText('finish_failed', '')).toBe(web.manage.errors.finish_failed);
  });

  it('det som mangler, står som i nettets hint', () => {
    expect(
      missingAwardsLine([
        { kind: 'ctp', holeNumber: 7 },
        { kind: 'ld', holeNumber: 9 },
        { kind: 'gir', holeNumber: 12 },
      ]),
    ).toBe('Nærmest pinnen (hull 7), Lengste drive (hull 9), GIR (hull 12)');
  });

  it('plassen står bare når et hull har flere vinnere', () => {
    const ctp = {
      id: 'a',
      kind: 'ctp' as const,
      holeNumber: 7,
      points: 1,
      slot: 2,
      slotCount: 3,
      winnerUserId: null,
      noWinner: false,
    };
    expect(sideAwardTitle(ctp)).toBe('Nærmest pinnen · hull 7 (2 av 3)');
    expect(sideAwardTitle({ ...ctp, slotCount: 1 })).toBe('Nærmest pinnen · hull 7');
    expect(
      sideAwardTitle({
        id: 'g',
        kind: 'gir',
        holeNumber: 12,
        points: 1,
        maxPerTeam: 4,
        team1Count: null,
        team2Count: null,
      }),
    ).toBe('GIR · hull 12');
  });
});

// #2283: hva boksen under en kåring viser avgjøres i `lib/cup/cupSideReports.ts` (`slotBoxView`,
// `girBoxView`), den samme som nettet leser. Her står koblingen: appen spør den og tegner svaret,
// uten en regel av eget. Ordlyden er låst i `cupSideReportsCopy.parity.test.ts`.
describe('boksene «Meldt inn fra kampene» bruker de delte avgjørelsene', () => {
  const slotCase = CUP_SLOT_BOX_CASES.find((c) => c.title === 'one answer, one match that has not answered')!;
  const girCase = CUP_GIR_BOX_CASES.find((c) => c.empty === null)!;

  beforeEach(() => {
    jest.mocked(slotBoxView).mockClear();
    jest.mocked(girBoxView).mockClear();
  });

  it('nærmest pinnen og lengste drive: spør slotBoxView og tegner svaret', () => {
    reportedSlotBox(slotCase.kind, slotCase.reports);
    expect(slotBoxView).toHaveBeenCalledWith(slotCase.reports);

    // «Ingen har meldt inn» er visningens avgjørelse, ikke appens: rapporten har linjer likevel.
    jest.mocked(slotBoxView).mockReturnValueOnce({ kind: 'none' });
    expect(reportedSlotBox(slotCase.kind, slotCase.reports)).toEqual({
      lines: [],
      missing: [],
      empty: CUP_REPORTED_FIXED.none,
    });

    // Og kampene som mangler, er de visningen bærer med seg, ikke rapportens.
    jest.mocked(slotBoxView).mockReturnValueOnce({
      kind: 'lines',
      lines: [],
      missing: [{ gameId: 'g9', matchLabel: 'Four-ball 9' }],
    });
    const shown = reportedSlotBox('ctp', { kind: 'ctp', holeNumber: 3, lines: [], missing: [] });
    expect(shown.missing.map((m) => m.text)).toEqual(['Four-ball 9 har ikke meldt inn']);
    expect(shown.empty).toBeNull();
  });

  it('GIR: spør girBoxView og tegner svaret', () => {
    if (girCase.reports === 'failed') throw new Error('fixture case is a failed read');
    reportedGirBox(girCase.reports, girCase.team1Name, girCase.team2Name);
    expect(girBoxView).toHaveBeenCalledWith(girCase.reports);

    jest.mocked(girBoxView).mockReturnValueOnce({ kind: 'none' });
    expect(reportedGirBox(girCase.reports, girCase.team1Name, girCase.team2Name)).toEqual({
      teams: [],
      missing: [],
      empty: CUP_REPORTED_FIXED.none,
    });

    jest.mocked(girBoxView).mockReturnValueOnce({
      kind: 'teams',
      team1: girCase.reports.team1,
      team2: girCase.reports.team2,
      maxPerTeam: girCase.reports.maxPerTeam,
      missing: [{ gameId: 'g9', matchLabel: 'Four-ball 9' }],
    });
    const shown = reportedGirBox({ ...girCase.reports, missing: [] }, girCase.team1Name, girCase.team2Name);
    expect(shown.missing.map((m) => m.text)).toEqual(['Four-ball 9 har ikke meldt inn']);
  });
});
