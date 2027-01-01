import { Activity } from 'react';
import { describe, it, expect, vi } from 'vitest';
import { act, render, screen, fireEvent, waitFor } from '@testing-library/react';
import {
  PARITY_PLAYERS,
  PARITY_PRESET_IDS,
  PARITY_TEAM_1,
  PARITY_TEAM_2,
  PARITY_TEE,
} from '@/lib/cup/testing/matchPlanParity';
import expected from '@/lib/cup/testing/matchPlanParity.expected.json';
import { GenerateMatchesWizard } from './GenerateMatchesWizard';
import { createCupMatchesFromPlan } from './actions';
import type { WizardPlayer, WizardTeeBox } from './GenerateMatches';

// Type C render-tester per docs/test-discipline.md — verifiserer at #1472s
// to-stegs veiviser (steg 1 = lag-roster over deltakerne, steg 2 = preview +
// generer) viser team-navn/spillere, at #526-cap-gaten wires opp fra
// matchCap-propen, og at splittet-cup-dag-bunten rendrer med lag-slag-felt og
// matchup-rader. Bane/tee/format kommer nå som props (fra den lagrede planen),
// ikke wizard-steg. Pairing-/match-count-logikk er dekket av lib/cup/-suitene.

vi.mock('./actions', () => ({
  createCupMatchesFromPlan: vi.fn(async () => ({ error: 'insert_failed' })),
}));

const PLAYERS: WizardPlayer[] = [
  { id: 'p1', displayName: 'Kari Nordmann', hcpIndex: 12.0 },
  { id: 'p2', displayName: 'Ola Hansen', hcpIndex: 18.0 },
  { id: 'p3', displayName: 'Lars Berg', hcpIndex: 8.5 },
  { id: 'p4', displayName: 'Ida Dahl', hcpIndex: 24.0 },
];

// tee-1 uten ratingsett → greensomens regnehjelp faller tilbake til rå
// HCP-indeks (samme fixture-form som før #1472).
const TEE: WizardTeeBox = { id: 'tee-1', name: 'Gul' };

const BASE = {
  tournamentId: 't-1',
  team1Name: 'Ørnen',
  team2Name: 'Falken',
  planCourseName: 'Stiklestad GK',
  planTeeName: 'Gul',
  selectedTee: TEE,
  presetId: 'klassisk',
  customSessions: [],
  strategy: 'handicap' as const,
};

