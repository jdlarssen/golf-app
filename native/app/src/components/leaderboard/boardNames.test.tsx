// #3044 (Type C): navnet i radene under og på tavlene ble kuttet til «Al…» med stor
// skrift, fordi tallet ved siden av tok bredden. Med stor skrift går navnet over flere
// linjer, og det ved siden av går ned eller har tak. Med vanlig skrift er alt som før.
import type { ReactElement } from 'react';
import { Dimensions, StyleSheet, type ViewStyle } from 'react-native';
import { act, render, screen, within } from '@testing-library/react-native';
import type { SideTournamentSectionProps } from './SideTournamentSection';
import { BingoBangoBongoView } from './BingoBangoBongoView';
import { SideTournamentSection } from './SideTournamentSection';
import { SkinsStanding } from './SkinsPot';
import { TeamBoard } from './TeamBoard';
import { WithdrawnPlayers } from './WithdrawnPlayers';
import { RESULT_TEXT_CAP } from './resultTextCap';
import { SkinsView } from './PotViews';
import { RankMedal } from '../RankMedal';
import { DISC_TEXT_CAP } from '../../theme';
import type { SkinsHoleRow, SkinsResult } from '../../../../../lib/scoring/modes/types';
import { textsAbove } from '../../test/textCaps';

const before = Dimensions.get('window');
const setFontScale = (fontScale: number) => act(async () => Dimensions.set({ window: { ...before, fontScale } }));
afterEach(() => act(async () => Dimensions.set({ window: before })));

const NAME = 'Alexandra Testperson';
const styleOf = (testID: string): ViewStyle => StyleSheet.flatten(screen.getByTestId(testID).props.style) ?? {};
const linesOf = (testID: string, name: string) => within(screen.getByTestId(testID)).getByText(name).props.numberOfLines;

const side: SideTournamentSectionProps = {
  teams: [
    { teamId: 1, label: 'Lag 1', members: [{ userId: 'a', displayName: NAME, firstName: 'Alexandra' }] },
    {
      teamId: 2,
      label: 'Lag 2',
      members: [
        { userId: 'b', displayName: 'Bo Testesen', firstName: 'Bo' },
        { userId: 'c', displayName: 'Cato Testesen', firstName: 'Cato' },
      ],
    },
  ],
  result: { teamStandings: [1, 2].map((teamId) => ({ teamId, totalPoints: 10, awards: [] })) },
  ldCount: 1,
  ctpCount: 0,
  sideWinners: [{ category: 'longest_drive', position: 1, winnerUserId: 'a' }],
  coursePars: new Array(18).fill(4),
  disabledCategories: [],
};

const wraps = (testID: string) => styleOf(testID).flexWrap === 'wrap';
const isColumn = (testID: string) => styleOf(testID).flexDirection === 'column';

/** Raden, navnet i den, og om raden har lagt seg om for stor skrift (`null`: den trenger det ikke). */
const rows: [string, ReactElement, string, string, ((testID: string) => boolean) | null][] = [
  [
    'stillingen i skins',
    <SkinsStanding key="s" players={[{ userId: 'a', totalSkins: 12, holesWon: 8, rank: 1, tiedWith: [] }]} nameOf={() => NAME} onOpenCard={() => {}} />,
    'skins-standing-a',
    NAME,
    wraps,
  ],
  [
    'Bingo Bango Bongo',
    <BingoBangoBongoView
      key="b"
      result={{ kind: 'bingo_bango_bongo', holes: [], players: [{ userId: 'a', bingos: 4, bangos: 5, bongos: 6, totalPoints: 15, rank: 1, tiedWith: [] }] }}
      settlement={null}
      nameOf={() => NAME}
      onOpenCard={() => {}}
    />,
    'bbb-player-a',
    NAME,
    null,
  ],
  ['vinneren av et sidespill', <SideTournamentSection key="h" {...side} />, 'side-headline-ld-1', NAME, isColumn],
  ['spilleren i sideturneringen', <SideTournamentSection key="p" {...side} />, 'side-team-1-toggle', NAME, wraps],
  ['lagets navn i sideturneringen', <SideTournamentSection key="m" {...side} />, 'side-team-2-toggle', 'Bo · Cato', wraps],
  ['den som har trukket seg', <WithdrawnPlayers key="w" players={[{ userId: 'a', name: NAME }]} />, 'withdrawn-player-a', NAME, wraps],
];

