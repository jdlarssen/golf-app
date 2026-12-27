'use client';

import { Fragment, useLayoutEffect, useRef, useState, type ReactNode } from 'react';

type Fields = Map<string, { hidden: boolean; value: string }>;

/** What the form under `box` holds, per field. The overview has no form, and holds nothing. */
function fieldsUnder(box: HTMLElement | null): Fields {
  const fields: Fields = new Map();
  const form = box?.querySelector('form');
  if (!form) return fields;
  const data = new FormData(form);
  for (const el of form.querySelectorAll<HTMLInputElement>('input, select, textarea')) {
    const key = el.name || el.id;
    const value = el.name ? [...new Set(data.getAll(el.name))].join('\n') : el.value;
    fields.set(key, { hidden: el.type === 'hidden' || fields.get(key)?.hidden === true, value });
  }
  return fields;
}

/**
 * Has nothing been chosen or typed? The wizard draws one step at a time and keeps every choice
 * in hidden fields, so a visible field that is only there on one of the steps says nothing.
 */
function untouched(first: Fields, now: Fields): boolean {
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
 * the page alive, hidden. When a player has come to, it starts over if nothing was typed, or if
 * the form has the player already (then it is the form's own save). Otherwise what was typed
 * stands, and a save leaves the new player be.
 */
export function StoredRound({ game, players, children }: { game: string; players: Players; children: ReactNode }) {
  const [opened, setOpened] = useState(() => openedWith(game, players));
  if (openedWith(game, players, opened.ids).key !== opened.key) setOpened(openedWith(game, players));

  const box = useRef<HTMLDivElement>(null);
  const first = useRef<{ key: string; fields: Fields } | null>(null);
  // Runs on new players and when the page is shown again, before anything is seen.
  useLayoutEffect(() => {
    const fields = fieldsUnder(box.current);
    if (first.current?.key !== opened.key) first.current = { key: opened.key, fields };
    const added = Object.keys(players).filter((id) => !opened.ids.includes(id));
    if (added.length === 0) return;
    const inForm = new Set([...fields.values()].flatMap((field) => field.value.split('\n')));
    if (untouched(first.current.fields, fields) || added.some((id) => inForm.has(id))) {
      setOpened(openedWith(game, players));
    }
  }, [game, players, opened]);

  return (
    <div ref={box} className="contents">
      <Fragment key={opened.key}>{children}</Fragment>
    </div>
  );
}
