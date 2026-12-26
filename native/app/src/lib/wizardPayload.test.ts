// native/app/src/lib/wizardPayload.test.ts
// Kontrakt-porten mellom appens veiviser og webbens payload-bygger.
//
// Hele N6a hviler på at appen IKKE bygger sin egen `mode_config`. Byggeren er
// delt kode; det eneste appen eier er feltnavnene den fyller inn. Denne fila
// kjører derfor shim + delt bygger for hver av modiene appen lager og krever
// webbens payload-fasong tilbake — med riktig `kind`, riktig lagfordeling og
// `errorCode` udefinert.
//
// Blir én av dem rød, er det ikke testen som er feil: da har et feltnavn eller
// en regel driftet, og et spill opprettet i appen ville fått en annen rad enn
// det samme spillet opprettet på nettsiden.
import { MIXED_ROUND_READY_SETUPS } from '../../../../lib/games/mixedRound';
import { draftForTemplate, newPart, putPart } from '../../../../lib/games/mixedRoundDraft';
import { buildGameInsertPayload, parsePrizesFromFormData } from '../../../../lib/games/gamePayload';
import { FOUR_SEAT_PAIRINGS } from '../../../../lib/games/fourSeats';
import { buildMiniCupConfig } from '../../../../lib/games/miniCup';
import { parseSideTournamentFromFormData } from '../../../../lib/games/sideTournamentPayload';
import { formPlayerTeeBox } from '../../../../lib/games/teeChoice';
import {
  emptyPrizeDraft,
  prizeFieldName,
  type PrizeDraft,
  type PrizeSlotKey,
} from '../../../../lib/games/prizes';
import { isMatchplayFamily } from '../../../../lib/scoring/modes/types';
import { APP_SUPPORTED_MODES, type AppGameMode } from './appFormats';
import {
  buildDraftPayload,
  draftNeedsTeamAssignment,
  draftToFormData,
  isParStableford,
  mixedRoundReady,
  resolveRegistration,
  rosterForRegistration,
  teeOffInstant,
  type DraftPlayer,
  type GameDraft,
  withSlotHole,
} from './wizardPayload';
import { WizardFormData, asSharedFormData } from './wizardFormData';
import * as sharedSlotHoles from '../../../../lib/games/sideSlotHoles';

const COURSE = 'course-1';
const TEE = 'tee-1';

function solo(...ids: string[]): DraftPlayer[] {
  return ids.map((userId) => ({ userId, teeGender: 'M', teamNumber: null }));
}

function teamed(...pairs: [string, number][]): DraftPlayer[] {
  return pairs.map(([userId, teamNumber]) => ({
    userId,
    teeGender: 'M',
    teamNumber,
  }));
}

function draft(over: Partial<GameDraft> & { gameMode: AppGameMode }): GameDraft {
  return {
    name: 'Torsdagsrunden',
    courseId: COURSE,
    teeBoxId: TEE,
    teeOffAt: '2026-09-01T07:00:00.000Z',
    players: solo('a'),
    ...over,
  };
}

