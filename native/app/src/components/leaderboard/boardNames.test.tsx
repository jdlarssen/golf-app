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
import { BoardStrip } from './SoloBoard';
import { TeamBoard, TeamStrip } from './TeamBoard';
import { WithdrawnPlayers } from './WithdrawnPlayers';
import { RESULT_TEXT_CAP } from './resultTextCap';
import { SkinsView } from './PotViews';
import { RankMedal } from '../RankMedal';
import { TopplisteLeader } from '../toppliste/TopplisteParts';
import { DISC_TEXT_CAP, TITLE_TEXT_CAP } from '../../theme';
import type { SkinsHoleRow, SkinsResult } from '../../../../../lib/scoring/modes/types';
import { textsAbove } from '../../test/textCaps';

const before = Dimensions.get('window');
const setFontScale = (fontScale: number) => act(async () => Dimensions.set({ window: { ...before, fontScale } }));
const setWindow = (fontScale: number, width = 402) => act(async () => Dimensions.set({ window: { ...before, width, fontScale } }));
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

it.each(['live', 'finished'] as const)('lagtavla (%s): «Ditt lag» går ned når det ikke får plass, og delene under summen står på hver sin linje med stor skrift og på 320', async (variant) => {
  await setWindow(1);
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
  expect([wraps('team-name-line'), name().flexShrink ?? 0, under()]).toEqual([true, 1, 'mot par · lag-hcp 7 · hull 17']);
  for (const [fontScale, width] of [[1.35, 402], [1, 320]] as const) {
    await setWindow(fontScale, width);
    expect([wraps('team-name-line'), name().flexShrink, under()]).toEqual([true, 1, 'mot par\nlag-hcp 7\nhull 17']);
  }
});

it('tallet i plassmedaljen og hullnummeret i skins vokser bare til taket', async () => {
  await render(<RankMedal rank={10} medal={null} testID="medaljen" />);
  expect(textsAbove('medaljen', DISC_TEXT_CAP)).toEqual([]);
  const hole: SkinsHoleRow = { holeNumber: 18, par: 4, strokeIndex: 1, carriedIn: 0, atStake: 1, outcome: 'won', winnerUserId: 'a', skinsAwarded: 1, perPlayer: [] };
  const result: SkinsResult = { kind: 'skins', scoring: 'net', holes: [hole], players: [{ userId: 'a', totalSkins: 1, holesWon: 1, rank: 1, tiedWith: [] }], carriedPot: 0 };
  await render(<SkinsView result={result} status="finished" settlement={null} nameOf={() => NAME} />);
  expect(screen.getByText('18', { includeHiddenElements: true }).props.maxFontSizeMultiplier).toBe(RESULT_TEXT_CAP);
});

const NBSP = '\u00A0';
const action = { kind: 'scorecard' as const, label: 'Hull 17' };

const soloStrip = (textCap?: number) => (
  <BoardStrip strip={{ kicker: 'Din runde', text: `2. plass · 2 poeng bak ${NAME}`, action }} finished={false} bottom={0} textCap={textCap} onAction={() => {}} />
);
const teamStrip = (textCap?: number, detail = '9 slag bak Lag 2') => (
  <TeamStrip strip={{ kicker: 'Laget ditt', place: '2. plass', detail, action }} tabular bottomInset={0} textCap={textCap} onAction={() => {}} />
);

// Ved siden av den store knappen ble «Alexandra» delt i tre. Plassen teksten krever, vokser med
// skriften, så knappen går ned først når ordene trenger linja. Uten krymping regner Yoga bredden riktig.
it.each([
  ['solotavla', soloStrip],
  ['lagtavla', teamStrip],
] as const)('stripa på %s: plassen til teksten følger skriften og taket', async (_board, strip) => {
  const text = () => {
    const { flexBasis, flexShrink, maxWidth } = styleOf('board-strip-text');
    return { flexBasis, flexShrink, maxWidth };
  };
  await setWindow(1);
  const { rerender } = await render(strip());
  expect(text()).toEqual({ flexBasis: 120, flexShrink: 1, maxWidth: undefined });
  await setWindow(1.35);
  expect(text()).toEqual({ flexBasis: 135, flexShrink: 0, maxWidth: '100%' });
  await setWindow(3.5);
  expect(text().flexBasis).toBe(350);
  await rerender(strip(RESULT_TEXT_CAP));
  expect(text().flexBasis).toBe(150);
});

it('stripa på lagtavla: avstanden brytes mellom ordene bare når den ikke har plass', async () => {
  const detail = () => String([screen.getByText('2. plass').parent?.props.children].flat().at(-1));
  const whole = `${NBSP}· 9${NBSP}slag${NBSP}bak${NBSP}Lag${NBSP}2`;
  await setWindow(1);
  const { rerender } = await render(teamStrip());
  expect(detail()).toBe(whole);
  await setWindow(1.35);
  expect(detail()).toBe(whole);
  // Et tall står aldri alene: «9» følger «slag», og «2» følger «Lag».
  await rerender(teamStrip(undefined, '9 slag bak Birdiejegerne fra Prøveby'));
  expect(detail()).toBe(` ·${NBSP}9${NBSP}slag bak Birdiejegerne fra Prøveby`);
  // Knappen går ned, så teksten har hele linja, og den holder.
  await setWindow(3, 402);
  await rerender(teamStrip(undefined, '9 bak Lag 2'));
  expect(detail()).toBe(`${NBSP}· 9${NBSP}bak${NBSP}Lag${NBSP}2`);
  // Ved 2,143 på 390 pt blir «Hull 17» stående, så teksten har bare plassen ved siden av.
  await setWindow(2.143, 390);
  await rerender(teamStrip());
  expect(detail()).toBe(` ·${NBSP}9${NBSP}slag bak Lag${NBSP}2`);
  await setWindow(3.5);
  await rerender(teamStrip());
  expect(detail()).toBe(` ·${NBSP}9${NBSP}slag bak Lag${NBSP}2`);
});

it('lederkortet på Topplista: navnet har hele bredden og et tak med stor skrift', async () => {
  await setFontScale(1);
  await render(<TopplisteLeader leader={{ label: 'Leder sesongen', name: 'Alexandra P.', initials: 'AP', value: '12', unit: 'seire' }} />);
  expect(isColumn('toppliste-leader')).toBe(false);
  await setFontScale(1.35);
  expect(isColumn('toppliste-leader')).toBe(true);
  expect(screen.getByText('Alexandra P.', { includeHiddenElements: true }).props.maxFontSizeMultiplier).toBe(TITLE_TEXT_CAP);
});
