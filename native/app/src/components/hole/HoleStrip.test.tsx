// #2385: den ene render-testen (Type C) for hullstripa. Den låser det som
// bare kan sees her: ni hull i halvdelen du står i, brikken som bytter til de
// andre ni, skjermleserens tekst per hull, og at et trykk gir hullet videre.
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { AccessibilityInfo, ScrollView, StyleSheet } from 'react-native';
import source from '../../../../../messages/no.json';
import { CHIP_SLOP, HoleStrip, STRIP_EDGE, STRIP_GAP, STRIP_LABELS } from './HoleStrip';

const ALL_HOLES = Array.from({ length: 18 }, (_, i) => i + 1);

describe('HoleStrip', () => {
  it('bruker webbens skjermleser-tekster ordrett', () => {
    const web = source.holes.entry;
    expect(STRIP_LABELS).toEqual({
      plain: web.hullAriaLabel,
      done: web.hullAriaLabelDone,
      missing: web.hullAriaLabelMissing,
    });
  });

  it('viser halvdelen du står i, bytter halvdel med brikken, og går til hullet du trykker på', async () => {
    const onGo = jest.fn();
    await render(<HoleStrip holeNumber={7} holes={ALL_HOLES} filled={[1, 2, 3]} onGo={onGo} />);
    const current = screen.getByTestId('hole-strip-7');

    expect(screen.getByTestId('hole-strip-9')).toBeTruthy();
    expect(screen.queryByTestId('hole-strip-10')).toBeNull();
    expect(current).toBeSelected();
    expect(screen.getByLabelText('Hull 2 – score ført')).toBeTruthy();
    expect(screen.getByLabelText('Hull 5 – mangler score')).toBeTruthy();
    expect(screen.getByLabelText('Hull 8')).toBeTruthy();

    await fireEvent.press(screen.getByLabelText('Vis hull 10–18'));
    expect(screen.getByTestId('hole-strip-18')).toBeTruthy();
    expect(screen.queryByTestId('hole-strip-9')).toBeNull();
    expect(screen.getByLabelText('Vis hull 1–9')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('hole-strip-12'));
    expect(onGo).toHaveBeenCalledWith(12);
  });

  // #3174: «mangler score» er hullene gruppa har gått forbi, ikke de med lavere nummer.
  it('gruppa går fra hull 10: et tomt hull bak deg mangler score, og hull 1–9 gjør det ikke', async () => {
    const order = [...ALL_HOLES.slice(9), ...ALL_HOLES.slice(0, 9)];
    await render(<HoleStrip holeNumber={12} holes={ALL_HOLES} order={order} filled={[10]} onGo={jest.fn()} />);
    expect(screen.getByLabelText('Hull 11 – mangler score')).toBeTruthy();
    expect(screen.getByLabelText('Hull 13')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Vis hull 1–9'));
    expect(screen.getByLabelText('Hull 1')).toBeTruthy();
    expect(screen.queryByLabelText(/^Hull [1-9] – mangler score$/)).toBeNull();
  });

  it('har ingen brikke når spillet bare har andre halvdel (#2752)', async () => {
    await render(<HoleStrip holeNumber={12} holes={ALL_HOLES.slice(9)} filled={[]} onGo={jest.fn()} />);

    expect(screen.getByTestId('hole-strip-10')).toBeTruthy();
    expect(screen.getByTestId('hole-strip-18')).toBeTruthy();
    expect(screen.queryByTestId('hole-strip-9')).toBeNull();
    expect(screen.queryByTestId('hole-strip-other-half')).toBeNull();
  });

  // #3042 K7-1: regelen selv er Type A (`holeStripLayout.test.ts`). Her låses
  // bare at stripa måler bredden og teksten og bruker svaret: én linje på 440 pt,
  // to på 393 pt, og på 375 pt et smalere mellomrom som trykkflatene følger.
  it('setter brikka på én linje der den får plass, og lar trykkflatene følge mellomrommet', async () => {
    await render(<HoleStrip holeNumber={7} holes={ALL_HOLES} filled={[]} onGo={jest.fn()} />);
    const layout = (id: string, width: number) =>
      fireEvent(screen.getByTestId(id, { includeHiddenElements: true }), 'layout', {
        nativeEvent: { layout: { x: 0, y: 0, width, height: 20 } },
      });
    const chipText = () => screen.getByTestId('hole-strip-other-half-text').props.children;
    // Før noe er målt: to linjer, som før.
    expect(chipText()).toBe('10–\n18');
    // De usynlige måletekstene ligger over hull 1 og må ikke ta trykket.
    const probe = screen.getByTestId('hole-strip-measure-10-1', { includeHiddenElements: true });
    expect(probe.parent?.props.pointerEvents).toBe('none');

    await layout('hole-strip-measure-10-1', 28.2);
    await layout('hole-strip-measure-10-2', 16.9);
    await layout('hole-strip', 440);
    expect(chipText()).toBe('10–18');

    // 393: én linje når mellomrommene gir etter til 2,5 pt (K7-1, kontrakten #3042).
    await layout('hole-strip', 393);
    expect(chipText()).toBe('10–18');
    expect(StyleSheet.flatten(screen.getByTestId('hole-strip-row-1').props.style).gap).toBe(2.5);

    await layout('hole-strip', 375);
    expect(chipText()).toBe('10–\n18');
    const gap = StyleSheet.flatten(screen.getByTestId('hole-strip-row-1').props.style).gap as number;
    expect(gap).toBe(2);
    const slop = (n: number) => screen.getByTestId(`hole-strip-${n}`).props.hitSlop;
    expect(slop(3).right + slop(4).left).toBe(gap);
    expect(slop(9).right + screen.getByTestId('hole-strip-other-half').props.hitSlop.left).toBe(gap + 2);
  });

  // #3042 K9-2: `HoleView` is keyed by the hole, so the strip mounts anew on every
  // hole change. With the last measurements as start values, the first frame
  // already has the pager and the chip on one line: no jump from two lines to one.
  it('starter fra forrige måling: rullbar rad og brikka på én linje i første bilde', async () => {
    const last = { width: 393, measured: { '1–9': 20.4, '1–\n9': 12.1 } };
    await render(<HoleStrip holeNumber={12} holes={ALL_HOLES} filled={[]} onGo={jest.fn()} initialMeasure={last} />);
    expect(screen.getByTestId('hole-strip-pager').props.contentOffset).toEqual({ x: 393, y: 0 });
    expect(screen.getByTestId('hole-strip-other-half-text').props.children).toBe('1–9');
  });

  // #3042 funn 2: halvdelene er to sider i en rullerad. Rulling er det samme
  // som et drag (simulatoren ruller raden uten finger). Regelen for hvilken side
  // som vises er Type A (`holeStripLayout.test.ts`).
  describe('dra sidelengs (#3042 funn 2)', () => {
    const scrollTo = jest.fn();
    beforeEach(() => {
      scrollTo.mockClear();
      jest.spyOn(ScrollView.prototype, 'scrollTo').mockImplementation(scrollTo);
    });
    afterEach(() => jest.restoreAllMocks());

    const open = async (holeNumber: number, reduceMotion = false) => {
      jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(reduceMotion);
      await render(<HoleStrip holeNumber={holeNumber} holes={ALL_HOLES} filled={[]} onGo={jest.fn()} />);
      await fireEvent(screen.getByTestId('hole-strip'), 'layout', {
        nativeEvent: { layout: { x: 0, y: 0, width: 393, height: 50 } },
      });
    };
    const scroll = (x: number) =>
      fireEvent.scroll(screen.getByTestId('hole-strip-pager'), {
        nativeEvent: { contentOffset: { x, y: 0 }, contentSize: { width: 786, height: 50 }, layoutMeasurement: { width: 393, height: 50 } },
      });

    it('åpner på halvdelen du står i, og viser den andre når raden rulles', async () => {
      await open(14);
      const pager = screen.getByTestId('hole-strip-pager');
      expect(pager.props.pagingEnabled).toBe(true);
      expect(pager.props.scrollEnabled).toBe(true);
      expect(pager.props.contentOffset).toEqual({ x: 393, y: 0 });
      expect(screen.getByTestId('hole-strip-14')).toBeTruthy();
      expect(screen.queryByTestId('hole-strip-3')).toBeNull();

      await scroll(0);
      expect(screen.getByTestId('hole-strip-3')).toBeTruthy();
      expect(screen.queryByTestId('hole-strip-14')).toBeNull();
      expect(screen.getByLabelText('Vis hull 10–18')).toBeTruthy();
    });

    it('lar brikka gli til den andre siden', async () => {
      await open(3);
      await fireEvent.press(screen.getByLabelText('Vis hull 10–18'));
      expect(scrollTo).toHaveBeenLastCalledWith({ x: 393, y: 0, animated: true });
      expect(screen.getByTestId('hole-strip-12')).toBeTruthy();
    });

    it('glir ikke med redusert bevegelse: raden rulles ikke med fingeren, og brikka bytter med en gang', async () => {
      await open(3, true);
      await waitFor(() => expect(screen.getByTestId('hole-strip-pager').props.scrollEnabled).toBe(false));
      await fireEvent.press(screen.getByLabelText('Vis hull 10–18'));
      expect(scrollTo).toHaveBeenLastCalledWith({ x: 393, y: 0, animated: false });
    });

    it('har ingen rullerad i et spill på 9 hull', async () => {
      await render(<HoleStrip holeNumber={3} holes={ALL_HOLES.slice(0, 9)} filled={[]} onGo={jest.fn()} />);
      await fireEvent(screen.getByTestId('hole-strip'), 'layout', {
        nativeEvent: { layout: { x: 0, y: 0, width: 393, height: 50 } },
      });
      expect(screen.queryByTestId('hole-strip-pager')).toBeNull();
      expect(screen.queryByTestId('hole-strip-other-half')).toBeNull();
    });
  });

  // #2928: trykkflatene møtes. Hvert hull får halve mellomrommet på hver side,
  // det første går ut til kanten, og det siste før brikka overlater luften til
  // brikkas egen utvidelse. Ingenting som tegnes endres (stilen er den samme).
  describe('trykkflaten mellom hullene (#2928)', () => {
    const slopOf = (n: number) => screen.getByTestId(`hole-strip-${n}`).props.hitSlop;

    it('lar nabohullene møtes uten overlapp, fra kanten til brikka', async () => {
      await render(<HoleStrip holeNumber={7} holes={ALL_HOLES} filled={[]} onGo={jest.fn()} />);
      const shown = ALL_HOLES.slice(0, 9);
      expect(slopOf(1).left).toBe(STRIP_EDGE);
      for (let i = 0; i < shown.length - 1; i++) {
        expect(slopOf(shown[i]).right + slopOf(shown[i + 1]).left).toBe(STRIP_GAP);
      }
      // Luften mellom hull 9 og brikka er mellomrommet pluss brikkas marg, og
      // brikka dekker alt selv.
      const chip = screen.getByTestId('hole-strip-other-half');
      const chipMargin = StyleSheet.flatten(chip.props.style).marginLeft as number;
      expect(slopOf(9).right + chip.props.hitSlop.left).toBe(STRIP_GAP + chipMargin);
      expect(slopOf(9).right).toBe(0);
      expect(chip.props.hitSlop).toEqual(CHIP_SLOP);
    });

    it('gjør det samme på andre halvdel', async () => {
      await render(<HoleStrip holeNumber={14} holes={ALL_HOLES} filled={[]} onGo={jest.fn()} />);
      expect(slopOf(10).left).toBe(STRIP_EDGE);
      for (let n = 10; n < 18; n++) {
        expect(slopOf(n).right + slopOf(n + 1).left).toBe(STRIP_GAP);
      }
      expect(slopOf(18).right).toBe(0);
    });

    it('uten brikke går det siste hullet ut til kanten', async () => {
      await render(<HoleStrip holeNumber={12} holes={ALL_HOLES.slice(9)} filled={[]} onGo={jest.fn()} />);
      expect(slopOf(10).left).toBe(STRIP_EDGE);
      expect(slopOf(18).right).toBe(STRIP_EDGE);
    });

    it('endrer ikke det som tegnes: 34 pt brede flater og 22 × 30 piller', async () => {
      await render(<HoleStrip holeNumber={7} holes={ALL_HOLES} filled={[]} onGo={jest.fn()} />);
      expect(StyleSheet.flatten(screen.getByTestId('hole-strip-3').props.style)).toMatchObject({ width: 34, height: 44 });
      expect(StyleSheet.flatten(screen.getByTestId('hole-strip-3-pill').props.style)).toMatchObject({ width: 22, height: 30 });
    });
  });
});