/** Modiene appen lager, med en roster som faktisk er publiserbar for hver. */
const CASES: {
  mode: AppGameMode;
  draft: GameDraft;
  modeConfig: Record<string, unknown>;
  players: { user_id: string; team_number: number | null; flight_number: number | null }[];
}[] = [
  {
    mode: 'stableford',
    draft: draft({ gameMode: 'stableford', players: solo('a', 'b', 'c') }),
    modeConfig: { kind: 'stableford', team_size: 1, points_table: 'standard' },
    players: [
      { user_id: 'a', team_number: null, flight_number: null },
      { user_id: 'b', team_number: null, flight_number: null },
      { user_id: 'c', team_number: null, flight_number: null },
    ],
  },
  // #3199: uten valg møter nummer 1 nummer 2, og siste vunne hull avgjør.
  {
    mode: 'mini_cup',
    draft: draft({ gameMode: 'mini_cup', players: solo('a', 'b', 'c', 'd') }),
    modeConfig: buildMiniCupConfig({ pairing: '12-34', tie: 'last_hole_won' }),
    players: ['a', 'b', 'c', 'd'].map((user_id, i) => ({ user_id, team_number: i + 1, flight_number: 1 })),
  },
  {
    mode: 'modified_stableford',
    draft: draft({ gameMode: 'modified_stableford', players: solo('a', 'b') }),
    modeConfig: {
      kind: 'modified_stableford',
      team_size: 1,
      points_table: 'modified',
    },
    players: [
      { user_id: 'a', team_number: null, flight_number: null },
      { user_id: 'b', team_number: null, flight_number: null },
    ],
  },
  {
    mode: 'singles_matchplay',
    draft: draft({
      gameMode: 'singles_matchplay',
      players: teamed(['a', 1], ['b', 2]),
    }),
    modeConfig: { kind: 'singles_matchplay', team_size: 1, teams_count: 2 },
    players: [
      { user_id: 'a', team_number: 1, flight_number: 1 },
      { user_id: 'b', team_number: 2, flight_number: 2 },
    ],
  },
  {
    mode: 'best_ball',
    draft: draft({
      gameMode: 'best_ball',
      players: teamed(['a', 1], ['b', 2], ['c', 1], ['d', 2]),
    }),
    modeConfig: { kind: 'best_ball', team_size: 2, teams_count: 2 },
    // Sortert på lag, og flight fra webbens default (lag 1+2 → flight 1).
    players: [
      { user_id: 'a', team_number: 1, flight_number: 1 },
      { user_id: 'c', team_number: 1, flight_number: 1 },
      { user_id: 'b', team_number: 2, flight_number: 1 },
      { user_id: 'd', team_number: 2, flight_number: 1 },
    ],
  },
  {
    mode: 'greensome_matchplay',
    draft: draft({
      gameMode: 'greensome_matchplay',
      players: teamed(['a', 1], ['b', 1], ['c', 2], ['d', 2]),
    }),
    modeConfig: {
      kind: 'greensome_matchplay',
      team_size: 2,
      teams_count: 2,
      allowance_pct: 100,
    },
    players: [
      { user_id: 'a', team_number: 1, flight_number: 1 },
      { user_id: 'b', team_number: 1, flight_number: 1 },
      { user_id: 'c', team_number: 2, flight_number: 2 },
      { user_id: 'd', team_number: 2, flight_number: 2 },
    ],
  },
  {
    mode: 'wolf',
    // #969: ingen lag ved publisering — slottene trekkes ved start.
    draft: draft({ gameMode: 'wolf', players: solo('a', 'b', 'c', 'd') }),
    modeConfig: {
      kind: 'wolf',
      team_size: 1,
      teams_count: 4,
      wolf_scoring: 'net',
    },
    players: [
      { user_id: 'a', team_number: null, flight_number: null },
      { user_id: 'b', team_number: null, flight_number: null },
      { user_id: 'c', team_number: null, flight_number: null },
      { user_id: 'd', team_number: null, flight_number: null },
    ],
  },
  {
    mode: 'bingo_bango_bongo',
    draft: draft({
      gameMode: 'bingo_bango_bongo',
      players: solo('a', 'b', 'c'),
    }),
    modeConfig: { kind: 'bingo_bango_bongo', team_size: 1 },
    players: [
      { user_id: 'a', team_number: null, flight_number: null },
      { user_id: 'b', team_number: null, flight_number: null },
      { user_id: 'c', team_number: null, flight_number: null },
    ],
  },
  {
    mode: 'skins',
    draft: draft({ gameMode: 'skins', players: solo('a', 'b', 'c') }),
    modeConfig: { kind: 'skins', team_size: 1, skins_scoring: 'net' },
    players: [
      { user_id: 'a', team_number: null, flight_number: null },
      { user_id: 'b', team_number: null, flight_number: null },
      { user_id: 'c', team_number: null, flight_number: null },
    ],
  },
  // #2755: Nassau, netto som standard og brutto når arrangøren velger det.
  {
    mode: 'nassau',
    draft: draft({ gameMode: 'nassau', players: solo('a', 'b', 'c', 'd') }),
    modeConfig: { kind: 'nassau', team_size: 1, nassau_scoring: 'net' },
    players: [
      { user_id: 'a', team_number: null, flight_number: null },
      { user_id: 'b', team_number: null, flight_number: null },
      { user_id: 'c', team_number: null, flight_number: null },
      { user_id: 'd', team_number: null, flight_number: null },
    ],
  },
  {
    mode: 'nassau',
    draft: draft({
      gameMode: 'nassau',
      players: solo('a', 'b', 'c', 'd'),
      setup: { nassauScoring: 'gross' },
    }),
    modeConfig: { kind: 'nassau', team_size: 1, nassau_scoring: 'gross' },
    players: [
      { user_id: 'a', team_number: null, flight_number: null },
      { user_id: 'b', team_number: null, flight_number: null },
      { user_id: 'c', team_number: null, flight_number: null },
      { user_id: 'd', team_number: null, flight_number: null },
    ],
  },
  // #2753 D3: samme mode_config som nettets egne tester (`strokeplayFd` og
  // `patsomeFd` i lib/games/gamePayload.test.ts).
  {
    mode: 'solo_strokeplay',
    draft: draft({ gameMode: 'solo_strokeplay', players: solo('a', 'b') }),
    modeConfig: { kind: 'solo_strokeplay', team_size: 1 },
    players: [
      { user_id: 'a', team_number: null, flight_number: null },
      { user_id: 'b', team_number: null, flight_number: null },
    ],
  },
  {
    mode: 'patsome',
    draft: draft({
      gameMode: 'patsome',
      players: teamed(['a', 1], ['b', 1], ['c', 2], ['d', 2]),
    }),
    // #3002 (F24): the app sends the share on holes 1–6, 85 when untouched.
    modeConfig: { kind: 'patsome', team_size: 2, teams_count: 2, patsome_scoring: 'net', fourball_allowance_pct: 85 },
    // flight = lag (DB-sjekken game_players_team_flight_consistency).
    players: [
      { user_id: 'a', team_number: 1, flight_number: 1 },
      { user_id: 'b', team_number: 1, flight_number: 1 },
      { user_id: 'c', team_number: 2, flight_number: 2 },
      { user_id: 'd', team_number: 2, flight_number: 2 },
    ],
  },
  // #2753 D3b: med nettets standarder, samme mode_config som nettets
  // `texasFd`/`ambroseFd`/`floridaFd`/`shambleFd` gir for samme valg.
  {
    mode: 'texas_scramble',
    draft: draft({
      gameMode: 'texas_scramble',
      players: teamed(['a', 1], ['b', 1], ['c', 2], ['d', 2]),
      setup: { teamSize: 2 },
    }),
    // #3002 (F23): a new Texas game starts on NGF's weighting.
    modeConfig: { kind: 'texas_scramble', team_size: 2, teams_count: 2, team_handicap_pct: 25, team_handicap_rule: 'ngf_weighted' },
    players: [
      { user_id: 'a', team_number: 1, flight_number: 1 },
      { user_id: 'b', team_number: 1, flight_number: 1 },
      { user_id: 'c', team_number: 2, flight_number: 2 },
      { user_id: 'd', team_number: 2, flight_number: 2 },
    ],
  },
  {
    mode: 'ambrose',
    draft: draft({
      gameMode: 'ambrose',
      players: teamed(['a', 1], ['b', 1], ['c', 2], ['d', 2]),
      setup: { teamSize: 2 },
    }),
    // #3002: Ambrose keeps its formula, the organiser's share.
    modeConfig: { kind: 'ambrose', team_size: 2, teams_count: 2, team_handicap_pct: 25, team_handicap_rule: 'sum_pct' },
    players: [
      { user_id: 'a', team_number: 1, flight_number: 1 },
      { user_id: 'b', team_number: 1, flight_number: 1 },
      { user_id: 'c', team_number: 2, flight_number: 2 },
      { user_id: 'd', team_number: 2, flight_number: 2 },
    ],
  },
  {
    mode: 'florida_scramble',
    // Standarden: tremannslag og 15 % av summen.
    draft: draft({
      gameMode: 'florida_scramble',
      players: teamed(['a', 1], ['b', 1], ['c', 1], ['d', 2], ['e', 2], ['f', 2]),
    }),
    modeConfig: { kind: 'florida_scramble', team_size: 3, teams_count: 2, team_handicap_pct: 15, team_handicap_rule: 'ngf_weighted' },
    players: [
      { user_id: 'a', team_number: 1, flight_number: 1 },
      { user_id: 'b', team_number: 1, flight_number: 1 },
      { user_id: 'c', team_number: 1, flight_number: 1 },
      { user_id: 'd', team_number: 2, flight_number: 2 },
      { user_id: 'e', team_number: 2, flight_number: 2 },
      { user_id: 'f', team_number: 2, flight_number: 2 },
    ],
  },
  {
    mode: 'shamble',
    // Standarden: firemannslag, shamble, to teller, netto.
    draft: draft({
      gameMode: 'shamble',
      players: teamed(['a', 1], ['b', 1], ['c', 1], ['d', 1], ['e', 2], ['f', 2], ['g', 2], ['h', 2]),
    }),
    modeConfig: {
      kind: 'shamble',
      team_size: 4,
      teams_count: 2,
      shamble_variant: 'shamble',
      shamble_count: 2,
      shamble_scoring: 'net',
    },
    players: [
      { user_id: 'a', team_number: 1, flight_number: 1 },
      { user_id: 'b', team_number: 1, flight_number: 1 },
      { user_id: 'c', team_number: 1, flight_number: 1 },
      { user_id: 'd', team_number: 1, flight_number: 1 },
      { user_id: 'e', team_number: 2, flight_number: 2 },
      { user_id: 'f', team_number: 2, flight_number: 2 },
      { user_id: 'g', team_number: 2, flight_number: 2 },
      { user_id: 'h', team_number: 2, flight_number: 2 },
    ],
  },
  {
    // #3209: plassene er arrangørens, og oppsettet går uendret gjennom.
    mode: 'mixed_round',
    draft: draft({
      gameMode: 'mixed_round',
      players: teamed(['a', 3], ['b', 1], ['c', 4], ['d', 2]),
      setup: { mixedRound: draftForTemplate('three_by_six') },
    }),
    modeConfig: MIXED_ROUND_READY_SETUPS.three_by_six,
    players: [
      { user_id: 'a', team_number: 3, flight_number: 1 },
      { user_id: 'b', team_number: 1, flight_number: 1 },
      { user_id: 'c', team_number: 4, flight_number: 1 },
      { user_id: 'd', team_number: 2, flight_number: 1 },
    ],
  },
];

describe('scramble-familien og shamble (#2753 D3b)', () => {
  const four = teamed(['a', 1], ['b', 1], ['c', 1], ['d', 1], ['e', 2], ['f', 2], ['g', 2], ['h', 2]);

  it('Texas uten valg starter på nettets standard: firemannslag, 10 % av summen', () => {
    const cfg = buildDraftPayload(draft({ gameMode: 'texas_scramble', players: four })).payload.mode_config;
    expect(cfg).toMatchObject({ team_size: 4, team_handicap_pct: 10 });
  });

  // #3002 (F23): appen sender regelen for et nytt spill, så validatoren
  // stempler den. Texas og Florida starter på forbundets vekting, Ambrose på
  // sin egen formel.
  it.each([
    ['texas_scramble', undefined, 'ngf_weighted'],
    ['florida_scramble', undefined, 'ngf_weighted'],
    ['ambrose', undefined, 'sum_pct'],
    ['texas_scramble', 'pct', 'sum_pct'],
    // «B: formelen» (27.11): Ambrose never sends the weighting.
    ['ambrose', 'ngf', 'sum_pct'],
  ] as const)('%s med regel %s gir team_handicap_rule %s', (gameMode, rule, expected) => {
    const cfg = buildDraftPayload(
      draft({ gameMode, players: four, setup: { teamSize: 4, teamHandicapRule: rule } }),
    ).payload.mode_config;
    expect(cfg).toMatchObject({ team_handicap_rule: expected });
  });

  it('Ambrose tremannslag bruker Ambrose-formelen', () => {
    const six = teamed(['a', 1], ['b', 1], ['c', 1], ['d', 2], ['e', 2], ['f', 2]);
    const cfg = buildDraftPayload(draft({ gameMode: 'ambrose', players: six, setup: { teamSize: 3 } })).payload
      .mode_config as { team_handicap_pct: number };
    expect(cfg.team_handicap_pct).toBeCloseTo(100 / 6, 2);
  });

  it('valgt lag-handicap og brutto bæres videre', () => {
    const gross = buildDraftPayload(
      draft({ gameMode: 'texas_scramble', players: four, setup: { teamHandicapSumPct: 0 } }),
    ).payload;
    expect(gross.errorCode).toBeUndefined();
    // #3002: a chosen share (brutto too) is «Egen prosent», so the rule is pct.
    expect(gross.mode_config).toMatchObject({ team_handicap_pct: 0, team_handicap_rule: 'sum_pct' });
  });

  it('champagne med tre som teller og brutto', () => {
    const cfg = buildDraftPayload(
      draft({
        gameMode: 'shamble',
        players: four,
        setup: { shambleVariant: 'champagne', shambleCount: 3, shambleScoring: 'gross' },
      }),
    ).payload.mode_config;
    expect(cfg).toMatchObject({ shamble_variant: 'champagne', shamble_count: 3, shamble_scoring: 'gross' });
  });

  it('Florida med par gir nettets unsupported_mode_size_combo', () => {
    const pairs = teamed(['a', 1], ['b', 1], ['c', 2], ['d', 2]);
    const result = buildDraftPayload(draft({ gameMode: 'florida_scramble', players: pairs, setup: { teamSize: 2 } }));
    expect(result.payload.errorCode).toBe('unsupported_mode_size_combo');
  });

  it('ujevne lag gir nettets team_balance', () => {
    const uneven = teamed(['a', 1], ['b', 1], ['c', 1], ['d', 1], ['e', 2], ['f', 2]);
    expect(buildDraftPayload(draft({ gameMode: 'texas_scramble', players: uneven })).payload.errorCode).toBe(
      'team_balance',
    );
  });

  // Som best ball (webbens skjema): en spiller uten lag går som
  // `unassigned_player_id`, og en påkrevd liste gir `bad_team` (#3097 PR 5).
  it('en spiller uten lag kommer ikke i slottene, og lag-modusen krever tildeling', () => {
    const missing = [...teamed(['a', 1], ['b', 1], ['c', 2], ['d', 2]), { userId: 'e', teeGender: 'M' as const, teamNumber: null }];
    const input = draft({ gameMode: 'texas_scramble', players: missing, setup: { teamSize: 2 } });
    expect(buildDraftPayload(input).payload.players.map((p) => p.user_id)).not.toContain('e');
    expect(draftNeedsTeamAssignment(input)).toBe(true);
  });

  it('et lag-handicap over hele snittet gir nettets bad_allowance', () => {
    const result = buildDraftPayload(
      draft({ gameMode: 'texas_scramble', players: four, setup: { teamHandicapSumPct: 40 } }),
    );
    expect(result.payload.errorCode).toBe('bad_allowance');
  });
});

