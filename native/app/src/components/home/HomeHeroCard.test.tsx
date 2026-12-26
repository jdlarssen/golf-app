// #2254: den ene render-testen (Type C) for heltekortet.
//
// Hva kortet SIER er dekket av `homeHero.test.ts` (modellen) og
// `homeCopy.test.ts` (tekstene). Det som blir igjen, er koblingen: at modellen
// faktisk havner på skjermen, at knappene fører dit de skal, og at ringen er ett
// bilde med etikett for skjermleseren.
import { fireEvent, render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import type { HeroModel } from '../../lib/homeHero';
import { homeCard } from '../../test/homeFixtures';
import { DISC_TEXT_CAP } from '../../theme';
import { HomeHeroCard } from './HomeHeroCard';

const CARD = homeCard({ gameId: 'g-live', name: 'Torsdagsrunden', courseName: 'Losby' });

const LIVE: HeroModel = {
  gate: null,
  state: 'continue',
  holeCount: 18,
  played: 7,
  nextHole: 8,
  action: { kind: 'hole', holeNumber: 8 },
  standing: {
    rank: 3,
    tied: false,
    fieldSize: 12,
    total: 15,
    holesPlayed: 7,
    leaderUserIds: ['a'],
    gap: 3,
  },
  unit: 'points',
  match: null,
  approvals: 0,
  leagueFlight: false,
  leagueMarkerLabel: false,
};

const HIDDEN = { includeHiddenElements: true };

it('tegner ring, plass og knapper fra modellen, og uten modell bare «Åpne runden»', async () => {
  const handlers = {
    onOpenGame: jest.fn(),
    onHole: jest.fn(),
    onSubmit: jest.fn(),
    onApprove: jest.fn(),
  };
  const { rerender } = await render(<HomeHeroCard card={CARD} model={LIVE} {...handlers} />);

  // Midt i runden: hull 8 i ringen, med etiketten skjermleseren leser.
  expect(screen.getByText('Pågår nå')).toBeTruthy();
  // Navn og bane på én linje i toppraden.
  expect(screen.getByTestId('home-hero-where')).toHaveTextContent('Torsdagsrunden · Losby');
  expect(screen.getByTestId('home-hero-ring-number')).toHaveTextContent('8');
  expect(screen.getByLabelText('Hull 8 av 18, 7 spilt')).toBeTruthy();
  expect(screen.getByTestId('home-hero-ring').props.accessibilityRole).toBe('image');
  // #3044, jest står på stor skrift: «18» får plass i ringen, og plassen går på egen linje i
  // stedet for å deles. Kan den krympe, blir den stående ved siden av ringen (`LineText.tsx`).
  expect(screen.getByTestId('home-hero-ring-number').props.maxFontSizeMultiplier).toBe(DISC_TEXT_CAP);
  expect(screen.getByTestId('home-hero-middle')).toHaveStyle({ flexWrap: 'wrap' });
  const standing = StyleSheet.flatten(screen.getByTestId('home-hero-standing').props.style);
  expect(standing).toMatchObject({ flexGrow: 1, flexShrink: 0, flexBasis: 'auto' });
  expect(standing.flex).toBeUndefined();
  // Buen er dekor inni bildet.
  expect(screen.queryByTestId('home-hero-ring-svg')).toBeNull();
  expect(screen.getByTestId('home-hero-ring-svg', HIDDEN)).toBeTruthy();
  expect(screen.getByTestId('home-hero-place')).toHaveTextContent('3. plass');
  // Én del per linje, som i designet.
  expect(screen.getByTestId('home-hero-detail')).toHaveTextContent(
    '15 poeng etter 7 hull\n3 poeng bak ledelsen',
  );
  expect(screen.queryByTestId('home-hero-gold', HIDDEN)).toBeNull();

  await fireEvent.press(screen.getByText('Fortsett på hull 8'));
  expect(handlers.onHole).toHaveBeenCalledWith(8, undefined);
  // Hjem v2 (#2385): kortet slutter med knappen, som i designet.
  expect(screen.queryByText('Se tavla')).toBeNull();
  await fireEvent.press(screen.getByTestId('home-hero-open'));
  expect(handlers.onOpenGame).toHaveBeenCalledTimes(1);

  // Leder med ett kort til godkjenning: gull skive, og raden under kortet.
  await rerender(
    <HomeHeroCard
      card={CARD}
      model={{ ...LIVE, standing: { ...LIVE.standing!, rank: 1, gap: null }, approvals: 2 }}
      {...handlers}
    />,
  );
  expect(screen.getByTestId('home-hero-place')).toHaveTextContent('Du leder');
  expect(screen.getByTestId('home-hero-gold', HIDDEN)).toBeTruthy();
  await fireEvent.press(screen.getByText('2 kort venter på godkjenningen din'));
  expect(handlers.onApprove).toHaveBeenCalled();

  // Lagformat (ingen plass) med alle hull tastet: «Lever scorekort».
  await rerender(
    <HomeHeroCard
      card={CARD}
      model={{ ...LIVE, played: 18, action: { kind: 'submit' }, standing: null, unit: null }}
      {...handlers}
    />,
  );
  expect(screen.getByTestId('home-hero-played', HIDDEN)).toHaveTextContent('18 av 18 hull spilt');
  expect(screen.getByLabelText('18 av 18 hull spilt')).toBeTruthy();
  // Ringen sier det allerede; linja leses ikke en gang til.
  expect(screen.queryByTestId('home-hero-played')).toBeNull();
  await fireEvent.press(screen.getByText('Lever scorekort'));
  expect(handlers.onSubmit).toHaveBeenCalled();

  // Levert: etiketten, ingen knapp.
  await rerender(
    <HomeHeroCard
      card={CARD}
      model={{ ...LIVE, state: 'submitted', action: null }}
      {...handlers}
    />,
  );
  expect(screen.getByTestId('home-hero-state')).toHaveTextContent('Levert');
  expect(screen.queryByTestId('home-hero-cta')).toBeNull();
  // Levert er fortsatt en runde du spiller: ringen står.
  expect(screen.getByTestId('home-hero-ring')).toBeTruthy();
  // Plasslinja leses med komma, ikke «·».
  expect(screen.getByTestId('home-hero-detail').props.accessibilityLabel).toBe(
    '15 poeng etter 7 hull, 3 poeng bak ledelsen',
  );

  // Midt i runden uten plass (lagformat): linja med spilte hull leses, for
  // ringen sier neste hull, ikke hvor mange som er spilt.
  await rerender(
    <HomeHeroCard card={CARD} model={{ ...LIVE, standing: null, unit: null }} {...handlers} />,
  );
  expect(screen.getByTestId('home-hero-played')).toHaveTextContent('7 av 18 hull spilt');

  // Uten bundel: navn og bane, ingen ring, og «Åpne runden».
  await rerender(<HomeHeroCard card={CARD} model={null} {...handlers} />);
  expect(screen.queryByTestId('home-hero-ring')).toBeNull();
  expect(screen.queryByText('Se tavla')).toBeNull();
  await fireEvent.press(screen.getByText('Åpne runden'));
  expect(handlers.onOpenGame).toHaveBeenCalledTimes(2);

  // Et stengt spill, og en bundel som ennå sier at runden ikke er i gang: kortet
  // lover ikke mer enn modellen, så heller ikke her står ring eller tavle-lenke.
  for (const model of [
    { ...LIVE, gate: 'mode' as const, action: { kind: 'open' as const }, standing: null, unit: null },
    { ...LIVE, action: { kind: 'open' as const }, played: 0, standing: null, unit: null },
  ]) {
    await rerender(<HomeHeroCard card={CARD} model={model} {...handlers} />);
    expect(screen.queryByTestId('home-hero-ring')).toBeNull();
    expect(screen.queryByText('Se tavla')).toBeNull();
    expect(screen.getByText('Åpne runden')).toBeTruthy();
  }
});

// #2712, #2850 (eieren 12.11): en ligaflight viser bare poengene, og
// «Venter på markøren» når kortet er levert i flighten med én spiller. Ingen
// plass og ingen gullprikk.
it('ligaflight alene: poengene uten plass, og «Venter på markøren» etter levering', async () => {
  const handlers = { onOpenGame: jest.fn(), onHole: jest.fn(), onSubmit: jest.fn(), onApprove: jest.fn() };
  const solo: HeroModel = {
    ...LIVE,
    played: 18,
    nextHole: 18,
    state: 'pending_approval',
    action: null,
    standing: { rank: 1, tied: false, fieldSize: 1, total: 35, holesPlayed: 18, leaderUserIds: ['me'], gap: 0 },
    leagueFlight: true,
    leagueMarkerLabel: true,
  };
  const { rerender } = await render(<HomeHeroCard card={CARD} model={solo} {...handlers} />);
  expect(screen.queryByTestId('home-hero-place')).toBeNull();
  expect(screen.queryByTestId('home-hero-gold', HIDDEN)).toBeNull();
  expect(screen.getByTestId('home-hero-detail')).toHaveTextContent('35 poeng etter 18 hull');
  expect(screen.getByTestId('home-hero-state')).toHaveTextContent('Venter på markøren');

  // Vanlig liga alene etter et frafall: heller ingen plass, men ingen markør å vente på.
  await rerender(<HomeHeroCard card={CARD} model={{ ...solo, leagueMarkerLabel: false }} {...handlers} />);
  expect(screen.queryByTestId('home-hero-place')).toBeNull();
  expect(screen.getByTestId('home-hero-state')).toHaveTextContent('Til godkjenning');
});


// #2850 (eieren 12.11): en ligaflight på flere har heller ingen plass på Hjem.
// Markøretiketten er for flighten med én spiller, så her står den vanlige.
it('ligaflight på flere: poengene uten plass, med den vanlige etiketten', async () => {
  const handlers = { onOpenGame: jest.fn(), onHole: jest.fn(), onSubmit: jest.fn(), onApprove: jest.fn() };
  const flight: HeroModel = {
    ...LIVE,
    played: 18,
    nextHole: 18,
    state: 'pending_approval',
    action: null,
    standing: { rank: 1, tied: false, fieldSize: 2, total: 35, holesPlayed: 18, leaderUserIds: ['me'], gap: 0 },
    leagueFlight: true,
    leagueMarkerLabel: false,
  };
  await render(<HomeHeroCard card={CARD} model={flight} {...handlers} />);
  expect(screen.queryByTestId('home-hero-place')).toBeNull();
  expect(screen.queryByTestId('home-hero-gold', HIDDEN)).toBeNull();
  expect(screen.getByTestId('home-hero-detail')).toHaveTextContent('35 poeng etter 18 hull');
  expect(screen.getByTestId('home-hero-state')).toHaveTextContent('Til godkjenning');
});

it.each([
  ['alene: resultatet, uten plass og antall', 1, null, '36 poeng etter 18 hull'],
  ['to: plassen og antallet', 2, 'Du leder', 'blant 2 spillere\n36 poeng etter 18 hull'],
])('en vanlig runde, %s (#3199)', async (_what, fieldSize, place, detail) => {
  const standing = { rank: 1, tied: false, fieldSize, total: 36, holesPlayed: 18, leaderUserIds: ['me'], gap: null };
  const handlers = { onOpenGame: jest.fn(), onHole: jest.fn(), onSubmit: jest.fn(), onApprove: jest.fn() };
  await render(<HomeHeroCard card={CARD} model={{ ...LIVE, standing }} {...handlers} />);
  expect(screen.queryByTestId('home-hero-place')?.props.children ?? null).toBe(place);
  expect(screen.queryByTestId('home-hero-gold', HIDDEN) !== null).toBe(place !== null);
  expect(screen.getByTestId('home-hero-detail').props.children).toBe(detail);
});

it('minicup: matchen min i stedet for en plass (#3199)', async () => {
  await render(
    <HomeHeroCard
      card={CARD}
      model={{
        ...LIVE,
        standing: null,
        unit: null,
        match: { title: 'Finale mot Tuva', sub: '1 opp etter hull 13' },
      }}
      onOpenGame={jest.fn()}
      onHole={jest.fn()}
      onSubmit={jest.fn()}
      onApprove={jest.fn()}
    />,
  );
  expect(screen.getByTestId('home-hero-match')).toHaveTextContent('Finale mot Tuva');
  expect(screen.getByTestId('home-hero-match-detail')).toHaveTextContent('1 opp etter hull 13');
  expect(screen.queryByTestId('home-hero-played')).toBeNull();
  expect(screen.getByTestId('home-hero-cta')).toBeTruthy();
});

// Plassen i Byttelag er like stor som i de andre formatene. En setning er mindre.
it.each<[string, HeroModel['match'], number]>([
  ['plassen i Byttelag', { title: 'Delt 3. plass', sub: null, place: true }, 26],
  ['matchen i en minicup', { title: 'Finale mot Tuva', sub: null }, 20],
  ['et ukjent oppsett', { title: 'Appen kjenner ikke dette oppsettet ennå', sub: null }, 20],
])('%s', async (_what, match, size) => {
  await render(
    <HomeHeroCard
      card={CARD}
      model={{ ...LIVE, standing: null, unit: null, match }}
      onOpenGame={jest.fn()}
      onHole={jest.fn()}
      onSubmit={jest.fn()}
      onApprove={jest.fn()}
    />,
  );
  expect(StyleSheet.flatten(screen.getByTestId('home-hero-match').props.style).fontSize).toBe(size);
});

// #3209: teksten må stå også når kortet ikke har en knapp til et hull.
it('et oppsett appen ikke kjenner: teksten og «Åpne runden»', async () => {
  const onOpenGame = jest.fn();
  await render(
    <HomeHeroCard
      card={CARD}
      model={{
        ...LIVE,
        action: { kind: 'open' },
        standing: null,
        unit: null,
        match: { title: 'Appen kjenner ikke dette oppsettet ennå', sub: null },
      }}
      onOpenGame={onOpenGame}
      onHole={jest.fn()}
      onSubmit={jest.fn()}
      onApprove={jest.fn()}
    />,
  );
  expect(screen.getByTestId('home-hero-match')).toHaveTextContent('Appen kjenner ikke dette oppsettet ennå');
  await fireEvent.press(screen.getByTestId('home-hero-cta'));
  expect(onOpenGame).toHaveBeenCalled();
});
