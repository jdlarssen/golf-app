// #3199: hull for hull med største skrift. Tallene til høyre vokste uten grense, så navnet
// ble «K…» eller borte, og summen gikk ut av kortet. Her låses det layouten trenger for at
// alt får plass: tak på skriften i raden, navnet uten «…», og en rad som kan brytes. Med
// vanlig skrift er raden som tegnet.
import { act, render, screen, within } from '@testing-library/react-native';
import { Dimensions, StyleSheet } from 'react-native';
import type { ReactElement } from 'react';
import { B3, nassauResult } from '../../../../../lib/leaderboard/__fixtures__/nassauResult';
import { nassauHoleCards } from '../../../../../lib/leaderboard/nassauHoles';
import { soloStablefordScorecard } from '../../../../../lib/leaderboard/soloScorecard';
import { HoleByHoleBody } from '../../screens/HoleByHole';
import { holeScores, homeBundle, homePlayer } from '../../test/homeFixtures';
import { textsAbove } from '../../test/textCaps';
import { RESULT_TEXT_CAP } from '../leaderboard/resultTextCap';
import { AceyDeuceyHoleCardsView } from './AceyDeuceyHoleCardsView';
import { BingoBangoBongoHoleCardsView } from './BingoBangoBongoHoleCardsView';
import { NassauHoleCardsView } from './NassauHoleCardsView';
import { NinesHoleCardsView } from './NinesHoleCardsView';
import { RoundRobinHoleCardsView } from './RoundRobinHoleCardsView';
import { SoloScorecardView } from './SoloScorecardView';
import { WolfHoleCardsView } from './WolfHoleCardsView';

jest.mock('../../supabase', () => jest.requireActual('../../test/supabaseMock'));
jest.mock('../../session', () => ({ useSession: () => ({ userId: 'kari' }) }));
jest.mock('react-native-safe-area-context', () => jest.requireActual('../../test/safeAreaMock').safeAreaMock());

const HIDDEN = { includeHiddenElements: true };
const LARGEST = 3.571;
const before = Dimensions.get('window');
const setFontScale = (fontScale: number) => act(async () => Dimensions.set({ window: { ...before, fontScale } }));
afterEach(() => setFontScale(before.fontScale));

const players = [
  homePlayer({ userId: 'kari', name: 'Kari Nordmann' }),
  homePlayer({ userId: 'ola', name: 'Ola Kompis' }),
];
const shared = { subtitle: 'Netto', players, finished: true };
const hole = { holeNumber: 10, par: 4, strokeIndex: 17 };

const solo = (
  <SoloScorecardView
    {...shared}
    metric="points"
    card={soloStablefordScorecard(
      {
        kind: 'stableford',
        variant: 'solo',
        players: [
          { userId: 'kari', totalPoints: 3, holesPlayed: 1, rank: 1, tiedWith: [] },
          { userId: 'ola', totalPoints: 2, holesPlayed: 1, rank: 2, tiedWith: [] },
        ],
        holes: [
          {
            ...hole,
            perPlayer: [
              { userId: 'kari', gross: 3, points: 3, par: 4 },
              { userId: 'ola', gross: 4, points: 2, par: 4 },
            ],
            bestUserIds: ['kari'],
          },
        ],
      },
      () => 'mens',
    )}
  />
);
const nines = (
  <NinesHoleCardsView
    {...shared}
    cards={{
      variantKey: 'variantNines',
      scoringKey: 'netto',
      holes: [{ ...hole, pot: 9, rows: [{ userId: 'kari', placement: 1, isLeader: true, pointsShown: 5, grossShown: 5, effectiveScore: 4 }] }],
    }}
  />
);
const wolf = (
  <WolfHoleCardsView
    {...shared}
    cards={{
      scoring: 'net',
      holes: [
        {
          ...hole,
          stake: 2,
          wolfUserId: 'kari',
          partnerUserId: 'ola',
          choiceKey: 'choicePartner',
          outcome: 'wolf_side_wins',
          outcomeKey: 'outcomeWolfVant',
          outcomeTone: 'accent',
          rows: [{ userId: 'kari', side: 'wolf', isContributor: true, pointsShown: 2, grossShown: 5, effectiveScore: 4 }],
        },
      ],
    }}
  />
);
const aceyDeucey = (
  <AceyDeuceyHoleCardsView
    {...shared}
    cards={{
      scoringKey: 'netto',
      holes: [{ ...hole, scored: false, rows: [{ userId: 'kari', tone: 'ace', pointsText: '+3', grossShown: 5, effectiveScore: 4 }] }],
    }}
  />
);
const roundRobin = (
  <RoundRobinHoleCardsView
    {...shared}
    cards={{
      segments: [
        {
          segment: 2,
          holesKey: 'segmentHoles2',
          side1PlayerIds: ['kari'],
          side2PlayerIds: ['ola'],
          holes: [
            {
              ...hole,
              outcomeKey: 'outcomeChipTied',
              sides: [
                { side: 1, isWinner: true, rows: [{ userId: 'kari', isContributor: true, grossShown: 5, net: 4 }] },
                { side: 2, isWinner: false, rows: [{ userId: 'ola', isContributor: false, grossShown: 6, net: 5 }] },
              ],
            },
          ],
        },
      ],
    }}
  />
);
const bingoBangoBongo = (
  <BingoBangoBongoHoleCardsView
    {...shared}
    cards={{ holes: [{ holeNumber: 10, pending: false, sweptAll: true, rows: [{ category: 'bingo', hintKey: 'firstOnGreen', userId: 'kari', isSweeper: true }] }] }}
  />
);