describe('de nye formatene i D3 (#2753)', () => {
  it('Patsome med brutto bærer valget videre', () => {
    const input = draft({
      gameMode: 'patsome',
      players: teamed(['a', 1], ['b', 1], ['c', 2], ['d', 2]),
      setup: { patsomeScoring: 'gross' },
    });
    expect(buildDraftPayload(input).payload.mode_config).toMatchObject({ patsome_scoring: 'gross' });
    // #3002 (F24): andelen på hull 1–6 sendes alltid, 85 når feltet står tomt.
    expect(buildDraftPayload(input).payload.mode_config).toMatchObject({ fourball_allowance_pct: 85 });
    expect(
      buildDraftPayload({ ...input, setup: { ...input.setup, patsomeFourballAllowancePct: 90 } }).payload
        .mode_config,
    ).toMatchObject({ fourball_allowance_pct: 90 });
  });

  it('Patsome med et lag på tre gir nettets team_balance', () => {
    const input = draft({
      gameMode: 'patsome',
      players: teamed(['a', 1], ['b', 1], ['c', 1], ['d', 2]),
    });
    expect(buildDraftPayload(input).payload.errorCode).toBe('team_balance');
  });

  it('Patsome med tre spillere gir nettets min_players_for_mode', () => {
    const input = draft({ gameMode: 'patsome', players: teamed(['a', 1], ['b', 1], ['c', 2]) });
    expect(buildDraftPayload(input).payload.errorCode).toBe('min_players_for_mode');
  });

  // #2755: spillergrensene er nettets (`START_COUNT_RANGES.nassau`, 2–16).
  it('Nassau med én spiller gir nettets min_players_for_mode', () => {
    expect(
      buildDraftPayload(draft({ gameMode: 'nassau', players: solo('a') })).payload.errorCode,
    ).toBe('min_players_for_mode');
  });

  it('Nassau med 17 spillere gir nettets too_many_players_for_mode', () => {
    const ids = Array.from({ length: 17 }, (_, i) => `p${i}`);
    expect(
      buildDraftPayload(draft({ gameMode: 'nassau', players: solo(...ids) })).payload.errorCode,
    ).toBe('too_many_players_for_mode');
  });

  it('Nassau med 2 og 16 spillere publiserer uten feilkode', () => {
    const ids = Array.from({ length: 16 }, (_, i) => `p${i}`);
    expect(buildDraftPayload(draft({ gameMode: 'nassau', players: solo('a', 'b') })).payload.errorCode).toBeUndefined();
    expect(buildDraftPayload(draft({ gameMode: 'nassau', players: solo(...ids) })).payload.errorCode).toBeUndefined();
  });

  it('slagspill uten spillere gir nettets min_players_for_mode', () => {
    expect(buildDraftPayload(draft({ gameMode: 'solo_strokeplay', players: [] })).payload.errorCode).toBe(
      'min_players_for_mode',
    );
  });

  it('slagspill med brutto lagrer andelen 0, som på nettet', () => {
    const input = draft({ gameMode: 'solo_strokeplay', players: solo('a'), hcpAllowancePct: 0 });
    expect(buildDraftPayload(input).payload.hcp_allowance_pct).toBe(0);
  });
});

describe('payload-paritet for alle modiene appen lager', () => {
  it('dekker nøyaktig APP_SUPPORTED_MODES', () => {
    expect([...new Set(CASES.map((c) => c.mode))].sort()).toEqual([...APP_SUPPORTED_MODES].sort());
  });

  it.each(CASES)('$mode publiserer uten feilkode', ({ draft: input }) => {
    expect(buildDraftPayload(input).payload.errorCode).toBeUndefined();
  });

  it.each(CASES)('$mode gir riktig mode_config', ({ draft: input, modeConfig }) => {
    expect(buildDraftPayload(input).payload.mode_config).toEqual(modeConfig);
  });

  it.each(CASES)('$mode gir riktige spiller-rader', ({ draft: input, players }) => {
    expect(buildDraftPayload(input).payload.players).toEqual(players);
  });

  it.each(CASES)('$mode gir webbens base-felter', ({ draft: input, mode }) => {
    const { payload } = buildDraftPayload(input);
    expect(payload).toMatchObject({
      name: 'Torsdagsrunden',
      course_id: COURSE,
      tee_box_id: TEE,
      game_mode: mode,
      // #2942: an empty share is the format's default, 85 for best ball (NGF).
      hcp_allowance_pct: mode === 'best_ball' ? 85 : 100,
      require_peer_approval: false,
      score_visibility: 'live',
      // Utenfor v1 — skal falle til webbens defaults, ikke til noe appen fant på.
      entry_fee_kr: 0,
      payment_link: null,
      registration_mode: 'invite_only',
      registration_type: 'solo',
      let_friends_skip_gate: false,
    });
  });
});

describe('Minicup (#3199)', () => {
  const miniCup = (over: Partial<GameDraft>) =>
    buildDraftPayload(draft({ gameMode: 'mini_cup', players: solo('a', 'b', 'c', 'd'), ...over })).payload;

  it.each(FOUR_SEAT_PAIRINGS)('semifinalene %s og færrest slag blir med', (miniCupPairing) => {
    const payload = miniCup({ setup: { miniCupPairing, miniCupTie: 'fewest_strokes' } });
    expect(payload.errorCode).toBeUndefined();
    expect(payload.mode_config).toMatchObject(buildMiniCupConfig({ pairing: miniCupPairing, tie: 'fewest_strokes' }));
  });

  it('skjult stilling og shotgun fra et annet format følger ikke med', () => {
    const payload = miniCup({
      scoreVisibility: 'reveal',
      startType: 'shotgun',
      registrationMode: 'open',
      registrationCap: 4,
    });
    expect(payload.errorCode).toBeUndefined();
    expect(payload).toMatchObject({ score_visibility: 'live', start_type: 'first_tee', registration_cap: 4 });
  });

  it.each([2, 3])('%i plasser avvises som på nettet: runden kunne aldri startet', (registrationCap) => {
    expect(miniCup({ registrationMode: 'open', registrationCap }).errorCode).toBe('bad_registration_cap');
  });

  it('andre format beholder de tre valgene', () => {
    const payload = buildDraftPayload(
      draft({
        gameMode: 'stableford',
        players: solo('a', 'b', 'c', 'd'),
        scoreVisibility: 'reveal',
        startType: 'shotgun',
        registrationMode: 'open',
        registrationCap: 2,
      }),
    ).payload;
    expect(payload).toMatchObject({ score_visibility: 'reveal', start_type: 'shotgun', registration_cap: 2 });
  });
});

