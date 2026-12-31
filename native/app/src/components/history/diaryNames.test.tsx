// #3044 (Type C): med største skrift sto «30» som «3» over «0» i Rundedagboka, snittet som «90» over
// «,0», og det til høyre i overskriftsradene lå utenfor skjermen. Med vanlig skrift er alt som før.
import { Dimensions, StyleSheet } from 'react-native';
import { act, render, screen, within } from '@testing-library/react-native';
import { groupDiaryByMonth } from '../../lib/roundDiary';
import { EMPTY_ACHIEVEMENTS } from '../../../../../lib/stats/achievements';
import type { AppTerminEntry } from '../../../../../lib/games/appTerminView';
import { historyRound, localIso } from '../../test/historyFixtures';
import { textsAbove } from '../../test/textCaps';
import { RESULT_TEXT_CAP } from '../leaderboard/resultTextCap';
import { TerminDayHeading, TerminRow } from '../terminliste/TerminRow';
import { TITLE_TEXT_CAP } from '../../theme';
import { FormCard } from './FormCard';
import { HISTORY_TEXT } from '../../lib/historyCopy';
import { RoundDiaryList } from './RoundDiaryList';
import { MyStatsSection } from './StatsSections';

const before = Dimensions.get('window');
const setFontScale = (fontScale: number) => act(async () => Dimensions.set({ window: { ...before, width: 375, fontScale } }));
afterEach(() => act(async () => Dimensions.set({ window: before })));
const wraps = (testID: string) => StyleSheet.flatten(screen.getByTestId(testID).props.style).flexWrap === 'wrap';

it('raden i dagboka: datoen har tak, og navnet og linja under kuttes ikke med stor skrift', async () => {
  const round = historyRound({ gameId: 'a', name: 'Høstrunden på Prøvebanen', date: localIso(8, 30) });
  await setFontScale(1);
  await render(<RoundDiaryList months={groupDiaryByMonth([round])} currentYear={2026} points={new Map()} onOpenRound={() => {}} />);
  const lines = () => [
    within(screen.getByTestId('diary-row-a')).getByText('Høstrunden på Prøvebanen').props.numberOfLines,
    screen.getByTestId('diary-row-line-a').props.numberOfLines,
  ];
  expect(lines()).toEqual([1, 1]);
  expect(textsAbove('diary-date-a', RESULT_TEXT_CAP)).toEqual([]);
  await setFontScale(1.35);
  expect(lines()).toEqual([undefined, undefined]);
});

// Ved siden av «Du tapte 3&2» fikk navnet 20 pt på en smal telefon, og ble rundt 20 linjer.
it('raden i dagboka: resultatet står under navnet med stor skrift, og hele navnet på ballen vises', async () => {
  const lost = historyRound({ gameId: 'a', gameMode: 'singles_matchplay', resultSummary: { kind: 'matchplay', outcome: 'loss', margin: '3&2' } });
  const name = 'Helgecupen på Prøvebanen med venner, runde 1, ball A';
  const ball = historyRound({ gameId: 'b', name, bracket: { size: 8, round: 1, ball: 1 } });
  await setFontScale(1);
  await render(<RoundDiaryList months={groupDiaryByMonth([lost, ball])} currentYear={2026} points={new Map()} onOpenRound={() => {}} />);
  const below = (id: string) => within(screen.getByTestId(`diary-text-${id}`)).queryByTestId(`diary-result-${id}`) !== null;
  expect([below('a'), below('b')]).toEqual([false, false]);
  expect(screen.queryByText(name)).toBeNull();
  await setFontScale(1.35);
  expect([below('a'), below('b')]).toEqual([true, true]);
  expect(screen.getAllByTestId('diary-result-a')).toHaveLength(1);
  expect(screen.getByText(name).props.maxFontSizeMultiplier).toBe(TITLE_TEXT_CAP);
  expect(textsAbove('diary-result-a', RESULT_TEXT_CAP)).toEqual([]);
  // «A» står aldri alene på en linje.
  expect(screen.getByText(name).props.children).toBe('Helgecupen på Prøvebanen med venner, runde 1, ball\u00A0A');
});

it('formkortet: tallene i stripa har tak, og «brutto, 18 hull» går ned med stor skrift', async () => {
  await setFontScale(1);
  await render(
    <FormCard series={[90]} season={{ year: 2026, rounds: 7, grossAverage: 90, bestRound: 90, achievements: EMPTY_ACHIEVEMENTS }} seasonAverage={90} />,
  );
  expect(textsAbove('form-card-strip', RESULT_TEXT_CAP)).toEqual([]);
  // «100,0» deles på 320 med tak 1,5.
  expect(screen.getByText('90,0').props.maxFontSizeMultiplier).toBe(1.35);
  expect(wraps('form-card-head')).toBe(false);
  await setFontScale(1.35);
  expect(wraps('form-card-head')).toBe(true);
});

it('tallene i statistikken: samme tak som i formkortet, så «100» ikke deles', async () => {
  await render(<MyStatsSection stats={{ roundsPlayed: 7, grossAverage: 100, bestRound: 96, achievements: EMPTY_ACHIEVEMENTS }} />);
  expect(screen.getByText('100').props.maxFontSizeMultiplier).toBe(1.35);
  expect(screen.getByText(HISTORY_TEXT.myStatsAverage).props.maxFontSizeMultiplier).toBe(RESULT_TEXT_CAP);
});

it('dagen i terminlista: «om 2 dager» går ned med stor skrift', async () => {
  await setFontScale(1);
  await render(<TerminDayHeading title="Lørdag 2. januar" label="om 2 dager" />);
  expect(wraps('termin-day-heading')).toBe(false);
  await setFontScale(1.35);
  expect(wraps('termin-day-heading')).toBe(true);
});

// Uten «ledige» betyr «12 av 40 plasser» noe annet.
it('plassene i terminlista: teksten kuttes ikke med stor skrift, og søylen står over', async () => {
  const entry: AppTerminEntry = {
    id: 'a', name: 'Høstrunden', short_id: 'a', scheduled_tee_off_at: localIso(8, 19), course_name: 'Prøvebanen',
    game_mode: 'stableford', mode_config: { kind: 'stableford', team_size: 1, points_table: 'standard' },
    hole_segment: 'full', hole_from: 1, hole_to: 18, start_type: 'first_tee', source: 'open', clubName: null,
    cta: 'direct', capacity: { cap: 40, held: 28 }, full: false, modeLabel: 'Stableford', teamSize: 1, socialProof: null,
  };
  await setFontScale(1);
  await render(<TerminRow entry={entry} onPress={() => {}} />);
  const line = () => [
    screen.getByText('12 av 40 plasser ledige').props.numberOfLines,
    StyleSheet.flatten(screen.getByTestId('terminliste-seats-a').props.style).flexDirection,
  ];
  expect(line()).toEqual([1, 'row']);
  await setFontScale(1.35);
  expect(line()).toEqual([undefined, 'column']);
});
