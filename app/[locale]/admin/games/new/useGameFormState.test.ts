import { describe, it, expect, vi } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { reconcileWizardDraft } from './wizardStatePersistence';
import {
  useGameFormState,
  validateTeamSizeFormat,
} from './useGameFormState';
import type { CourseOption, InitialValues, PlayerOption } from './GameForm';
import type { TeamSize } from './TeamSizeSelector';
import type { GameMode } from '@/lib/scoring/modes/types';
import { teamGridShape } from '@/lib/games/teamFormatLimits';
import { MIXED_ROUND_SETUP } from '@/lib/games/__fixtures__/mixedRound';
import { wizardDraftFromState } from './wizardStatePersistence';

// #3099: a new round's clock is the device's zone (`browserTimeZone`). The
// cases below read their wall clocks as Oslo time, so the device is pinned to
// Norway; otherwise a UTC CI host turns 09:00 into 09:00 UTC.
const device = vi.hoisted(() => ({ zone: 'Europe/Oslo' }));
vi.mock('@/lib/format/zoneTime', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/format/zoneTime')>()),
  browserTimeZone: () => device.zone,
}));

const COURSES: CourseOption[] = [
  {
    id: 'course-a',
    name: 'Bane A',
    tee_boxes: [
      { id: 'tee-a1', name: 'Gul', has_mens: true, has_ladies: true, has_juniors: true },
    ],
  },
  {
    id: 'course-b',
    name: 'Bane B',
    tee_boxes: [
      { id: 'tee-b1', name: 'Rød', has_mens: true, has_ladies: true, has_juniors: false },
    ],
  },
  // Herre-only tee — brukt av AC1/AC2/AC3/AC5
  {
    id: 'course-c',
    name: 'Bane C',
    tee_boxes: [
      { id: 'tee-c1', name: 'Svart', has_mens: true, has_ladies: false, has_juniors: false },
    ],
  },
  // Multi-kategori tee (herre + dame, ingen junior) — brukt av AC2
  {
    id: 'course-d',
    name: 'Bane D',
    tee_boxes: [
      { id: 'tee-d1', name: 'Blå', has_mens: true, has_ladies: true, has_juniors: false },
    ],
  },
  // To tee-bokser — brukt av #1059 (auto-velg skal IKKE trigge her)
  {
    id: 'course-e',
    name: 'Bane E',
    tee_boxes: [
      { id: 'tee-e1', name: 'Gul', has_mens: true, has_ladies: true, has_juniors: true },
      { id: 'tee-e2', name: 'Rød', has_mens: true, has_ladies: true, has_juniors: false },
    ],
  },
];

function makePlayer(
  id: string,
  overrides: Partial<PlayerOption> = {},
): PlayerOption {
  return {
    id,
    name: `Spiller ${id}`,
    nickname: null,
    hcp_index: 18,
    email: `${id}@example.com`,
    pending: false,
    gender: null,
    level: 'normal',
    ...overrides,
  };
}

const PLAYERS: PlayerOption[] = [
  makePlayer('p-mann', { gender: 'mens', level: 'normal' }),
  makePlayer('p-dame', { gender: 'ladies', level: 'normal' }),
  makePlayer('p-junior', { gender: 'mens', level: 'junior' }),
];

// #465 — 6-spiller-roster for Wolf 3-5-tester (trenger flere enn PLAYERS gir).
const WOLF_PLAYERS: PlayerOption[] = [
  makePlayer('w1'),
  makePlayer('w2'),
  makePlayer('w3'),
  makePlayer('w4'),
  makePlayer('w5'),
  makePlayer('w6'),
];

/** The category each of PLAYERS is shown and sent with. */
const categories = (state: ReturnType<typeof useGameFormState>) =>
  Object.fromEntries(PLAYERS.map((p) => [p.id, state.teeChoiceFor(p.id)]));

describe('useGameFormState — kategoriene ved bane-bytte (regresjon fra #92)', () => {
  it('beholder profil-deriverte D/J-defaultene når banen byttes', () => {
    const { result } = renderHook(() =>
      useGameFormState({ players: PLAYERS, courses: COURSES }),
    );

    // Mount: defaults skal være derivert fra profilen.
    expect(categories(result.current)).toEqual({
      'p-mann': 'M',
      'p-dame': 'D',
      'p-junior': 'J',
    });

    // Velg bane A.
    act(() => {
      result.current.setCourseId('course-a');
    });
    expect(categories(result.current)).toEqual({
      'p-mann': 'M',
      'p-dame': 'D',
      'p-junior': 'J',
    });

    // Bytt til bane B — D-defaulten skal IKKE kollapse til 'M' (regresjon-test
    // fra #92). Bane B sin tee støtter ikke junior (#1059 auto-velger den
    // eneste tee-en og klemmer J → M via samme regel som setTeeBoxId), så det
    // er kun D-verdien denne testen kan verifisere her.
    act(() => {
      result.current.setCourseId('course-b');
    });
    expect(categories(result.current)).toEqual({
      'p-mann': 'M',
      'p-dame': 'D',
      'p-junior': 'M',
    });
  });

  it('bytter tee_box_id til banens eneste tee ved bane-bytte (#1059)', () => {
    const { result } = renderHook(() =>
      useGameFormState({ players: PLAYERS, courses: COURSES }),
    );

    act(() => {
      result.current.setCourseId('course-a');
      result.current.setTeeBoxId('tee-a1');
    });
    expect(result.current.teeBoxId).toBe('tee-a1');

    // Bane B har også bare én tee — auto-velg overstyrer det tidligere
    // valget i stedet for å nullstille det (#1059).
    act(() => {
      result.current.setCourseId('course-b');
    });
    expect(result.current.teeBoxId).toBe('tee-b1');
  });

  it('re-deriver også når banen deselectes (tomt course-id)', () => {
    const { result } = renderHook(() =>
      useGameFormState({ players: PLAYERS, courses: COURSES }),
    );

    act(() => {
      result.current.setCourseId('course-a');
      result.current.setCourseId('');
    });
    expect(categories(result.current)).toEqual({
      'p-mann': 'M',
      'p-dame': 'D',
      'p-junior': 'J',
    });
  });
});

describe('useGameFormState — auto-velg tee-boks når banen bare har én (#1059)', () => {
  it('velger banens eneste tee automatisk når banen har nøyaktig én tee', () => {
    const { result } = renderHook(() =>
      useGameFormState({ players: PLAYERS, courses: COURSES }),
    );

    act(() => {
      result.current.setCourseId('course-a');
    });

    expect(result.current.teeBoxId).toBe('tee-a1');
    // Steg 3-gaten (GameWizard canAdvance) er nå tilfredsstillbar uten at
    // brukeren rører tee-select-en.
    expect(result.current.courseId !== '' && result.current.teeBoxId !== '').toBe(true);
  });

  it('nullstiller tee_box_id ved bane-bytte til en bane med FLERE tees (uendret oppførsel)', () => {
    const { result } = renderHook(() =>
      useGameFormState({ players: PLAYERS, courses: COURSES }),
    );

    act(() => {
      result.current.setCourseId('course-a');
    });
    expect(result.current.teeBoxId).toBe('tee-a1');

    act(() => {
      result.current.setCourseId('course-e');
    });
    expect(result.current.teeBoxId).toBe('');
  });

  it('klemmer kjønn til tilgjengelige kategorier på den auto-valgte tee-en', () => {
    const { result } = renderHook(() =>
      useGameFormState({ players: PLAYERS, courses: COURSES }),
    );

    // Bane C har en herre-only tee — junior-spilleren skal klemmes til 'M'
    // akkurat som ved et manuelt setTeeBoxId-kall.
    act(() => {
      result.current.setCourseId('course-c');
    });

    expect(result.current.teeBoxId).toBe('tee-c1');
    expect(categories(result.current)).toEqual({
      'p-mann': 'M',
      'p-dame': 'M',
      'p-junior': 'M',
    });
  });
});

describe('useGameFormState — initialValues.player_genders vinner ved mount', () => {
  it('bruker initialValues.player_genders i stedet for derive ved mount', () => {
    const { result } = renderHook(() =>
      useGameFormState({
        players: PLAYERS,
        courses: COURSES,
        initialValues: {
          player_genders: {
            'p-mann': 'D', // overstyrer profil-default 'M'
            'p-dame': 'J', // overstyrer profil-default 'D'
            'p-junior': 'M', // overstyrer profil-default 'J'
          },
        },
      }),
    );

    expect(categories(result.current)).toEqual({
      'p-mann': 'D',
      'p-dame': 'J',
      'p-junior': 'M',
    });
  });
});

// #2209: in edit mode (and a resumed draft) the stored categories REPLACE the
// profile defaults, so a player the organiser adds had no entry and was sent
// as 'M'. `teeChoiceFor` falls back to the profile, clamped to the tee.
describe('#2209 teeChoiceFor', () => {
  function renderEdit(courseId: string, teeBoxId: string, genders: Record<string, 'M' | 'D' | 'J'>) {
    return renderHook(() =>
      useGameFormState({
        players: PLAYERS,
        courses: COURSES,
        initialValues: {
          course_id: courseId,
          tee_box_id: teeBoxId,
          player_genders: genders,
        },
      }),
    );
  }

  it('en dame lagt til i redigeringen på en tee med damerating får D', () => {
    const { result } = renderEdit('course-d', 'tee-d1', { 'p-mann': 'M' });
    act(() => {
      result.current.togglePlayer('p-dame');
    });
    expect(result.current.teeChoiceFor('p-dame')).toBe('D');
  });

  it('samme dame på en tee med bare herrerating får M', () => {
    const { result } = renderEdit('course-c', 'tee-c1', { 'p-mann': 'M' });
    act(() => {
      result.current.togglePlayer('p-dame');
    });
    expect(result.current.teeChoiceFor('p-dame')).toBe('M');
  });

  it('lagret M for en dame slår profilen', () => {
    const { result } = renderEdit('course-d', 'tee-d1', { 'p-mann': 'M', 'p-dame': 'M' });
    expect(result.current.teeChoiceFor('p-dame')).toBe('M');
  });
});

describe('useGameFormState — Wolf 3-5 spillere (#465, #969)', () => {
  function setupWolf(count: number) {
    const { result } = renderHook(() =>
      useGameFormState({ players: WOLF_PLAYERS, courses: COURSES }),
    );
    act(() => {
      result.current.handleModeChange('wolf');
    });
    act(() => {
      for (let i = 0; i < count; i++) {
        result.current.togglePlayer(`w${i + 1}`);
      }
    });
    return result;
  }

  it.each([3, 4, 5])('%i spillere → gyldig, orderedPayload har %i rader', (count) => {
    const result = setupWolf(count);
    expect(result.current.isWolf).toBe(true);
    expect(result.current.playersValidForMode).toBe(true);
    expect(result.current.orderedPayload).toHaveLength(count);
  });

  it.each([2, 6])('%i spillere → ugyldig (playersValidForMode false)', (count) => {
    const result = setupWolf(count);
    expect(result.current.playersValidForMode).toBe(false);
  });

  it('orderedPayload emitter null team/flight for alle valgte spillere (#969)', () => {
    const result = setupWolf(5);
    expect(result.current.orderedPayload).toHaveLength(5);
    for (const row of result.current.orderedPayload) {
      expect(row.team_number).toBeNull();
      expect(row.flight_number).toBeNull();
    }
  });

  it('3 spillere: alle rader har null team/flight', () => {
    const result = setupWolf(3);
    expect(result.current.orderedPayload).toHaveLength(3);
    for (const row of result.current.orderedPayload) {
      expect(row.team_number).toBeNull();
      expect(row.flight_number).toBeNull();
    }
  });
});

// #2012: the draw deals teams of the chosen size and refuses instead of
// leaving a leftover. #2148: it deals as many teams as the 40-player cap allows.
describe('useGameFormState — drawRandomTeams følger valgt lagstørrelse (#2012, #2148)', () => {
  const DRAW_PLAYERS: PlayerOption[] = Array.from({ length: 44 }, (_, i) =>
    makePlayer(`d${i + 1}`),
  );

  function setupDraw(mode: GameMode, teamSize: TeamSize, count: number) {
    const { result } = renderHook(() =>
      useGameFormState({ players: DRAW_PLAYERS, courses: COURSES }),
    );
    act(() => {
      result.current.handleModeChange(mode);
    });
    act(() => {
      result.current.handleTeamSizeChange(teamSize);
    });
    act(() => {
      for (let i = 0; i < count; i++) {
        result.current.togglePlayer(`d${i + 1}`);
      }
    });
    return result;
  }

  // #3097: Florida keeps the held flight, the team's default after a draw
  // (`publishedFlight`); the app's payload locks the same numbers.
  it('Florida à 4 med 12: flight er lagets standard, ikke laget', () => {
    const result = setupDraw('florida_scramble', 4, 12);
    act(() => {
      result.current.drawRandomTeams();
    });
    const flights = result.current.orderedPayload.map((r) => [r.team_number, r.flight_number]);
    expect(flights).toEqual([
      [1, 1], [1, 1], [1, 1], [1, 1],
      [2, 1], [2, 1], [2, 1], [2, 1],
      [3, 2], [3, 2], [3, 2], [3, 2],
    ]);
  });

  it.each([
    ['texas_scramble', 3, 12, 4],
    ['ambrose', 3, 12, 4],
    ['florida_scramble', 4, 16, 4],
    ['shamble', 3, 12, 4],
    ['texas_scramble', 4, 40, 10],
    ['texas_scramble', 2, 10, 5],
    ['shamble', 3, 39, 13],
  ] as const)('%s à %i med %i spillere → %i fulle lag', (mode, teamSize, count, teamCount) => {
    const result = setupDraw(mode, teamSize, count);
    expect(result.current.canDrawRandomTeams).toBe(true);

    act(() => {
      result.current.drawRandomTeams();
    });

    for (let team = 1; team <= teamCount; team++) {
      expect(result.current.playersByTeam[team]).toHaveLength(teamSize);
    }
    const teams = Object.values(result.current.teamByPlayer);
    expect(teams).toHaveLength(count);
    expect(Math.max(...teams)).toBe(teamCount);
    expect(result.current.playersValidForMode).toBe(true);
    expect(result.current.orderedPayload).toHaveLength(count);
  });

  it('Texas à 4 med 40 spillere → payloaden har lag 1–10 og flight = lag', () => {
    const result = setupDraw('texas_scramble', 4, 40);
    act(() => {
      result.current.drawRandomTeams();
    });
    const rows = result.current.orderedPayload;
    expect(rows).toHaveLength(40);
    expect([...new Set(rows.map((r) => r.team_number))]).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    for (const row of rows) {
      expect(row.flight_number).toBe(row.team_number);
    }
  });

  // #2569: the draw deals teams one short where the format has them, full
  // teams first, and the wizard accepts what it dealt.
  it.each([
    ['texas_scramble', 4, 11, [4, 4, 3]],
    ['texas_scramble', 4, 10, [4, 3, 3]],
    ['texas_scramble', 3, 5, [3, 2]],
    ['florida_scramble', 4, 7, [4, 3]],
    ['shamble', 4, 13, [4, 3, 3, 3]],
  ] as const)('%s à %i med %i spillere → lag på %j (#2569)', (mode, teamSize, count, sizes) => {
    const result = setupDraw(mode, teamSize, count);
    expect(result.current.canDrawRandomTeams).toBe(true);
    act(() => {
      result.current.drawRandomTeams();
    });
    expect(sizes.map((_, i) => result.current.playersByTeam[i + 1].length)).toEqual(sizes);
    expect(Object.values(result.current.teamByPlayer)).toHaveLength(count);
    expect(result.current.playersValidForMode).toBe(true);
    expect(result.current.orderedPayload).toHaveLength(count);
  });

  // #2569 evaluator round 1: the missing list read the shamble roster check
  // for every scramble format, and shamble à 3 has no team of 2, so a legal
  // Texas/Ambrose 3/3/2 showed «lag-fordeling (lag à 3)» while Publiser was on.
  it.each([
    ['texas_scramble', 3, 5],
    ['ambrose', 3, 8],
    ['texas_scramble', 4, 11],
    ['florida_scramble', 4, 7],
    ['shamble', 4, 10],
  ] as const)('%s à %i med %i trukket: mangel-lista melder ikke spillere', (mode, teamSize, count) => {
    const result = setupDraw(mode, teamSize, count);
    act(() => {
      result.current.drawRandomTeams();
    });
    expect(result.current.playersValidForMode).toBe(true);
    expect(result.current.missingForPublishCodes).not.toContain('players');
  });

  it('Florida à 3 med 10 spillere → knappen er av (ingen lag på 2 i Florida)', () => {
    const result = setupDraw('florida_scramble', 3, 10);
    expect(result.current.canDrawRandomTeams).toBe(false);
  });

  it('44 spillere à 4 er over taket → knappen er av', () => {
    const result = setupDraw('texas_scramble', 4, 44);
    expect(result.current.canDrawRandomTeams).toBe(false);
  });

  // #2569: 10 à 3 is 3/3/2/2 now. 9 à 4 would be 3/3/3, with no full team.
  it('9 spillere à 4 går ikke opp → knappen er av og ingen lag endres', () => {
    const result = setupDraw('texas_scramble', 4, 9);
    expect(result.current.canDrawRandomTeams).toBe(false);

    act(() => {
      result.current.drawRandomTeams();
    });

    expect(result.current.teamByPlayer).toEqual({});
    expect(result.current.flightByPlayer).toEqual({});
  });

  // #2569: 15 à 4 is 4/4/4/3 now; 9 à 4 still does not split.
  it('9 trukket à 3, så byttet til à 4 → knappen er av, ingen kast og lagene står', () => {
    const result = setupDraw('texas_scramble', 3, 9);
    act(() => {
      result.current.drawRandomTeams();
    });
    const drawnAtThree = { ...result.current.teamByPlayer };
    act(() => {
      result.current.handleTeamSizeChange(4);
    });
    expect(result.current.canDrawRandomTeams).toBe(false);

    expect(() =>
      act(() => {
        result.current.drawRandomTeams();
      }),
    ).not.toThrow();

    expect(result.current.teamByPlayer).toEqual(drawnAtThree);
  });

  it('par-stableford med 6 spillere → tre lag à 2', () => {
    const result = setupDraw('stableford', 2, 6);
    expect(result.current.isParStableford).toBe(true);
    expect(result.current.canDrawRandomTeams).toBe(true);

    act(() => {
      result.current.drawRandomTeams();
    });

    expect([1, 2, 3, 4].map((t) => result.current.playersByTeam[t].length)).toEqual([2, 2, 2, 0]);
    expect(result.current.parStablefordPlayersValid).toBe(true);
  });

  it('best ball med 8 spillere → fire lag à 2 med flights, som før', () => {
    const result = setupDraw('best_ball', 2, 8);
    expect(result.current.canDrawRandomTeams).toBe(true);

    act(() => {
      result.current.drawRandomTeams();
    });

    for (const team of [1, 2, 3, 4]) {
      expect(result.current.playersByTeam[team]).toHaveLength(2);
    }
    expect(result.current.teamsComplete).toBe(true);
    expect(result.current.flightsComplete).toBe(true);
  });

  it('best ball med 12 spillere → seks par, flight 1, 1, 2, 2, 3, 3, alle 12 i payloaden (#2148)', () => {
    const result = setupDraw('best_ball', 2, 12);
    expect(result.current.canDrawRandomTeams).toBe(true);

    act(() => {
      result.current.drawRandomTeams();
    });

    expect(result.current.teamsComplete).toBe(true);
    expect(result.current.flightsComplete).toBe(true);
    expect(result.current.playersValidForMode).toBe(true);
    const rows = result.current.orderedPayload;
    expect(rows).toHaveLength(12);
    expect(rows.map((r) => r.team_number)).toEqual([1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6]);
    expect(rows.map((r) => r.flight_number)).toEqual([1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3]);
  });

  it('best ball med 40 spillere → 20 par, alle 40 i payloaden', () => {
    const result = setupDraw('best_ball', 2, 40);
    act(() => {
      result.current.drawRandomTeams();
    });
    expect(result.current.playersValidForMode).toBe(true);
    expect(result.current.orderedPayload).toHaveLength(40);
    expect(Math.max(...result.current.orderedPayload.map((r) => r.team_number ?? 0))).toBe(20);
  });
});