describe('shimmen mater den delte byggeren', () => {
  // Den ene antakelsen castet i `asSharedFormData` hviler på: byggeren leser
  // kun `get()` og `getAll()` (#2210 la til `getAll('unassigned_player_id')`).
  // Kalles den med en shim som IKKE har de andre metodene, og den likevel gir
  // samme payload, er antakelsen bevist og ikke bare påstått.
  it('gir samme payload som et rått get()/getAll()-objekt', () => {
    const input = draft({ gameMode: 'stableford', players: solo('a', 'b') });
    const fields = draftToFormData(input).toObject();
    const readOnly = {
      get: (name: string): string | null => fields[name] ?? null,
      getAll: (name: string): string[] =>
        name in fields ? [fields[name]!] : [],
    } as unknown as FormData;

    // #3097 PR 5: appen sender `teeIntervalAllowed` som nettets `actions.ts`.
    expect(buildGameInsertPayload(readOnly, 'publish', { teeIntervalAllowed: true })).toEqual(
      buildDraftPayload(input).payload,
    );
  });

  it('lagrer verdier som strenger, og null sletter feltet', () => {
    const form = new WizardFormData();
    form.set('side_ld_count', 2).set('side_tournament_enabled', true);
    expect(form.get('side_ld_count')).toBe('2');
    expect(form.get('side_tournament_enabled')).toBe('true');

    form.set('side_ld_count', null);
    expect(form.get('side_ld_count')).toBeNull();
    expect(form.has('side_ld_count')).toBe(false);
    expect(form.getAll('side_tournament_enabled')).toEqual(['true']);
  });
});

describe('Byttelag (#3209)', () => {
  const four = teamed(['a', 1], ['b', 2], ['c', 3], ['d', 4]);
  const ready = { mixedRound: draftForTemplate('six_six_six') };

  it('valg fra et annet format følger ikke med', () => {
    const { payload } = buildDraftPayload(
      draft({
        gameMode: 'mixed_round',
        players: four,
        setup: ready,
        registrationMode: 'open',
        registrationType: 'team',
        letFriendsSkipGate: true,
        registrationCap: 8,
        startType: 'shotgun',
        repeatWeekly: true,
        holeChoice: 'front9',
      }),
    );
    expect(payload.errorCode).toBeUndefined();
    expect(payload).toMatchObject({
      registration_mode: 'invite_only',
      registration_type: 'solo',
      let_friends_skip_gate: false,
      registration_cap: null,
      start_type: 'first_tee',
      repeat_weekly: false,
      hole_range: { from: 1, to: 18 },
    });
  });

  it('et halvferdig oppsett sendes ikke, og runden blir ikke lagret', () => {
    const nine = draftForTemplate('nine_nine');
    const half = { ...nine, parts: putPart([], newPart('all', { from: 1, to: 9 }, [])) };
    for (const setup of [undefined, { mixedRound: half }]) {
      const input = draft({ gameMode: 'mixed_round', players: four, setup });
      expect(draftToFormData(input).has('mixed_round_setup')).toBe(false);
      expect(buildDraftPayload(input).payload.errorCode).toBe('mixed_round_setup_unreadable');
      expect(mixedRoundReady(input)).toBe(false);
    }
  });

  it('er klar med fire på hver sin plass, gjest eller ikke', () => {
    const readyWith = (players: DraftPlayer[]) => mixedRoundReady(draft({ gameMode: 'mixed_round', players, setup: ready }));
    expect(readyWith(four)).toBe(true);
    expect(readyWith([...four.slice(0, 3), { ...four[3]!, isGuest: true }])).toBe(true);
    expect(readyWith(four.slice(0, 3))).toBe(false);
    expect(readyWith(solo('a', 'b', 'c', 'd'))).toBe(false);
    expect(readyWith(teamed(['a', 1], ['b', 2], ['c', 3], ['d', 3]))).toBe(false);
  });
});

describe('#2479: lagnavnene', () => {
  it('sender `team_name_<N>` for lag med spillere, og byggeren gir `team_names`', () => {
    const input = draft({
      gameMode: 'best_ball',
      players: teamed(['a', 1], ['b', 1], ['c', 2], ['d', 2]),
      teamNames: { 1: ' Slicerne ', 2: '', 3: 'Ingen spillere' },
    });
    const form = draftToFormData(input);
    expect(form.get('team_name_1')).toBe(' Slicerne ');
    expect(form.has('team_name_2')).toBe(false);
    expect(form.has('team_name_3')).toBe(false);
    expect(buildDraftPayload(input).payload.team_names).toEqual({ '1': 'Slicerne' });
  });

  it('et navn på to tegn gir byggerens feilkode', () => {
    const input = draft({ gameMode: 'best_ball', players: teamed(['a', 1], ['b', 1]), teamNames: { 1: 'Ab' } });
    expect(buildDraftPayload(input).payload.errorCode).toBe('team_name_too_short');
  });
});

describe('#3099: telefonens tidssone', () => {
  it('sender sonen i `timezone`, som nettets skjulte felt', () => {
    const form = draftToFormData(draft({ gameMode: 'stableford', timezone: 'Asia/Dubai' }));
    expect(form.get('timezone')).toBe('Asia/Dubai');
  });

  it('uten sone står feltet tomt, og den delte regelen gir Oslo', () => {
    const form = draftToFormData(draft({ gameMode: 'stableford' }));
    expect(form.get('timezone')).toBe('');
  });
});

describe('feltnavn webben er fasit for', () => {
  it('bruker checkbox-semantikk («on») for makker-godkjenning', () => {
    const off = draftToFormData(draft({ gameMode: 'stableford' }));
    expect(off.get('require_peer_approval')).toBeNull();

    const on = draftToFormData(
      draft({ gameMode: 'stableford', requirePeerApproval: true }),
    );
    expect(on.get('require_peer_approval')).toBe('on');
    expect(
      buildGameInsertPayload(asSharedFormData(on), 'publish').require_peer_approval,
    ).toBe(true);
  });

  it('nøkler tee-kjønn på bruker-id og spiller-slots på indeks', () => {
    const form = draftToFormData(
      draft({
        gameMode: 'singles_matchplay',
        players: [
          { userId: 'u-1', teeGender: 'D', teamNumber: 1 },
          { userId: 'u-2', teeGender: 'J', teamNumber: 2 },
        ],
      }),
    );
    expect(form.get('player_0_id')).toBe('u-1');
    expect(form.get('player_1_id')).toBe('u-2');
    expect(form.get('player_u-1_gender')).toBe('D');
    expect(form.get('player_u-2_gender')).toBe('J');
  });

  // #3105: webbens `formPlayerTeeBox` leser `player_${userId}_tee_box`; tomt = rundens tee.
  it('nøkler spillerens egen tee på bruker-id, tomt når spilleren ikke har en', () => {
    const form = draftToFormData(
      draft({
        gameMode: 'singles_matchplay',
        players: [
          { userId: 'u-1', teeGender: 'D', teamNumber: 1, teeBoxId: 'tee-red' },
          { userId: 'u-2', teeGender: 'J', teamNumber: 2 },
          { userId: 'u-3', teeGender: 'M', teamNumber: null, teeBoxId: null },
        ],
      }),
    );
    expect(form.get('player_u-1_tee_box')).toBe('tee-red');
    expect(form.get('player_u-2_tee_box')).toBe('');
    expect(form.get('player_u-3_tee_box')).toBe('');
    // Og webbens leser forstår det: egen tee, ellers rundens (`null`).
    const courseTees = new Set(['tee-red']);
    expect(formPlayerTeeBox(asSharedFormData(form), 'u-1', TEE, courseTees)).toBe('tee-red');
    expect(formPlayerTeeBox(asSharedFormData(form), 'u-2', TEE, courseTees)).toBeNull();
  });

  it('slår sideturneringens tellere av når bryteren står av', () => {
    const form = draftToFormData(
      draft({
        gameMode: 'stableford',
        sideTournamentEnabled: false,
        sideLdCount: 2,
        sideCtpCount: 1,
      }),
    );
    expect(form.get('side_tournament_enabled')).toBe('false');
    expect(form.get('side_ld_count')).toBe('0');
    expect(form.get('side_ctp_count')).toBe('0');
  });

  it('#2283: sender hullet for hver plass opp til antallet, og tomt felt for en plass uten hull', () => {
    const form = draftToFormData(
      draft({
        gameMode: 'stableford',
        sideTournamentEnabled: true,
        sideLdCount: 1,
        sideCtpCount: 2,
        sideLdHoles: [9, 12],
        sideCtpHoles: [7],
      }),
    );
    expect(form.get('side_ld_hole_1')).toBe('9');
    // Plass 2 for lengste drive er over antallet: aldri sendt.
    expect(form.has('side_ld_hole_2')).toBe(false);
    expect(form.get('side_ctp_hole_1')).toBe('7');
    expect(form.get('side_ctp_hole_2')).toBe('');
  });

  it('#2283: sender ingen hull når sideturneringen står av', () => {
    const form = draftToFormData(
      draft({ gameMode: 'stableford', sideTournamentEnabled: false, sideCtpCount: 1, sideCtpHoles: [7] }),
    );
    expect(form.has('side_ctp_hole_1')).toBe(false);
  });

  it('bærer LD-/CTP-tellerne når bryteren står på', () => {
    const form = draftToFormData(
      draft({
        gameMode: 'stableford',
        sideTournamentEnabled: true,
        sideLdCount: 1,
        sideCtpCount: 2,
      }),
    );
    expect(form.get('side_tournament_enabled')).toBe('true');
    expect(form.get('side_ld_count')).toBe('1');
    expect(form.get('side_ctp_count')).toBe('2');
  });
});

