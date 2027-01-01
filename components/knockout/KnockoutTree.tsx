'use client';

import { useEffectEvent, useLayoutEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import type { KnockoutListSide } from '@/lib/knockout/listText';
import { treeLayout, treeRoom } from '@/lib/knockout/treeLayout';
import type { KnockoutTreeColumn, KnockoutTreeMatch } from '@/lib/knockout/treeText';
import { treeFrame, type TreeFrame } from './treeFrame';
import type { Wide } from './wide';

// The way to the final (#3199), as in the moving sketch: on a phone the column at the left
// edge is pressed together while the tree is dragged, so every match in it is seen without
// scrolling down. Where the whole tree has room it stands still.
//
// The cards are drawn from how far the empty box on top of them is scrolled. That way they
// all move in the same frame, and the browser does the dragging and the stopping.

type Column = Pick<KnockoutTreeColumn, 'key' | 'title'> & {
  matches: Pick<KnockoutTreeMatch, 'key' | 'sides' | 'note' | 'result' | 'label'>[];
};

type Screen = { viewWidth: number; room: number; rem: number; isWide: boolean };
/** What the server draws, before anybody knows the screen: a common phone, and a wide screen. */
const PHONE: Screen = { viewWidth: 390, room: 450, rem: 16, isWide: false };
const WIDE_SCREEN: Screen = { ...PHONE, isWide: true };
/** The column names, and the bottom navigation with the air above it. In rem. */
const BELOW = 1.375 + 5;
/** «vinneren av ball C eller D» has room at 15 px. «Anna eller vinneren av ball B» is longer. */
const LONG_NAME = 26;
/** With larger text than this the result stands under the names, as in the app. Beside them it cuts them. */
const STACK_FROM = 1.2;
/** `text-xs`, and never above 1.6 times that, as in the app: «Semifinaler» stands over a narrow card beside «Finale». */
const HEAD = 'text-[min(0.75rem,19.2px)]/[calc(1/0.75)]';
/** As wide as a result can be. */
const RESULT = 110;

type TreeProps = { columns: Column[]; label: string; wide: Wide };

export function KnockoutTree({ columns, label, wide }: TreeProps) {
  const root = useRef<HTMLDivElement>(null);
  const [screen, setScreen] = useState<Screen | null>(null);

  const measure = useEffectEvent(() => {
    const viewWidth = root.current!.clientWidth;
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || PHONE.rem;
    // The browser's own bars come and go while the page scrolls. Only a new width or another
    // text size measures again.
    if (viewWidth === screen?.viewWidth && rem === screen.rem) return;
    setScreen({
      viewWidth,
      room: window.innerHeight - (root.current!.getBoundingClientRect().top + window.scrollY) - BELOW * rem,
      rem,
      isWide: window.matchMedia(`(min-width: ${wide.from}px)`).matches,
    });
  });
  useLayoutEffect(() => {
    // The first time before the browser paints. The observer answers later than that.
    measure();
    const observer = new ResizeObserver(() => measure());
    observer.observe(root.current!);
    return () => observer.disconnect();
  }, []);

  const tree = { columns, label, wide };
  return (
    <div ref={root} data-testid="knockout-tree" data-focus-inset className={`mt-3.5 ${wide.tree}`}>
      {/* The server draws both, and the browser shows the one that fits. A wide screen never sees the phone's tree first. */}
      {screen?.isWide ? null : (
        <div className={wide.hidden}>
          <Tree {...tree} screen={screen ?? PHONE} />
        </div>
      )}
      {screen && !screen.isWide ? null : (
        <div className={`hidden ${wide.shown}`}>
          <Tree {...tree} screen={screen ?? WIDE_SCREEN} />
        </div>
      )}
    </div>
  );
}

function Tree({ columns, label, wide, screen }: TreeProps & { screen: Screen }) {
  const [offset, setOffset] = useState(0);
  const { isWide } = screen;
  const counts = columns.map((column) => column.matches.length).join(' ');
  // Every card is as high as the others, so one result under the names gives them all a third line.
  const stacked = screen.rem / PHONE.rem > STACK_FROM && columns.some((column) => column.matches.some((match) => match.result));
  const textHeight = (stacked ? 3.75 : 2.5) * screen.rem;
  const layout = useMemo(() => {
    const each = counts.split(' ').map(Number);
    return treeLayout({
      counts: each,
      viewWidth: screen.viewWidth,
      available: isWide ? Infinity : treeRoom(screen.room, each[0]),
      textHeight,
    });
  }, [counts, screen, isWide, textHeight]);
  const frame = treeFrame(layout, isWide ? 0 : offset);
  // The air between the names in the sketch, by how high the card is. Large text takes it.
  const { cardHeight } = layout;
  const gap = Math.min(cardHeight >= 62 ? 8 : cardHeight >= 58 ? 4 : 0, cardHeight - 4 - textHeight);
  const mask = isWide
    ? undefined
    : `linear-gradient(to right,transparent,#000 ${frame.fade.left}px,#000 calc(100% - ${frame.fade.right}px),transparent)`;

  return (
    <div className={`relative ${isWide ? 'overflow-x-auto' : 'overflow-clip'}`}>
      <div style={{ maskImage: mask, WebkitMaskImage: mask }}>
        <div
          className="relative"
          style={{ width: isWide ? layout.width : '100%', transform: isWide ? undefined : `translateX(${-offset}px)` }}
        >
          <div className={`h-[1.375rem] ${wide.heads}`} />
          <div style={{ height: layout.height }} className="relative">
            <svg aria-hidden="true" className="absolute left-0 top-0 size-px overflow-visible" fill="none" strokeWidth={2}>
              {frame.lines.map((line, i) => (
                <path key={i} d={line} className="stroke-field-border" />
              ))}
            </svg>
          </div>
          {columns.map((column, c) => (
            <section key={column.key} className="absolute inset-x-0 top-0">
              <h2
                className={`h-[1.375rem] ${wide.heads} w-max ${HEAD} font-semibold text-muted`}
                style={{ transform: `translateX(${frame.columns[c].left}px)` }}
              >
                {column.title}
              </h2>
              <ul className="relative">
                {column.matches.map((match, i) => (
                  <MatchCard key={match.key} match={match} column={frame.columns[c]} card={i} height={cardHeight} gap={gap} stacked={stacked} />
                ))}
              </ul>
            </section>
          ))}
        </div>
      </div>
      {isWide ? null : <DragBox label={label} stops={layout.stops} viewWidth={screen.viewWidth} onScroll={setOffset} />}
    </div>
  );
}

/** Empty, and on top of the tree: what the finger moves. It rests at one column at a time. */
function DragBox({
  label,
  stops,
  viewWidth,
  onScroll,
}: {
  label: string;
  stops: number[];
  viewWidth: number;
  onScroll: (offset: number) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  // It can have been dragged before the page was ready to hear it.
  const readStart = useEffectEvent(() => onScroll(box.current!.scrollLeft));
  useLayoutEffect(() => readStart(), []);
  // A mouse has no finger to drag with, so holding the button down and pulling does the same.
  const [heldAt, setHeldAt] = useState<number | null>(null);
  const hold = (e: PointerEvent<HTMLDivElement>) => {
    // Control and a click opens the menu on a Mac.
    if (e.pointerType !== 'mouse' || e.button !== 0 || e.ctrlKey) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setHeldAt(e.clientX + e.currentTarget.scrollLeft);
  };
  return (
    <div
      ref={box}
      role="region"
      aria-label={label}
      tabIndex={0}
      data-testid="knockout-tree-drag"
      onScroll={(e) => onScroll(e.currentTarget.scrollLeft)}
      onPointerDown={hold}
      onPointerMove={(e) => {
        if (heldAt === null) return;
        // The button can come up where the page does not hear it.
        if (e.buttons === 0) setHeldAt(null);
        else e.currentTarget.scrollLeft = heldAt - e.clientX;
      }}
      onPointerUp={() => setHeldAt(null)}
      onPointerCancel={() => setHeldAt(null)}
      className={`absolute inset-0 select-none overflow-x-auto overflow-y-hidden overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ${heldAt === null ? 'cursor-grab snap-x snap-mandatory' : 'cursor-grabbing'}`}
    >
      <div className="h-px" style={{ width: stops[stops.length - 1] + viewWidth }} />
      {stops.map((stop) => (
        <i key={stop} className="absolute top-0 size-px snap-start snap-always" style={{ left: stop }} />
      ))}
    </div>
  );
}

function MatchCard({
  match,
  column: { right, width, scale, y, room },
  card,
  height,
  gap,
  stacked,
}: {
  match: Column['matches'][number];
  column: TreeFrame['columns'][number];
  card: number;
  height: number;
  gap: number;
  /** The result stands under the names, not beside them. */
  stacked: boolean;
}) {
  const { sides, note, result, label } = match;
  // In the narrow card beside the final the result gives way. Under the names it keeps its line, so they stand still.
  const both = (
    <>
      <span aria-hidden="true" className={`flex min-w-0 flex-col ${stacked ? '' : 'flex-1'}`} style={{ gap }}>
        {sides ? sides.map((side, i) => <Name key={i} side={side} />) : <span className="truncate text-muted">{note}</span>}
      </span>
      {result && (stacked || room > 0) ? (
        <span
          aria-hidden="true"
          className="flex flex-col overflow-hidden whitespace-nowrap font-serif text-[1.0625rem]/[1.25rem] font-medium tabular-nums text-primary"
          style={{ gap, maxWidth: room < 1 ? RESULT * room : undefined, opacity: room }}
        >
          <span className={stacked ? undefined : 'ml-2'}>{result}</span>
          {stacked ? null : <span>&nbsp;</span>}
        </span>
      ) : null}
    </>
  );
  return (
    <li
      data-testid={`knockout-tree-${match.key}`}
      className="absolute left-0 top-0 flex origin-right items-center rounded-[14px] border border-border bg-surface px-3 text-[0.9375rem]/[1.25rem]"
      style={{ width, height, transform: `translate(${right - width}px, ${y[card] - height / 2}px) scale(${scale})` }}
    >
      <span className="sr-only">{label}</span>
      {stacked ? <span className="flex min-w-0 flex-1 flex-col">{both}</span> : both}
    </li>
  );
}

function Name({ side: { name, won, isPlayer } }: { side: KnockoutListSide }) {
  const tone = isPlayer ? 'text-text' : 'text-muted';
  const size = !isPlayer && name.length > LONG_NAME ? 'text-[0.8125rem]/[1.25rem]' : '';
  return <span className={`truncate ${tone} ${size} ${won ? 'font-semibold' : ''}`}>{name}</span>;
}
