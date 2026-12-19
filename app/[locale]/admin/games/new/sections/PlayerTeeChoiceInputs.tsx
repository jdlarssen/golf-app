'use client';

import type { GameFormState } from '../useGameFormState';

/**
 * #2209: one hidden `player_${pid}_gender` per selected player — the only
 * source of that field, in the wizard and in GameForm alike (#1011: one source
 * per field). Mount it where it is always rendered, outside every `Disclosure`
 * panel and step: the category chip only exists in some formats, and a field
 * that is not mounted never reaches FormData, so the server fell back to 'M'.
 *
 * #3105: and one `player_${pid}_tee_box` next to it — the player's own tee, or
 * empty for the round's tee. Always sent, so the server can tell «back to the
 * round's tee» from a form that knows nothing about the field.
 */
export function PlayerTeeChoiceInputs({
  state,
}: {
  state: Pick<GameFormState, 'selectedPlayerIds' | 'teeChoiceFor' | 'playerTeeBoxes'>;
}) {
  return (
    <>
      {state.selectedPlayerIds.map((pid) => (
        <input
          key={pid}
          type="hidden"
          name={`player_${pid}_gender`}
          value={state.teeChoiceFor(pid)}
        />
      ))}
      {state.selectedPlayerIds.map((pid) => (
        <input
          key={`${pid}-tee`}
          type="hidden"
          name={`player_${pid}_tee_box`}
          value={state.playerTeeBoxes[pid] ?? ''}
        />
      ))}
    </>
  );
}