describe('lag-tildeling', () => {
  // #3097 PR 5: som nettet sendes en spiller uten lag som `unassigned_player_id`.
  // Med påkrevd liste svarer den delte byggeren `bad_team`; steg 4 stopper før det.
  it('en spiller uten lag på en påkrevd liste gir byggerens bad_team, som nettet', () => {
    const { payload } = buildDraftPayload(
      draft({
        gameMode: 'best_ball',
        players: [
          ...teamed(['a', 1], ['b', 1], ['c', 2], ['d', 2]),
          { userId: 'e', teeGender: 'M', teamNumber: null },
        ],
      }),
    );
    expect(payload.errorCode).toBe('bad_team');
  });

  it('beholder alle spillere i wolf, uten lagnummer', () => {
    const { payload } = buildDraftPayload(
      draft({
        gameMode: 'wolf',
        players: teamed(['a', 1], ['b', 2], ['c', 1]),
      }),
    );
    expect(payload.players).toEqual([
      { user_id: 'a', team_number: null, flight_number: null },
      { user_id: 'b', team_number: null, flight_number: null },
      { user_id: 'c', team_number: null, flight_number: null },
    ]);
  });
});

describe('oppsett-feltene', () => {
  it('par-stableford får lag og flight', () => {
    const { payload } = buildDraftPayload(
      draft({
        gameMode: 'stableford',
        players: teamed(['a', 1], ['b', 1], ['c', 2], ['d', 2]),
        setup: { stablefordTeamSize: 2 },
      }),
    );
    expect(payload.mode_config).toEqual({
      kind: 'stableford',
      team_size: 2,
      points_table: 'standard',
    });
    expect(payload.players).toEqual([
      { user_id: 'a', team_number: 1, flight_number: 1 },
      { user_id: 'b', team_number: 1, flight_number: 1 },
      { user_id: 'c', team_number: 2, flight_number: 2 },
      { user_id: 'd', team_number: 2, flight_number: 2 },
    ]);
  });

  it('brutto-toggle og kroner per enhet når de er satt', () => {
    const { payload } = buildDraftPayload(
      draft({
        gameMode: 'skins',
        players: solo('a', 'b'),
        setup: { skinsScoring: 'gross', krPerUnit: 50 },
      }),
    );
    expect(payload.mode_config).toEqual({
      kind: 'skins',
      team_size: 1,
      skins_scoring: 'gross',
      kr_per_unit: 50,
    });
  });

  it('wolf brutto gir wolf_scoring gross (#2880)', () => {
    const { payload } = buildDraftPayload(
      draft({ gameMode: 'wolf', players: solo('a', 'b', 'c', 'd'), setup: { wolfScoring: 'gross' } }),
    );
    expect(payload.mode_config).toEqual({
      kind: 'wolf',
      team_size: 1,
      teams_count: 4,
      wolf_scoring: 'gross',
    });
  });

  it('greensome-andelen kan settes ned fra 100', () => {
    const { payload } = buildDraftPayload(
      draft({
        gameMode: 'greensome_matchplay',
        players: teamed(['a', 1], ['b', 1], ['c', 2], ['d', 2]),
        setup: { greensomeAllowancePct: 90 },
      }),
    );
    expect(payload.mode_config).toMatchObject({ allowance_pct: 90 });
  });
});

describe('teeOffInstant — regresjonsvakt for tee-off-en som ble lagret en time feil', () => {
  // Feilen (simulator 2026-08-31): pickerens Date gikk om en veggklokke-streng
  // og inn i webbens `parseOsloDateTimeLocal`, som avgjoer sommer-/vintertid ved
  // aa STRENG-SAMMENLIGNE Intl-utdata mot 'GMT+2'. Under Hermes slaar ikke den
  // sammenligningen til, saa en august-dato fikk vintertidens +01:00.
  //
  // ⚠️ Den FOERSTE utgaven av denne vakten var verdiloes: den asserterte
  // `teeOffInstant(d) === d.toISOString()`, som er en identitet, og paa en norsk
  // maskin er lokaltid == Oslo-veggklokke, saa selv en gjeninnfoert
  // Oslo-konvertering ga samme svar. Evaluatoren gjeninnfoerte feilen og alle
  // 499 testene forble groenne. Vakten maatte derfor gjoeres om helt:
  //   1. `jest.config.js` pinner TZ=UTC, saa lokaltid og Oslo IKKE er samme tall.
  //   2. Vi gaar gjennom den EKTE payload-veien, ikke bare helperen.
  //   3. En strukturell sjekk forbyr importen uansett tidssone.
  it('pinner TZ=UTC, ellers kan ikke vakten under skille de to', () => {
    // Uten dette er resten av denne describe-blokka teater.
    expect(new Date(2026, 7, 31, 23, 0).toISOString()).toBe('2026-08-31T23:00:00.000Z');
  });

  it.each([
    ['sommertid (CEST — feilen bommet her)', new Date(2026, 7, 31, 23, 0)],
    ['vintertid (CET)', new Date(2026, 11, 24, 14, 30)],
  ])('skriver pickerens eget oeyeblikk til scheduled_tee_off_at (%s)', (_n, picked: Date) => {
    const form = draftToFormData(draft({ gameMode: 'stableford', teeOffAt: teeOffInstant(picked) }));
    // Verdien som faktisk naar `games.scheduled_tee_off_at`. En gjeninnfoert
    // Oslo-konvertering forskyver denne med en eller to timer under TZ=UTC.
    expect(form.get('scheduled_tee_off_at')).toBe(picked.toISOString());
  });

  it('verken payload-laget eller datalaget IMPORTERER webbens Oslo-parser', () => {
    // Strukturell og tidssone-uavhengig: selve importen ER feilen. Holder selv
    // om noen skulle fjerne TZ-pinningen over.
    //
    // Vi matcher import-setningen, ikke navnet: begge filene OMTALER helperen i
    // kommentarer nettopp for aa forklare hvorfor den ikke skal brukes, og en
    // naiv `toContain` ville gjort de forklaringene ulovlige.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const fs = require('fs') as typeof import('fs');
    for (const rel of ['./wizardPayload.ts', '../data/createGame.ts']) {
      const src = fs.readFileSync(require.resolve(rel), 'utf8');
      const importsIt = /import\s*(type\s*)?\{[^}]*\bparseOsloDateTimeLocal\b[^}]*\}/s.test(src);
      expect({ file: rel, importsOsloParser: importsIt }).toEqual({
        file: rel,
        importsOsloParser: false,
      });
    }
  });
});