it.each(rows)('%s: hele navnet står med stor skrift', async (_, element, testID, name, movedIn) => {
  await setFontScale(1);
  await render(element);
  expect(linesOf(testID, name)).toBe(1);
  if (movedIn) expect(movedIn(testID)).toBe(false);
  await setFontScale(1.35);
  expect(linesOf(testID, name)).toBeUndefined();
  if (movedIn) expect(movedIn(testID)).toBe(true);
});

it('tallene i skins og Bingo Bango Bongo har samme tak som tavlene, så navnet får plass', async () => {
  await render(rows[0]![1]);
  expect(textsAbove('skins-standing-a', RESULT_TEXT_CAP)).toEqual([]);
  await render(rows[1]![1]);
  expect(textsAbove('bbb-player-a', RESULT_TEXT_CAP)).toEqual([]);
});

it('best ball: navnene på lederlaget står på egen linje under med stor skrift', async () => {
  const members = 'Alexandra · Bo · Cato';
  await setFontScale(1);
  await render(
    <TeamBoard
      model={{
        variant: 'first-half',
        pill: { text: 'pill', live: true },
        rows: [
          {
            teamNumber: 1, name: 'Lag 1', place: '1', leader: true, you: true, members, initials: ['AT', 'BT', 'CT'],
            total: '30', under: 'under', dots: null, holesNote: null, movement: null, note: null, a11y: 'Lag 1', cardUserId: 'a',
          },
        ],
        viewerTeam: 1,
        halves: { shown: 'shown', hidden: 'hidden' },
        lock: null,
        holeCard: null,
        teeShotCard: null,
        strip: null,
      }}
    />,
  );
  expect(screen.getAllByText(members)).toHaveLength(1);
  expect(screen.getByText(members).props.numberOfLines).toBe(1);
  expect(screen.queryByTestId('team-members')).toBeNull();
  await setFontScale(1.35);
  expect(screen.getAllByText(members)).toHaveLength(1);
  expect(screen.getByTestId('team-members')).toHaveTextContent(members);
  expect(screen.getByTestId('team-members').props.numberOfLines).toBeUndefined();
});

it.each(['live', 'finished'] as const)('lagtavla (%s): «Ditt lag» går ned, og delene under summen står på hver sin linje', async (variant) => {
  await setFontScale(1);
  await render(
    <TeamBoard
      model={{
        variant,
        pill: { text: 'pill', live: variant === 'live' },
        rows: [
          {
            teamNumber: 1, name: 'Birdiejegerne', place: '1', leader: true, you: true, members: 'Bo og Cato', initials: ['BT', 'CT'],
            total: '30', under: 'mot par · lag-hcp 7 · hull 17', dots: null, holesNote: null, movement: null, note: null, a11y: 'Lag 1', cardUserId: 'a',
          },
        ],
        viewerTeam: 1, halves: null, lock: null, holeCard: null, teeShotCard: null, strip: null,
      }}
    />,
  );
  const name = () => StyleSheet.flatten(screen.getByText('Birdiejegerne').props.style);
  const under = () => screen.getByTestId('team-row-1-under').props.children;
  expect([wraps('team-name-line'), name().flexShrink ?? 0, under()]).toEqual([false, 0, 'mot par · lag-hcp 7 · hull 17']);
  await setFontScale(1.35);
  expect([wraps('team-name-line'), name().flexShrink, under()]).toEqual([true, 1, 'mot par\nlag-hcp 7\nhull 17']);
});

it('tallet i plassmedaljen og hullnummeret i skins vokser bare til taket', async () => {
  await render(<RankMedal rank={10} medal={null} testID="medaljen" />);
  expect(textsAbove('medaljen', DISC_TEXT_CAP)).toEqual([]);
  const hole: SkinsHoleRow = { holeNumber: 18, par: 4, strokeIndex: 1, carriedIn: 0, atStake: 1, outcome: 'won', winnerUserId: 'a', skinsAwarded: 1, perPlayer: [] };
  const result: SkinsResult = { kind: 'skins', scoring: 'net', holes: [hole], players: [{ userId: 'a', totalSkins: 1, holesWon: 1, rank: 1, tiedWith: [] }], carriedPot: 0 };
  await render(<SkinsView result={result} status="finished" settlement={null} nameOf={() => NAME} />);
  expect(screen.getByText('18', { includeHiddenElements: true }).props.maxFontSizeMultiplier).toBe(RESULT_TEXT_CAP);
});