describe('useGameFormState — drawBalancedTeams, «Jevne lag» (#2478)', () => {
  // b1 is the best (2.0), b8 the weakest (30.0); b9 and b10 for the odd counts.
  const BAL_PLAYERS: PlayerOption[] = [2, 6, 10, 14, 18, 22, 26, 30, 34, 38].map((hcp, i) =>
    makePlayer(`b${i + 1}`, { hcp_index: hcp }),
  );

  function setupBalance(mode: GameMode, count: number, players = BAL_PLAYERS) {
    const { result } = renderHook(() => useGameFormState({ players, courses: COURSES }));
    act(() => {
      result.current.handleModeChange(mode);
    });
    act(() => {
      result.current.handleTeamSizeChange(2);
    });
    act(() => {
      for (let i = 0; i < count; i++) result.current.togglePlayer(players[i].id);
    });
    return result;
  }

  it('best ball med 8: den beste med den svakeste, og flight 1, 1, 2, 2', () => {
    const result = setupBalance('best_ball', 8);
    expect(result.current.canDrawBalancedTeams).toBe(true);
    act(() => {
      result.current.drawBalancedTeams();
    });
    expect(result.current.teamByPlayer).toEqual({
      b1: 1, b8: 1, b2: 2, b7: 2, b3: 3, b6: 3, b4: 4, b5: 4,
    });
    expect(result.current.flightByPlayer).toEqual({
      b1: 1, b8: 1, b2: 1, b7: 1, b3: 2, b6: 2, b4: 2, b5: 2,
    });
    expect(result.current.isBalancedLayout).toBe(true);
    expect(result.current.teamHcp.values).toEqual([32, 32, 32, 32]);
    expect(result.current.teamsComplete).toBe(true);
    expect(result.current.flightsComplete).toBe(true);
  });

  it('to trykk gir samme lag', () => {
    const result = setupBalance('best_ball', 8);
    act(() => {
      result.current.drawBalancedTeams();
    });
    const first = { ...result.current.teamByPlayer };
    act(() => {
      result.current.drawBalancedTeams();
    });
    expect(result.current.teamByPlayer).toEqual(first);
  });

  it('et bytte gjør at oppsettet ikke lenger er det «Jevne lag» ga', () => {
    const result = setupBalance('best_ball', 8);
    act(() => {
      result.current.drawBalancedTeams();
    });
    act(() => {
      result.current.swapPlayerTeams('b1', 'b2');
    });
    expect(result.current.isBalancedLayout).toBe(false);
    // The numbers follow the layout: b2 + b8 = 36, b1 + b7 = 28.
    expect(result.current.teamHcp.values.slice(0, 2)).toEqual([36, 28]);
  });

  it('patsome med 6: tre lag à 2 etter slangen, og payloaden har flight = lag', () => {
    const result = setupBalance('patsome', 6);
    expect(result.current.canDrawBalancedTeams).toBe(true);
    expect(result.current.canDrawRandomTeams).toBe(false);
    act(() => {
      result.current.drawBalancedTeams();
    });
    expect(result.current.teamByPlayer).toEqual({ b1: 1, b6: 1, b2: 2, b5: 2, b3: 3, b4: 3 });
    expect(result.current.patsomePlayersValid).toBe(true);
    const rows = result.current.orderedPayload;
    expect(rows).toHaveLength(6);
    for (const row of rows) expect(row.flight_number).toBe(row.team_number);
  });

  it('fourball matchplay med 4: beste og svakeste på side 1, og payloaden har flight = side', () => {
    const result = setupBalance('fourball_matchplay', 4);
    expect(result.current.canDrawBalancedTeams).toBe(true);
    act(() => {
      result.current.drawBalancedTeams();
    });
    expect(result.current.teamByPlayer).toEqual({ b1: 1, b4: 1, b2: 2, b3: 2 });
    expect(result.current.teamMatchplayPlayersValid).toBe(true);
    const rows = result.current.orderedPayload;
    expect(rows).toHaveLength(4);
    for (const row of rows) expect(row.flight_number).toBe(row.team_number);
  });

  it.each([
    ['patsome', 5],
    ['fourball_matchplay', 3],
    ['fourball_matchplay', 5],
    ['singles_matchplay', 2],
  ] as const)('%s med %i spillere: knappen er av, og et trykk endrer ingenting', (mode, count) => {
    const result = setupBalance(mode, count);
    expect(result.current.canDrawBalancedTeams).toBe(false);
    act(() => {
      result.current.drawBalancedTeams();
    });
    expect(result.current.teamByPlayer).toEqual({});
  });

  it('Texas à 4 med 9 spillere: av når «Trekk tilfeldig» er av', () => {
    const result = setupBalance('texas_scramble', 0);
    act(() => {
      result.current.handleTeamSizeChange(4);
    });
    act(() => {
      for (let i = 0; i < 9; i++) result.current.togglePlayer(BAL_PLAYERS[i].id);
    });
    expect(result.current.canDrawRandomTeams).toBe(false);
    expect(result.current.canDrawBalancedTeams).toBe(false);
  });

  it('en spiller uten fullført profil regnes ikke med; alle ventende gjør knappen av', () => {
    const pending = [1, 2, 3, 4].map((i) =>
      makePlayer(`v${i}`, { pending: true, name: null, hcp_index: 54 }),
    );
    const mixed = setupBalance('fourball_matchplay', 4, [...BAL_PLAYERS.slice(0, 3), pending[0]]);
    expect(mixed.current.canDrawBalancedTeams).toBe(true);
    act(() => {
      mixed.current.drawBalancedTeams();
    });
    // 2 → 1, 6 → 2, 10 → 2; the pending player takes side 1's free seat.
    expect(mixed.current.teamByPlayer).toEqual({ b1: 1, v1: 1, b2: 2, b3: 2 });
    expect(mixed.current.teamHcp.uncounted).toEqual(['v1']);
    // Side 1 has the pending player, so it has no sum (#2478, orchestrator's choice).
    expect(mixed.current.teamHcp.values).toEqual([null, 16]);

    const allPending = setupBalance('fourball_matchplay', 4, pending);
    expect(allPending.current.canDrawBalancedTeams).toBe(false);
  });
});

describe('useGameFormState — initialValues pre-fyll for setup-step-formater (#322)', () => {
  it('wolf_scoring fra initialValues restorer state korrekt', () => {
    const { result } = renderHook(() =>
      useGameFormState({
        players: PLAYERS,
        courses: COURSES,
        initialValues: { game_mode: 'wolf', wolf_scoring: 'gross' },
      }),
    );

    expect(result.current.wolfScoring).toBe('gross');
    expect(result.current.isWolf).toBe(true);
  });

  it('nassau_scoring fra initialValues restorer state korrekt', () => {
    const { result } = renderHook(() =>
      useGameFormState({
        players: PLAYERS,
        courses: COURSES,
        initialValues: { game_mode: 'nassau', nassau_scoring: 'gross' },
      }),
    );

    expect(result.current.nassauScoring).toBe('gross');
    expect(result.current.isNassau).toBe(true);
  });

  it('skins_scoring fra initialValues restorer state korrekt', () => {
    const { result } = renderHook(() =>
      useGameFormState({
        players: PLAYERS,
        courses: COURSES,
        initialValues: { game_mode: 'skins', skins_scoring: 'gross' },
      }),
    );

    expect(result.current.skinsScoring).toBe('gross');
    expect(result.current.isSkins).toBe(true);
  });

  it('nines_variant og nines_scoring fra initialValues restorer state korrekt', () => {
    const { result } = renderHook(() =>
      useGameFormState({
        players: PLAYERS,
        courses: COURSES,
        initialValues: {
          game_mode: 'nines',
          nines_variant: 'split_sixes',
          nines_scoring: 'gross',
        },
      }),
    );

    expect(result.current.ninesVariant).toBe('split_sixes');
    expect(result.current.ninesScoring).toBe('gross');
    expect(result.current.isNines).toBe(true);
  });

  it('shamble-felt fra initialValues restorer state korrekt', () => {
    const { result } = renderHook(() =>
      useGameFormState({
        players: PLAYERS,
        courses: COURSES,
        initialValues: {
          game_mode: 'shamble',
          team_size: 4,
          shamble_variant: 'champagne',
          shamble_count: 3,
          shamble_scoring: 'gross',
        },
      }),
    );

    expect(result.current.shambleVariant).toBe('champagne');
    expect(result.current.shambleCount).toBe(3);
    expect(result.current.shambleScoring).toBe('gross');
    expect(result.current.teamSize).toBe(4);
    expect(result.current.isShamble).toBe(true);
  });

  it('round_robin_allowance_pct fra initialValues restorer state korrekt (#337)', () => {
    const { result } = renderHook(() =>
      useGameFormState({
        players: PLAYERS,
        courses: COURSES,
        initialValues: { game_mode: 'round_robin', round_robin_allowance_pct: 50 },
      }),
    );

    expect(result.current.roundRobinAllowancePct).toBe(50);
    expect(result.current.isRoundRobin).toBe(true);
  });

  // #1400: synlighets-valget er controlled state, ikke en uncontrolled radio.
  // Det er dette som gjør at «Skjul til slutt» overlever en form-action-
  // dispatch (react-dom nullstiller uncontrolled felt ved hver dispatch).
  it('score_visibility fra initialValues restorer state, og setteren oppdaterer den (#1400)', () => {
    const { result } = renderHook(() =>
      useGameFormState({
        players: PLAYERS,
        courses: COURSES,
        initialValues: { score_visibility: 'reveal' },
      }),
    );

    expect(result.current.scoreVisibility).toBe('reveal');

    act(() => result.current.setScoreVisibility('live'));

    expect(result.current.scoreVisibility).toBe('live');
  });
});

// Solo-formater uten lag (Nassau / Skins / Bingo Bango Bongo) velges via
// wizard-en sin FormatGrid → handleModeChange. De skal alle ende opp som
// team_size=1 (requiresTeams=false), slik at:
//  - «Neste»-knappen (gated på playersValidForMode) lyser når 2-4 er valgt
//  - orderedPayload faktisk inneholder de valgte spillerne (team/flight null)
// Regresjon: BBB manglet både en playersValidForMode-gren OG en
// defaultTeamSizeForMode-entry; Nassau/Skins manglet sistnevnte og publiserte
// derfor 0 spillere fra wizarden. Ingen av modusene var noensinne publisert.
describe('useGameFormState — solo-format wizard-gating (Nassau / Skins / BBB)', () => {
  for (const mode of ['nassau', 'skins', 'bingo_bango_bongo'] as const) {
    it(`${mode}: 2 valgte spillere → team_size 1, gyldig for modus, payload med 2 rader`, () => {
      const { result } = renderHook(() =>
        useGameFormState({ players: PLAYERS, courses: COURSES }),
      );

      act(() => {
        result.current.handleModeChange(mode);
      });
      act(() => {
        result.current.togglePlayer('p-mann');
        result.current.togglePlayer('p-dame');
      });

      // Solo: ingen lag → team_size 1, requiresTeams false.
      expect(result.current.teamSize).toBe(1);
      expect(result.current.requiresTeams).toBe(false);

      // Gating for «Neste» på spiller-steget.
      expect(result.current.playersValidForMode).toBe(true);

      // Payload må faktisk inneholde spillerne (uten lag/flight).
      expect(result.current.orderedPayload).toHaveLength(2);
      for (const row of result.current.orderedPayload) {
        expect(row.team_number).toBeNull();
        expect(row.flight_number).toBeNull();
      }

      // Ingen spiller-relatert mangel når 2 er valgt.
      const playerMissing = result.current.missingForPublish.filter(
        (m) => m.includes('spiller'),
      );
      expect(playerMissing).toEqual([]);
    });

    it(`${mode}: 1 valgt spiller → ikke gyldig (krever minst 2)`, () => {
      const { result } = renderHook(() =>
        useGameFormState({ players: PLAYERS, courses: COURSES }),
      );

      act(() => {
        result.current.handleModeChange(mode);
      });
      act(() => {
        result.current.togglePlayer('p-mann');
      });

      expect(result.current.playersValidForMode).toBe(false);
    });
  }
});

// #585 — sideturnering tilbys nå for ALLE formater, også matchplay-familien.
// #576 skjulte den for matchplay (duell-kortet manglet en flate); #585 ga
// duell-kortet en kompakt LD/CTP-seksjon, så `sideTournamentSupported` er true
// overalt og det effektive `sideEnabled` følger den rå toggle-staten uten å
// tvinges false ved format-bytte til matchplay.
describe('sideturnering-gating (#585 — på for alle formater)', () => {
  const MATCHPLAY_MODES = [
    'singles_matchplay',
    'fourball_matchplay',
    'foursomes_matchplay',
    'greensome_matchplay',
    'chapman_matchplay',
    'gruesome_matchplay',
  ] as const;

  it.each(MATCHPLAY_MODES)(
    'rapporterer sideTournamentSupported=true for %s',
    (mode) => {
      const { result } = renderHook(() =>
        useGameFormState({ players: PLAYERS, courses: COURSES }),
      );
      act(() => {
        result.current.handleModeChange(mode);
      });
      expect(result.current.sideTournamentSupported).toBe(true);
    },
  );

  it('beholder sideEnabled-toggle på tvers av bytte til matchplay og tilbake', () => {
    const { result } = renderHook(() =>
      useGameFormState({ players: PLAYERS, courses: COURSES }),
    );

    act(() => {
      result.current.switchSideTournament(true);
    });
    expect(result.current.sideTournamentSupported).toBe(true);
    expect(result.current.sideEnabled).toBe(true);

    // Bytt til matchplay → fortsatt støttet, toggle bevares (ikke tvunget false).
    act(() => {
      result.current.handleModeChange('singles_matchplay');
    });
    expect(result.current.sideTournamentSupported).toBe(true);
    expect(result.current.sideEnabled).toBe(true);

    // Tilbake til et poeng-format → uendret.
    act(() => {
      result.current.handleModeChange('best_ball');
    });
    expect(result.current.sideTournamentSupported).toBe(true);
    expect(result.current.sideEnabled).toBe(true);
  });
});

describe('useGameFormState — klubb-turnering låser registreringsmodus (#643)', () => {
  it('tvinger registrationMode til invite_only når en klubb velges', () => {
    const { result } = renderHook(() =>
      useGameFormState({ players: PLAYERS, courses: COURSES }),
    );

    // Admin setter modus til 'open' før klubb velges.
    act(() => {
      result.current.setRegistrationMode('open');
    });
    expect(result.current.registrationMode).toBe('open');
    expect(result.current.isClubScoped).toBe(false);

    // Velg en klubb → modus skal låses til invite_only (medlemskap = invitasjon).
    act(() => {
      result.current.setGroupId('club-1');
    });
    expect(result.current.isClubScoped).toBe(true);
    expect(result.current.registrationMode).toBe('invite_only');
  });

  it('normaliserer et pre-fylt klubb-spill med ikke-invite-modus ved mount', () => {
    const { result } = renderHook(() =>
      useGameFormState({
        players: PLAYERS,
        courses: COURSES,
        initialValues: {
          group_id: 'club-1',
          registration_mode: 'open',
        },
      }),
    );

    expect(result.current.isClubScoped).toBe(true);
    expect(result.current.registrationMode).toBe('invite_only');
  });

  it('lar ikke-klubb-spill beholde valgt modus (ingen tvang)', () => {
    const { result } = renderHook(() =>
      useGameFormState({ players: PLAYERS, courses: COURSES }),
    );

    act(() => {
      result.current.setRegistrationMode('open');
    });
    expect(result.current.isClubScoped).toBe(false);
    expect(result.current.registrationMode).toBe('open');
  });
});

