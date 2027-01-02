// #3199 (tegningen «Velg en annen spiller»): hvem som tar plassen til en som ikke kan
// bli med. Arket sier aldri hvorfor. Lista er den samme som i «Nytt spill», og deg selv.
import { useEffect, useMemo, useRef, useState } from 'react';
import { playerShortName } from '../../../../../lib/names/playerName';
import { fetchRosterCandidates } from '../../data/createGame';
import { fetchOwnProfile } from '../../data/profile';
import { ROUND_2_TEXT, takesSeatText } from '../../lib/knockoutCopy';
import type { OpenSeat, Replacement } from '../../lib/knockoutRound2';
import { formatHcpNb } from '../../lib/profileCopy';
import type { TeeGenderAvailability } from '../../lib/teeChoice';
import { currentDeviceUserId } from '../../supabase';
import { BottomSheet, LinkButton } from '../cup/round/parts';
import { useEarlierGuests } from '../create/EarlierGuests';
import { GuestForm } from '../create/GuestForm';
import { useTypedGuest } from '../create/useTypedGuest';
import { ChoiceSheet } from './ChoiceSheet';
import { SubmitButton } from './parts';

async function fetchCandidates(): Promise<Replacement[]> {
  const me = await currentDeviceUserId();
  const [own, others] = await Promise.all([me ? fetchOwnProfile(me) : null, fetchRosterCandidates()]);
  const self = me && own?.name && own.hcpIndex !== null ? [{ id: me, name: own.name, hcpIndex: own.hcpIndex }] : [];
  return [...self, ...others]
    .map(({ id, name, hcpIndex }) => ({ id, name, hcpIndex }))
    .sort((a, b) => a.name.localeCompare(b.name, 'nb'));
}

export function OtherPlayerSheet({
  seat,
  taken,
  guests,
  teeAvailability,
  nameOf,
  onGuest,
  onChoose,
  onClose,
}: {
  seat: OpenSeat;
  /** De som alt spiller i runden, og de som ikke kan bli med, med hele navnet. */
  taken: ReadonlyMap<string, string | null>;
  /** Gjestene arrangøren har laget på denne siden. */
  guests: readonly Replacement[];
  teeAvailability: TeeGenderAvailability;
  nameOf: (userId: string) => string;
  /** En ny gjest er laget. Kommer også når arket er lukket imens. */
  onGuest: (guest: Replacement) => void;
  onChoose: (player: Replacement) => void;
  onClose: () => void;
}) {
  const [candidates, setCandidates] = useState<Replacement[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [chosenId, setChosenId] = useState(seat.replacement?.id ?? null);
  const [isAddingGuest, setIsAddingGuest] = useState(false);
  const typedGuest = useTypedGuest();
  const earlierGuests = useEarlierGuests(`${attempt} ${isAddingGuest}`);
  // Arrangøren kan lukke arket og velge en annen før gjesten er laget.
  const isOpen = useRef(false);
  useEffect(() => {
    isOpen.current = true;
    return () => {
      isOpen.current = false;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetchCandidates().then(
      (list) => {
        if (cancelled) return;
        setCandidates(list);
        setFailed(false);
      },
      () => {
        if (!cancelled) setFailed(true);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  const players = useMemo(
    () =>
      candidates && [...guests, ...candidates].filter(({ id }) => id === seat.replacement?.id || !taken.has(id)),
    [candidates, guests, seat, taken],
  );
  const chosen = players?.find(({ id }) => id === chosenId) ?? null;
  const shortName =
    chosen && playerShortName(chosen, (players ?? []).filter(({ id }) => id !== chosen.id).map(({ name }) => name));

  if (isAddingGuest) {
    const takenPlayers = [...taken].map(([id, name]) => ({ id, name }));
    return (
      <BottomSheet title={ROUND_2_TEXT.addGuest} onClose={onClose} testID="knockout-guest">
        <GuestForm
          typed={typedGuest}
          teeAvailability={teeAvailability}
          earlierGuests={earlierGuests}
          people={takenPlayers}
          inRound={[...takenPlayers, ...guests]}
          onAdded={({ id, name, hcpIndex }) => {
            onGuest({ id, name, hcpIndex });
            if (isOpen.current) onChoose({ id, name, hcpIndex });
          }}
          testID="knockout-guest-form"
        />
      </BottomSheet>
    );
  }
  return (
    <ChoiceSheet
      title={ROUND_2_TEXT.choosePlayer}
      sub={takesSeatText(seat, nameOf)}
      choices={players?.map(({ id, name, hcpIndex }) => ({ id, title: name, right: ROUND_2_TEXT.hcp(formatHcpNb(hcpIndex)) })) ?? null}
      failed={failed}
      onRetry={() => {
        setFailed(false);
        setAttempt((n) => n + 1);
      }}
      selected={chosenId}
      onSelect={setChosenId}
      search={ROUND_2_TEXT.search}
      after={<LinkButton label={ROUND_2_TEXT.addGuest} onPress={() => setIsAddingGuest(true)} testID="knockout-add-guest" />}
      footer={
        <SubmitButton
          label={shortName ? ROUND_2_TEXT.choose(shortName) : ROUND_2_TEXT.choosePlayer}
          isReady={chosen !== null}
          busy={false}
          onPress={() => chosen && onChoose(chosen)}
          testID="knockout-choose-player"
        />
      }
      onClose={onClose}
      testID="knockout-player"
    />
  );
}
