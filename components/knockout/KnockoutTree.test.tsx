import { act, fireEvent, render, screen } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { KnockoutListSide } from '@/lib/knockout/listText';
import { treeLayout } from '@/lib/knockout/treeLayout';
import { KnockoutTree } from './KnockoutTree';
import { WIDE } from './wide';

// Type C (#3199): what the browser does with the tree. Where the cards are at every moment
// has its own suite (`treeFrame.test.ts`), and the names have `treeText.test.ts`.

let isWide = false;
let width = 390;
let answer: () => void;
/** What the browser says when the box has another size. */
const resize = (to = width) => {
  width = to;
  act(() => answer());
};
beforeEach(() => {
  isWide = false;
  width = 390;
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: () => void) {
        answer = callback;
      }
      observe() {}
      disconnect() {}
    },
  );
  vi.stubGlobal('matchMedia', () => ({ matches: isWide }));
  vi.spyOn(Element.prototype, 'clientWidth', 'get').mockImplementation(() => width);
});
afterEach(() => {
  vi.restoreAllMocks();
  document.documentElement.style.fontSize = '';
});

const player = (name: string, won = false): KnockoutListSide => ({ name, won, isPlayer: true });
const match = (key: string, a: KnockoutListSide, b: KnockoutListSide, result: string | null = null) => ({
  key,
  sides: [a, b] as [KnockoutListSide, KnockoutListSide],
  note: null,
  result,
  label: `${a.name} mot ${b.name}`,
});
const columns = [
  { key: 'qf', title: 'Kvartfinaler', matches: ['1', '2', '3', '4'].map((n) => match(`qf${n}`, player('Anna', true), player('Dina'), '2&1')) },
  { key: 'sf', title: 'Semifinaler', matches: ['1', '2'].map((n) => match(`sf${n}`, player('Anna'), player('Bo'), '1 opp')) },
  { key: 'f', title: 'Finale', matches: [match('f1', player('Anna'), { name: 'Anna eller vinneren av ball B', won: false, isPlayer: false })] },
];
const tree = <KnockoutTree columns={columns} label="Veien til finalen" wide={WIDE[8]} />;
const show = () => render(tree);
const dragBox = () => screen.getByTestId('knockout-tree-drag');
const card = (key: string) => screen.getByTestId(`knockout-tree-${key}`);
const drag = (scrollLeft: number) => fireEvent.scroll(dragBox(), { target: { scrollLeft } });

