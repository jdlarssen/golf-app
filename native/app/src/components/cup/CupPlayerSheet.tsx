// #3174: et trykk på en rad under «Spillere» åpner lag, gruppe og «Fjern» (`11-gjester`).
// Kapteinen settes også her (#1884). Kaptein og gruppe krever lag, så begge faller når
// spilleren tas av laget. Reglene for gruppene bor i `cupGroups.ts`.
//
// Arket holder bare på det arrangøren har trykket på. Resten følger lista, så det en
// annen har endret imens, blir stående.
import { StyleSheet, Text, View } from 'react-native';
import type { AppCupEnrolled } from '../../../../../lib/cup/appCupSetupView';
import { groupPlacementError, type GroupMember } from '../../../../../lib/cup/cupGroups';
import { ROLE_TEXT } from '../../lib/cupLineupCopy';
import { GUEST_TEXT, PLAYERS_TEXT } from '../../lib/cupSetupCopy';
import { changedByOther, draftOf, sentWithoutAnswer, type Draft } from '../../lib/ownDraft';
import { useTheme } from '../../theme';
import { ToggleRow } from '../create/primitives';
import { GroupSelect } from './GroupSelect';
import { BottomSheet, Label, LinkButton, Pills, PrimaryButton, text } from './round/parts';

type TeamChoice = 0 | 1 | 2;

/** Det arket lagrer. `groupNumber` utelatt: oppsettet har ingen grupper. */
export type PlayerPlace = { teamNumber: 1 | 2 | null; isCaptain: boolean; groupNumber?: number | null };

/** Det arrangøren har trykket på i arket, og ikke mer. */
export type PlaceDraft = {
  team?: Draft<TeamChoice> | null;
  captain?: Draft<boolean> | null;
  group?: Draft<number | null> | null;
};

/** Valgene i arket lagt oppå raden slik den er nå. */
function chosenPlace(player: AppCupEnrolled, draft: PlaceDraft) {
  return {
    team: draft.team ? draft.team.value : (player.teamNumber ?? 0),
    captain: draft.captain ? draft.captain.value : player.isCaptain,
    group: draft.group ? draft.group.value : player.groupNumber,
  };
}

export function placeToSave(player: AppCupEnrolled, draft: PlaceDraft, usesGroups: boolean): PlayerPlace {
  const { team, captain, group } = chosenPlace(player, draft);
  return {
    teamNumber: team === 0 ? null : team,
    isCaptain: team !== 0 && captain,
    ...(usesGroups ? { groupNumber: team === 0 ? null : group } : {}),
  };
}

/** Har en annen endret noe av det arrangøren har trykket på? */
export function placeChangedByOther(player: AppCupEnrolled, { team, captain, group }: PlaceDraft): boolean {
  return (
    (!!team && changedByOther(player.teamNumber ?? 0, team.value, team)) ||
    (!!captain && changedByOther(player.isCaptain, captain.value, captain)) ||
    (!!group && changedByOther(player.groupNumber, group.value, group))
  );
}

/** Tatt av laget av en annen. Kapteinen og gruppa arrangøren valgte, krever et lag. */
export function placeLostTeam(player: AppCupEnrolled, { team, captain, group }: PlaceDraft): boolean {
  return player.teamNumber === null && !team && (captain?.value === true || (group?.value ?? null) !== null);
}

/** Arrangøren har fått se raden slik den er nå, så neste trykk lagrer valget. */
export function placeSeen(player: AppCupEnrolled, { team, captain, group }: PlaceDraft): PlaceDraft {
  return {
    team: team && { ...team, known: [...team.known, player.teamNumber ?? 0] },
    captain: captain && { ...captain, known: [...captain.known, player.isCaptain] },
    group: group && { ...group, known: [...group.known, player.groupNumber] },
  };
}

export function placeSentWithoutAnswer({ team, captain, group }: PlaceDraft): PlaceDraft {
  return { team: sentWithoutAnswer(team), captain: sentWithoutAnswer(captain), group: sentWithoutAnswer(group) };
}

export function CupPlayerSheet({
  player,
  draft,
  others,
  team1Name,
  team2Name,
  usesGroups,
  busy,
  error,
  onChange,
  onSave,
  onRemove,
  onClose,
}: {
  player: AppCupEnrolled;
  draft: PlaceDraft;
  others: readonly GroupMember[];
  team1Name: string;
  team2Name: string;
  usesGroups: boolean;
  busy: boolean;
  error: string | null;
  onChange: (draft: PlaceDraft) => void;
  onSave: () => void;
  onRemove: () => void;
  onClose: () => void;
}) {
  const { colors } = useTheme();
  const { team, captain, group } = chosenPlace(player, draft);
  const dirty = team !== (player.teamNumber ?? 0) || captain !== player.isCaptain || group !== player.groupNumber;

  const withCaptain = (next: boolean) => draftOf(draft.captain, next, player.isCaptain);
  const withGroup = (next: number | null) => draftOf(draft.group, next, player.groupNumber);
  const pickTeam = (next: TeamChoice) =>
    onChange({
      team: draftOf(draft.team, next, player.teamNumber ?? 0),
      captain: next === 0 && captain ? withCaptain(false) : draft.captain,
      // Plassen var på det gamle laget. Er det ledig på det nye, følger gruppa med.
      group: groupPlacementError(others, next === 0 ? null : next, group) ? withGroup(null) : draft.group,
    });

  return (
    <BottomSheet title={player.name} onClose={onClose} testID="cup-player-sheet">
      <Label>{GUEST_TEXT.team}</Label>
      <Pills
        options={[
          { value: 1 as TeamChoice, label: team1Name, testID: 'cup-player-team-1' },
          { value: 2 as TeamChoice, label: team2Name, testID: 'cup-player-team-2' },
          { value: 0 as TeamChoice, label: GUEST_TEXT.noTeam, testID: 'cup-player-team-0' },
        ]}
        value={team}
        onChange={pickTeam}
        disabled={busy}
      />
      {usesGroups && team !== 0 ? (
        <>
          <Label>{GUEST_TEXT.group}</Label>
          <GroupSelect
            others={others}
            team={team}
            value={group}
            onChange={(next) => onChange({ ...draft, group: withGroup(next) })}
            disabled={busy}
            testID="cup-player-group"
          />
        </>
      ) : null}
      {team === 0 ? null : (
        <View style={styles.captain}>
          <ToggleRow
            label={ROLE_TEXT.captainLabel}
            value={captain}
            onChange={(next) => onChange({ ...draft, captain: withCaptain(next) })}
            disabled={busy}
            testID="cup-player-captain"
          />
          <Text style={[text.p13, { color: colors.muted }]} testID="cup-player-captain-help">
            {player.isGuest && captain ? ROLE_TEXT.guestCaptainHelper : ROLE_TEXT.roleHelper}
          </Text>
        </View>
      )}
      {error ? (
        <Text style={[text.p13, styles.error, { color: colors.danger }]} accessibilityRole="alert" testID="cup-player-error">
          {error}
        </Text>
      ) : null}
      <View style={styles.actions}>
        <PrimaryButton
          label={ROLE_TEXT.saveRole}
          disabled={!dirty}
          busy={busy}
          onPress={onSave}
          testID="cup-player-save"
        />
        <LinkButton label={PLAYERS_TEXT.remove} onPress={onRemove} danger centered disabled={busy} testID="cup-player-remove" />
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  captain: { marginTop: 12, gap: 4 },
  error: { marginTop: 12 },
  actions: { marginTop: 16, gap: 4 },
});