describe('standardandelen når feltet står tomt (#2942)', () => {
  // NGF vedlegg C, s. 75: four-ball slagspill og four-ball stableford 85 %,
  // individuelt spill 100 %. Tomt felt er formatets standard, som på nettet.
  const PAIRS = teamed(['a', 1], ['b', 1], ['c', 2], ['d', 2]);

  it('best ball uten tall sender 85', () => {
    expect(buildDraftPayload(draft({ gameMode: 'best_ball', players: PAIRS })).payload.hcp_allowance_pct).toBe(85);
  });

  it.each(['stableford', 'modified_stableford'] as const)('%s i par uten tall sender 85', (mode) => {
    const input = draft({ gameMode: mode, players: PAIRS, setup: { stablefordTeamSize: 2 } });
    expect(buildDraftPayload(input).payload.hcp_allowance_pct).toBe(85);
  });

  it('stableford alene uten tall sender 100', () => {
    expect(buildDraftPayload(draft({ gameMode: 'stableford', players: solo('a', 'b') })).payload.hcp_allowance_pct).toBe(
      100,
    );
  });

  it('et skrevet tall (90) sendes som det er', () => {
    const input = draft({ gameMode: 'best_ball', players: PAIRS, hcpAllowancePct: 90 });
    expect(buildDraftPayload(input).payload.hcp_allowance_pct).toBe(90);
  });

  it('en lekket «Par» gjør ikke wolf til et 85-format', () => {
    const input = draft({ gameMode: 'wolf', players: solo('a', 'b', 'c'), setup: { stablefordTeamSize: 2 } });
    expect(buildDraftPayload(input).payload.hcp_allowance_pct).toBe(100);
  });
});

describe('lekkasje av stablefordTeamSize paa tvers av format-bytte', () => {
  // Evaluator-funn i #1854. Veiviseren lar arrangoeren gaa tilbake til steg 1 og
  // bytte format etter aa ha vaert innom oppsettet. `stablefordTeamSize: 2`
  // («Par») ble haengende ved, og siden regelen den gang bare spurte
  // «er team_size 2?» — uten aa spoerre HVILKET format — trodde wolf, skins og
  // BBB at de var lag-modi. `orderedSlots` DROPPER spillere uten lagtildeling i
  // en lag-modus, saa payloaden ble TOM: publisering doede med
  // «Formatet trenger flere spillere» mens tre spillere sto valgt. Feltet har
  // ingen UI utenfor stableford-familien, saa arrangoeren kunne ikke angre.
  const LEAKED = { stablefordTeamSize: 2 } as const;

  it.each(['wolf', 'skins', 'bingo_bango_bongo', 'singles_matchplay', 'best_ball'] as const)(
    'isParStableford er false for %s selv med team_size 2',
    (mode) => {
      expect(isParStableford(mode, LEAKED)).toBe(false);
    },
  );

  it.each(['stableford', 'modified_stableford'] as const)(
    'isParStableford er true for %s med team_size 2',
    (mode) => {
      expect(isParStableford(mode, LEAKED)).toBe(true);
    },
  );

  it.each(['wolf', 'skins', 'bingo_bango_bongo'] as const)(
    '%s krever ikke lagtildeling selv med lekket team_size',
    (mode) => {
      expect(
        draftNeedsTeamAssignment(draft({ gameMode: mode, setup: LEAKED })),
      ).toBe(false);
    },
  );

  it('wolf beholder ALLE spillerne selv med lekket team_size', () => {
    // Kjernen i feilen: dette var 0 spillere foer fiksen.
    const payload = buildDraftPayload(
      draft({ gameMode: 'wolf', players: solo('a', 'b', 'c'), setup: LEAKED }),
    ).payload;
    expect(payload.errorCode).toBeUndefined();
    expect(payload.players).toHaveLength(3);
    expect(payload.players.every((p) => p.team_number === null)).toBe(true);
  });
});

describe('best ball-flight for lag 3 og 4', () => {
  // Webbens default (`useGameFormState.ts`): lag 1-2 spiller i flight 1, lag 3-4
  // i flight 2. Staging-runden brukte bare to lag, saa den oevre halvdelen av
  // regelen var uproevd — evaluator-funn i #1854.
  it('legger lag 3 og 4 i flight 2', () => {
    const payload = buildDraftPayload(
      draft({
        gameMode: 'best_ball',
        players: [
          { userId: 'a', teeGender: 'M', teamNumber: 1 },
          { userId: 'b', teeGender: 'M', teamNumber: 1 },
          { userId: 'c', teeGender: 'M', teamNumber: 2 },
          { userId: 'd', teeGender: 'M', teamNumber: 2 },
          { userId: 'e', teeGender: 'M', teamNumber: 3 },
          { userId: 'f', teeGender: 'M', teamNumber: 3 },
          { userId: 'g', teeGender: 'M', teamNumber: 4 },
          { userId: 'h', teeGender: 'M', teamNumber: 4 },
        ],
      }),
    ).payload;
    expect(payload.errorCode).toBeUndefined();
    expect(
      payload.players.map((p) => [p.team_number, p.flight_number]),
    ).toEqual([[1, 1], [1, 1], [2, 1], [2, 1], [3, 2], [3, 2], [4, 2], [4, 2]]);
  });
});

// #2148: best ball tar opptil 20 par, og standard-flighten er to par per flight,
// samme regel som nettsiden (`defaultFlightForTeam`).
describe('best ball med flere enn fire par (#2148)', () => {
  it('12 spillere i seks par gir flight 1, 1, 2, 2, 3, 3 per par, og alle 12 er med', () => {
    const pairs: [string, number][] = Array.from({ length: 12 }, (_, i) => [
      `p${i}`,
      Math.floor(i / 2) + 1,
    ]);
    const { payload } = buildDraftPayload(draft({ gameMode: 'best_ball', players: teamed(...pairs) }));
    expect(payload.errorCode).toBeUndefined();
    expect(payload.players).toHaveLength(12);
    expect(payload.players.map((p) => [p.team_number, p.flight_number])).toEqual([
      [1, 1], [1, 1], [2, 1], [2, 1], [3, 2], [3, 2],
      [4, 2], [4, 2], [5, 3], [5, 3], [6, 3], [6, 3],
    ]);
  });

  it('40 spillere i 20 par bygges uten feil, med flight 10 på par 20', () => {
    const pairs: [string, number][] = Array.from({ length: 40 }, (_, i) => [
      `p${i}`,
      Math.floor(i / 2) + 1,
    ]);
    const { payload } = buildDraftPayload(draft({ gameMode: 'best_ball', players: teamed(...pairs) }));
    expect(payload.errorCode).toBeUndefined();
    expect(payload.players).toHaveLength(40);
    expect(payload.players.at(-1)).toMatchObject({ team_number: 20, flight_number: 10 });
  });
});

// #2749 PR B: kontingent, betalingslenke og premiebord fra appens veiviser, gjennom
// de samme delte parserne som `data/createGame.ts` kaller.
describe('kontingent og premiebord', () => {
  const prizes = (filled: Partial<Record<PrizeSlotKey, [string, string?]>>): PrizeDraft => {
    const out = emptyPrizeDraft();
    for (const [key, [description, sponsor]] of Object.entries(filled) as [PrizeSlotKey, [string, string?]][]) {
      out[key] = { description, sponsor: sponsor ?? '', sponsorLogoPath: '' };
    }
    return out;
  };

  /** Det `createGame.ts` gjør: den delte byggeren og premie-parseren med spillets form. */
  function saved(d: GameDraft) {
    const { form, payload } = buildDraftPayload(d);
    const side = parseSideTournamentFromFormData(asSharedFormData(form), payload.hole_range);
    if (!side.ok) throw new Error(side.errorCode);
    return {
      payload,
      prizes: parsePrizesFromFormData(asSharedFormData(form), {
        hasPodium: !isMatchplayFamily(payload.game_mode),
        ldCount: side.payload.ldCount,
        ctpCount: side.payload.ctpCount,
      }),
    };
  }

  it('250 kr, lenke og to premier gir de samme kolonnene som nettet', () => {
    const { payload, prizes: rows } = saved(
      draft({
        gameMode: 'stableford',
        entryFeeKr: 250,
        paymentLink: ' https://vipps.no/betal ',
        prizes: prizes({ placement_1: ['Middag for to', 'Byneset Sport'], placement_2: ['Tolv baller'] }),
      }),
    );
    expect(payload.errorCode).toBeUndefined();
    expect(payload.entry_fee_kr).toBe(250);
    expect(payload.payment_link).toBe('https://vipps.no/betal');
    expect(rows).toEqual([
      { category: 'placement', position: 1, description: 'Middag for to', sponsor: 'Byneset Sport', sponsorLogoPath: null },
      { category: 'placement', position: 2, description: 'Tolv baller', sponsor: null, sponsorLogoPath: null },
    ]);
  });

  it('kontingent 0 lagrer ingen lenke', () => {
    const { payload } = saved(draft({ gameMode: 'stableford', entryFeeKr: 0, paymentLink: '12345' }));
    expect(payload.entry_fee_kr).toBe(0);
    expect(payload.payment_link).toBeNull();
  });

  it('uten feltene er alt som før: 0 kr, ingen lenke, tomt premiebord', () => {
    const { payload, prizes: rows } = saved(draft({ gameMode: 'stableford' }));
    expect(payload.entry_fee_kr).toBe(0);
    expect(payload.payment_link).toBeNull();
    expect(rows).toEqual([]);
  });

  it('matchplay dropper pallplassene', () => {
    const { prizes: rows } = saved(
      draft({
        gameMode: 'singles_matchplay',
        players: teamed(['a', 1], ['b', 2]),
        sideTournamentEnabled: true,
        sideLdCount: 1,
        prizes: prizes({ placement_1: ['Gavekort'], ld_1: ['Ny hanske'] }),
      }),
    );
    expect(rows.map((p) => `${p.category}:${p.position}`)).toEqual(['longest_drive:1']);
  });

  it('LD over antallet hull, og LD uten sideturnering, dropper', () => {
    const filled = prizes({ ld_1: ['Ny hanske', 'Kafé Fjorden'], ld_2: ['Baller'] });
    const one = saved(draft({ gameMode: 'stableford', sideTournamentEnabled: true, sideLdCount: 1, prizes: filled }));
    expect(one.prizes).toEqual([
      { category: 'longest_drive', position: 1, description: 'Ny hanske', sponsor: 'Kafé Fjorden', sponsorLogoPath: null },
    ]);
    const off = saved(draft({ gameMode: 'stableford', sideTournamentEnabled: false, sideLdCount: 2, prizes: filled }));
    expect(off.prizes).toEqual([]);
  });

  it('logo-feltet er alltid tomt fra appen', () => {
    const form = draftToFormData(
      draft({ gameMode: 'stableford', prizes: { ...prizes({ placement_1: ['Gavekort'] }), placement_1: { description: 'Gavekort', sponsor: '', sponsorLogoPath: 'u/x.webp' } } }),
    );
    expect(form.get(prizeFieldName('placement_1', 'logo'))).toBe('');
  });
});