describe('GenerateMatchesWizard', () => {
  it('rendrer steg 1 med lag-navn og alle deltakere listet', () => {
    render(<GenerateMatchesWizard {...BASE} players={PLAYERS} />);

    // To steg nå (#1472).
    expect(screen.getByText(/steg 1 av 2/i)).toBeInTheDocument();

    // Begge lag-navn i roster-togglene.
    expect(screen.getAllByText('Ørnen').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Falken').length).toBeGreaterThan(0);

    // Alle 4 deltakere listet.
    expect(screen.getByText('Kari Nordmann')).toBeInTheDocument();
    expect(screen.getByText('Ola Hansen')).toBeInTheDocument();
    expect(screen.getByText('Lars Berg')).toBeInTheDocument();
    expect(screen.getByText('Ida Dahl')).toBeInTheDocument();

    expect(screen.getByRole('button', { name: /forrige/i })).toBeDisabled();
    expect(screen.getByRole('button', { name: /neste/i })).toBeInTheDocument();
  });

  // #3042 K7-19: the teams saved under «Spillere» are already in place.
  it('starter steg 1 fra lagene som er lagret under «Spillere»', () => {
    const saved = PLAYERS.map((p, i) => ({ ...p, teamNumber: i < 2 ? (1 as const) : (2 as const) }));
    render(<GenerateMatchesWizard {...BASE} players={saved} />);
    expect(screen.getByRole('button', { name: /neste/i })).toBeEnabled();
  });

  it('blokkerer «Neste» og viser cap-varsel på steg 1 når personlig-cup-taket overskrides', () => {
    // 6 deltakere, 3 per lag → klassisk-preset (fra planen) gir 5 matcher
    // (1 foursomes + 1 four-ball + 3 singler), over personlig-cup-taket på 4.
    // Format-gaten som lå på det gamle steg 3 er nå på steg 1 (#1472).
    const sixPlayers: WizardPlayer[] = [
      ...PLAYERS,
      { id: 'p5', displayName: 'Per Nilsen', hcpIndex: 15.0 },
      { id: 'p6', displayName: 'Mette Lie', hcpIndex: 20.0 },
    ];

    render(
      <GenerateMatchesWizard {...BASE} players={sixPlayers} matchCap={4} />,
    );

    const toTeam1 = screen.getAllByRole('button', { name: 'Ørnen' });
    fireEvent.click(toTeam1[0]);
    fireEvent.click(toTeam1[1]);
    fireEvent.click(toTeam1[2]);
    const toTeam2 = screen.getAllByRole('button', { name: 'Falken' });
    fireEvent.click(toTeam2[3]);
    fireEvent.click(toTeam2[4]);
    fireEvent.click(toTeam2[5]);

    // Cap-varsel + låst «Neste» rett på steg 1 — ingen mellomliggende steg.
    expect(screen.getByText(/steg 1 av 2/i)).toBeInTheDocument();
    expect(screen.getByText(/oppsettet gir 5 matcher/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /neste/i })).toBeDisabled();
  });

  it('splittet-cup-dag: roster→preview genererer flight-bunt med lag-slag-felt og matchup-rader (#1441, F3e)', () => {
    render(
      <GenerateMatchesWizard
        {...BASE}
        players={PLAYERS}
        presetId="splittet-cup-dag"
      />,
    );

    // Steg 1: 2 på Ørnen, 2 på Falken.
    const toTeam1 = screen.getAllByRole('button', { name: 'Ørnen' });
    fireEvent.click(toTeam1[0]);
    fireEvent.click(toTeam1[1]);
    const toTeam2 = screen.getAllByRole('button', { name: 'Falken' });
    fireEvent.click(toTeam2[2]);
    fireEvent.click(toTeam2[3]);

    // Steg 2: bunt-preview — én flight (greensome + best ball + 2 singler).
    fireEvent.click(screen.getByRole('button', { name: /neste/i }));
    expect(screen.getByTestId('cup-wizard-step2')).toBeInTheDocument();
    expect(screen.getByTestId('cup-wizard-step2-bundle')).toBeInTheDocument();
    expect(screen.getByText(/flight 1/i)).toBeInTheDocument();

    // Greensomens manuelle lag-slag-felt, ett per lag — FORHÅNDSUTFYLT med
    // 60/40-forslaget (#1441 owner-QA, D10): tee-1 mangler ratingsett, så
    // fallback er rå HCP-indeks. Ørnen: greensomeTeamHandicap(12.0, 18.0) = 14.
    // Falken: greensomeTeamHandicap(8.5, 24.0) = 15.
    const strokesFields = screen.getAllByLabelText(/slag til lag/i);
    expect(strokesFields).toHaveLength(2);
    expect(strokesFields[0]).toHaveValue(14);
    expect(strokesFields[1]).toHaveValue(15);

    // Matchup-radene (#1441 owner-QA rebuild, F3e): to rader, fire selects —
    // venstre kolonne lag 1, høyre lag 2, samme rad = singles-motstandere.
    // Default: Kari/Ola (Ørnen), Lars/Ida (Falken) → rad 0 Kari mot Lars,
    // rad 1 Ola mot Ida. Ingen egen «bytt paring»-knapp.
    expect(screen.queryByTestId('cup-wizard-swap-singles-1')).not.toBeInTheDocument();
    expect(screen.getByTestId('cup-wizard-lineup-1-side1-0')).toHaveValue('p1');
    expect(screen.getByTestId('cup-wizard-lineup-1-side2-0')).toHaveValue('p3');
    expect(screen.getByTestId('cup-wizard-lineup-1-side1-1')).toHaveValue('p2');
    expect(screen.getByTestId('cup-wizard-lineup-1-side2-1')).toHaveValue('p4');

    // Velg Ola (p2, i dag rad 1) i rad 0s lag-1-dropdown — en lagkamerat-bytte i
    // samme flight: å velge fra den ANDRE raden ER «bytt paring».
    fireEvent.change(screen.getByTestId('cup-wizard-lineup-1-side1-0'), {
      target: { value: 'p2' },
    });
    expect(screen.getByTestId('cup-wizard-lineup-1-side1-0')).toHaveValue('p2');
    expect(screen.getByTestId('cup-wizard-lineup-1-side2-0')).toHaveValue('p3');
    expect(screen.getByTestId('cup-wizard-lineup-1-side1-1')).toHaveValue('p1');
    expect(screen.getByTestId('cup-wizard-lineup-1-side2-1')).toHaveValue('p4');
  });

  it('lar organisatoren skru ned antall matcher per økt (#1883)', () => {
    // 6 deltakere, så lagene kan VOKSE underveis — pinne-regresjonen under
    // krever at rosteret endrer seg etter at stepperen er rørt.
    const sixPlayers: WizardPlayer[] = [
      ...PLAYERS,
      { id: 'p5', displayName: 'Per Nilsen', hcpIndex: 15.0 },
      { id: 'p6', displayName: 'Mette Lie', hcpIndex: 20.0 },
    ];
    render(<GenerateMatchesWizard {...BASE} players={sixPlayers} />);

    fireEvent.click(screen.getByTestId('cup-wizard-assign-p1-team1'));
    fireEvent.click(screen.getByTestId('cup-wizard-assign-p2-team1'));
    fireEvent.click(screen.getByTestId('cup-wizard-assign-p3-team2'));
    fireEvent.click(screen.getByTestId('cup-wizard-assign-p4-team2'));

    // klassisk @ 2 per lag: foursomes 1, four-ball 1, singler 2 (indeks 0/1/2).
    expect(screen.getByTestId('cup-session-count-2')).toHaveTextContent('2 av 2');
    // Foursomes står allerede på minimum — minus er død.
    expect(screen.getByTestId('cup-session-minus-0')).toBeDisabled();

    fireEvent.click(screen.getByTestId('cup-session-minus-2'));
    expect(screen.getByTestId('cup-session-count-2')).toHaveTextContent('1 av 2');
    expect(screen.getByTestId('cup-session-minus-2')).toBeDisabled();

    // Opp igjen — men aldri forbi derivert tak.
    fireEvent.click(screen.getByTestId('cup-session-plus-2'));
    expect(screen.getByTestId('cup-session-count-2')).toHaveTextContent('2 av 2');
    expect(screen.getByTestId('cup-session-plus-2')).toBeDisabled();

    // Regresjon: en økt som står på taket er IKKE overstyrt, så den følger
    // laget når organisatoren fordeler resten av spillerne. Pinnet den seg,
    // ville singel-økta blitt stående på «2 av 3».
    fireEvent.click(screen.getByTestId('cup-wizard-assign-p5-team1'));
    fireEvent.click(screen.getByTestId('cup-wizard-assign-p6-team2'));
    expect(screen.getByTestId('cup-session-count-2')).toHaveTextContent('3 av 3');

    // Og nedjusteringen når HELE veien til den genererte planen — ikke bare
    // visningen: 3 singler blir 1, så steg 2 rendrer én singel-match.
    fireEvent.click(screen.getByTestId('cup-session-minus-2'));
    fireEvent.click(screen.getByTestId('cup-session-minus-2'));
    expect(screen.getByTestId('cup-session-count-2')).toHaveTextContent('1 av 3');

    fireEvent.click(screen.getByTestId('cup-wizard-next'));
    expect(screen.getByTestId('cup-wizard-step2')).toBeInTheDocument();
    expect(
      screen.getAllByTestId(/^cup-wizard-match-singles_matchplay-/),
    ).toHaveLength(1);
  });
});