/** The format, its page, the row with the name and the part of the page that is one card. */
const PAGES: [string, ReactElement, string, string][] = [
  ['stillingen i slagspill og stableford', solo, 'hole-by-hole-standing-kari', 'hole-by-hole-standing-kari'],
  ['slagspill og stableford', solo, 'hole-by-hole-row-10-kari', 'hole-by-hole-card-10'],
  ['nines', nines, 'hole-by-hole-row-10-kari', 'hole-by-hole-card-10'],
  ['Wolf', wolf, 'hole-by-hole-row-10-kari', 'hole-by-hole-card-10'],
  ['Acey Deucey', aceyDeucey, 'hole-by-hole-row-10-kari', 'hole-by-hole-card-10'],
  ['Round Robin', roundRobin, 'hole-by-hole-row-10-kari', 'hole-by-hole-card-10'],
  ['Bingo Bango Bongo', bingoBangoBongo, 'hole-by-hole-award-10-bingo', 'hole-by-hole-card-10'],
];

const styleOf = (testID: string) => StyleSheet.flatten(screen.getByTestId(testID, HIDDEN).props.style);
const nameIn = (testID: string) => within(screen.getByTestId(testID, HIDDEN)).getByText('Kari Nordmann', HIDDEN);

describe.each(PAGES)('%s', (_format, page, row, card) => {
  it('med største skrift: tak på teksten, hele navnet, og raden kan brytes', async () => {
    await setFontScale(LARGEST);
    await render(page);
    expect(textsAbove(card, RESULT_TEXT_CAP)).toEqual([]);
    expect(nameIn(row).props.numberOfLines).toBeUndefined();
    expect(styleOf(row).flexWrap).toBe('wrap');
  });

  it('med vanlig skrift: raden er på én linje, som tegnet', async () => {
    await setFontScale(1);
    await render(page);
    expect(styleOf(row).flexWrap).toBeUndefined();
  });
});

it('«ikke satt» i Bingo Bango Bongo står til høyre, som navnene, også på egen linje', async () => {
  await setFontScale(LARGEST);
  await render(
    <BingoBangoBongoHoleCardsView
      {...shared}
      cards={{ holes: [{ holeNumber: 10, pending: false, sweptAll: false, rows: [{ category: 'bango', hintKey: 'nearestPin', userId: null, isSweeper: false }] }] }}
    />,
  );
  expect(StyleSheet.flatten(screen.getByText('ikke satt').props.style).marginLeft).toBe('auto');
});

describe('best ball', () => {
  const page = () => {
    const team = { gameMode: 'best_ball', modeConfig: { kind: 'best_ball', team_size: 2 } };
    const bundle = homeBundle({
      game: { id: 'gb', status: 'finished', ...team },
      players: players.map((player) => ({ ...player, teamNumber: player.userId === 'kari' ? 1 : 2 })),
    });
    return render(<HoleByHoleBody bundle={bundle} scores={[...holeScores('gb', 'kari', 18, 4), ...holeScores('gb', 'ola', 18, 5)]} />);
  };

  it.each(['hole-by-hole-hero', 'hole-by-hole-total'])('med største skrift har %s tak på teksten og kan brytes', async (testID) => {
    await setFontScale(LARGEST);
    await page();
    expect(textsAbove(testID, RESULT_TEXT_CAP)).toEqual([]);
    expect(styleOf(testID).flexWrap).toBe('wrap');
  });

  it('med vanlig skrift er de på én linje, som tegnet', async () => {
    await setFontScale(1);
    await page();
    expect(styleOf('hole-by-hole-hero').flexWrap).toBeUndefined();
    expect(styleOf('hole-by-hole-total').flexWrap).toBeUndefined();
  });
});

describe('Nassau', () => {
  const page = () =>
    render(
      <NassauHoleCardsView
        cards={nassauHoleCards(nassauResult({ kari: B3.meg, ola: B3.anne }), { viewerUserId: null })}
        {...shared}
        viewerUserId={null}
      />,
    );

  it.each(['nassau-coin-10', 'nassau-match-back9', 'nassau-hole-card'])('med største skrift har %s tak på teksten', async (testID) => {
    await setFontScale(LARGEST);
    await page();
    expect(textsAbove(testID, RESULT_TEXT_CAP)).toEqual([]);
  });

  it('vinnerens tall vokser like mye som de andre, og sirkelen følger med', async () => {
    await setFontScale(LARGEST);
    await page();
    const disc = screen.getByTestId(/^nassau-hole-row-.*-won$/, HIDDEN);
    expect(within(disc).getByText(/./).props.maxFontSizeMultiplier).toBe(RESULT_TEXT_CAP);
    expect(StyleSheet.flatten(disc.props.style)).toMatchObject({ width: 39, height: 39, borderRadius: 19.5 });
  });

  it('med vanlig skrift er sirkelen 26, som tegnet', async () => {
    await setFontScale(1);
    await page();
    expect(StyleSheet.flatten(screen.getByTestId(/^nassau-hole-row-.*-won$/, HIDDEN).props.style)).toMatchObject({ width: 26, height: 26, borderRadius: 13 });
    expect(styleOf('nassau-match-back9-line').flexWrap).toBeUndefined();
  });
});