describe('påmeldingen (#2840 del 4)', () => {
  it('sender valgt påmelding og type, som nettets veiviser', () => {
    const input = draft({
      gameMode: 'texas_scramble',
      players: [],
      registrationMode: 'open',
      registrationType: 'team',
    });
    const form = draftToFormData(input);
    expect(form.get('registration_mode')).toBe('open');
    expect(form.get('registration_type')).toBe('team');
    const { payload } = buildDraftPayload(input);
    expect(payload.errorCode).toBeUndefined();
    expect(payload).toMatchObject({ registration_mode: 'open', registration_type: 'team', players: [] });
  });

  it('den delte byggeren godtar en kompisrunde med påmelding og uten spillere', () => {
    for (const registrationMode of ['open', 'manual_approval'] as const) {
      const { payload } = buildDraftPayload(
        draft({ gameMode: 'stableford', players: [], registrationMode }),
      );
      expect(payload.errorCode).toBeUndefined();
      expect(payload.players).toEqual([]);
    }
  });

  it('uten påmelding stopper en tom liste fortsatt publiseringen', () => {
    const { payload } = buildDraftPayload(draft({ gameMode: 'stableford', players: [] }));
    expect(payload.errorCode).toBeDefined();
  });

  it.each(['stableford', 'wolf', 'singles_matchplay'] as const)(
    'et format uten lag (%s) sender alltid solo',
    (gameMode) => {
      const input = draft({ gameMode, players: [], registrationMode: 'open', registrationType: 'team' });
      expect(draftToFormData(input).get('registration_type')).toBe('solo');
      expect(buildDraftPayload(input).payload).toMatchObject({ registration_type: 'solo' });
      expect(buildDraftPayload(input).payload.errorCode).toBeUndefined();
    },
  );

  it('en klubbturnering sender fortsatt invite_only og solo', () => {
    const input = draft({
      gameMode: 'texas_scramble',
      players: [],
      groupId: 'club-a',
      registrationMode: 'open',
      registrationType: 'team',
      letFriendsSkipGate: true,
    });
    const form = draftToFormData(input);
    expect(form.get('registration_mode')).toBe('invite_only');
    expect(form.get('registration_type')).toBe('solo');
    expect(form.get('let_friends_skip_gate')).toBe('');
  });

  it('«Slipp venner direkte inn» gjelder bare med godkjenning', () => {
    const on = buildDraftPayload(
      draft({ gameMode: 'stableford', players: [], registrationMode: 'manual_approval', letFriendsSkipGate: true }),
    );
    expect(on.form.get('let_friends_skip_gate')).toBe('1');
    expect(on.payload.let_friends_skip_gate).toBe(true);

    const open = buildDraftPayload(
      draft({ gameMode: 'stableford', players: [], registrationMode: 'open', letFriendsSkipGate: true }),
    );
    expect(open.form.get('let_friends_skip_gate')).toBe('');
    expect(open.payload.let_friends_skip_gate).toBe(false);
  });

  it('resolveRegistration: Lag står bare for formater med lag', () => {
    expect(resolveRegistration({ clubScoped: false, gameMode: 'best_ball', mode: 'open', type: 'team' })).toEqual({
      mode: 'open',
      type: 'team',
      letFriendsSkipGate: false,
    });
    expect(resolveRegistration({ clubScoped: false, gameMode: 'stableford', mode: 'open', type: 'team' }).type).toBe(
      'solo',
    );
    expect(resolveRegistration({ clubScoped: false, gameMode: null })).toEqual({
      mode: 'invite_only',
      type: 'solo',
      letFriendsSkipGate: false,
    });
  });

  it('rosterForRegistration: med lagpåmelding via lenken står ingen på lista fra start', () => {
    const players = solo('me', 'a');
    expect(rosterForRegistration(players, { mode: 'open', type: 'team' })).toEqual([]);
    expect(rosterForRegistration(players, { mode: 'manual_approval', type: 'team' })).toEqual([]);
    expect(rosterForRegistration(players, { mode: 'invite_only', type: 'team' })).toEqual(players);
    expect(rosterForRegistration(players, { mode: 'open', type: 'solo' })).toEqual(players);
  });
});

describe('#2283: withSlotHole', () => {
  it('setter hullet for plassen, og fyller plassene før med null', () => {
    expect(withSlotHole([], 2, 7)).toEqual([null, 7]);
    expect(withSlotHole([9], 1, 12)).toEqual([12]);
  });

  it('flytter et hull den andre plassen har, i stedet for å gi to like', () => {
    expect(withSlotHole([7, null], 2, 7)).toEqual([null, 7]);
  });

  it('«Velg hull senere» tømmer bare plassen', () => {
    expect(withSlotHole([7, 3], 1, null)).toEqual([null, 3]);
  });
});

describe('#2283: flytteregelen for hull har ett hjem', () => {
  it('appens withSlotHole er den nettets oppsett bruker, i lib/games', () => {
    expect(withSlotHole).toBe(sharedSlotHoles.withSlotHole);
  });
});

describe('«Gjenta hver uke» (#2460)', () => {
  it('sender bryteren som nettets skjulte felt, og byggeren lagrer den', () => {
    const input = draft({ gameMode: 'stableford', players: solo('a'), repeatWeekly: true });
    const { form, payload } = buildDraftPayload(input);
    expect(form.get('repeat_weekly')).toBe('1');
    expect(payload.repeat_weekly).toBe(true);
  });

  it('et utkast fra før feltet fantes, leses som av', () => {
    const { form, payload } = buildDraftPayload(draft({ gameMode: 'stableford', players: solo('a') }));
    expect(form.get('repeat_weekly')).toBe('');
    expect(payload.repeat_weekly).toBe(false);
  });

  it('en klubbturnering lagres aldri med gjentakelse (canRepeatWeekly)', () => {
    const { payload } = buildDraftPayload(
      draft({ gameMode: 'stableford', players: [], groupId: 'club-a', repeatWeekly: true }),
    );
    expect(payload.repeat_weekly).toBe(false);
  });
});

