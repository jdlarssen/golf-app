// #3044 (Type C): radene på Topplista, i «Sjeldne slag» og på Æreslista kuttet navnet med stor skrift.
// Med vanlig skrift er de som tegnet: navnet på én linje, med «Du» ved siden av.
import { Dimensions, StyleSheet } from 'react-native';
import { act, render, screen } from '@testing-library/react-native';
import { DISC_TEXT_CAP, TITLE_TEXT_CAP } from '../../theme';
import { RESULT_TEXT_CAP } from '../leaderboard/resultTextCap';
import { TOPPLISTE_TEXT } from '../../lib/topplisteCopy';
import { AereslisteYear } from './AereslisteParts';
import { MomentRow } from './TopplisteMoments';
import { TopplisteList } from './TopplisteParts';

const NAME = 'Marie-Christine Prøvemoen';
const before = Dimensions.get('window');
const setFontScale = (fontScale: number) => act(async () => Dimensions.set({ window: { ...before, fontScale } }));
afterEach(() => act(async () => Dimensions.set({ window: before })));

it.each([
  ['lista', 'toppliste-name-0', <TopplisteList key="l" rows={[{ place: 4, name: NAME, count: 128, barPercent: 40, medal: null, isViewer: true, spoken: '' }]} />],
  ['sjeldne slag', 'moment-name', <MomentRow key="m" row={{ mark: '1', name: NAME, isViewer: true, shot: 'Hole-in-one', where: ' · hull 7', date: '12. jun', spoken: '' }} last testID="moment" />],
] as const)('%s: navnet kuttes ikke med stor skrift, og «Du» står under', async (_place, line, rows) => {
  const seen = () => [
    screen.getByText(NAME, { includeHiddenElements: true }).props.numberOfLines,
    StyleSheet.flatten(screen.getByTestId(line, { includeHiddenElements: true }).props.style).flexDirection,
  ];
  const pill = () => StyleSheet.flatten(screen.getByText(TOPPLISTE_TEXT.you, { includeHiddenElements: true }).parent?.props.style).height;
  await setFontScale(1);
  await render(rows);
  expect(seen()).toEqual([1, 'row']);
  // Merket er 20 pt høyt som tegnet, også med litt større skrift enn vanlig.
  expect(pill()).toBe(20);
  await setFontScale(1.35);
  expect(seen()).toEqual([undefined, 'column']);
  expect(pill()).toBe('auto');
  expect(screen.getByText(NAME, { includeHiddenElements: true }).props.maxFontSizeMultiplier).toBe(TITLE_TEXT_CAP);
  // «Du» er aldri større enn navnet over.
  expect(screen.getByText(TOPPLISTE_TEXT.you, { includeHiddenElements: true }).props.maxFontSizeMultiplier).toBe(RESULT_TEXT_CAP);
});

it('lista: tallet har tak, så det ikke tar plassen fra navnet', async () => {
  await render(<TopplisteList rows={[{ place: 4, name: NAME, count: 128, barPercent: 40, medal: null, isViewer: false, spoken: '' }]} />);
  expect(screen.getByText('128', { includeHiddenElements: true }).props.maxFontSizeMultiplier).toBe(RESULT_TEXT_CAP);
});

// Ringen er 40 pt. Med største skrift lå tallet utenfor, og ringen var tom.
it('ringen med «−3» i sjeldne slag: tallet har taket til skivene', async () => {
  await render(<MomentRow row={{ mark: '−3', name: NAME, isViewer: false, shot: 'Albatross', where: ' · hull 7', date: '12. jun', spoken: '' }} last testID="moment" />);
  expect(screen.getByText('−3', { includeHiddenElements: true }).props.maxFontSizeMultiplier).toBe(DISC_TEXT_CAP);
});

it('året på Æreslista: tellingen kuttes ikke med stor skrift, og står under årstallet', async () => {
  await setFontScale(1);
  await render(<AereslisteYear year={{ year: '2026', count: '1 hole-in-one', rows: [] }} />);
  const seen = () => [
    screen.getByTestId('aeresliste-count-2026').props.numberOfLines,
    StyleSheet.flatten(screen.getByTestId('aeresliste-count-2026').parent?.props.style).flexDirection,
  ];
  expect(seen()).toEqual([1, 'row']);
  await setFontScale(1.35);
  expect(seen()).toEqual([undefined, 'column']);
});