describe('useGameFormState — klubb-turnering krever en gyldig klubb (#2439)', () => {
  /** A stableford club tournament that is publishable apart from the club. */
  function setupClubForm(input: {
    clubIds: readonly string[];
    defaultGroupId?: string;
  }) {
    const { result } = renderHook(() =>
      useGameFormState({
        players: PLAYERS,
        courses: COURSES,
        initialIntent: 'klubb',
        ...input,
      }),
    );
    act(() => {
      result.current.handleModeChange('stableford');
      result.current.setCourseId('course-a');
    });
    act(() => {
      result.current.setTeeBoxId('tee-a1');
      result.current.togglePlayer('p-mann');
      result.current.setScheduledTeeOffAt(
        toDatetimeLocal(new Date(Date.now() + 86_400_000)),
      );
    });
    return { result };
  }

  it('uten valgt klubb kan spillet ikke publiseres, og «club» står i mangel-lista', () => {
    const { result } = setupClubForm({ clubIds: ['club-1', 'club-2'] });

    // To klubber: ingen er valgt fra start.
    expect(result.current.groupId).toBe('');
    expect(result.current.clubChoiceValid).toBe(false);
    expect(result.current.canPublish).toBe(false);
    expect(result.current.missingForPublishCodes).toEqual(['club']);

    act(() => {
      result.current.setGroupId('club-2');
    });
    expect(result.current.clubChoiceValid).toBe(true);
    expect(result.current.canPublish).toBe(true);
    expect(result.current.missingForPublishCodes).not.toContain('club');
  });

  it('en klubb som ikke står i lista (utløpt, ikke medlem) er ikke gyldig', () => {
    // ?klubb= med en id som ikke er gyldig: den står valgt, men slipper ikke gjennom.
    const { result } = setupClubForm({ clubIds: ['club-1'], defaultGroupId: 'gone' });
    expect(result.current.groupId).toBe('gone');
    expect(result.current.clubChoiceValid).toBe(false);
    expect(result.current.canPublish).toBe(false);
    expect(result.current.missingForPublishCodes).toContain('club');
  });

  it('én gyldig klubb er valgt fra start', () => {
    const { result } = setupClubForm({ clubIds: ['club-1'] });
    expect(result.current.groupId).toBe('club-1');
    expect(result.current.clubChoiceValid).toBe(true);
    expect(result.current.canPublish).toBe(true);
  });

  it('?klubb= vinner over én-klubb-standarden', () => {
    const { result } = setupClubForm({
      clubIds: ['club-1', 'club-2'],
      defaultGroupId: 'club-2',
    });
    expect(result.current.groupId).toBe('club-2');
    expect(result.current.clubChoiceValid).toBe(true);
  });

  it('setIntent("klubb") med én gyldig klubb velger den; et annet arrangement nullstiller', () => {
    const { result } = renderHook(() =>
      useGameFormState({ players: PLAYERS, courses: COURSES, clubIds: ['club-1'] }),
    );
    expect(result.current.groupId).toBe('');

    act(() => {
      result.current.setIntent('klubb');
    });
    expect(result.current.groupId).toBe('club-1');
    expect(result.current.clubChoiceValid).toBe(true);

    act(() => {
      result.current.setIntent('kompis');
    });
    expect(result.current.groupId).toBe('');
    // Kompis-runden trenger ingen klubb.
    expect(result.current.clubChoiceValid).toBe(true);
  });

  it('setIntent("klubb") beholder en klubb som alt er valgt', () => {
    const { result } = renderHook(() =>
      useGameFormState({
        players: PLAYERS,
        courses: COURSES,
        initialIntent: 'klubb',
        clubIds: ['club-1', 'club-2'],
      }),
    );
    act(() => {
      result.current.setGroupId('club-2');
    });
    act(() => {
      result.current.setIntent('klubb');
    });
    expect(result.current.groupId).toBe('club-2');
  });

  it('trykk på flisen som alt er valgt beholder klubben på et gjenopptatt utkast (#2433)', () => {
    // A club draft whose format is outside the klubb catalog resumes as kompis
    // with its club kept (draftResumePlan). Tapping the selected tile again
    // must not clear it: the edit action now writes the wizard's group_id.
    const { result } = renderHook(() =>
      useGameFormState({
        players: PLAYERS,
        courses: COURSES,
        initialIntent: 'kompis',
        defaultGroupId: 'club-1',
        clubIds: ['club-1'],
      }),
    );
    expect(result.current.groupId).toBe('club-1');

    act(() => {
      result.current.setIntent('kompis');
    });
    expect(result.current.groupId).toBe('club-1');
  });

  it('andre arrangementer trenger ingen klubb, heller ikke uten klubber', () => {
    const { result } = renderHook(() =>
      useGameFormState({ players: PLAYERS, courses: COURSES, initialIntent: 'kompis' }),
    );
    expect(result.current.clubChoiceValid).toBe(true);
    expect(result.current.missingForPublishCodes).not.toContain('club');
  });
});

/**
 * The #2439 setup without a player: format chosen, course, tee and a tee-off
 * tomorrow, nobody selected. Shared by the #2433 and #2566 blocks.
 */
function renderEmptyReadyForm(input: {
  intent?: 'klubb' | 'kompis';
  mode: GameMode;
  players?: PlayerOption[];
}) {
  const { result } = renderHook(() =>
    useGameFormState({
      players: input.players ?? PLAYERS,
      courses: COURSES,
      initialIntent: input.intent,
      clubIds: ['club-1'],
    }),
  );
  act(() => {
    result.current.handleModeChange(input.mode);
    result.current.setCourseId('course-a');
  });
  act(() => {
    result.current.setTeeBoxId('tee-a1');
    result.current.setScheduledTeeOffAt(
      toDatetimeLocal(new Date(Date.now() + 86_400_000)),
    );
  });
  return { result };
}

describe('useGameFormState — klubb-turnering uten spillere (#2433)', () => {
  // The roster is empty: members sign up to a club tournament themselves.

  it('klubb med gyldig klubb og 0 spillere kan publiseres', () => {
    const { result } = renderEmptyReadyForm({ intent: 'klubb', mode: 'stableford' });
    expect(result.current.groupId).toBe('club-1');
    expect(result.current.selectedPlayerIds).toEqual([]);
    expect(result.current.playersStepOptional).toBe(true);
    expect(result.current.missingForPublishCodes).not.toContain('players');
    expect(result.current.canPublish).toBe(true);
  });

  it('(vakt) klubb med lag-påmelding krever fortsatt spillere', () => {
    const { result } = renderEmptyReadyForm({ intent: 'klubb', mode: 'texas_scramble' });
    act(() => {
      result.current.setRegistrationType('team');
    });
    expect(result.current.playersStepOptional).toBe(false);
    expect(result.current.canPublish).toBe(false);
    expect(result.current.missingForPublishCodes).toContain('players');
  });

  it('(vakt) kompis med 0 spillere krever fortsatt spillere', () => {
    const { result } = renderEmptyReadyForm({ intent: 'kompis', mode: 'stableford' });
    expect(result.current.playersStepOptional).toBe(false);
    expect(result.current.canPublish).toBe(false);
    expect(result.current.missingForPublishCodes).toContain('players');
  });
});

describe('useGameFormState — lag-handicap over taket stopper publisering uansett påmeldingsmåte (#2566)', () => {
  // The #2433 setup (course, tee and tee-off set, empty roster) with a scramble
  // format and a roster that is optional at publish: «Åpen påmelding»,
  // «Forespørsel», or a club tournament with individual sign-up. The team
  // handicap is a config value, not a roster check, so the cap still stops
  // the publish (orchestrator's decision 7).
  type ScrambleCase = {
    mode: 'texas_scramble' | 'ambrose' | 'florida_scramble';
    teamSize: TeamSize;
    intent: 'kompis' | 'klubb';
    registrationMode?: 'open' | 'manual_approval';
    sumPct: number;
  };

  function setupOptionalRoster(c: ScrambleCase) {
    const { result } = renderEmptyReadyForm({ intent: c.intent, mode: c.mode });
    act(() => {
      // The team size setter writes the default percentage, so it goes first.
      result.current.handleTeamSizeChange(c.teamSize);
    });
    act(() => {
      if (c.registrationMode) result.current.setRegistrationMode(c.registrationMode);
      if (c.mode === 'texas_scramble') result.current.setTexasHandicapPct(c.sumPct);
      if (c.mode === 'ambrose') result.current.setAmbroseHandicapPct(c.sumPct);
      if (c.mode === 'florida_scramble') result.current.setFloridaHandicapPct(c.sumPct);
    });
    expect(result.current.playersStepOptional).toBe(true);
    expect(result.current.selectedPlayerIds).toEqual([]);
    return { result };
  }

  it.each<[string, ScrambleCase]>([
    ['(a) Texas 2, åpen, 150', { mode: 'texas_scramble', teamSize: 2, intent: 'kompis', registrationMode: 'open', sumPct: 150 }],
    ['(b) Texas 2, forespørsel, 150', { mode: 'texas_scramble', teamSize: 2, intent: 'kompis', registrationMode: 'manual_approval', sumPct: 150 }],
    ['(c) Texas 2, klubb individuelt, 150', { mode: 'texas_scramble', teamSize: 2, intent: 'klubb', sumPct: 150 }],
    ['(d) Texas 2, åpen, 50.01', { mode: 'texas_scramble', teamSize: 2, intent: 'kompis', registrationMode: 'open', sumPct: 50.01 }],
    ['(e) Ambrose 3, åpen, 33.34', { mode: 'ambrose', teamSize: 3, intent: 'kompis', registrationMode: 'open', sumPct: 33.34 }],
    ['(f) Florida 4, åpen, 25.01', { mode: 'florida_scramble', teamSize: 4, intent: 'kompis', registrationMode: 'open', sumPct: 25.01 }],
  ])('%s: over taket → ikke publiserbar, mangel «allowance»', (_label, c) => {
    const { result } = setupOptionalRoster(c);
    expect(result.current.canPublish).toBe(false);
    expect(result.current.missingForPublishCodes).toContain('allowance');
  });

  it.each<[string, ScrambleCase]>([
    ['Texas 2, åpen, 50', { mode: 'texas_scramble', teamSize: 2, intent: 'kompis', registrationMode: 'open', sumPct: 50 }],
    ['Texas 2, forespørsel, 50', { mode: 'texas_scramble', teamSize: 2, intent: 'kompis', registrationMode: 'manual_approval', sumPct: 50 }],
    ['Texas 2, klubb individuelt, 50', { mode: 'texas_scramble', teamSize: 2, intent: 'klubb', sumPct: 50 }],
    ['Ambrose 3, åpen, 33.33', { mode: 'ambrose', teamSize: 3, intent: 'kompis', registrationMode: 'open', sumPct: 33.33 }],
    ['Florida 4, åpen, 25', { mode: 'florida_scramble', teamSize: 4, intent: 'kompis', registrationMode: 'open', sumPct: 25 }],
  ])('(kontroll) %s: på taket → publiserbar med tom liste (#2433 holder)', (_label, c) => {
    const { result } = setupOptionalRoster(c);
    expect(result.current.canPublish).toBe(true);
    expect(result.current.missingForPublishCodes).not.toContain('allowance');
  });

  // A full roster with a handicap over the cap is a handicap problem only: the
  // missing list must not also claim the teams are incomplete.
  it.each([
    ['texas_scramble', (r: ReturnType<typeof useGameFormState>) => r.setTexasHandicapPct(80)],
    ['ambrose', (r: ReturnType<typeof useGameFormState>) => r.setAmbroseHandicapPct(80)],
    ['florida_scramble', (r: ReturnType<typeof useGameFormState>) => r.setFloridaHandicapPct(80)],
  ] as const)('%s, invite_only, to fulle lag à 3, 80 av summen: bare «allowance» mangler', (mode, setPct) => {
    const six = Array.from({ length: 6 }, (_, i) => makePlayer(`t${i + 1}`));
    const { result } = renderEmptyReadyForm({ mode, players: six });
    act(() => {
      result.current.handleTeamSizeChange(3);
    });
    act(() => {
      for (const p of six) result.current.togglePlayer(p.id);
    });
    act(() => {
      result.current.drawRandomTeams();
    });
    expect(result.current.playersStepOptional).toBe(false);
    expect(result.current.canPublish).toBe(true); // the default percentage is within the cap

    act(() => setPct(result.current));
    expect(result.current.canPublish).toBe(false);
    expect(result.current.missingForPublishCodes).toEqual(['allowance']);
  });
});

describe('useGameFormState — arrangøren og lagpåmelding (#2840)', () => {
  function kompisTexas() {
    const hook = renderHook(() =>
      useGameFormState({ players: PLAYERS, courses: COURSES, currentUserId: 'p-mann' }),
    );
    act(() => {
      hook.result.current.setIntent('kompis');
      hook.result.current.handleModeChange('texas_scramble');
    });
    return hook;
  }

  it('lagpåmelding tar arrangøren ut av lista, og lista blir valgfri ved publisering', () => {
    const { result } = kompisTexas();
    expect(result.current.selectedPlayerIds).toEqual(['p-mann']);

    act(() => result.current.setRegistrationMode('open'));
    expect(result.current.selectedPlayerIds).toEqual(['p-mann']); // still solo signup

    act(() => result.current.setRegistrationType('team'));
    expect(result.current.selectedPlayerIds).toEqual([]);
    expect(result.current.playersStepOptional).toBe(true);
  });

  it('typen først, så påmeldingen: arrangøren går ut når påmeldingen åpnes', () => {
    const { result } = kompisTexas();
    act(() => result.current.setRegistrationType('team'));
    expect(result.current.selectedPlayerIds).toEqual(['p-mann']); // invite_only: the organiser picks

    act(() => result.current.setRegistrationMode('manual_approval'));
    expect(result.current.selectedPlayerIds).toEqual([]);
  });

  it('bytter du tilbake, legges arrangøren ikke inn igjen av seg selv', () => {
    const { result } = kompisTexas();
    act(() => result.current.setRegistrationMode('open'));
    act(() => result.current.setRegistrationType('team'));
    act(() => result.current.setRegistrationType('solo'));
    act(() => result.current.setRegistrationMode('invite_only'));
    expect(result.current.selectedPlayerIds).toEqual([]);
  });

  it('andre spillere blir stående', () => {
    const { result } = kompisTexas();
    act(() => result.current.togglePlayer('p-dame'));
    act(() => result.current.setRegistrationMode('open'));
    act(() => result.current.setRegistrationType('team'));
    expect(result.current.selectedPlayerIds).toEqual(['p-dame']);
  });
});

describe('useGameFormState — forhåndsvelg arrangøren som spiller ved kompis-intent (#1066)', () => {
  it('setIntent("kompis") preselecter currentUserId når selection er tom', () => {
    const { result } = renderHook(() =>
      useGameFormState({
        players: PLAYERS,
        courses: COURSES,
        currentUserId: 'p-mann',
      }),
    );

    expect(result.current.selectedPlayerIds).toEqual([]);

    act(() => {
      result.current.setIntent('kompis');
    });

    expect(result.current.selectedPlayerIds).toEqual(['p-mann']);
  });

  it('setIntent("klubb") preselecter IKKE arrangøren (sekretariat-caset — organizer spiller ikke alltid)', () => {
    const { result } = renderHook(() =>
      useGameFormState({
        players: PLAYERS,
        courses: COURSES,
        currentUserId: 'p-mann',
      }),
    );

    act(() => {
      result.current.setIntent('klubb');
    });

    expect(result.current.selectedPlayerIds).toEqual([]);
  });

  it('initialValues.players (revansje/cup-prefill) overstyres IKKE av kompis-seedingen', () => {
    const { result } = renderHook(() =>
      useGameFormState({
        players: PLAYERS,
        courses: COURSES,
        currentUserId: 'p-mann',
        initialValues: {
          players: [
            { user_id: 'p-dame', team_number: null, flight_number: null },
            { user_id: 'p-junior', team_number: null, flight_number: null },
          ],
        },
      }),
    );

    expect(result.current.selectedPlayerIds).toEqual(['p-dame', 'p-junior']);

    act(() => {
      result.current.setIntent('kompis');
    });

    // Eksisterende (ikke-tom) seleksjon skal aldri overskrives av seedingen —
    // hverken organizer lagt til eller de eksisterende fjernet.
    expect(result.current.selectedPlayerIds).toEqual(['p-dame', 'p-junior']);
  });

  it('fjerner arrangøren manuelt, bytter til cup og tilbake til kompis → seeder IKKE på nytt (seeder kun når selection er tom idet kompis velges)', () => {
    const { result } = renderHook(() =>
      useGameFormState({
        players: PLAYERS,
        courses: COURSES,
        currentUserId: 'p-mann',
      }),
    );

    act(() => {
      result.current.setIntent('kompis');
    });
    expect(result.current.selectedPlayerIds).toEqual(['p-mann']);

    // Arrangøren fjerner seg selv — "ett tapp for å fjerne" for mindretallet.
    act(() => {
      result.current.togglePlayer('p-mann');
    });
    expect(result.current.selectedPlayerIds).toEqual([]);

    // Bytter til cup og tilbake til kompis. Selection er tom idet vi lander
    // på kompis igjen, så seeding-regelen (seed kun når tom) trigger på nytt —
    // dette er en bevisst konsekvens av den enkle "kun-når-tom"-regelen, ikke
    // et forsøk på å huske et eksplisitt fravalg.
    act(() => {
      result.current.setIntent('cup');
    });
    act(() => {
      result.current.setIntent('kompis');
    });
    expect(result.current.selectedPlayerIds).toEqual(['p-mann']);
  });

  it('ingen currentUserId (tomt fallback) → ingen seeding, ingen krasj', () => {
    const { result } = renderHook(() =>
      useGameFormState({ players: PLAYERS, courses: COURSES }),
    );

    act(() => {
      result.current.setIntent('kompis');
    });

    expect(result.current.selectedPlayerIds).toEqual([]);
  });
});

// ─── #2328 — the ?format= deep link from /spillformater ────────────────────────

describe('useGameFormState — seeded format from the format helper (#2328)', () => {
  it('kompis at mount with no players seeds the organiser, as setIntent does (#1066)', () => {
    const { result } = renderHook(() =>
      useGameFormState({
        players: PLAYERS,
        courses: COURSES,
        currentUserId: 'p-mann',
        initialIntent: 'kompis',
        initialValues: { game_mode: 'texas_scramble' },
        initialExpectedPlayerCount: 4,
      }),
    );
    expect(result.current.selectedPlayerIds).toEqual(['p-mann']);
  });

  it('players: [] is a choice, not an absence, and is not seeded', () => {
    const { result } = renderHook(() =>
      useGameFormState({
        players: PLAYERS,
        courses: COURSES,
        currentUserId: 'p-mann',
        initialIntent: 'kompis',
        initialValues: { game_mode: 'texas_scramble', players: [] },
      }),
    );
    expect(result.current.selectedPlayerIds).toEqual([]);
  });

  it('klubb at mount does not seed the organiser', () => {
    const { result } = renderHook(() =>
      useGameFormState({
        players: PLAYERS,
        courses: COURSES,
        currentUserId: 'p-mann',
        initialIntent: 'klubb',
      }),
    );
    expect(result.current.selectedPlayerIds).toEqual([]);
  });

  it('Texas with 4 starts on two pairs, not one team of four, with the pair percent', () => {
    const { result } = renderHook(() =>
      useGameFormState({
        players: PLAYERS,
        courses: COURSES,
        currentUserId: 'p-mann',
        initialIntent: 'kompis',
        initialValues: { game_mode: 'texas_scramble' },
        initialExpectedPlayerCount: 4,
      }),
    );
    expect(result.current.teamSize).toBe(2);
    expect(result.current.texasHandicapPct).toBe(25);
  });

  it('Texas without a count keeps its default size', () => {
    const { result } = renderHook(() =>
      useGameFormState({
        players: PLAYERS,
        courses: COURSES,
        currentUserId: 'p-mann',
        initialIntent: 'kompis',
        initialValues: { game_mode: 'texas_scramble' },
        initialExpectedPlayerCount: null,
      }),
    );
    expect(result.current.teamSize).toBe(4);
  });

  it('a seeded team_size (revansje, draft, edit) stands', () => {
    const { result } = renderHook(() =>
      useGameFormState({
        players: PLAYERS,
        courses: COURSES,
        currentUserId: 'p-mann',
        initialIntent: 'kompis',
        initialValues: { game_mode: 'texas_scramble', team_size: 4, players: [] },
        initialExpectedPlayerCount: 4,
      }),
    );
    expect(result.current.teamSize).toBe(4);
  });
});

// ─── AC3 — clampGenderToTee ──────────────────────────────────────────────────
// Helperen ble løftet til `lib/games/clampGenderToTee.ts` (#1859) fordi appens
// veiviser trenger den også. Casene bor nå i `lib/games/clampGenderToTee.test.ts`.