// Next keeps the page alive while it is hidden, with the teams and the matches it
// had. A change under «Spillere» or «Oppsett» starts the wizard over.
describe('GenerateMatchesWizard: back after the cup was changed', () => {
  const withTeams = (teams: (1 | 2 | null)[]) => PLAYERS.map((p, i) => ({ ...p, teamNumber: teams[i] }));
  const SAVED = withTeams([1, 1, 2, 2]);
  type Shown = Partial<React.ComponentProps<typeof GenerateMatchesWizard>>;

  function leaveAndReturn(before: Shown, after: Shown) {
    const page = (mode: 'visible' | 'hidden', shown: Shown) => (
      <Activity mode={mode}>
        <GenerateMatchesWizard {...BASE} players={SAVED} {...shown} />
      </Activity>
    );
    const { rerender } = render(page('visible', before));
    if (!screen.getByTestId('cup-wizard-next').hasAttribute('disabled')) {
      fireEvent.click(screen.getByTestId('cup-wizard-next'));
      expect(screen.getByTestId('cup-wizard-step2')).toBeInTheDocument();
    }
    rerender(page('hidden', before));
    rerender(page('hidden', after));
    rerender(page('visible', after));
  }

  it('a player who left the cup is not in the matches: step 1 again', () => {
    leaveAndReturn({}, { players: SAVED.filter((p) => p.id !== 'p2') });
    expect(screen.queryByTestId('cup-wizard-step2')).not.toBeInTheDocument();
    expect(screen.getByText(/steg 1 av 2/i)).toBeInTheDocument();
  });

  it('a new format in «Oppsett»: step 1 again, not the old matches', () => {
    leaveAndReturn({}, { presetId: 'splittet-cup-dag' });
    expect(screen.queryByTestId('cup-wizard-step2')).not.toBeInTheDocument();
  });

  it('a team saved under «Spillere» is the one the player stands on', () => {
    leaveAndReturn({ players: withTeams([1, null, 2, 2]) }, { players: SAVED });
    expect(screen.getByTestId('cup-wizard-next')).toBeEnabled();
  });

  // Teams the organiser chose here, not saved under «Spillere»: Kari is moved from hers.
  const CHOSEN = { p1: 'team2', p2: 'team1', p3: 'team2', p4: 'team1' };
  const teamOf = (id: string) =>
    ['team1', 'unassigned', 'team2'].find((team) =>
      screen.getByTestId(`cup-wizard-assign-${id}-${team}`).classList.contains('bg-primary'),
    );

  function chooseTeamsThen(after: WizardPlayer[]) {
    const before = withTeams([1, null, null, null]);
    const { rerender } = render(<GenerateMatchesWizard {...BASE} players={before} />);
    for (const [id, team] of Object.entries(CHOSEN)) {
      fireEvent.click(screen.getByTestId(`cup-wizard-assign-${id}-${team}`));
    }
    fireEvent.click(screen.getByTestId('cup-wizard-next'));
    expect(screen.getByTestId('cup-wizard-step2')).toBeInTheDocument();
    rerender(<GenerateMatchesWizard {...BASE} players={after} />);
    expect(screen.queryByTestId('cup-wizard-step2')).not.toBeInTheDocument();
    return (players: WizardPlayer[]) =>
      rerender(<GenerateMatchesWizard {...BASE} players={players} />);
  }

  it('a new player in the cup: the others stand on the teams the organiser chose', () => {
    const before = withTeams([1, null, null, null]);
    chooseTeamsThen([...before, { id: 'p5', displayName: 'Selma Moe', hcpIndex: 15 }]);
    expect(Object.fromEntries(before.map((p) => [p.id, teamOf(p.id)]))).toEqual(CHOSEN);
    expect(teamOf('p5')).toBe('unassigned');
  });

  it('a player who left the cup: the others stand on the teams the organiser chose', () => {
    const before = withTeams([1, null, null, null]);
    const show = chooseTeamsThen(before.filter((p) => p.id !== 'p2'));
    expect(['p1', 'p3', 'p4'].map(teamOf)).toEqual([CHOSEN.p1, CHOSEN.p3, CHOSEN.p4]);
    expect(screen.queryByTestId('cup-wizard-assign-p2-team1')).not.toBeInTheDocument();
    // Signed up again: a new player, without a team.
    show(before);
    expect(teamOf('p2')).toBe('unassigned');
    expect(teamOf('p4')).toBe(CHOSEN.p4);
  });

  it('a team saved under «Spillere» wins over the one chosen here, for that player only', () => {
    chooseTeamsThen(withTeams([1, 2, null, null]));
    expect(Object.fromEntries(PLAYERS.map((p) => [p.id, teamOf(p.id)]))).toEqual({
      ...CHOSEN,
      p2: 'team2',
    });
  });

  // Three on each team: singles are three matches, turned down to one.
  const SIX: WizardPlayer[] = [
    ...SAVED,
    { id: 'p5', displayName: 'Selma Moe', hcpIndex: 15, teamNumber: 1 },
    { id: 'p6', displayName: 'Aksel Lie', hcpIndex: 20, teamNumber: 2 },
  ];
  const singles = (index: number) => screen.getByTestId(`cup-session-count-${index}`);
  const lowerSingles = (index: number) => {
    fireEvent.click(screen.getByTestId(`cup-session-minus-${index}`));
    fireEvent.click(screen.getByTestId(`cup-session-minus-${index}`));
    expect(singles(index)).toHaveTextContent('1 av 3');
  };

  it.each<[string, Shown, string]>([
    ['a new player', { players: [...SIX, { id: 'p7', displayName: 'Tuva Vik', hcpIndex: 9 }] }, '1 av 3'],
    ['a player who left', { players: SIX.filter((p) => p.id !== 'p5') }, '1 av 2'],
    ['a team saved under «Spillere»', { players: SIX.map((p) => (p.id === 'p5' ? { ...p, teamNumber: 2 } : p)) }, '1 av 2'],
    ['another way to pair the players', { strategy: 'random' }, '1 av 3'],
  ])('%s: the number of matches the organiser turned down stands', (_change, after, count) => {
    const { rerender } = render(<GenerateMatchesWizard {...BASE} players={SIX} />);
    lowerSingles(2);
    rerender(<GenerateMatchesWizard {...BASE} players={SIX} {...after} />);
    expect(singles(2)).toHaveTextContent(count);
  });

  // The numbers follow the place of the session in the list, so they mean nothing in another list.
  it('a new format: the chosen teams stand, and the numbers start over', () => {
    const { rerender } = render(<GenerateMatchesWizard {...BASE} presetId="fourball-singler" players={SIX} />);
    fireEvent.click(screen.getByTestId('cup-wizard-assign-p1-team2'));
    fireEvent.click(screen.getByTestId('cup-wizard-assign-p3-team1'));
    lowerSingles(1);
    rerender(
      <GenerateMatchesWizard {...BASE} presetId="tilpasset" customSessions={['singles_matchplay', 'singles_matchplay']} players={SIX} />,
    );
    expect(['p1', 'p2', 'p3'].map(teamOf)).toEqual(['team2', 'team1', 'team1']);
    expect(singles(1)).toHaveTextContent('3 av 3');
  });

  it('new sessions in the same format: the numbers start over', () => {
    const custom = (first: 'fourball_matchplay' | 'singles_matchplay') => (
      <GenerateMatchesWizard {...BASE} presetId="tilpasset" customSessions={[first, 'singles_matchplay']} players={SIX} />
    );
    const { rerender } = render(custom('fourball_matchplay'));
    lowerSingles(1);
    rerender(custom('singles_matchplay'));
    expect(singles(1)).toHaveTextContent('3 av 3');
  });

  it('a player who leaves and comes back: the number is held down by the smaller team, and returns', () => {
    const { rerender } = render(<GenerateMatchesWizard {...BASE} players={SIX} />);
    fireEvent.click(screen.getByTestId('cup-session-minus-2'));
    rerender(<GenerateMatchesWizard {...BASE} players={SIX.filter((p) => p.id !== 'p5')} />);
    expect(singles(2)).toHaveTextContent('2 av 2');
    rerender(<GenerateMatchesWizard {...BASE} players={SIX} />);
    expect(singles(2)).toHaveTextContent('2 av 3');
  });

  it('the same cup in another order keeps the matches', () => {
    leaveAndReturn({}, { players: [...SAVED].reverse() });
    expect(screen.getByTestId('cup-wizard-step2')).toBeInTheDocument();
  });

  it('the server says the players have changed: the message stands over the new list', async () => {
    vi.mocked(createCupMatchesFromPlan).mockResolvedValueOnce({ error: 'not_members' });
    const { rerender } = render(<GenerateMatchesWizard {...BASE} players={SAVED} />);
    fireEvent.click(screen.getByTestId('cup-wizard-next'));
    // Until the answer is handled to the end: the text comes while the button still waits,
    // and a `rerender` right then can leave the old page standing under load.
    await act(async () => {
      fireEvent.click(screen.getByTestId('cup-wizard-generate'));
    });
    const text =
      'Noen av spillerne er ikke med i cupen eller klubben lenger. Sjekk lista under «Spillere», og prøv igjen.';
    expect(screen.getByText(text)).toBeInTheDocument();
    expect(screen.getByTestId('cup-wizard-generate')).toBeEnabled();
    rerender(<GenerateMatchesWizard {...BASE} players={SAVED.filter((p) => p.id !== 'p2')} />);
    expect(screen.queryByTestId('cup-wizard-step2')).not.toBeInTheDocument();
    expect(screen.getByText(text)).toBeInTheDocument();
    // Read, and on to new matches: it has done its job.
    rerender(<GenerateMatchesWizard {...BASE} players={withTeams([1, 2, 2, 1])} />);
    fireEvent.click(screen.getByTestId('cup-wizard-next'));
    expect(screen.queryByText(text)).not.toBeInTheDocument();
  });
});