describe('KnockoutTree', () => {
  it('has both widths from the server, so a wide screen never shows the phone first', () => {
    document.body.innerHTML = renderToString(tree);
    const [phone, wide] = screen.getAllByTestId('knockout-tree-qf1').map((li) => li.closest('[class*="758px"]:not([data-testid])')!);
    expect(phone.className).toBe('min-[758px]:hidden');
    expect(wide.className).toBe('hidden min-[758px]:block');
    document.body.innerHTML = '';
  });

  it('knows the screen before anything is painted, without waiting for the browser to say it', () => {
    show();
    expect(screen.getAllByTestId('knockout-tree-qf1')).toHaveLength(1);
  });

  it('reads as a list per column, with every match as one sentence', () => {
    show();
    expect(screen.getAllByRole('heading').map((h) => h.textContent)).toEqual(['Kvartfinaler', 'Semifinaler', 'Finale']);
    expect(screen.getAllByRole('listitem')).toHaveLength(7);
    expect(card('qf1')).toHaveTextContent('Anna mot Dina');
  });

  it('presses the first column together when it is dragged, and rests at one column at a time', () => {
    show();
    const before = card('qf1').style.transform;
    drag(254);
    expect(card('qf1').style.transform).not.toBe(before);
    expect(card('qf1').style.transform).toContain('scale(0.5)');
    const { stops } = treeLayout({ counts: [4, 2, 1], viewWidth: 390, available: 450, textHeight: 40 });
    const rests = [...dragBox().querySelectorAll('i')].map((i) => parseFloat(i.style.left));
    expect(rests).toEqual(stops);
  });

  it('is drawn from where the box is, also when it was dragged before the page was ready', () => {
    vi.spyOn(Element.prototype, 'scrollLeft', 'get').mockReturnValue(254);
    show();
    expect(card('qf1').style.transform).toContain('scale(0.5)');
  });

  it('is at the first column again after the phone was turned to a wide screen and back', () => {
    show();
    const before = card('qf1').style.transform;
    drag(254);
    isWide = true;
    resize(844);
    isWide = false;
    resize(390);
    expect(dragBox().scrollLeft).toBe(0);
    expect(card('qf1').style.transform).toBe(before);
  });

  it('can be dragged with the keyboard, and says what it is', () => {
    show();
    // The box fills a wrapper that clips, so the ring is drawn on the inside of it.
    expect(dragBox().closest('[data-focus-inset]')).not.toBeNull();
    expect(screen.getByRole('region', { name: 'Veien til finalen' })).toHaveAttribute('tabindex', '0');
  });

  it('follows a mouse that is held down', () => {
    show();
    const box = dragBox();
    box.setPointerCapture = vi.fn();
    const mouse = { pointerType: 'mouse', button: 0, buttons: 1, pointerId: 1 };
    fireEvent.pointerMove(box, { ...mouse, clientX: 200 });
    expect(box.scrollLeft).toBe(0);
    fireEvent.pointerDown(box, { ...mouse, clientX: 300 });
    fireEvent.pointerMove(box, { ...mouse, clientX: 200 });
    expect(box.scrollLeft).toBe(100);
    fireEvent.pointerUp(box, mouse);
    fireEvent.pointerMove(box, { ...mouse, clientX: 100 });
    expect(box.scrollLeft).toBe(100);
  });

  it('lets go when the button came up outside the page, and leaves the menu of the mouse alone', () => {
    show();
    const box = dragBox();
    box.setPointerCapture = vi.fn();
    const mouse = { pointerType: 'mouse', button: 0, buttons: 1, pointerId: 1 };
    fireEvent.pointerDown(box, { ...mouse, clientX: 300 });
    fireEvent.pointerMove(box, { ...mouse, buttons: 0, clientX: 200 });
    fireEvent.pointerMove(box, { ...mouse, clientX: 150 });
    expect(box.scrollLeft).toBe(0);
    // Control and a click is the right button on a Mac.
    fireEvent.pointerDown(box, { ...mouse, ctrlKey: true, clientX: 300 });
    fireEvent.pointerMove(box, { ...mouse, clientX: 200 });
    expect(box.scrollLeft).toBe(0);
  });

  it('stands still, whole and unpressed, where it has room', () => {
    isWide = true;
    width = 758;
    show();
    expect(screen.queryByTestId('knockout-tree-drag')).toBeNull();
    expect(card('qf1').style.height).toBe('64px');
    expect(card('qf1').style.transform).toContain('scale(1)');
  });

  it('measures again when the phone is turned, and not when the bars of the browser come and go', () => {
    window.innerHeight = 800;
    show();
    const { height } = card('qf1').style;
    window.innerHeight = 380;
    resize(390);
    expect(card('qf1').style.height).toBe(height);
    resize(700);
    expect(card('qf1').style.height).not.toBe(height);
  });

  it('measures again when the text gets larger', () => {
    show();
    const { height } = card('qf1').style;
    document.documentElement.style.fontSize = '32px';
    resize();
    expect(parseFloat(card('qf1').style.height)).toBeGreaterThan(parseFloat(height));
  });

  it.each([320, 360, 375, 390, 430])('with twice the text size «Semifinaler» stops before «Finale» at %s px', (to) => {
    width = to;
    document.documentElement.style.fontSize = '32px';
    show();
    drag(1000);
    const [, semi, final] = screen.getAllByRole('heading');
    const left = (h: HTMLElement) => parseFloat(/translateX\(([\d.-]+)px/.exec(h.style.transform)![1]);
    // 12 px at normal size, and «Semifinaler» is 5.5 times as wide as its size in Inter 600.
    const [, rem, most] = /(?:^| )text-\[min\(([\d.]+)rem,([\d.]+)px\)\]/.exec(semi.className) ?? [null, '0.75', 'Infinity'];
    expect(parseFloat(rem) * 16).toBe(12);
    expect(left(semi) + 5.5 * Math.min(parseFloat(rem) * 32, parseFloat(most))).toBeLessThan(left(final));
  });

  describe('the result and the names', () => {
    const at = (px: number, tree: () => void = show) => {
      window.innerHeight = 1200;
      document.documentElement.style.fontSize = `${px}px`;
      tree();
    };
    /** The result and the names stand in one column of their own inside the card. */
    const isUnder = () => {
      const both = screen.getAllByText('2&1').find((el) => card('qf1').contains(el))!.parentElement!.parentElement!;
      return both !== card('qf1') && both.className.includes('flex-col') && both.textContent === 'AnnaDina2&1';
    };
    const height = () => parseFloat(card('qf1').style.height);

    it.each([14, 16, 19])('text %s px: side by side, and the card is as before', (px) => {
      at(px);
      expect(isUnder()).toBe(false);
      expect(height()).toBe(64);
    });

    it.each([20, 24, 32])('text %s px: the result stands under, and every card has room for three lines', (px) => {
      at(px);
      expect(isUnder()).toBe(true);
      for (const key of ['qf1', 'sf1', 'f1']) expect(parseFloat(card(key).style.height)).toBeGreaterThanOrEqual(3.75 * px + 2);
    });

    it('needs no third line before there is a result', () => {
      const waiting = columns.map((column) => ({ ...column, matches: column.matches.map((m) => ({ ...m, result: null })) }));
      at(32, () => render(<KnockoutTree columns={waiting} label="Veien til finalen" wide={WIDE[8]} />));
      expect(height()).toBeLessThan(3.75 * 32);
    });
  });
});

describe('WIDE', () => {
  it.each([
    [8, [4, 2, 1]],
    [16, [8, 4, 2, 1]],
  ] as const)('is as wide as the tree for %i', (size, counts) => {
    const { from, ...classes } = WIDE[size];
    expect(treeLayout({ counts, viewWidth: 390, available: Infinity, textHeight: 40 }).width).toBe(from);
    for (const name of Object.values(classes)) expect(name).toMatch(new RegExp(`^min-\\[${from}px\\]:`));
    expect(classes.page).toBe(`min-[${from}px]:max-w-[${from}px]`);
  });
});