// ─── AC1 — teeGenderAvailability derivasjon ───────────────────────────────────

describe('useGameFormState — teeGenderAvailability (AC1)', () => {
  it('default alle-true når ingen tee er valgt', () => {
    const { result } = renderHook(() =>
      useGameFormState({ players: PLAYERS, courses: COURSES }),
    );
    expect(result.current.teeGenderAvailability).toEqual({ M: true, D: true, J: true });
  });

  it('reflekterer herre-only tee korrekt (course-c tee-c1)', () => {
    const { result } = renderHook(() =>
      useGameFormState({ players: PLAYERS, courses: COURSES }),
    );
    act(() => {
      result.current.setCourseId('course-c');
      result.current.setTeeBoxId('tee-c1');
    });
    expect(result.current.teeGenderAvailability).toEqual({ M: true, D: false, J: false });
  });

  it('reflekterer multi-kategori tee (course-d tee-d1: M+D, ingen J)', () => {
    const { result } = renderHook(() =>
      useGameFormState({ players: PLAYERS, courses: COURSES }),
    );
    act(() => {
      result.current.setCourseId('course-d');
      result.current.setTeeBoxId('tee-d1');
    });
    expect(result.current.teeGenderAvailability).toEqual({ M: true, D: true, J: false });
  });

  it('tilbake til alle-true når tee-valget nullstilles (bane-bytte)', () => {
    const { result } = renderHook(() =>
      useGameFormState({ players: PLAYERS, courses: COURSES }),
    );
    act(() => {
      result.current.setCourseId('course-c');
      result.current.setTeeBoxId('tee-c1');
    });
    act(() => {
      // course-e har flere tees, så bane-byttet nullstiller teeBoxId til ''
      // (single-tee-baner auto-velger nå sin eneste tee, #1059)
      result.current.setCourseId('course-e');
    });
    expect(result.current.teeGenderAvailability).toEqual({ M: true, D: true, J: true });
  });
});

// ─── AC2 — klem ved tee-bytte ────────────────────────────────────────────────

describe('useGameFormState — klem ved tee-bytte (AC2)', () => {
  it('junior-spiller klemes til M ved bytte til herre-only-tee', () => {
    const { result } = renderHook(() =>
      useGameFormState({ players: PLAYERS, courses: COURSES }),
    );
    // Legg til junior-spiller og velg herre-only tee
    act(() => {
      result.current.togglePlayer('p-junior');
      result.current.setCourseId('course-c');
      result.current.setTeeBoxId('tee-c1');
    });
    // Junior ble koreografert til M (eneste tilgjengelige)
    expect(result.current.teeChoiceFor('p-junior')).toBe('M');
  });

  it('dame-spiller klemes til M ved bytte til herre-only-tee', () => {
    const { result } = renderHook(() =>
      useGameFormState({ players: PLAYERS, courses: COURSES }),
    );
    act(() => {
      result.current.togglePlayer('p-dame');
      result.current.setCourseId('course-c');
      result.current.setTeeBoxId('tee-c1');
    });
    expect(result.current.teeChoiceFor('p-dame')).toBe('M');
  });

  it('junior klemes til M på M+D-tee (J utilgjengelig)', () => {
    const { result } = renderHook(() =>
      useGameFormState({ players: PLAYERS, courses: COURSES }),
    );
    act(() => {
      result.current.togglePlayer('p-junior');
      result.current.setCourseId('course-d');
      result.current.setTeeBoxId('tee-d1');
    });
    expect(result.current.teeChoiceFor('p-junior')).toBe('M');
  });

  // #3097 C: a junior girl gets the ladies' set, not the first available (M).
  it('juniorjente klemmes til D på M+D-tee (J utilgjengelig)', () => {
    const players = [...PLAYERS, makePlayer('p-juniorjente', { gender: 'ladies', level: 'junior' })];
    const { result } = renderHook(() => useGameFormState({ players, courses: COURSES }));
    act(() => {
      result.current.togglePlayer('p-juniorjente');
      result.current.setCourseId('course-d');
      result.current.setTeeBoxId('tee-d1');
    });
    expect(result.current.teeChoiceFor('p-juniorjente')).toBe('D');
  });

  it('dame-spiller beholder D på M+D-tee (D tilgjengelig)', () => {
    const { result } = renderHook(() =>
      useGameFormState({ players: PLAYERS, courses: COURSES }),
    );
    act(() => {
      result.current.togglePlayer('p-dame');
      result.current.setCourseId('course-d');
      result.current.setTeeBoxId('tee-d1');
    });
    expect(result.current.teeChoiceFor('p-dame')).toBe('D');
  });

  it('herrespiller beholder M ved bytte til herre-only-tee', () => {
    const { result } = renderHook(() =>
      useGameFormState({ players: PLAYERS, courses: COURSES }),
    );
    act(() => {
      result.current.togglePlayer('p-mann');
      result.current.setCourseId('course-c');
      result.current.setTeeBoxId('tee-c1');
    });
    expect(result.current.teeChoiceFor('p-mann')).toBe('M');
  });
});

// ─── A tee change re-reads every category ───────────────────────────────────
//
// The wizard keeps only what the organiser chose; everyone else follows their
// profile, clamped to the tee when it is read. The bug: each tee change clamped
// the category the last one had left, so «57» (men only) and then «Gul» left
// every lady and junior as Herre with the men's course handicap.

describe('useGameFormState — kategorien følger teen', () => {
  const MEN = (id: string) => ({ id, name: '57', has_mens: true, has_ladies: false, has_juniors: false });
  const ALL = (id: string) => ({ id, name: 'Gul', has_mens: true, has_ladies: true, has_juniors: true });
  const TWO_COURSES: CourseOption[] = [
    { id: 'c1', name: 'Bane 1', tee_boxes: [MEN('c1-57'), ALL('c1-gul')] },
    { id: 'c2', name: 'Bane 2', tee_boxes: [MEN('c2-57'), ALL('c2-gul')] },
    { id: 'c3', name: 'Bane 3', tee_boxes: [ALL('c3-gul')] },
  ];
  type Init = Parameters<typeof useGameFormState>[0]['initialValues'];
  const mount = (initialValues?: Init, players = PLAYERS) =>
    renderHook(() => useGameFormState({ players, courses: TWO_COURSES, initialValues }));
  type Hook = ReturnType<typeof mount>['result'];

  const course = (r: Hook, id: string) => act(() => r.current.setCourseId(id));
  const tee = (r: Hook, id: string) => act(() => r.current.setTeeBoxId(id));
  const pick = (r: Hook, ...ids: string[]) => act(() => ids.forEach((id) => r.current.togglePlayer(id)));
  const choose = (r: Hook, pid: string, c: 'M' | 'D' | 'J') =>
    act(() => r.current.setPlayerCategory(pid, c));
  const read = (r: Hook, ...ids: string[]) => ids.map((id) => r.current.teeChoiceFor(id)).join('');

  it('en dame og en junior valgt på «57» får sin egen kategori på «Gul», og Herre igjen på «57»', () => {
    const { result } = mount();
    course(result, 'c1');
    tee(result, 'c1-57');
    pick(result, 'p-mann', 'p-dame', 'p-junior');
    expect(read(result, 'p-mann', 'p-dame', 'p-junior')).toBe('MMM');
    tee(result, 'c1-gul');
    expect(read(result, 'p-mann', 'p-dame', 'p-junior')).toBe('MDJ');
    tee(result, 'c1-57');
    expect(read(result, 'p-mann', 'p-dame', 'p-junior')).toBe('MMM');
  });

  it('feil tee først, før noen er valgt, setter ingen spor', () => {
    const { result } = mount();
    course(result, 'c1');
    tee(result, 'c1-57');
    tee(result, 'c1-gul');
    pick(result, 'p-dame', 'p-junior');
    expect(read(result, 'p-dame', 'p-junior')).toBe('DJ');
  });

  it('en gjest lagt til på «57» får sin egen kategori på «Gul»', () => {
    const { result } = mount();
    course(result, 'c1');
    tee(result, 'c1-57');
    act(() => {
      result.current.addGuestPlayer(makePlayer('g-dame', { isGuest: true, gender: 'ladies' }), 'D');
      result.current.addGuestPlayer(makePlayer('g-junior', { isGuest: true, level: 'junior' }), 'J');
    });
    expect(read(result, 'g-dame', 'g-junior')).toBe('MM');
    tee(result, 'c1-gul');
    expect(read(result, 'g-dame', 'g-junior')).toBe('DJ');
  });

  // #3174: the form offers a removed guest again with the guest's own category.
  it.each([
    ['arrangøren satte «Herre» på brikken', undefined],
    ['runden er lagret med «Herre»', { course_id: 'c1', tee_box_id: 'c1-gul', player_genders: { 'g-dame': 'M' } } as Init],
  ])('en gjest som fjernes og legges til igjen, får kategorien skjemaet viser: %s', (_why, saved) => {
    const guest = makePlayer('g-dame', { isGuest: true, gender: 'ladies' });
    const { result } = mount(
      saved && { ...saved, players: [{ user_id: 'g-dame', team_number: null, flight_number: null }] },
      [...PLAYERS, guest],
    );
    if (!saved) {
      course(result, 'c1');
      tee(result, 'c1-gul');
      act(() => result.current.addGuestPlayer(guest, 'D'));
      choose(result, 'g-dame', 'M');
    }
    expect(read(result, 'g-dame')).toBe('M');
    pick(result, 'g-dame');
    act(() => result.current.addGuestPlayer(guest, 'D'));
    expect(read(result, 'g-dame')).toBe('D');
  });

  it('en spiller med konto som fjernes og velges igjen, beholder arrangørens valg', () => {
    const { result } = mount();
    course(result, 'c1');
    tee(result, 'c1-gul');
    pick(result, 'p-dame');
    choose(result, 'p-dame', 'M');
    pick(result, 'p-dame');
    pick(result, 'p-dame');
    expect(read(result, 'p-dame')).toBe('M');
  });

  it('en lagret runde der damen har egen tee «57»: banebytte gir «Dame»', () => {
    const { result } = mount({
      course_id: 'c1',
      tee_box_id: 'c1-gul',
      players: [{ user_id: 'p-dame', team_number: null, flight_number: null }],
      player_genders: { 'p-dame': 'M' },
      player_tee_boxes: { 'p-dame': 'c1-57' },
    });
    expect(read(result, 'p-dame')).toBe('M');
    course(result, 'c3');
    expect(read(result, 'p-dame')).toBe('D');
  });

  it('egen tee «57» og tilbake til rundens «Gul» gir spillerens egen kategori', () => {
    const { result } = mount();
    course(result, 'c1');
    tee(result, 'c1-gul');
    pick(result, 'p-dame', 'p-junior');
    act(() => result.current.setPlayerTeeBox('p-dame', 'c1-57'));
    expect(read(result, 'p-dame', 'p-junior')).toBe('MJ');
    act(() => result.current.setPlayerTeeBox('p-dame', null));
    expect(read(result, 'p-dame', 'p-junior')).toBe('DJ');
  });

  it('en spiller med egen tee beholder kategorien fra den når rundens tee byttes', () => {
    const { result } = mount();
    course(result, 'c1');
    tee(result, 'c1-57');
    pick(result, 'p-dame', 'p-junior');
    act(() => result.current.setPlayerTeeBox('p-dame', 'c1-gul'));
    expect(read(result, 'p-dame', 'p-junior')).toBe('DM');
  });

  it('banebytte gir kategorien fra profilen på den nye banen', () => {
    const { result } = mount();
    course(result, 'c1');
    tee(result, 'c1-57');
    pick(result, 'p-dame', 'p-junior');
    course(result, 'c2');
    tee(result, 'c2-gul');
    expect(read(result, 'p-dame', 'p-junior')).toBe('DJ');
    tee(result, 'c2-57');
    course(result, 'c3');
    expect(read(result, 'p-dame', 'p-junior')).toBe('DJ');
  });

  it('en runde lagret på «57» gir damen og junioren egen kategori når teen byttes til «Gul»', () => {
    const { result } = mount({
      course_id: 'c1',
      tee_box_id: 'c1-57',
      players: [
        { user_id: 'p-dame', team_number: null, flight_number: null },
        { user_id: 'p-junior', team_number: null, flight_number: null },
      ],
      player_genders: { 'p-dame': 'M', 'p-junior': 'M' },
    });
    expect(read(result, 'p-dame', 'p-junior')).toBe('MM');
    tee(result, 'c1-gul');
    expect(read(result, 'p-dame', 'p-junior')).toBe('DJ');
  });

  it('en lagret kategori på en egen tee måles mot den teen, ikke rundens', () => {
    const { result } = mount({
      course_id: 'c1',
      tee_box_id: 'c1-gul',
      players: [{ user_id: 'p-dame', team_number: null, flight_number: null }],
      player_genders: { 'p-dame': 'M' },
      player_tee_boxes: { 'p-dame': 'c1-57' },
    });
    act(() => result.current.setPlayerTeeBox('p-dame', null));
    expect(read(result, 'p-dame')).toBe('D');
  });

  it('en lagret kategori som er en annen enn profilen gir, er arrangørens valg', () => {
    const { result } = mount({
      course_id: 'c1',
      tee_box_id: 'c1-gul',
      players: [{ user_id: 'p-dame', team_number: null, flight_number: null }],
      player_genders: { 'p-dame': 'M' },
    });
    expect(read(result, 'p-dame')).toBe('M');
    tee(result, 'c1-57');
    tee(result, 'c1-gul');
    expect(read(result, 'p-dame')).toBe('M');
  });

  it('arrangørens eget valg står når teen byttes fram og tilbake', () => {
    const { result } = mount();
    course(result, 'c1');
    tee(result, 'c1-gul');
    pick(result, 'p-dame', 'p-junior');
    choose(result, 'p-dame', 'J');
    tee(result, 'c1-57');
    expect(read(result, 'p-dame', 'p-junior')).toBe('MM');
    tee(result, 'c1-gul');
    expect(read(result, 'p-dame', 'p-junior')).toBe('JJ');
  });

  it('arrangørens eget valg står når banen byttes, som i appen', () => {
    const { result } = mount();
    course(result, 'c1');
    tee(result, 'c1-gul');
    pick(result, 'p-dame', 'p-junior');
    choose(result, 'p-dame', 'M');
    course(result, 'c2');
    tee(result, 'c2-gul');
    expect(read(result, 'p-dame', 'p-junior')).toBe('MJ');
  });

  it('et utkast husker valget og profilen hver for seg, også lagret på «57»', () => {
    const { result } = mount();
    course(result, 'c1');
    tee(result, 'c1-gul');
    pick(result, 'p-dame', 'p-junior');
    choose(result, 'p-junior', 'M');
    tee(result, 'c1-57');
    const draft = wizardDraftFromState({ state: result.current, nameTouched: false });
    const restored = reconcileWizardDraft(JSON.parse(JSON.stringify(draft)), {
      courses: TWO_COURSES,
      players: PLAYERS,
    });
    const { result: again } = mount(restored.values);
    expect(read(again, 'p-dame', 'p-junior')).toBe('MM');
    tee(again, 'c1-gul');
    expect(read(again, 'p-dame', 'p-junior')).toBe('DM');
  });

  it('en ligarunde og en cupmatch med «57» satt på forhånd starter på Herre og følger teebyttet', () => {
    const { result } = mount({ course_id: 'c1', tee_box_id: 'c1-57' });
    pick(result, 'p-dame', 'p-junior');
    expect(read(result, 'p-dame', 'p-junior')).toBe('MM');
    tee(result, 'c1-gul');
    expect(read(result, 'p-dame', 'p-junior')).toBe('DJ');
  });

  it('trekning av lag endrer ingen kategori', () => {
    const four = [...PLAYERS, makePlayer('p-mann2', { gender: 'mens' })];
    const { result } = mount(undefined, four);
    act(() => result.current.handleModeChange('best_ball'));
    course(result, 'c1');
    tee(result, 'c1-57');
    pick(result, ...four.map((p) => p.id));
    tee(result, 'c1-gul');
    act(() => result.current.drawRandomTeams());
    expect(Object.keys(result.current.teamByPlayer)).toHaveLength(4);
    expect(read(result, 'p-mann', 'p-dame', 'p-junior', 'p-mann2')).toBe('MDJM');
  });
});

