'use client';

import { useTranslations } from 'next-intl';
import type { ConflictRecord } from '@/lib/sync/db';
import { isOwnRecord, lostCards } from '@/lib/sync/conflictGroups';
import type { SyncPerson } from '@/lib/sync/refusedStrokes';

/** «Hull 5: du førte 6. Kortet har 4.» or, for a number that was replaced, «Nå står det 4.» */
function useLostLine(people: readonly SyncPerson[]) {
  const t = useTranslations('SyncBanner');
  const nameOf = (userId: string) => people.find((p) => p.userId === userId)?.name;
  const typed = ({ localStrokes }: ConflictRecord) =>
    localStrokes == null ? t('lostTypedCleared') : t('lostTyped', { strokes: localStrokes });
  const card = (record: ConflictRecord) =>
    t('lostLine', {
      hole: record.holeNumber,
      typed: typed(record),
      now: record.serverStrokes == null ? t('lostCardEmpty') : t('lostCardHas', { strokes: record.serverStrokes }),
    });
  const replaced = (record: ConflictRecord) => {
    const line = {
      hole: record.holeNumber,
      typed: typed(record),
      now: record.serverStrokes == null ? t('lostNowEmpty') : t('lostNowHas', { strokes: record.serverStrokes }),
    };
    return isOwnRecord(record)
      ? t('lostLine', line)
      : t('lostLineFor', { ...line, name: nameOf(record.userId) || t('lostUnknownName') });
  };
  return { t, nameOf, card, replaced };
}

/** The team had delivered the shared ball: the numbers without a name, since the row is one player's and the card the team's. */
export function TeamLostStrokes({ records }: { records: readonly ConflictRecord[] }) {
  const { t, card } = useLostLine([]);
  return (
    <div className="space-y-2 text-sm leading-tight">
      <ul className="space-y-1 text-text tabular-nums">
        {records.map((record) => (
          <li key={record.id}>{card(record)}</li>
        ))}
      </ul>
      <p className="text-muted">{t('conflictTeamDeliveredHint')}</p>
    </div>
  );
}

/** The strokes the card did not take, in the round on screen: whose card, which hole, both numbers. */
export function LostStrokes({ records, people }: { records: readonly ConflictRecord[]; people: readonly SyncPerson[] }) {
  const { t, nameOf, card } = useLostLine(people);
  return (
    <div className="space-y-2 text-sm leading-tight">
      {lostCards(records).map(({ userId, own, records: lost }) => {
        const name = nameOf(userId);
        return (
          <div key={userId}>
            <p className="break-words font-semibold">
              {own ? t('lostTitleOwn') : t('lostTitle', { name: name || t('refusedUnknownPlayer') })}
            </p>
            <ul className="mt-1 space-y-1 text-text tabular-nums">
              {lost.map((record) => (
                <li key={record.id}>{card(record)}</li>
              ))}
            </ul>
            {lost.some((r) => r.locked === 'withdrawn') && (
              <p className="mt-1 text-muted">
                {own ? t('lostWithdrawnOwn') : t('lostWithdrawn', { name: name || t('lostUnknownName') })}
              </p>
            )}
          </div>
        );
      })}
      {records.some((r) => r.locked === 'closed') && <p className="text-muted">{t('quarantineLockedHint')}</p>}
    </div>
  );
}

/** Numbers another phone replaced: one line per hole. */
export function ReplacedStrokes({ records, people }: { records: readonly ConflictRecord[]; people: readonly SyncPerson[] }) {
  const { replaced } = useLostLine(people);
  return (
    <ul className="space-y-1 tabular-nums">
      {records.map((record) => (
        <li key={record.id} className="break-words">{replaced(record)}</li>
      ))}
    </ul>
  );
}
