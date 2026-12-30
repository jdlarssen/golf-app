import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { KnockoutListSide } from '@/lib/knockout/listText';
import { treeLayout } from '@/lib/knockout/treeLayout';
import { KnockoutTree } from './KnockoutTree';
import { WIDE } from './wide';

// Type C (#3199): what the browser does with the tree. Where the cards are at every moment
// has its own suite (`treeFrame.test.ts`), and the names have `treeText.test.ts`.

let resize: (width: number) => void;
let isWide = false;
beforeEach(() => {
  isWide = false;
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(answer: (entries: { contentRect: { width: number } }[]) => void) {
        resize = (width) => act(() => answer([{ contentRect: { width } }]));
      }
      observe() {}
      disconnect() {}
    },
  );
  vi.stubGlobal('matchMedia', () => ({ matches: isWide }));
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
const draw = () => render(<KnockoutTree columns={columns} label="Veien til finalen" wide={WIDE[8]} />);
/** As it is once the page has measured itself. */
const show = (width = 390) => {
  draw();
  resize(width);
};
const card = (key: string) => screen.getByTestId(`knockout-tree-${key}`);
const drag = (scrollLeft: number) => fireEvent.scroll(screen.getByTestId('knockout-tree-drag'), { target: { scrollLeft } });

describe('KnockoutTree', () => {
  it('has both widths from the server, so a wide screen never shows the phone first', () => {
    draw();
    const [phone, wide] = screen.getAllByTestId('knockout-tree-qf1').map((li) => li.closest('[class*="758px"]:not([data-testid])')!);
    expect(phone.className).toBe('min-[758px]:hidden');
    expect(wide.className).toBe('hidden min-[758px]:block');
    resize(390);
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
    const rests = [...screen.getByTestId('knockout-tree-drag').querySelectorAll('i')].map((i) => parseFloat(i.style.left));
    expect(rests).toEqual(stops);
  });

  it('can be dragged with the keyboard, and says what it is', () => {
    show();
    expect(screen.getByRole('region', { name: 'Veien til finalen' })).toHaveAttribute('tabindex', '0');
  });

  it('follows a mouse that is held down', () => {
    show();
    const box = screen.getByTestId('knockout-tree-drag');
    box.setPointerCapture = vi.fn();
    const mouse = { pointerType: 'mouse', button: 0, pointerId: 1 };
    fireEvent.pointerMove(box, { ...mouse, clientX: 200 });
    expect(box.scrollLeft).toBe(0);
    fireEvent.pointerDown(box, { ...mouse, clientX: 300 });
    fireEvent.pointerMove(box, { ...mouse, clientX: 200 });
    expect(box.scrollLeft).toBe(100);
    fireEvent.pointerUp(box, mouse);
    fireEvent.pointerMove(box, { ...mouse, clientX: 100 });
    expect(box.scrollLeft).toBe(100);
  });

  it('stands still, whole and unpressed, where it has room', () => {
    isWide = true;
    show(758);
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