describe('«Minn gjengen på runden» (#2450)', () => {
  it('på fra start: et utkast uten feltet sender \'1\', og byggeren lagrer på', () => {
    const { form, payload } = buildDraftPayload(draft({ gameMode: 'stableford', players: solo('a') }));
    expect(form.get('evening_reminder')).toBe('1');
    expect(payload.evening_reminder).toBe(true);
  });

  it('av sender et tomt felt, som nettets skjulte felt, og byggeren lagrer av', () => {
    const { form, payload } = buildDraftPayload(
      draft({ gameMode: 'stableford', players: solo('a'), eveningReminder: false }),
    );
    expect(form.get('evening_reminder')).toBe('');
    expect(payload.evening_reminder).toBe(false);
  });
});

describe('«Nå» og «Shotgun-start» (#3097 PR 4)', () => {
  it('«Nå» sender et tomt tidsfelt og nettets skjulte felt, og kan ikke gjentas', () => {
    const { form, payload } = buildDraftPayload(
      draft({ gameMode: 'stableford', players: solo('a'), teeOffNow: true, teeOffAt: null, repeatWeekly: true }),
    );
    expect(form.get('scheduled_tee_off_at')).toBe('');
    expect(form.get('tee_off_now')).toBe('1');
    expect(payload.repeat_weekly).toBe(false);
  });

  it('«Nå» er privat: påmeldingen låses til invite_only, typen står', () => {
    expect(
      resolveRegistration({ clubScoped: false, gameMode: 'best_ball', mode: 'open', type: 'team', teeOffNow: true }),
    ).toEqual({ mode: 'invite_only', type: 'team', letFriendsSkipGate: false });
    const { payload } = buildDraftPayload(
      draft({ gameMode: 'stableford', players: solo('a'), teeOffNow: true, teeOffAt: null, registrationMode: 'open' }),
    );
    expect(payload.registration_mode).toBe('invite_only');
  });

  it('«Hull» går gjennom den delte byggeren, og bare for matchplay (#3198)', () => {
    const range = (over: Parameters<typeof draft>[0]) => buildDraftPayload(draft(over)).payload.hole_range;
    expect(range({ gameMode: 'singles_matchplay', players: teamed(['a', 1], ['b', 2]), holeChoice: 'back9' })).toEqual({ from: 10, to: 18 });
    expect(range({ gameMode: 'singles_matchplay', players: teamed(['a', 1], ['b', 2]) })).toEqual({ from: 1, to: 18 });
    expect(range({ gameMode: 'stableford', players: solo('a'), holeChoice: 'back9' })).toEqual({ from: 1, to: 18 });
  });

  it('«Shotgun-start» går gjennom den delte byggeren; uten valg er det første tee', () => {
    expect(buildDraftPayload(draft({ gameMode: 'stableford', players: solo('a'), startType: 'shotgun' })).payload.start_type).toBe(
      'shotgun',
    );
    expect(buildDraftPayload(draft({ gameMode: 'stableford', players: solo('a') })).payload.start_type).toBe('first_tee');
  });
});

describe('«Tid mellom flightene» og flight i best ball (#3097 PR 5)', () => {
  /** Nettets egen vei: det skjulte feltet og `actions.ts` sitt `teeIntervalAllowed`. */
  function webInterval(form: WizardFormData, value: string) {
    form.set('tee_interval_minutes', value);
    return buildGameInsertPayload(asSharedFormData(form), 'publish', { teeIntervalAllowed: true })
      .tee_interval_minutes;
  }

  it('starter på 10, som nettets veiviser, og lagrer det samme som nettet', () => {
    const d = draft({ gameMode: 'stableford', players: solo('a', 'b', 'c') });
    const { form, payload } = buildDraftPayload(d);
    expect(form.get('tee_interval_minutes')).toBe('10');
    expect(payload.tee_interval_minutes).toBe(10);
    expect(payload.tee_interval_minutes).toBe(webInterval(draftToFormData(d), '10'));
  });

  it('valget står; et format som går ut samlet får null, som på nettet', () => {
    expect(
      buildDraftPayload(draft({ gameMode: 'stableford', players: solo('a', 'b'), teeIntervalMinutes: 12 })).payload
        .tee_interval_minutes,
    ).toBe(12);
    for (const gameMode of ['wolf', 'singles_matchplay', 'greensome_matchplay'] as const) {
      const d = draft({ gameMode, players: solo('a'), teeIntervalMinutes: 8 });
      expect(buildDraftPayload(d).payload.tee_interval_minutes).toBeNull();
      expect(webInterval(draftToFormData(d), '8')).toBeNull();
    }
  });

  it('best ball: flighten fra lagskjermen går foran lagets standard', () => {
    const players: DraftPlayer[] = [
      ...teamed(['a', 1], ['b', 1], ['c', 2], ['d', 2]),
    ].map((p) => (p.teamNumber === 2 ? { ...p, flightNumber: 2 } : p));
    const { payload } = buildDraftPayload(draft({ gameMode: 'best_ball', players }));
    expect(payload.errorCode).toBeUndefined();
    expect(payload.players.map((p) => [p.user_id, p.flight_number])).toEqual([
      ['a', 1],
      ['b', 1],
      ['c', 2],
      ['d', 2],
    ]);
  });
});

describe('Florida: flight som nettet (#3097 PR 5)', () => {
  // Skjemafeltene følger nettets `orderedPayload` (`publishedFlight`): flighten
  // arrangøren holder, ellers lagets standard. `useGameFormState.test.ts` låser de
  // samme tallene for nettet. Den delte byggeren (`parseTeamSlotPlayers`) lagrer
  // så flight = lag for Florida, likt fra begge flatene.
  it('12 à 4 i tre lag: skjemaet sender 1, 1 og 2; raden lagres med flight = lag', () => {
    const ids = Array.from({ length: 12 }, (_, i) => `f${i + 1}`);
    const players: DraftPlayer[] = ids.map((userId, i) => ({ userId, teeGender: 'M', teamNumber: Math.floor(i / 4) + 1 }));
    const { form, payload } = buildDraftPayload(draft({ gameMode: 'florida_scramble', players, setup: { teamSize: 4 } }));
    expect(ids.map((_, i) => form.get(`player_${i}_flight`))).toEqual([
      '1', '1', '1', '1', '1', '1', '1', '1', '2', '2', '2', '2',
    ]);
    expect(payload.errorCode).toBeUndefined();
    expect(payload.players.every((p) => p.flight_number === p.team_number)).toBe(true);
  });
});

describe('spillere uten lag: `unassigned_player_id` som nettet (#3097 PR 5, #2210)', () => {
  /**
   * Nettets vei: de skjulte feltene fra `FormDataInputs`, altså slottene og én
   * `unassigned_player_id` per valgt spiller som ikke står i `orderedPayload`.
   */
  function webForm(fields: Record<string, string>, unassigned: string[]): FormData {
    return {
      get: (name: string) => fields[name] ?? (name === 'unassigned_player_id' ? (unassigned[0] ?? null) : null),
      getAll: (name: string) => (name === 'unassigned_player_id' ? unassigned : name in fields ? [fields[name]!] : []),
    } as unknown as FormData;
  }

  const players = (): DraftPlayer[] => [
    ...teamed(['a', 1], ['b', 1]),
    { userId: 'c', teeGender: 'M', teamNumber: null },
  ];

  it('valgfri liste (åpen påmelding): samme payload som nettet, og c står med tomt lag', () => {
    const d = draft({ gameMode: 'best_ball', players: players(), registrationMode: 'open' });
    const form = draftToFormData(d);
    expect(form.getAll('unassigned_player_id')).toEqual(['c']);
    const { payload } = buildDraftPayload(d);
    const web = buildGameInsertPayload(webForm(form.toObject(), ['c']), 'publish', {
      repeatAllowed: true,
      teeIntervalAllowed: true,
    });
    expect(payload).toEqual(web);
    expect(payload.errorCode).toBeUndefined();
    expect(payload.players).toEqual([
      { user_id: 'a', team_number: 1, flight_number: 1 },
      { user_id: 'b', team_number: 1, flight_number: 1 },
      { user_id: 'c', team_number: null, flight_number: null },
    ]);
  });

  it('påkrevd liste: byggerens sperre `bad_team`, som nettet', () => {
    const d = draft({ gameMode: 'best_ball', players: players() });
    expect(buildDraftPayload(d).payload.errorCode).toBe('bad_team');
    expect(
      buildGameInsertPayload(webForm(draftToFormData(d).toObject(), ['c']), 'publish', { teeIntervalAllowed: true })
        .errorCode,
    ).toBe('bad_team');
  });

  it('alle har lag: ingen felt', () => {
    const d = draft({ gameMode: 'best_ball', players: teamed(['a', 1], ['b', 1]) });
    expect(draftToFormData(d).getAll('unassigned_player_id')).toEqual([]);
  });
});