// ─── validateTeamSizeFormat — characterisation tests (TDD for #808 refactor) ─
//
// Pins the truth-table for all 4 scramble-family formats BEFORE the pure helper
// is extracted. Each case maps one scenario to the exact flags the current
// in-hook code produces so the extraction cannot silently flip a flag.
//
// Key differences across formats:
//   Texas    — requireIntegerPct=true  (Number.isInteger check)
//   Ambrose  — requireIntegerPct=false (typeof number + !isNaN)
//   Florida  — requireIntegerPct=false (same as Ambrose)
//   Shamble  — handicapPct=undefined   (no pct validation at all)
describe('validateTeamSizeFormat — pure helper (#808)', () => {
  // ── helpers ────────────────────────────────────────────────────────────────

  /** Build a playersByTeam map from an array of per-team lists. */
  function makeTeams(
    ...slots: Array<string[]>
  ): Record<1 | 2 | 3 | 4, string[]> {
    return {
      1: slots[0] ?? [],
      2: slots[1] ?? [],
      3: slots[2] ?? [],
      4: slots[3] ?? [],
    };
  }

  /** Build teamByPlayer from same slots. */
  function makeTeamByPlayer(
    ...slots: Array<string[]>
  ): Record<string, 1 | 2 | 3 | 4> {
    const out: Record<string, 1 | 2 | 3 | 4> = {};
    slots.forEach((players, idx) => {
      const team = (idx + 1) as 1 | 2 | 3 | 4;
      for (const pid of players) out[pid] = team;
    });
    return out;
  }

  // ── Texas scramble (requireIntegerPct=true, teamSize=2) ───────────────────

  it('Texas valid: 4 spillere, 2 fulle lag à 2, integer pct=50', () => {
    expect(
      validateTeamSizeFormat({
        mode: 'texas_scramble',
        playersByTeam: makeTeams(['a', 'b'], ['c', 'd']),
        selectedPlayerIds: ['a', 'b', 'c', 'd'],
        teamByPlayer: makeTeamByPlayer(['a', 'b'], ['c', 'd']),
        teamSize: 2,
        handicapPct: 50,
        requireIntegerPct: true,
      }),
    ).toEqual({
      teamsBalanced: true,
      hasAtLeastOneTeam: true,
      handicapPctValid: true,
      playersValid: true,
    });
  });

  it('Texas ugyldig: odde antall spillere (3 valgt, teamSize=2)', () => {
    expect(
      validateTeamSizeFormat({
        mode: 'texas_scramble',
        playersByTeam: makeTeams(['a', 'b'], ['c']),
        selectedPlayerIds: ['a', 'b', 'c'],
        teamByPlayer: makeTeamByPlayer(['a', 'b'], ['c']),
        teamSize: 2,
        handicapPct: 50,
        requireIntegerPct: true,
      }),
    ).toMatchObject({ playersValid: false });
  });

  it('Texas ugyldig: under-lag (1 spiller < teamSize=2)', () => {
    expect(
      validateTeamSizeFormat({
        mode: 'texas_scramble',
        playersByTeam: makeTeams(['a']),
        selectedPlayerIds: ['a'],
        teamByPlayer: makeTeamByPlayer(['a']),
        teamSize: 2,
        handicapPct: 50,
        requireIntegerPct: true,
      }),
    ).toMatchObject({ playersValid: false });
  });

  it('Texas ugyldig: ubalansert lag (lag 1 = 1 spiller av 2)', () => {
    expect(
      validateTeamSizeFormat({
        mode: 'texas_scramble',
        playersByTeam: makeTeams(['a'], ['c', 'd']),
        selectedPlayerIds: ['a', 'c', 'd'],
        teamByPlayer: makeTeamByPlayer(['a'], ['c', 'd']),
        teamSize: 2,
        handicapPct: 50,
        requireIntegerPct: true,
      }),
    ).toMatchObject({ teamsBalanced: false, playersValid: false });
  });

  it('Texas ugyldig: uvalgt spiller (mangler teamByPlayer-inngang)', () => {
    expect(
      validateTeamSizeFormat({
        mode: 'texas_scramble',
        playersByTeam: makeTeams(['a', 'b'], []),
        selectedPlayerIds: ['a', 'b', 'x'],
        teamByPlayer: makeTeamByPlayer(['a', 'b']),
        teamSize: 2,
        handicapPct: 50,
        requireIntegerPct: true,
      }),
    ).toMatchObject({ playersValid: false });
  });

  it('Texas ugyldig: fraksjonell pct=12.5 (krever heltall)', () => {
    expect(
      validateTeamSizeFormat({
        mode: 'texas_scramble',
        playersByTeam: makeTeams(['a', 'b'], ['c', 'd']),
        selectedPlayerIds: ['a', 'b', 'c', 'd'],
        teamByPlayer: makeTeamByPlayer(['a', 'b'], ['c', 'd']),
        teamSize: 2,
        handicapPct: 12.5,
        requireIntegerPct: true,
      }),
    ).toMatchObject({ handicapPctValid: false, playersValid: false });
  });

  it('Texas ugyldig: pct utenfor grense (>100)', () => {
    expect(
      validateTeamSizeFormat({
        mode: 'texas_scramble',
        playersByTeam: makeTeams(['a', 'b'], ['c', 'd']),
        selectedPlayerIds: ['a', 'b', 'c', 'd'],
        teamByPlayer: makeTeamByPlayer(['a', 'b'], ['c', 'd']),
        teamSize: 2,
        handicapPct: 150,
        requireIntegerPct: true,
      }),
    ).toMatchObject({ handicapPctValid: false, playersValid: false });
  });

  // ── Ambrose / Florida (requireIntegerPct=false, aksepterer desimaler) ──────

  it('Ambrose valid: 4 spillere, 2 lag à 2, fraksjonell pct=12.5', () => {
    expect(
      validateTeamSizeFormat({
        mode: 'ambrose',
        playersByTeam: makeTeams(['a', 'b'], ['c', 'd']),
        selectedPlayerIds: ['a', 'b', 'c', 'd'],
        teamByPlayer: makeTeamByPlayer(['a', 'b'], ['c', 'd']),
        teamSize: 2,
        handicapPct: 12.5,
        requireIntegerPct: false,
      }),
    ).toEqual({
      teamsBalanced: true,
      hasAtLeastOneTeam: true,
      handicapPctValid: true,
      playersValid: true,
    });
  });

  it('Ambrose ugyldig: pct=NaN', () => {
    expect(
      validateTeamSizeFormat({
        mode: 'ambrose',
        playersByTeam: makeTeams(['a', 'b'], ['c', 'd']),
        selectedPlayerIds: ['a', 'b', 'c', 'd'],
        teamByPlayer: makeTeamByPlayer(['a', 'b'], ['c', 'd']),
        teamSize: 2,
        handicapPct: NaN,
        requireIntegerPct: false,
      }),
    ).toMatchObject({ handicapPctValid: false, playersValid: false });
  });

  it('Florida valid: 6 spillere, 2 lag à 3, pct=15', () => {
    expect(
      validateTeamSizeFormat({
        mode: 'florida_scramble',
        playersByTeam: makeTeams(['a', 'b', 'c'], ['d', 'e', 'f']),
        selectedPlayerIds: ['a', 'b', 'c', 'd', 'e', 'f'],
        teamByPlayer: makeTeamByPlayer(['a', 'b', 'c'], ['d', 'e', 'f']),
        teamSize: 3,
        handicapPct: 15,
        requireIntegerPct: false,
      }),
    ).toEqual({
      teamsBalanced: true,
      hasAtLeastOneTeam: true,
      handicapPctValid: true,
      playersValid: true,
    });
  });

  it('Florida ugyldig: fraksjonell pct aksepteres (12.5 er gyldig, ≠ Texas)', () => {
    // Florida and Ambrose share requireIntegerPct=false — 12.5 must be VALID
    expect(
      validateTeamSizeFormat({
        mode: 'florida_scramble',
        playersByTeam: makeTeams(['a', 'b', 'c'], ['d', 'e', 'f']),
        selectedPlayerIds: ['a', 'b', 'c', 'd', 'e', 'f'],
        teamByPlayer: makeTeamByPlayer(['a', 'b', 'c'], ['d', 'e', 'f']),
        teamSize: 3,
        handicapPct: 12.5,
        requireIntegerPct: false,
      }),
    ).toMatchObject({ handicapPctValid: true, playersValid: true });
  });

  // ── Shamble (ingen handicapPct — undefined) ───────────────────────────────

  it('Shamble valid: 6 spillere, 2 lag à 3, ingen pct-sjekk', () => {
    expect(
      validateTeamSizeFormat({
        mode: 'shamble',
        playersByTeam: makeTeams(['a', 'b', 'c'], ['d', 'e', 'f']),
        selectedPlayerIds: ['a', 'b', 'c', 'd', 'e', 'f'],
        teamByPlayer: makeTeamByPlayer(['a', 'b', 'c'], ['d', 'e', 'f']),
        teamSize: 3,
        handicapPct: undefined,
        requireIntegerPct: false,
      }),
    ).toEqual({
      teamsBalanced: true,
      hasAtLeastOneTeam: true,
      handicapPctValid: true, // always true when pct=undefined
      playersValid: true,
    });
  });

  it('Shamble valid: 8 spillere, 2 lag à 4', () => {
    expect(
      validateTeamSizeFormat({
        mode: 'shamble',
        playersByTeam: makeTeams(['a', 'b', 'c', 'd'], ['e', 'f', 'g', 'h']),
        selectedPlayerIds: ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'],
        teamByPlayer: makeTeamByPlayer(['a', 'b', 'c', 'd'], ['e', 'f', 'g', 'h']),
        teamSize: 4,
        handicapPct: undefined,
        requireIntegerPct: false,
      }),
    ).toMatchObject({ playersValid: true });
  });

  it('Shamble ugyldig: berre 2 spillere valgt (< teamSize=3)', () => {
    expect(
      validateTeamSizeFormat({
        mode: 'shamble',
        playersByTeam: makeTeams(['a', 'b']),
        selectedPlayerIds: ['a', 'b'],
        teamByPlayer: makeTeamByPlayer(['a', 'b']),
        teamSize: 3,
        handicapPct: undefined,
        requireIntegerPct: false,
      }),
    ).toMatchObject({ playersValid: false });
  });

  // ── hasAtLeastOneTeam detalj ──────────────────────────────────────────────

  it('hasAtLeastOneTeam=false når ingen lag er fullt fylt (tomme lag)', () => {
    expect(
      validateTeamSizeFormat({
        mode: 'texas_scramble',
        playersByTeam: makeTeams([], [], [], []),
        selectedPlayerIds: [],
        teamByPlayer: {},
        teamSize: 2,
        handicapPct: 50,
        requireIntegerPct: true,
      }),
    ).toMatchObject({ hasAtLeastOneTeam: false, playersValid: false });
  });
});

// #2569 — ujevne lag fra start: veiviseren og redigeringen godtar et lag med
// én spiller mindre der formatet har den størrelsen, og krever minst ett
// fullt lag. Regelen er `allowedTeamSizes`; samsvaret med serveren låses i
// teamBalanceAgreement.test.ts.
describe('validateTeamSizeFormat — ujevne lag (#2569)', () => {
  function roster(...teams: number[]) {
    const playersByTeam: Record<number, string[]> = {};
    const teamByPlayer: Record<string, number> = {};
    const selectedPlayerIds: string[] = [];
    teams.forEach((count, t) => {
      playersByTeam[t + 1] = [];
      for (let m = 0; m < count; m++) {
        const id = `t${t + 1}-${m}`;
        playersByTeam[t + 1].push(id);
        teamByPlayer[id] = t + 1;
        selectedPlayerIds.push(id);
      }
    });
    return { playersByTeam, teamByPlayer, selectedPlayerIds };
  }

  it('Texas à 4 med 4/4/3 er gyldig (11 spillere)', () => {
    expect(
      validateTeamSizeFormat({
        mode: 'texas_scramble',
        ...roster(4, 4, 3),
        teamSize: 4,
        handicapPct: 20,
        requireIntegerPct: false,
      }),
    ).toEqual({ teamsBalanced: true, hasAtLeastOneTeam: true, handicapPctValid: true, playersValid: true });
  });

  it('Texas à 4 med 4/4/2 er ugyldig', () => {
    expect(
      validateTeamSizeFormat({
        mode: 'texas_scramble',
        ...roster(4, 4, 2),
        teamSize: 4,
        handicapPct: 20,
        requireIntegerPct: false,
      }),
    ).toMatchObject({ teamsBalanced: false, playersValid: false });
  });

  it('Texas à 4 med 3/3 har ingen fulle lag', () => {
    expect(
      validateTeamSizeFormat({
        mode: 'texas_scramble',
        ...roster(3, 3),
        teamSize: 4,
        handicapPct: 20,
        requireIntegerPct: false,
      }),
    ).toMatchObject({ teamsBalanced: true, hasAtLeastOneTeam: false, playersValid: false });
  });

  it('Champagne «3 beste» à 3 med 3/3/2 er ugyldig, à 4 med 4/3 gyldig', () => {
    const base = { mode: 'shamble' as const, handicapPct: undefined, requireIntegerPct: false, shambleCount: 3 };
    expect(validateTeamSizeFormat({ ...base, ...roster(3, 3, 2), teamSize: 3 }).playersValid).toBe(false);
    expect(validateTeamSizeFormat({ ...base, ...roster(4, 3), teamSize: 4 }).playersValid).toBe(true);
  });
});

// ─── AC5 — defensiv publish-guard ────────────────────────────────────────────

describe('useGameFormState — defensiv publish-guard (AC5)', () => {
  const UNRATED: CourseOption = {
    id: 'course-u',
    name: 'Bane U',
    tee_boxes: [{ id: 'tee-u1', name: 'Hvit', has_mens: false, has_ladies: false, has_juniors: false }],
  };
  // A fully publishable solo stableford with p-mann on the course's only tee.
  function setup(courseId: string) {
    const { result } = renderHook(() =>
      useGameFormState({ players: PLAYERS, courses: [...COURSES, UNRATED] }),
    );
    act(() => {
      result.current.handleModeChange('stableford');
      result.current.setCourseId(courseId);
    });
    act(() => {
      result.current.togglePlayer('p-mann');
      // Relative future tee-off (1 day out) so the form starts publishable —
      // a hardcoded absolute date time-bombs once it passes (#1000).
      result.current.setScheduledTeeOffAt(
        toDatetimeLocal(new Date(Date.now() + 86_400_000)),
      );
    });
    return result;
  }

  it('blokkerer publisering når teen ikke har tall for noen kategori', () => {
    const rated = setup('course-c');
    expect(rated.current.canPublish).toBe(true);
    const unrated = setup('course-u');
    expect(unrated.current.canPublish).toBe(false);
    expect(unrated.current.missingForPublish.length).toBe(rated.current.missingForPublish.length + 1);
  });

  it('et valg teen ikke har tall for, sendes som kategorien teen har, og stopper ingenting', () => {
    const result = setup('course-c'); // herre-only
    act(() => result.current.setPlayerCategory('p-mann', 'J'));
    expect(result.current.teeChoiceFor('p-mann')).toBe('M');
    expect(result.current.canPublish).toBe(true);
  });
});

describe('useGameFormState — addGuestPlayer klemmer gjestens kategori til tee-en (#2437)', () => {
  it.each([
    ['course-c', 'tee-c1', 'J', 'M'],
    ['course-c', 'tee-c1', 'D', 'M'],
    ['course-d', 'tee-d1', 'D', 'D'],
    ['course-d', 'tee-d1', 'J', 'M'],
  ] as const)('%s/%s: gjest med %s lagres som %s', (course, tee, picked, expected) => {
    const { result } = renderHook(() =>
      useGameFormState({ players: PLAYERS, courses: COURSES }),
    );
    act(() => {
      result.current.handleModeChange('skins');
      result.current.setCourseId(course);
    });
    act(() => {
      result.current.setTeeBoxId(tee);
    });
    const guest = makePlayer('g-gjest', { isGuest: true });
    act(() => {
      result.current.addGuestPlayer(guest, picked);
    });
    expect(result.current.teeChoiceFor('g-gjest')).toBe(expected);
  });

  it('teen byttes mens gjesten opprettes: klemmen bruker den nye teen', () => {
    const { result } = renderHook(() =>
      useGameFormState({ players: PLAYERS, courses: COURSES }),
    );
    act(() => {
      result.current.handleModeChange('skins');
      result.current.setCourseId('course-d');
    });
    act(() => {
      result.current.setTeeBoxId('tee-d1'); // herre + dame
    });
    // The guest form holds this render's callback while createGuestForWizard runs.
    const addFromPendingRequest = result.current.addGuestPlayer;
    act(() => {
      result.current.setCourseId('course-c');
    });
    act(() => {
      result.current.setTeeBoxId('tee-c1'); // bare herre
    });
    act(() => {
      addFromPendingRequest(makePlayer('g-gjest', { isGuest: true }), 'D');
    });
    expect(result.current.teeChoiceFor('g-gjest')).toBe('M');
  });
});

describe('useGameFormState — en venn uten fullført profil stopper ikke publisering (#2441)', () => {
  it('canPublish er true, ingen mangel-tekst, og pendingProfileCount teller vennen', () => {
    const players = [makePlayer('p-venter', { name: null, pending: true })];
    const { result } = renderHook(() =>
      useGameFormState({ players, courses: COURSES }),
    );
    act(() => {
      result.current.handleModeChange('stableford');
      result.current.setCourseId('course-a');
    });
    act(() => {
      result.current.setTeeBoxId('tee-a1');
      result.current.togglePlayer('p-venter');
      result.current.setScheduledTeeOffAt(
        toDatetimeLocal(new Date(Date.now() + 86_400_000)),
      );
    });

    expect(result.current.canPublish).toBe(true);
    expect(result.current.missingForPublish).toEqual([]);
    expect(result.current.pendingProfileCount).toBe(1);
  });
});

// ─── #928 — teeOffInPast / canPublish ────────────────────────────────────────

