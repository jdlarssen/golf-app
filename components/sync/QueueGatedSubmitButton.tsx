'use client';

import { useRef, useSyncExternalStore, type ComponentProps, type MouseEvent } from 'react';
import { useTranslations } from 'next-intl';
import { SubmitButton } from '@/components/ui/SubmitButton';
import {
  countHeld,
  getQueueLockSnapshot,
  getServerQueueLockSnapshot,
  holdQueueLock,
  readQueueNow,
  subscribeQueueLock,
  type QueueLockScope,
} from './queueLockStore';

export type { QueueLockScope };

/**
 * K11-2b (#3042): the gate in front of a web action that locks cards —
 * finishing a round or a cup, withdrawing a player. Once a card is locked, the
 * server refuses the strokes still in this browser's queue, and they are lost.
 * The action is held until the queue is read and nothing it locks is waiting,
 * as «Lever scorekort» is (`SubmitForm`). The page-wide part (engine, live
 * query, drain) is `queueLockStore`; this hook applies the rule for one scope.
 *
 * `onClick` goes on the submit button. It reads the queue once more before the
 * form submits, like the app's `confirmClear`: the click is stopped, and the
 * form is submitted again only when nothing in the scope waits. Enter in a
 * field clicks the form's default button too, so it takes the same way.
 *
 * `state` is for tests: `unread` until the queue is read, then `waiting` or
 * `clear`. The server HTML is disabled before the queue is read, so «disabled»
 * alone says nothing.
 */
export function useQueueLockGate(scope: QueueLockScope): {
  blocked: boolean;
  syncing: boolean;
  state: 'unread' | 'waiting' | 'clear';
  onClick: (event: MouseEvent<HTMLButtonElement>) => void;
} {
  const snapshot = useSyncExternalStore(
    subscribeQueueLock,
    getQueueLockSnapshot,
    getServerQueueLockSnapshot,
  );
  const waiting = snapshot.read ? countHeld(snapshot, scope) : undefined;
  const syncing = waiting !== undefined && waiting > 0;

  // The tap being checked; a second tap meanwhile does nothing.
  const checking = useRef(false);
  const onClick = (event: MouseEvent<HTMLButtonElement>) => {
    const button = event.currentTarget;
    const form = button.form;
    if (!form) return;
    event.preventDefault();
    if (checking.current) return;
    checking.current = true;
    void readQueueNow()
      .then((fresh) => {
        // The queue could not be read: no call, and every gate holds until
        // the store has read it again.
        if (fresh == null) holdQueueLock();
        else if (countHeld(fresh, scope) === 0) form.requestSubmit(button);
      })
      .finally(() => {
        checking.current = false;
      });
  };

  return {
    blocked: waiting === undefined || syncing,
    syncing,
    state: waiting === undefined ? 'unread' : syncing ? 'waiting' : 'clear',
    onClick,
  };
}

/** `SubmitButton` behind `useQueueLockGate`, with «Lagrer slag …» while it waits. */
export function QueueGatedSubmitButton({
  gameIds,
  playerId,
  disabled,
  children,
  ...props
}: ComponentProps<typeof SubmitButton> & QueueLockScope) {
  const t = useTranslations('game.submit');
  const { blocked, syncing, state, onClick } = useQueueLockGate({ gameIds, playerId });
  return (
    <SubmitButton
      {...props}
      disabled={disabled || blocked}
      data-queue-gate={state}
      onClick={onClick}
    >
      {syncing ? t('syncingPending') : children}
    </SubmitButton>
  );
}
