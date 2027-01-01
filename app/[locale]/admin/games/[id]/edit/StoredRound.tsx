'use client';

import { Fragment, useLayoutEffect, useRef, useState, type FormEvent, type MouseEvent, type ReactNode } from 'react';

type Fields = Map<string, { hidden: boolean; value: string }>;

/** What the form under `box` would send, per field. The overview has no form, and holds nothing. */
function fieldsUnder(box: HTMLElement | null): Fields {
  const fields: Fields = new Map();
  const form = box?.querySelector('form');
  if (!form) return fields;
  const data = new FormData(form);
  for (const el of form.querySelectorAll<HTMLInputElement>('input, select, textarea')) {
    if (!el.name) continue;
    const value = [...new Set(data.getAll(el.name))].join('\n');
    fields.set(el.name, { hidden: el.type === 'hidden' || fields.get(el.name)?.hidden === true, value });
  }
  return fields;
}

/**
 * Would the form send what it did at first? The wizard draws one step at a time and keeps every
 * choice in hidden fields, so a visible field that is only there on one of the steps says nothing.
 */
function sendsTheSame(first: Fields, now: Fields): boolean {
  return [...new Set([...first.keys(), ...now.keys()])].every((key) => {
    const a = first.get(key);
    const b = now.get(key);
    return a && b ? a.value === b.value : !(a ?? b)!.hidden;
  });
}

type Players = Record<string, string>;
const openedWith = (game: string, players: Players, ids = Object.keys(players)) => ({
  ids,
  key: JSON.stringify([game, ids.map((id) => players[id])]),
});

/**
 * Starts the edit form over when the round, or a player it opened with, has changed: Next keeps
 * the page alive, hidden. When a player has come to, it starts over only if nothing was chosen or
 * typed. Otherwise that stands, and a save leaves the new player be. The form's own save needs
 * nothing here: it redirects, and Next then mounts all of this again.
 */
export function StoredRound({ game, players, children }: { game: string; players: Players; children: ReactNode }) {
  const [opened, setOpened] = useState(() => openedWith(game, players));
  if (openedWith(game, players, opened.ids).key !== opened.key) setOpened(openedWith(game, players));

  const box = useRef<HTMLDivElement>(null);
  const first = useRef<{ key: string; fields: Fields; typed: boolean } | null>(null);
  // Runs on new players and when the page is shown again, before anything is seen.
  useLayoutEffect(() => {
    const fields = fieldsUnder(box.current);
    if (first.current?.key !== opened.key) first.current = { key: opened.key, fields, typed: false };
    if (Object.keys(players).every((id) => opened.ids.includes(id))) return;
    if (!first.current.typed && sendsTheSame(first.current.fields, fields)) setOpened(openedWith(game, players));
  }, [game, players, opened]);

  // A guest's name or an address is not sent before it is added, but it is typed. A search is not.
  // A tap on a guest from before fills the same fields (`EarlierGuests`).
  function onChange({ target }: FormEvent<HTMLDivElement>) {
    if (first.current && (target as HTMLInputElement).type !== 'search') first.current.typed = true;
  }

  function onClick({ target }: MouseEvent<HTMLDivElement>) {
    if (first.current && (target as HTMLElement).closest('[data-fills-form]')) first.current.typed = true;
  }

  return (
    <div ref={box} onChange={onChange} onClick={onClick} className="contents">
      <Fragment key={opened.key}>{children}</Fragment>
    </div>
  );
}