/** Format a Date as 'YYYY-MM-DDTHH:mm' (browser-local, no timezone suffix). */
function toDatetimeLocal(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

describe('useGameFormState — teeOffInPast blocks canPublish (#928)', () => {
  /** Bring a solo-stableford form to a fully publishable state with a FUTURE tee-off. */
  function setupPublishableForm() {
    const { result } = renderHook(() =>
      useGameFormState({ players: PLAYERS, courses: COURSES }),
    );
    act(() => {
      result.current.handleModeChange('stableford');
      result.current.setCourseId('course-a');
    });
    act(() => {
      result.current.setTeeBoxId('tee-a1');
      result.current.togglePlayer('p-mann');
      // Set a future tee-off (1 day from now) so the form starts publishable.
      result.current.setScheduledTeeOffAt(
        toDatetimeLocal(new Date(Date.now() + 86_400_000)),
      );
    });
    return { result };
  }

  it('canPublish is true and teeOffInPast is false with a future tee-off', () => {
    const { result } = setupPublishableForm();
    expect(result.current.teeOffInPast).toBe(false);
    expect(result.current.canPublish).toBe(true);
  });

  it('canPublish becomes false and teeOffInPast becomes true when tee-off is set to the past', () => {
    const { result } = setupPublishableForm();
    // Switch to a past value (1 day ago — well outside the 5-min grace window).
    act(() => {
      result.current.setScheduledTeeOffAt(
        toDatetimeLocal(new Date(Date.now() - 86_400_000)),
      );
    });
    expect(result.current.teeOffInPast).toBe(true);
    expect(result.current.canPublish).toBe(false);
  });

  it('canPublish recovers to true when tee-off is corrected back to the future', () => {
    const { result } = setupPublishableForm();
    act(() => {
      result.current.setScheduledTeeOffAt(
        toDatetimeLocal(new Date(Date.now() - 86_400_000)),
      );
    });
    expect(result.current.teeOffInPast).toBe(true);
    // Fix the tee-off — canPublish should recover.
    act(() => {
      result.current.setScheduledTeeOffAt(
        toDatetimeLocal(new Date(Date.now() + 86_400_000)),
      );
    });
    expect(result.current.teeOffInPast).toBe(false);
    expect(result.current.canPublish).toBe(true);
  });
});

// ─── #2463 — tee-off «Nå» ────────────────────────────────────────────────────

describe('useGameFormState — tee-off «Nå» (#2463)', () => {
  const SATURDAY = '2026-11-07T09:00';

  /** A publishable solo stableford, as the wizard mounts it for `intent`. */
  function setup(
    opts: { intent?: 'kompis' | 'solo' | 'klubb' | 'cup'; tournamentId?: string; teeOffNow?: boolean } = {},
  ) {
    const { result } = renderHook(() =>
      useGameFormState({
        players: PLAYERS,
        courses: COURSES,
        initialIntent: opts.intent,
        initialValues: {
          scheduled_tee_off_at: SATURDAY,
          tee_off_now: opts.teeOffNow,
          tournament_id: opts.tournamentId,
        },
      }),
    );
    act(() => {
      result.current.handleModeChange('stableford');
      result.current.setCourseId('course-a');
    });
    act(() => {
      result.current.setTeeBoxId('tee-a1');
      result.current.togglePlayer('p-mann');
    });
    return { result };
  }

  it.each(['kompis', 'solo'] as const)('%s offers «Nå»; choosing it keeps no time and the publish is open', (intent) => {
    const { result } = setup({ intent });
    expect(result.current.allowTeeOffNow).toBe(true);
    act(() => result.current.setTeeOffNow(true));
    expect(result.current.teeOffNow).toBe(true);
    expect(result.current.scheduledTeeOffAt).toBe('');
    expect(result.current.hasTeeOff).toBe(true);
    expect(result.current.teeOffInPast).toBe(false);
    expect(result.current.missingForPublishCodes).not.toContain('tee_off');
    expect(result.current.canPublish).toBe(true);
  });

  it('«Nå» never goes into the past, however long the later steps take', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      const { result } = setup({ intent: 'kompis' });
      act(() => result.current.setTeeOffNow(true));
      vi.setSystemTime(Date.now() + 30 * 60 * 1000);
      act(() => result.current.setName('Etter en halvtime'));
      expect(result.current.teeOffInPast).toBe(false);
      expect(result.current.canPublish).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([
    ['klubb', { intent: 'klubb' as const }],
    ['a cup link', { intent: 'cup' as const, tournamentId: 'cup-1' }],
    ['kompis from a cup link', { intent: 'kompis' as const, tournamentId: 'cup-1' }],
    ['«Rediger spill» (no intent)', {}],
  ])('%s does not offer «Nå», even from a draft that chose it', (_label, opts) => {
    const { result } = setup({ ...opts, teeOffNow: true });
    expect(result.current.allowTeeOffNow).toBe(false);
    expect(result.current.teeOffNow).toBe(false);
    expect(result.current.scheduledTeeOffAt).toBe(SATURDAY);
  });

  it('a draft that chose «Nå» opens with it chosen', () => {
    const { result } = renderHook(() =>
      useGameFormState({
        players: PLAYERS,
        courses: COURSES,
        initialIntent: 'kompis',
        initialValues: { scheduled_tee_off_at: '', tee_off_now: true },
      }),
    );
    expect(result.current.teeOffNow).toBe(true);
    expect(result.current.hasTeeOff).toBe(true);
  });

  it('with «Nå» the organiser picks the players: the mode is invite_only, the choice kept', () => {
    const { result } = setup({ intent: 'kompis' });
    act(() => result.current.setRegistrationMode('open'));
    expect(result.current.playersStepOptional).toBe(true);
    act(() => result.current.setTeeOffNow(true));
    expect(result.current.registrationMode).toBe('invite_only');
    expect(result.current.playersStepOptional).toBe(false);
    act(() => result.current.setTeeOffNow(false));
    expect(result.current.registrationMode).toBe('open');
  });

  it('switching to an arrangement without «Nå» drops it and brings back the opening tee-off', () => {
    const { result } = setup({ intent: 'kompis' });
    act(() => result.current.setTeeOffNow(true));
    act(() => result.current.setIntent('klubb'));
    expect(result.current.teeOffNow).toBe(false);
    expect(result.current.scheduledTeeOffAt).toBe(SATURDAY);
    // Back on kompis, «Nå» is not chosen any more.
    act(() => result.current.setIntent('kompis'));
    expect(result.current.teeOffNow).toBe(false);
  });

  it('a local draft keeps «Nå» across a reload, and leaves it out otherwise', () => {
    const { result } = setup({ intent: 'kompis' });
    expect(wizardDraftFromState({ state: result.current, nameTouched: false }).values.tee_off_now).toBeUndefined();
    act(() => result.current.setTeeOffNow(true));
    const draft = wizardDraftFromState({ state: result.current, nameTouched: false });
    expect(draft.values.tee_off_now).toBe(true);

    const { result: resumed } = renderHook(() =>
      useGameFormState({
        players: PLAYERS,
        courses: COURSES,
        initialIntent: 'kompis',
        initialValues: JSON.parse(JSON.stringify(draft.values)),
      }),
    );
    expect(resumed.current.teeOffNow).toBe(true);
    expect(resumed.current.scheduledTeeOffAt).toBe('');
  });
});

// ─── #1065 — missingForPublishCodes: locale-uavhengige mangel-koder ──────────
//
// `missingForPublish` er oversatte display-strenger (locale-avhengige).
// Konsumentene som trenger å KLASSIFISERE et mangel-punkt (GameWizard sitt
// steg-4-hint-filter og ReadyStep sin «Gå til spillere»-lenke) leser den
// parallelle `missingForPublishCodes`-listen — samme lengde/rekkefølge, men
// stabile koder som ikke brekker når locale er engelsk.

describe('useGameFormState — missingForPublishCodes (#1065)', () => {
  it('speiler missingForPublish 1:1 og koder course/tee_box/tee_off/players ved tom form', () => {
    const { result } = renderHook(() =>
      useGameFormState({ players: PLAYERS, courses: COURSES }),
    );
    act(() => {
      result.current.handleModeChange('stableford');
    });

    // Tom form med invite_only-default: bane, tee, tee-off OG spillere mangler.
    expect(result.current.missingForPublishCodes).toEqual([
      'course',
      'tee_box',
      'tee_off',
      'players',
    ]);
    expect(result.current.missingForPublishCodes).toHaveLength(
      result.current.missingForPublish.length,
    );
  });

  it('koder en ugyldig allowance som "allowance" — aldri "players"', () => {
    // Fullt publiserbar solo-stableford, så ugyldig allowance som ENESTE mangel.
    const { result } = renderHook(() =>
      useGameFormState({ players: PLAYERS, courses: COURSES }),
    );
    act(() => {
      result.current.handleModeChange('stableford');
      result.current.setCourseId('course-a');
    });
    act(() => {
      result.current.setTeeBoxId('tee-a1');
      result.current.togglePlayer('p-mann');
      result.current.setScheduledTeeOffAt(
        toDatetimeLocal(new Date(Date.now() + 86_400_000)),
      );
    });
    expect(result.current.canPublish).toBe(true);

    act(() => {
      result.current.setHcpAllowance(150); // utenfor 0–100
    });
    expect(result.current.canPublish).toBe(false);
    expect(result.current.missingForPublishCodes).toEqual(['allowance']);
  });

  it('utelater players-koden når selv-påmelding er på (playersStepOptional)', () => {
    const { result } = renderHook(() =>
      useGameFormState({ players: PLAYERS, courses: COURSES }),
    );
    act(() => {
      result.current.handleModeChange('stableford');
      result.current.setRegistrationMode('open');
    });
    expect(result.current.missingForPublishCodes).not.toContain('players');
  });
});

// ─── #199 — registration_type force-reset ved bytte til mode uten lag ─────────
//
// Dekket tidligere av en GameWizard-render-test som forsvant da påmeldings-
// radioene flyttet til steg 5 (#1065); logikken bor i handleModeChange
// (useGameFormState) og pinnes her på hook-nivå i stedet.

describe('useGameFormState — force-reset av registrationType ved mode uten lag (#199)', () => {
  it('resetter registrationType til solo når admin bytter fra best_ball (lag) til stableford (solo)', () => {
    const { result } = renderHook(() =>
      useGameFormState({ players: PLAYERS, courses: COURSES }),
    );
    act(() => {
      result.current.handleModeChange('best_ball');
    });
    act(() => {
      result.current.setRegistrationType('team');
    });
    expect(result.current.registrationType).toBe('team');
    expect(result.current.registrationModeSupportsTeams).toBe(true);

    act(() => {
      result.current.handleModeChange('stableford');
    });
    expect(result.current.registrationType).toBe('solo');
    expect(result.current.registrationModeSupportsTeams).toBe(false);
  });
});

// #2148: a saved roster can carry a team number above the grid (the organiser's
// approval picks slots up to 50). That player must show up as unassigned, not
// vanish from the payload while the form reads as valid.
describe('useGameFormState — lagnummer over taket fra et lagret utkast (#2148)', () => {
  it('spiller på lag 21 blir ulagt og synlig, og skjemaet er ikke gyldig', () => {
    const roster = Array.from({ length: 4 }, (_, i) => makePlayer(`r${i + 1}`));
    const { result } = renderHook(() =>
      useGameFormState({
        players: roster,
        courses: COURSES,
        initialValues: {
          game_mode: 'best_ball',
          players: [
            { user_id: 'r1', team_number: 1, flight_number: 1 },
            { user_id: 'r2', team_number: 1, flight_number: 1 },
            { user_id: 'r3', team_number: 2, flight_number: 1 },
            { user_id: 'r4', team_number: 21, flight_number: 11 },
          ],
        },
      }),
    );

    expect(result.current.selectedPlayerIds).toContain('r4');
    expect(result.current.teamByPlayer.r4).toBeUndefined();
    expect(result.current.playersValidForMode).toBe(false);
    expect(result.current.orderedPayload.map((r) => r.user_id)).not.toContain('r4');
  });
});

// #2079: changing the grid's shape (team size, format, selected players) never
// leaves an assigned player without a visible slot. Players who no longer fit
// are released from their team; the rest of the assignment stands.
describe('useGameFormState — endret lagstørrelse eller format skjuler ingen spiller (#2079)', () => {
  const GRID_PLAYERS: PlayerOption[] = Array.from({ length: 16 }, (_, i) =>
    makePlayer(`g${i + 1}`),
  );

  type Hook = { current: ReturnType<typeof useGameFormState> };

  function setup(mode: GameMode, teamSize: TeamSize, count: number) {
    const { result } = renderHook(() =>
      useGameFormState({ players: GRID_PLAYERS, courses: COURSES }),
    );
    act(() => {
      result.current.handleModeChange(mode);
    });
    act(() => {
      result.current.handleTeamSizeChange(teamSize);
    });
    act(() => {
      for (let i = 0; i < count; i++) {
        result.current.togglePlayer(`g${i + 1}`);
      }
    });
    act(() => {
      result.current.drawRandomTeams();
    });
    return result;
  }

  function assigned(result: Hook): string[] {
    return result.current.selectedPlayerIds.filter(
      (pid) => result.current.teamByPlayer[pid] !== undefined,
    );
  }

  /** The issue's requirement: every assigned player has a slot the grid draws. */
  function expectEveryAssignedPlayerVisible(result: Hook) {
    const { gameMode, teamSize, selectedPlayerIds, teamByPlayer, playersByTeam } =
      result.current;
    const shape = teamGridShape(
      gameMode,
      teamSize,
      selectedPlayerIds.length,
      Math.max(0, ...Object.values(teamByPlayer)),
    );
    for (const pid of assigned(result)) {
      const team = teamByPlayer[pid];
      expect(team).toBeLessThanOrEqual(shape.teamCount);
      expect(playersByTeam[team].indexOf(pid)).toBeLessThan(shape.slotsPerTeam);
    }
  }

  it('Texas à 3 med 12 trukket, så byttet til par → åtte står, fire løses', () => {
    const result = setup('texas_scramble', 3, 12);
    act(() => {
      result.current.handleTeamSizeChange(2);
    });

    for (const team of [1, 2, 3, 4, 5, 6]) {
      expect(result.current.playersByTeam[team].length).toBeLessThanOrEqual(2);
    }
    expect(assigned(result)).toHaveLength(8);
    expect(result.current.selectedPlayerIds).toHaveLength(12);
    expectEveryAssignedPlayerVisible(result);
  });

  it('løste spillere har heller ingen startgruppe', () => {
    const result = setup('texas_scramble', 3, 12);
    act(() => {
      result.current.handleTeamSizeChange(2);
    });

    const released = result.current.selectedPlayerIds.filter(
      (pid) => result.current.teamByPlayer[pid] === undefined,
    );
    expect(released).toHaveLength(4);
    for (const pid of released) {
      expect(result.current.flightByPlayer[pid]).toBeUndefined();
    }
  });

  it('Texas à 3 med 12 trukket, så byttet til best ball → ingen lag har over to', () => {
    const result = setup('texas_scramble', 3, 12);
    act(() => {
      result.current.handleModeChange('best_ball');
    });

    expect(result.current.teamSize).toBe(2);
    for (const team of [1, 2, 3, 4]) {
      expect(result.current.playersByTeam[team].length).toBeLessThanOrEqual(2);
    }
    expect(assigned(result)).toHaveLength(8);
    expectEveryAssignedPlayerVisible(result);
  });

  it('Texas à 2 med fire par, så byttet til fourball → bare side 1 og 2 står', () => {
    const result = setup('texas_scramble', 2, 8);
    act(() => {
      result.current.handleModeChange('fourball_matchplay');
    });

    expect(assigned(result)).toHaveLength(4);
    for (const pid of assigned(result)) {
      expect(result.current.teamByPlayer[pid]).toBeLessThanOrEqual(2);
    }
    expectEveryAssignedPlayerVisible(result);
  });

  it('Texas à 2 med seks par, så byttet til à 4 → ingen spiller står på et skjult lag', () => {
    const result = setup('texas_scramble', 2, 12);
    act(() => {
      result.current.handleTeamSizeChange(4);
    });

    expect(assigned(result)).toHaveLength(12);
    expectEveryAssignedPlayerVisible(result);
  });

  it('seks par, to spillere fjernet fra lag 1 → ingen spiller står på et skjult lag', () => {
    const result = setup('texas_scramble', 2, 12);
    const teamOne = [...result.current.playersByTeam[1]];
    act(() => {
      for (const pid of teamOne) result.current.togglePlayer(pid);
    });

    expect(result.current.selectedPlayerIds).toHaveLength(10);
    expect(assigned(result)).toHaveLength(10);
    expectEveryAssignedPlayerVisible(result);
  });

  it('bytte som passer (fire par → à 4) lar lagene stå urørt', () => {
    const result = setup('texas_scramble', 2, 8);
    const before = result.current.teamByPlayer;
    act(() => {
      result.current.handleTeamSizeChange(4);
    });

    expect(result.current.teamByPlayer).toBe(before);
  });
});

// #1999: «navnet er skrevet av et menneske» hadde to hjem — verdien lå i
// hooken, flagget i GameWizard, og bare ETT kallsted (ReadyStep) husket å
// melde fra. Flagget bor nå i hooken sammen med verdien: `setName` er
// menneske-inngangen og setter flagget, `applySuggestedName` er maskin-
// inngangen og lar det stå. Da kan ikke et nytt navnefelt glemme regelen.
describe('useGameFormState — nameTouched (#1999)', () => {
  it('A1: setName markerer navnet som rørt', () => {
    const { result } = renderHook(() =>
      useGameFormState({ players: PLAYERS, courses: COURSES }),
    );

    expect(result.current.nameTouched).toBe(false);

    act(() => {
      result.current.setName('Torsdagsgolf');
    });

    expect(result.current.name).toBe('Torsdagsgolf');
    expect(result.current.nameTouched).toBe(true);
  });

  it('A2: applySuggestedName endrer navnet uten å markere det som rørt', () => {
    const { result } = renderHook(() =>
      useGameFormState({ players: PLAYERS, courses: COURSES }),
    );

    act(() => {
      result.current.applySuggestedName('Byneset North 6. september');
    });

    expect(result.current.name).toBe('Byneset North 6. september');
    expect(result.current.nameTouched).toBe(false);
  });

  it('A3a: initialValues.name med innhold seeder nameTouched = true', () => {
    const { result } = renderHook(() =>
      useGameFormState({
        players: PLAYERS,
        courses: COURSES,
        initialValues: { name: 'Klubbmesterskapet' },
      }),
    );

    expect(result.current.nameTouched).toBe(true);
  });

  it('A3b: tomt eller whitespace-navn seeder nameTouched = false', () => {
    const { result } = renderHook(() =>
      useGameFormState({
        players: PLAYERS,
        courses: COURSES,
        initialValues: { name: '   ' },
      }),
    );

    expect(result.current.nameTouched).toBe(false);
  });

  it('A3c: initialNameTouched vinner over navne-seeden (utkast-gjenopptak)', () => {
    // Utkastet bærer sitt eget flagg: et forslag-navn som ALDRI ble rørt skal
    // fortsatt kunne oppdateres av forslaget etter en reload.
    const { result } = renderHook(() =>
      useGameFormState({
        players: PLAYERS,
        courses: COURSES,
        initialValues: { name: 'Bane A 6. september' },
        initialNameTouched: false,
      }),
    );

    expect(result.current.nameTouched).toBe(false);
  });

  it('A3d: initialNameTouched = true vinner over et tomt navn', () => {
    const { result } = renderHook(() =>
      useGameFormState({
        players: PLAYERS,
        courses: COURSES,
        initialValues: { name: '' },
        initialNameTouched: true,
      }),
    );

    expect(result.current.nameTouched).toBe(true);
  });
});

// #2210: selected players the payload leaves out (no team / no side) are
// exposed so the form can send them as `unassigned_player_id` — otherwise a
// save silently dropped everyone who had signed up without a team.
describe('useGameFormState — unassignedPlayerIds (#2210)', () => {
  const ROSTER = Array.from({ length: 3 }, (_, i) => makePlayer(`r${i + 1}`));

  it('best ball med én spiller uten lag gir [id]', () => {
    const { result } = renderHook(() =>
      useGameFormState({
        players: ROSTER,
        courses: COURSES,
        initialValues: {
          game_mode: 'best_ball',
          players: [
            { user_id: 'r1', team_number: 1, flight_number: 1 },
            { user_id: 'r2', team_number: 1, flight_number: 1 },
            { user_id: 'r3', team_number: null, flight_number: null },
          ],
        },
      }),
    );
    expect(result.current.unassignedPlayerIds).toEqual(['r3']);
  });

  it('matchplay med én spiller uten side gir [id]', () => {
    const { result } = renderHook(() =>
      useGameFormState({
        players: ROSTER,
        courses: COURSES,
        initialValues: {
          game_mode: 'singles_matchplay',
          players: [
            { user_id: 'r1', team_number: 1, flight_number: 1 },
            { user_id: 'r2', team_number: null, flight_number: null },
          ],
        },
      }),
    );
    expect(result.current.unassignedPlayerIds).toEqual(['r2']);
  });

  it('solo (stableford) gir []', () => {
    const { result } = renderHook(() =>
      useGameFormState({
        players: ROSTER,
        courses: COURSES,
        initialValues: {
          game_mode: 'stableford',
          team_size: 1,
          players: [
            { user_id: 'r1', team_number: null, flight_number: null },
            { user_id: 'r2', team_number: null, flight_number: null },
          ],
        },
      }),
    );
    expect(result.current.unassignedPlayerIds).toEqual([]);
  });

  it('wolf gir []', () => {
    const { result } = renderHook(() =>
      useGameFormState({ players: WOLF_PLAYERS, courses: COURSES }),
    );
    act(() => {
      result.current.handleModeChange('wolf');
    });
    act(() => {
      for (const id of ['w1', 'w2', 'w3']) result.current.togglePlayer(id);
    });
    expect(result.current.unassignedPlayerIds).toEqual([]);
  });
});

describe('useGameFormState — kompis-lagstørrelsen følger antallet (#2435)', () => {
  const KOMPIS_PLAYERS: PlayerOption[] = Array.from({ length: 12 }, (_, i) =>
    makePlayer(`k${i + 1}`),
  );

  function setup(initialIntent?: 'kompis' | 'klubb') {
    return renderHook(() =>
      useGameFormState({ players: KOMPIS_PLAYERS, courses: COURSES, initialIntent }),
    ).result;
  }

  it('kompis med 4 + Texas → par, 25 %, og trekningen gir to lag à to', () => {
    const result = setup('kompis');
    act(() => {
      result.current.setExpectedPlayerCount(4);
    });
    act(() => {
      result.current.handleModeChange('texas_scramble');
    });
    expect(result.current.teamSize).toBe(2);
    expect(result.current.texasHandicapPct).toBe(25);

    act(() => {
      for (let i = 0; i < 4; i++) result.current.togglePlayer(`k${i + 1}`);
    });
    act(() => {
      result.current.drawRandomTeams();
    });
    expect(result.current.playersByTeam[1]).toHaveLength(2);
    expect(result.current.playersByTeam[2]).toHaveLength(2);
  });

  it('kompis med 6 + Shamble → lag à tre', () => {
    const result = setup('kompis');
    act(() => {
      result.current.setExpectedPlayerCount(6);
    });
    act(() => {
      result.current.handleModeChange('shamble');
    });
    expect(result.current.teamSize).toBe(3);
  });

  it('kompis med 8 + Texas (4), så + til 9 → lag à tre, formatet står, 15 %', () => {
    const result = setup('kompis');
    act(() => {
      result.current.setExpectedPlayerCount(8);
    });
    act(() => {
      result.current.handleModeChange('texas_scramble');
    });
    expect(result.current.teamSize).toBe(4);
    act(() => {
      result.current.setExpectedPlayerCount(9);
    });
    expect(result.current.teamSize).toBe(3);
    expect(result.current.formatChosen).toBe(true);
    expect(result.current.texasHandicapPct).toBe(15);
  });

  it('uten intent (GameForm) → Texas står på standarden 4', () => {
    const result = setup();
    act(() => {
      result.current.handleModeChange('texas_scramble');
    });
    expect(result.current.teamSize).toBe(4);
  });

  it('klubb + Texas (4), så kompis med 4 → par', () => {
    const result = setup('klubb');
    act(() => {
      result.current.setExpectedPlayerCount(4);
    });
    act(() => {
      result.current.handleModeChange('texas_scramble');
    });
    expect(result.current.teamSize).toBe(4);
    act(() => {
      result.current.setIntent('kompis');
    });
    expect(result.current.teamSize).toBe(2);
  });

  // The size the organiser picked is `preferred`, not the format's default: it
  // stays as long as it fits. (With the ±1 stepper a size ≥ 2 never fits two
  // neighbouring counts, so the intent switch is the path where this shows.)
  it('kompis 8, klubb + Texas, velg par, så kompis igjen → par står', () => {
    const result = setup('kompis');
    act(() => {
      result.current.setExpectedPlayerCount(8);
    });
    act(() => {
      result.current.setIntent('klubb');
    });
    act(() => {
      result.current.handleModeChange('texas_scramble');
    });
    expect(result.current.teamSize).toBe(4);
    act(() => {
      result.current.handleTeamSizeChange(2);
    });
    act(() => {
      result.current.setIntent('kompis');
    });
    expect(result.current.teamSize).toBe(2);
    expect(result.current.texasHandicapPct).toBe(25);
  });
});

// ─── #2570 ───────────────────────────────────────────────────────────────────

/** A stableford round that is publishable apart from the players. */
function readyStableford(players: PlayerOption[]) {
  const { result } = renderHook(() => useGameFormState({ players, courses: COURSES }));
  act(() => {
    result.current.handleModeChange('stableford');
    result.current.setCourseId('course-a');
  });
  act(() => {
    result.current.setTeeBoxId('tee-a1');
    result.current.setScheduledTeeOffAt(toDatetimeLocal(new Date(Date.now() + 86_400_000)));
  });
  return { result };
}

describe('useGameFormState — bare gjester (#2570)', () => {
  const ROSTER = [
    makePlayer('g1', { isGuest: true }),
    makePlayer('g2', { isGuest: true }),
    makePlayer('u1'),
  ];

  it('bare inviterte og bare gjester: stoppet, med en players-mangel', () => {
    const { result } = readyStableford(ROSTER);
    act(() => {
      result.current.togglePlayer('g1');
      result.current.togglePlayer('g2');
    });
    expect(result.current.guestOnly).toBe('block');
    expect(result.current.canPublish).toBe(false);
    expect(result.current.missingForPublishCodes).toEqual(['players']);

    // The organiser adds a player with an account: the round can publish.
    act(() => {
      result.current.togglePlayer('u1');
    });
    expect(result.current.guestOnly).toBe('none');
    expect(result.current.canPublish).toBe(true);
    expect(result.current.missingForPublishCodes).toEqual([]);
  });

  // The owner's choice C: open signup stops too.
  it('åpen påmelding og bare gjester: også stoppet', () => {
    const { result } = readyStableford(ROSTER);
    act(() => {
      result.current.togglePlayer('g1');
      result.current.setRegistrationMode('open');
    });
    expect(result.current.guestOnly).toBe('block');
    expect(result.current.canPublish).toBe(false);
    expect(result.current.missingForPublishCodes).toEqual(['players']);
  });

  it('en e-postinvitasjon teller som en spiller med konto', () => {
    const { result } = readyStableford(ROSTER);
    act(() => {
      result.current.togglePlayer('g1');
      result.current.addInviteEmail('venn@example.com');
    });
    expect(result.current.guestOnly).toBe('none');
    expect(result.current.canPublish).toBe(true);
  });
});

// #3174: a team with only guests is said on «Klar?», and never stops the publish.
describe('useGameFormState — et lag med bare gjester', () => {
  const ROSTER = [
    ...['a', 'b', 'c'].map((id) => makePlayer(id)),
    ...['g1', 'g2', 'g3'].map((id) => makePlayer(id, { isGuest: true })),
  ];
  function texas(teamOf: Record<string, number>, publishes = true) {
    const { result } = renderHook(() => useGameFormState({ players: ROSTER, courses: COURSES, publishes }));
    act(() => result.current.handleModeChange('texas_scramble'));
    act(() => result.current.handleTeamSizeChange(3));
    act(() => ROSTER.forEach((p) => result.current.togglePlayer(p.id)));
    for (const [id, team] of Object.entries(teamOf)) {
      act(() => result.current.assignPlayerToSlot(team, 3, id));
    }
    return result.current;
  }

  it('laget nevnes, og mangler ingenting', () => {
    const state = texas({ a: 1, b: 1, c: 1, g1: 2, g2: 2, g3: 2 });
    expect(state.guestGroups).toEqual({ unit: 'team', numbers: [2] });
    expect(state.missingForPublishCodes).not.toContain('players');
  });

  it('en spiller med konto på hvert lag: ingenting å si', () => {
    expect(texas({ a: 1, b: 1, g1: 1, c: 2, g2: 2, g3: 2 }).guestGroups).toBeNull();
  });

  it('en endring av en planlagt runde publiserer ingenting', () => {
    expect(texas({ a: 1, b: 1, c: 1, g1: 2, g2: 2, g3: 2 }, false).guestGroups).toBeNull();
  });
});

describe('useGameFormState — handicapprosent i shamble (#2570)', () => {
  function shamble(initial: Record<string, unknown>) {
    return renderHook(() =>
      useGameFormState({
        players: PLAYERS,
        courses: COURSES,
        initialValues: { game_mode: 'shamble', ...initial },
      }),
    ).result;
  }

  it('netto med en ugyldig prosent gir allowance-mangelen', () => {
    const result = shamble({ hcp_allowance_pct: '150', shamble_scoring: 'net' });
    expect(result.current.missingForPublishCodes).toContain('allowance');
  });

  it('brutto skjuler feltet, så en ugyldig prosent stopper ingenting', () => {
    const result = shamble({ hcp_allowance_pct: '150', shamble_scoring: 'gross' });
    expect(result.current.missingForPublishCodes).not.toContain('allowance');
  });

  // A «Brutto» picked in the general field on another format is 0. Shamble
  // has its own Brutto, so 0 under Netto would quietly play the round gross.
  it('brutto (0) fra et annet format blir 100 når arrangøren bytter til shamble', () => {
    const { result } = renderHook(() => useGameFormState({ players: PLAYERS, courses: COURSES }));
    act(() => {
      result.current.handleModeChange('stableford');
      result.current.setHcpAllowance(0);
    });
    act(() => {
      result.current.handleModeChange('shamble');
    });
    expect(result.current.hcpAllowance).toBe(100);
    // Another format keeps the organiser's 0 (its own field shows «Brutto»).
    act(() => {
      result.current.setHcpAllowance(0);
      result.current.handleModeChange('best_ball');
    });
    expect(result.current.hcpAllowance).toBe(0);
  });

  // #2942: 85 is best ball's own default now, so the organiser's choice here is 90.
  it('en valgt prosent (90) følger med inn i shamble', () => {
    const { result } = renderHook(() => useGameFormState({ players: PLAYERS, courses: COURSES }));
    act(() => {
      result.current.handleModeChange('best_ball');
      result.current.setHcpAllowance(90);
    });
    act(() => {
      result.current.handleModeChange('shamble');
    });
    expect(result.current.hcpAllowance).toBe(90);
  });

  it('prosenten overlever lagring og gjenopptak av et utkast', () => {
    const result = shamble({ hcp_allowance_pct: '80', shamble_scoring: 'net' });
    expect(result.current.hcpAllowance).toBe(80);
    const draft = wizardDraftFromState({ state: result.current, nameTouched: false });
    expect(draft.values.hcp_allowance_pct).toBe('80');

    const resumed = shamble({ ...draft.values });
    expect(resumed.current.hcpAllowance).toBe(80);
    expect(resumed.current.shambleScoring).toBe('net');
  });
});

// ─── #2942 — standardandelen per format (NGF vedlegg C) ──────────────────────

describe('useGameFormState — standardandel for best ball og stableford i par (#2942)', () => {
  function fresh() {
    return renderHook(() => useGameFormState({ players: PLAYERS, courses: COURSES })).result;
  }

  it('best ball starter på 85', () => {
    const result = fresh();
    act(() => {
      result.current.handleModeChange('stableford');
    });
    act(() => {
      result.current.handleModeChange('best_ball');
    });
    expect(result.current.hcpAllowance).toBe(85);
  });

  it('stableford alene starter på 100, i par på 85, og tilbake til alene gir 100', () => {
    const result = fresh();
    act(() => {
      result.current.handleModeChange('stableford');
    });
    expect(result.current.hcpAllowance).toBe(100);
    act(() => {
      result.current.handleTeamSizeChange(2);
    });
    expect(result.current.hcpAllowance).toBe(85);
    act(() => {
      result.current.handleTeamSizeChange(1);
    });
    expect(result.current.hcpAllowance).toBe(100);
  });

  it('modifisert stableford i par starter på 85', () => {
    const result = fresh();
    act(() => {
      result.current.handleModeChange('modified_stableford');
    });
    act(() => {
      result.current.handleTeamSizeChange(2);
    });
    expect(result.current.hcpAllowance).toBe(85);
  });

  it('et tall arrangøren har valgt (90), står når formatet byttes til best ball', () => {
    const result = fresh();
    act(() => {
      result.current.handleModeChange('stableford');
      result.current.setHcpAllowance(90);
    });
    act(() => {
      result.current.handleModeChange('best_ball');
    });
    expect(result.current.hcpAllowance).toBe(90);
  });

  it('brutto (0) står når formatet byttes til best ball', () => {
    const result = fresh();
    act(() => {
      result.current.handleModeChange('stableford');
      result.current.setHcpAllowance(0);
    });
    act(() => {
      result.current.handleModeChange('best_ball');
    });
    expect(result.current.hcpAllowance).toBe(0);
  });

  it('et utkast eller «Som sist» med 100 på best ball åpnes med 100', () => {
    const { result } = renderHook(() =>
      useGameFormState({
        players: PLAYERS,
        courses: COURSES,
        initialValues: { game_mode: 'best_ball', team_size: 2, hcp_allowance_pct: '100' },
      }),
    );
    expect(result.current.hcpAllowance).toBe(100);
  });

  // An antall that rules out the chosen format puts the wizard back on best
  // ball unchosen (#373), past handleModeChange. The share follows that reset
  // too, so best ball picked afterwards still starts on 85.
  it('et antall som ikke går opp, nullstiller formatet, og best ball etterpå starter på 85', () => {
    const KOMPIS: PlayerOption[] = Array.from({ length: 6 }, (_, i) => makePlayer(`k${i + 1}`));
    const { result } = renderHook(() =>
      useGameFormState({ players: KOMPIS, courses: COURSES, initialIntent: 'kompis' }),
    );
    act(() => {
      result.current.setExpectedPlayerCount(2);
    });
    act(() => {
      result.current.handleModeChange('singles_matchplay');
    });
    expect(result.current.hcpAllowance).toBe(100);
    act(() => {
      result.current.setExpectedPlayerCount(3);
    });
    expect(result.current.formatChosen).toBe(false);
    act(() => {
      result.current.setExpectedPlayerCount(4);
    });
    act(() => {
      result.current.handleModeChange('best_ball');
    });
    expect(result.current.hcpAllowance).toBe(85);
  });

  it('dyplenka ?format=best_ball (uten tall) starter på 85', () => {
    const { result } = renderHook(() =>
      useGameFormState({
        players: PLAYERS,
        courses: COURSES,
        initialValues: { game_mode: 'best_ball' },
      }),
    );
    expect(result.current.hcpAllowance).toBe(85);
  });
});

// ─── #2460 — «Gjenta hver uke» ───────────────────────────────────────────────

describe('useGameFormState — «Gjenta hver uke» (#2460)', () => {
  function setup(
    opts: {
      intent?: 'kompis' | 'solo' | 'klubb' | 'cup';
      tournamentId?: string;
      repeat?: boolean;
      linked?: boolean;
    } = {},
  ) {
    return renderHook(() =>
      useGameFormState({
        players: PLAYERS,
        courses: COURSES,
        initialIntent: opts.intent,
        initialValues: {
          scheduled_tee_off_at: '2026-11-07T09:00',
          tournament_id: opts.tournamentId,
          repeat_weekly: opts.repeat,
          repeat_weekly_linked: opts.linked,
        },
      }),
    ).result;
  }

  it.each([
    ['kompis', { intent: 'kompis' as const }],
    ['solo', { intent: 'solo' as const }],
    ['«Rediger spill» (no intent)', {}],
  ])('%s offers the switch; it starts as stored and follows the organiser', (_label, opts) => {
    const result = setup({ ...opts, repeat: true });
    expect(result.current.repeatWeeklyAllowed).toBe(true);
    expect(result.current.repeatWeekly).toBe(true);
    act(() => result.current.setRepeatWeekly(false));
    expect(result.current.repeatWeekly).toBe(false);
  });

  it.each([
    ['klubb', { intent: 'klubb' as const }],
    ['a cup link', { intent: 'cup' as const, tournamentId: 'cup-1' }],
    ['kompis from a cup link', { intent: 'kompis' as const, tournamentId: 'cup-1' }],
    ['a stored cup match or league round', { linked: true }],
  ])('%s does not offer it, and a stored «on» counts as off', (_label, opts) => {
    const result = setup({ ...opts, repeat: true });
    expect(result.current.repeatWeeklyAllowed).toBe(false);
    expect(result.current.repeatWeekly).toBe(false);
  });

  it('«Nå» turns it off, and back on when a time is chosen again', () => {
    const result = setup({ intent: 'kompis', repeat: true });
    act(() => result.current.setTeeOffNow(true));
    expect(result.current.repeatWeeklyAllowed).toBe(false);
    expect(result.current.repeatWeekly).toBe(false);
    act(() => result.current.setTeeOffNow(false));
    expect(result.current.repeatWeekly).toBe(true);
  });
});

// ─── #2450 — «Minn gjengen på runden» ────────────────────────────────────────

describe('useGameFormState — «Minn gjengen på runden» (#2450)', () => {
  function setup(
    opts: {
      intent?: 'kompis' | 'solo' | 'klubb' | 'cup';
      tournamentId?: string;
      reminder?: boolean;
      linked?: boolean;
    } = {},
  ) {
    return renderHook(() =>
      useGameFormState({
        players: PLAYERS,
        courses: COURSES,
        initialIntent: opts.intent,
        initialValues: {
          scheduled_tee_off_at: '2026-11-07T09:00',
          tournament_id: opts.tournamentId,
          evening_reminder: opts.reminder,
          evening_reminder_linked: opts.linked,
        },
      }),
    ).result;
  }

  it.each([
    ['kompis', { intent: 'kompis' as const }],
    ['solo', { intent: 'solo' as const }],
    ['klubb', { intent: 'klubb' as const }],
    ['«Rediger spill» (no intent)', {}],
  ])('%s offers the switch, on from the start, and it follows the organiser', (_label, opts) => {
    const result = setup(opts);
    expect(result.current.eveningReminderAllowed).toBe(true);
    expect(result.current.eveningReminder).toBe(true);
    act(() => result.current.setEveningReminder(false));
    expect(result.current.eveningReminder).toBe(false);
  });

  it('«Rediger spill» starts as stored', () => {
    expect(setup({ reminder: false }).current.eveningReminder).toBe(false);
  });

  it.each([
    ['a cup link', { intent: 'cup' as const, tournamentId: 'cup-1' }],
    ['a stored cup match, league round or derived game', { linked: true }],
  ])('%s does not offer it', (_label, opts) => {
    expect(setup(opts).current.eveningReminderAllowed).toBe(false);
  });

  it('«Nå» hides it, and a time brings it back as it was', () => {
    const result = setup({ intent: 'kompis' });
    act(() => result.current.setEveningReminder(false));
    act(() => result.current.setTeeOffNow(true));
    expect(result.current.eveningReminderAllowed).toBe(false);
    act(() => result.current.setTeeOffNow(false));
    expect([result.current.eveningReminderAllowed, result.current.eveningReminder]).toEqual([true, false]);
  });
});

// #2482 (F3): «Venteliste når det er fullt» is on for a new round, with no cap
// and no deadline; «Rediger» starts from what is stored.
describe('useGameFormState — Plasser og frist', () => {
  it('a new round: no cap, no deadline, the waiting list on', () => {
    const { result } = renderHook(() =>
      useGameFormState({ players: PLAYERS, courses: COURSES }),
    );
    expect(result.current.registrationCap).toBeNull();
    expect(result.current.registrationCapForSave).toBeNull();
    expect(result.current.signupDeadline).toBe('');
    expect(result.current.waitlistEnabled).toBe(true);
  });

  it('a stored round keeps its values, the list off included', () => {
    const { result } = renderHook(() =>
      useGameFormState({
        players: PLAYERS,
        courses: COURSES,
        initialValues: { registration_cap: 12, signup_deadline: '2026-10-02T18:00', waitlist_enabled: false },
      }),
    );
    expect(result.current.registrationCapForSave).toBe(12);
    expect(result.current.signupDeadline).toBe('2026-10-02T18:00');
    expect(result.current.waitlistEnabled).toBe(false);
  });

  // #3199: the same rule as the save. A planned round keeps the deadline it has.
  it.each([
    { label: 'published with a deadline that has passed', publishes: true, stored: '2020-01-01T09:00', next: null, blocked: true },
    { label: 'a planned round left as it is', publishes: false, stored: '2020-01-01T09:00', next: null, blocked: false },
    { label: 'a planned round moved to the past', publishes: false, stored: '2020-01-01T09:00', next: '2020-01-02T09:00', blocked: true },
    { label: 'a deadline ahead', publishes: true, stored: '2099-01-01T09:00', next: null, blocked: false },
    { label: 'no deadline', publishes: true, stored: '', next: null, blocked: false },
  ])('$label → $blocked', ({ publishes, stored, next, blocked }) => {
    const { result } = renderHook(() =>
      useGameFormState({
        players: PLAYERS,
        courses: COURSES,
        publishes,
        initialValues: { signup_deadline: stored },
      }),
    );
    if (next) act(() => result.current.setSignupDeadline(next));
    expect(result.current.signupDeadlineBlocked).toBe(blocked);
  });
});

describe('useGameFormState — swapPlayerTeams (#2456)', () => {
  const SWAP_PLAYERS: PlayerOption[] = Array.from({ length: 8 }, (_, i) =>
    makePlayer(`s${i + 1}`),
  );

  function setupFullBestBall() {
    const { result } = renderHook(() =>
      useGameFormState({ players: SWAP_PLAYERS, courses: COURSES }),
    );
    act(() => {
      result.current.handleModeChange('best_ball');
    });
    act(() => {
      for (let i = 0; i < 8; i++) result.current.togglePlayer(`s${i + 1}`);
    });
    // Two players per team, in order: s1+s2 → lag 1, s3+s4 → lag 2, …
    act(() => {
      for (let i = 0; i < 8; i++) {
        result.current.assignPlayerToSlot(Math.floor(i / 2) + 1, i % 2, `s${i + 1}`);
      }
    });
    return result;
  }

  it('the two players trade team numbers, and each flight follows the new team', () => {
    const result = setupFullBestBall();
    // s1 is on lag 1 (flight 1), s6 on lag 3 (flight 2).
    act(() => {
      result.current.swapPlayerTeams('s1', 's6');
    });
    expect(result.current.teamByPlayer.s1).toBe(3);
    expect(result.current.teamByPlayer.s6).toBe(1);
    expect(result.current.flightByPlayer.s1).toBe(result.current.teamDefaultFlight(3));
    expect(result.current.flightByPlayer.s6).toBe(result.current.teamDefaultFlight(1));
  });

  it('no one else moves', () => {
    const result = setupFullBestBall();
    const before = { ...result.current.teamByPlayer };
    act(() => {
      result.current.swapPlayerTeams('s1', 's6');
    });
    for (const pid of ['s2', 's3', 's4', 's5', 's7', 's8']) {
      expect(result.current.teamByPlayer[pid]).toBe(before[pid]);
    }
    expect(Object.keys(result.current.teamByPlayer)).toHaveLength(8);
  });

  it('does nothing when one of the two has no team', () => {
    const result = setupFullBestBall();
    act(() => {
      result.current.assignPlayerToSlot(1, 1, '');
    });
    const before = { ...result.current.teamByPlayer };
    act(() => {
      result.current.swapPlayerTeams('s1', 's2');
    });
    expect(result.current.teamByPlayer).toEqual(before);
  });
});

// Type A (#2451): the wizard's start groups come from the rows the form sends
// and the shared rule, and follow the tee-off, the flights and the choice.
describe('useGameFormState — starttider per flight (#2451)', () => {
  const TWELVE: PlayerOption[] = Array.from({ length: 12 }, (_, i) => makePlayer(`s${i + 1}`));
  const times = (state: { startGroups: { teeOffAt: string | null }[] }) =>
    state.startGroups.map((g) => g.teeOffAt);

  function bestBallTwelve(initialValues?: Parameters<typeof useGameFormState>[0]['initialValues']) {
    const hook = renderHook(() =>
      useGameFormState({ players: TWELVE, courses: COURSES, initialValues }),
    );
    act(() => hook.result.current.handleModeChange('best_ball'));
    act(() => {
      for (const p of TWELVE) hook.result.current.togglePlayer(p.id);
    });
    act(() => {
      TWELVE.forEach((p, i) => hook.result.current.assignPlayerToSlot(Math.floor(i / 2) + 1, i % 2, p.id));
    });
    act(() => hook.result.current.setScheduledTeeOffAt('2026-11-21T09:00'));
    return hook;
  }

  it('best ball, 12 spillere, 09:00 Oslo: 09:00, 09:10, 09:20 med 10 min som standard', () => {
    const { result } = bestBallTwelve();
    expect(result.current.teeIntervalForSave).toBe(10);
    expect(times(result.current)).toEqual([
      '2026-11-21T08:00:00.000Z',
      '2026-11-21T08:10:00.000Z',
      '2026-11-21T08:20:00.000Z',
    ]);
  });

  it('8 min, ny tee-off og en spiller flyttet gir nye tider uten omlasting', () => {
    const { result } = bestBallTwelve();
    act(() => result.current.setTeeIntervalMinutes(8));
    expect(times(result.current)).toEqual([
      '2026-11-21T08:00:00.000Z',
      '2026-11-21T08:08:00.000Z',
      '2026-11-21T08:16:00.000Z',
    ]);
    act(() => result.current.setScheduledTeeOffAt('2026-11-21T10:30'));
    expect(times(result.current)[0]).toBe('2026-11-21T09:30:00.000Z');
    act(() => result.current.setFlightForPlayer('s12', 1));
    expect(result.current.startGroups[0].players.map((p) => p.user_id)).toContain('s12');
  });

  it('uten tee-off har gruppene bare forskyvning', () => {
    const { result } = bestBallTwelve();
    act(() => result.current.setScheduledTeeOffAt(''));
    expect(result.current.startGroups.map((g) => [g.offsetMinutes, g.teeOffAt])).toEqual([
      [0, null],
      [10, null],
      [20, null],
    ]);
  });

  it('en cupkamp får ingen starttider, og intervallet lagres som null', () => {
    const { result } = bestBallTwelve({ tournament_id: 'cup-1' });
    expect(result.current.startGroups).toEqual([]);
    expect(result.current.teeIntervalForSave).toBeNull();
  });

  it('«Rediger spill» på en runde fra før #2451 åpner uten valg (null)', () => {
    const { result } = bestBallTwelve({ tee_interval_minutes: null });
    expect(result.current.teeIntervalMinutes).toBeNull();
    expect(times(result.current)).toEqual([
      '2026-11-21T08:00:00.000Z',
      '2026-11-21T08:00:00.000Z',
      '2026-11-21T08:00:00.000Z',
    ]);
  });

  it('patsome med 12: lag 1 og 2 går ut sammen', () => {
    const { result } = renderHook(() => useGameFormState({ players: TWELVE, courses: COURSES }));
    act(() => result.current.handleModeChange('patsome'));
    act(() => {
      for (const p of TWELVE) result.current.togglePlayer(p.id);
    });
    act(() => {
      TWELVE.forEach((p, i) => result.current.assignPlayerToSlot(Math.floor(i / 2) + 1, i % 2, p.id));
    });
    expect(result.current.startGroups.map((g) => g.players.length)).toEqual([4, 4, 4]);
  });
});

describe('the tee-off clock\'s zone (#3099)', () => {
  const PLAYERS: PlayerOption[] = [];

  it('a new round takes the device\'s zone', () => {
    device.zone = 'Asia/Dubai';
    try {
      const { result } = renderHook(() => useGameFormState({ players: PLAYERS, courses: COURSES }));
      expect(result.current.teeOffZone).toBe('Asia/Dubai');
      expect(result.current.teeOffZoneSource).toBe('device');
    } finally {
      device.zone = 'Europe/Oslo';
    }
  });

  it('a stored round keeps its own zone, wherever the device is', () => {
    device.zone = 'America/Los_Angeles';
    try {
      const { result } = renderHook(() =>
        useGameFormState({ players: PLAYERS, courses: COURSES, initialValues: { timezone: 'Asia/Dubai' } }),
      );
      expect(result.current.teeOffZone).toBe('Asia/Dubai');
      expect(result.current.teeOffZoneSource).toBe('round');
    } finally {
      device.zone = 'Europe/Oslo';
    }
  });
});

describe('useGameFormState — Byttelag (#3209)', () => {
  it('oppsettet overlever lagring og gjenopptak av et utkast', () => {
    const mixed_round_setup = JSON.stringify(MIXED_ROUND_SETUP);
    const open = (initialValues: Partial<InitialValues>) =>
      renderHook(() =>
        useGameFormState({ players: PLAYERS, courses: COURSES, initialValues: { game_mode: 'mixed_round', ...initialValues } }),
      ).result.current;
    const { values } = wizardDraftFromState({ state: open({ mixed_round_setup }), nameTouched: false });
    expect(open({ ...values }).mixedRoundSetup).toBe(mixed_round_setup);
  });
});

describe('useGameFormState — «Hull» (#3198)', () => {
  type State = ReturnType<typeof useGameFormState>;
  const WITH_NINE: CourseOption[] = [
    ...COURSES,
    { ...COURSES[0]!, id: 'course-nine', name: 'Ni', nineHoles: true },
  ];
  const setup = (initialValues: Parameters<typeof useGameFormState>[0]['initialValues'] = {}) =>
    renderHook(() =>
      useGameFormState({
        players: PLAYERS,
        courses: WITH_NINE,
        initialValues: { game_mode: 'singles_matchplay', course_id: 'course-a', ...initialValues },
      }),
    ).result;

  it('a side tournament without a hole contest counts on 18 holes, and not on nine', () => {
    const state = setup({ side_tournament_enabled: true });
    expect(state.current.sideTournamentCounts).toBe(true);
    act(() => state.current.setHoleChoice('front9'));
    act(() => state.current.setSideLdCount(0));
    expect(state.current.sideTournamentCounts).toBe(false);
    act(() => state.current.setSideLdCount(1));
    expect(state.current.sideTournamentCounts).toBe(true);
  });

  it('18 holes cut to nine gives a side tournament that is on a longest drive', () => {
    const on = setup({ side_tournament_enabled: true });
    act(() => on.current.setHoleChoice('back9'));
    expect(on.current.sideLdCount).toBe(1);
    // Closest to the pin is a contest too, and one that is off stays without.
    const pin = setup({ side_tournament_enabled: true, side_ctp_count: 1 });
    act(() => pin.current.setHoleChoice('back9'));
    expect(pin.current.sideLdCount).toBe(0);
    const off = setup();
    act(() => off.current.setHoleChoice('back9'));
    expect(off.current.sideLdCount).toBe(0);
  });

  it('a 0 the organiser set on nine holes stands when the round is already nine', () => {
    const state = setup({ side_tournament_enabled: true });
    act(() => state.current.setHoleChoice('front9'));
    act(() => state.current.setSideLdCount(0));
    act(() => state.current.setHoleChoice('front9'));
    expect(state.current.sideLdCount).toBe(0);
    act(() => state.current.setHoleChoice('back9'));
    expect(state.current.sideLdCount).toBe(0);
  });

  it.each([
    ['«Alle 18»', (s: State) => s.setHoleChoice('full')],
    ['another format', (s: State) => s.handleModeChange('stableford')],
    ['a nine-hole course, which has no back nine', (s: State) => s.setCourseId('course-nine')],
  ])('a longest drive the form raised goes back to 0 with %s; one the organiser set stands', (_name, back) => {
    const raised = setup({ side_tournament_enabled: true });
    act(() => raised.current.setHoleChoice('back9'));
    expect(raised.current.sideLdCount).toBe(1);
    act(() => back(raised.current));
    expect(raised.current.sideLdCount).toBe(0);

    const pressed = setup({ side_tournament_enabled: true });
    act(() => pressed.current.setHoleChoice('back9'));
    act(() => pressed.current.setSideLdCount(1));
    act(() => back(pressed.current));
    expect(pressed.current.sideLdCount).toBe(1);
  });

  it('a hole picked for the raised longest drive makes it the organiser\'s own', () => {
    const state = setup({ side_tournament_enabled: true });
    act(() => state.current.setHoleChoice('front9'));
    act(() => state.current.setSideLdHole(1, 5));
    act(() => state.current.setHoleChoice('full'));
    expect(state.current.sideLdCount).toBe(1);
    expect(state.current.sideLdHoles).toEqual([5]);
  });

  it('the wizard draft remembers that the form raised the longest drive', () => {
    const state = setup({ side_tournament_enabled: true });
    act(() => state.current.setHoleChoice('back9'));
    const draft = wizardDraftFromState({ state: state.current, nameTouched: false });
    const restored = setup(JSON.parse(JSON.stringify(draft.values)) as typeof draft.values);
    expect(restored.current.sideLdCount).toBe(1);
    act(() => restored.current.setHoleChoice('full'));
    expect(restored.current.sideLdCount).toBe(0);
  });

  it('a stored nine with the switch on and no contest is left as it is', () => {
    const state = setup({ side_tournament_enabled: true, hole_rule: { kind: 'choice', choice: 'front9' } });
    expect(state.current.sideLdCount).toBe(0);
    expect(state.current.sideNeedsContest).toBe(true);
  });

  it('a match on a chosen course has the choice, and starts on all 18', () => {
    const state = setup();
    expect(state.current.holeChoiceShown).toBe(true);
    expect(state.current.holeChoice).toBe('full');
    expect(state.current.holesLabelKey).toBeNull();
  });

  it('is not shown before a course is chosen, for another format, or for a cup match', () => {
    const offeredAndShown = (values: Parameters<typeof setup>[0]) => {
      const { holeChoiceOffered, holeChoiceShown } = setup(values).current;
      return [holeChoiceOffered, holeChoiceShown];
    };
    // Offered already, so the course search does not say «spilles to ganger».
    expect(offeredAndShown({ course_id: undefined })).toEqual([true, false]);
    expect(offeredAndShown({ game_mode: 'best_ball' })).toEqual([false, false]);
    expect(offeredAndShown({ tournament_id: 'cup-1' })).toEqual([false, false]);
  });

  it('a switch to stableford is all 18, and stays so when the match comes back', () => {
    const state = setup();
    act(() => state.current.setHoleChoice('front9'));
    expect(state.current.holesLabelKey).toBe('holesFront');
    act(() => state.current.handleModeChange('stableford'));
    expect(state.current.holeRange).toEqual({ from: 1, to: 18 });
    act(() => state.current.handleModeChange('singles_matchplay'));
    expect(state.current.holeChoice).toBe('full');
  });

  it('a nine-hole course takes «Siste ni» back to all 18 and keeps «Første ni»', () => {
    const state = setup();
    act(() => state.current.setHoleChoice('back9'));
    act(() => state.current.setCourseId('course-nine'));
    expect(state.current.holeChoice).toBe('full');
    act(() => state.current.setHoleChoice('front9'));
    expect(state.current.holesLabelKey).toBe('holesNine');
    act(() => state.current.setCourseId('course-a'));
    expect(state.current.holeChoice).toBe('front9');
  });

  it('a side hole outside the choice is taken away, the others stand', () => {
    const state = setup({ side_tournament_enabled: true, side_ld_count: 1, side_ctp_count: 1 });
    act(() => {
      state.current.setSideLdHole(1, 14);
      state.current.setSideCtpHole(1, 7);
    });
    act(() => state.current.setHoleChoice('front9'));
    expect(state.current.sideLdHoles).toEqual([null]);
    expect(state.current.sideCtpHoles).toEqual([7]);
  });

  it('a stored cup day keeps its stretch and its side holes', () => {
    const state = setup({
      hole_rule: { kind: 'fixed', range: { from: 10, to: 18 } },
      side_ld_holes: [12],
    });
    expect(state.current.holeChoiceShown).toBe(false);
    expect(state.current.holeRange).toEqual({ from: 10, to: 18 });
    expect(state.current.sideLdHoles).toEqual([12]);
  });

  it('a cup match over nine has the side tournament of a whole round', () => {
    const state = setup({
      hole_rule: { kind: 'fixed', range: { from: 1, to: 9 } },
      side_ctp_holes: [14],
    });
    act(() => state.current.switchSideTournament(true));
    expect(state.current.sideLdCount).toBe(0);
    expect(state.current.sideTournamentCounts).toBe(true);
    expect(state.current.sideNeedsContest).toBe(false);
    expect(state.current.sideCtpHoles).toEqual([14]);
  });

  it('the choice is in the wizard draft and comes back from it', () => {
    const state = setup();
    act(() => state.current.setHoleChoice('back9'));
    const draft = wizardDraftFromState({ state: state.current, nameTouched: false });
    expect(setup(draft.values).current.holeChoice).toBe('back9');
  });

  it('«Alle 18» in the draft wins over a nine the page filled in («Revansje», «Som sist»)', () => {
    const prefill = { hole_rule: { kind: 'choice', choice: 'front9' } } as const;
    const state = setup(prefill);
    act(() => state.current.setHoleChoice('full'));
    const draft = wizardDraftFromState({ state: state.current, nameTouched: false });
    // As GameWizard seeds it: the draft over the page's own values, read back from storage.
    const restored = JSON.parse(JSON.stringify(draft.values)) as typeof draft.values;
    expect(setup({ ...prefill, ...restored }).current.holeChoice).toBe('full');
  });

  it('a player count the format does not fit empties the format, not the holes', () => {
    const state = setup({ side_tournament_enabled: true });
    act(() => state.current.setHoleChoice('front9'));
    act(() => state.current.setExpectedPlayerCount(3));
    expect(state.current.formatChosen).toBe(false);
    act(() => state.current.setExpectedPlayerCount(2));
    act(() => state.current.handleModeChange('singles_matchplay'));
    expect(state.current.holeChoice).toBe('front9');
    expect(state.current.sideLdCount).toBe(1);
  });
});

describe('guests in the player list (#3174)', () => {
  const person = (id: string, isGuest: boolean) => ({
    id, name: id, nickname: null, hcp_index: 18, pending: false, gender: null, level: 'normal' as const, isGuest,
  });
  const PLAYERS = [person('kari', false), person('there', true), person('before', true)];

  it('only those in the round, and those added now, once each', () => {
    const { result } = renderHook(() =>
      useGameFormState({
        players: PLAYERS,
        courses: [],
        initialValues: { game_mode: 'stableford', players: [{ user_id: 'there', team_number: null, flight_number: null }] },
      }),
    );
    const shown = () => result.current.pickerPlayers.map((p) => p.id);
    expect(shown()).toEqual(['kari', 'there']);

    act(() => result.current.togglePlayer('there'));
    expect(shown()).toEqual(['kari', 'there']);
    expect(result.current.filteredPlayers.map((p) => p.id)).toEqual(['kari', 'there']);

    act(() => result.current.addGuestPlayer(PLAYERS[2]!, 'M'));
    expect(shown()).toEqual(['kari', 'there', 'before']);
    expect(result.current.allPlayers).toHaveLength(3);
  });
});