// #2752, kriterium 18: nettets veiviser sender fasiten for hvert av de fire
// oppsettene. Appens `CupGenerate.test.tsx` trykker seg gjennom sin skjerm mot den
// samme fila.
describe('GenerateMatchesWizard: samme kamper som appen', () => {
  it.each(PARITY_PRESET_IDS)('%s', async (presetId) => {
    vi.mocked(createCupMatchesFromPlan).mockClear();
    render(
      <GenerateMatchesWizard
        {...BASE}
        players={PARITY_PLAYERS}
        selectedTee={PARITY_TEE}
        presetId={presetId}
      />,
    );
    for (const p of PARITY_TEAM_1) fireEvent.click(screen.getByTestId(`cup-wizard-assign-${p.id}-team1`));
    for (const p of PARITY_TEAM_2) fireEvent.click(screen.getByTestId(`cup-wizard-assign-${p.id}-team2`));
    fireEvent.click(screen.getByTestId('cup-wizard-next'));
    fireEvent.click(screen.getByTestId('cup-wizard-generate'));
    await waitFor(() => expect(createCupMatchesFromPlan).toHaveBeenCalledTimes(1));
    expect(vi.mocked(createCupMatchesFromPlan).mock.calls[0][0].matches).toEqual(expected[presetId]);
  });
});
