// #3174: et trykk på en rad under «Spillere» åpner lag, gruppe og «Fjern» (`11-gjester`).
// Kapteinen settes også her (#1884). Kaptein og gruppe krever lag, så begge faller når
// spilleren tas av laget. Reglene for gruppene bor i `cupGroups.ts`.
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { AppCupEnrolled } from '../../../../../lib/cup/appCupSetupView';
import { groupPlacementError, type GroupMember } from '../../../../../lib/cup/cupGroups';
import { ROLE_TEXT } from '../../lib/cupLineupCopy';
import { GUEST_TEXT, PLAYERS_TEXT } from '../../lib/cupSetupCopy';
import { useTheme } from '../../theme';
import { ToggleRow } from '../create/primitives';
import { GroupSelect } from './GroupSelect';
import { BottomSheet, Label, LinkButton, Pills, PrimaryButton, text } from './round/parts';

type TeamChoice = 0 | 1 | 2;

/** Det arket lagrer. `groupNumber` utelatt: oppsettet har ingen grupper. */
export type PlayerPlace = { teamNumber: 1 | 2 | null; isCaptain: boolean; groupNumber?: number | null };

export function CupPlayerSheet({
  player,
  others,
  team1Name,
  team2Name,
  usesGroups,
  busy,
  error,
  onSave,
  onRemove,
  onClose,
}: {
  player: AppCupEnrolled;
  others: readonly GroupMember[];
  team1Name: string;
  team2Name: string;
  usesGroups: boolean;
  busy: boolean;
  error: string | null;
  onSave: (place: PlayerPlace) => void;
  onRemove: () => void;
  onClose: () => void;
}) {
  const { colors } = useTheme();
  const [team, setTeam] = useState<TeamChoice>(player.teamNumber ?? 0);
  const [captain, setCaptain] = useState(player.isCaptain);
  const [group, setGroup] = useState<number | null>(player.groupNumber);
  const dirty = team !== (player.teamNumber ?? 0) || captain !== player.isCaptain || group !== player.groupNumber;

  const pickTeam = (next: TeamChoice) => {
    setTeam(next);
    if (next === 0) setCaptain(false);
    // Plassen var på det gamle laget. Er det ledig på det nye, følger gruppa med.
    if (groupPlacementError(others, next === 0 ? null : next, group)) setGroup(null);
  };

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
      />
      {usesGroups && team !== 0 ? (
        <>
          <Label>{GUEST_TEXT.group}</Label>
          <GroupSelect others={others} team={team} value={group} onChange={setGroup} testID="cup-player-group" />
        </>
      ) : null}
      {team === 0 ? null : (
        <View style={styles.captain}>
          <ToggleRow label={ROLE_TEXT.captainLabel} value={captain} onChange={setCaptain} testID="cup-player-captain" />
          <Text style={[text.p13, { color: colors.muted }]}>{ROLE_TEXT.roleHelper}</Text>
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
          onPress={() => onSave({ teamNumber: team === 0 ? null : team, isCaptain: captain, ...(usesGroups ? { groupNumber: group } : {}) })}
          testID="cup-player-save"
        />
        <LinkButton label={PLAYERS_TEXT.remove} onPress={onRemove} danger centered testID="cup-player-remove" />
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  captain: { marginTop: 12, gap: 4 },
  error: { marginTop: 12 },
  actions: { marginTop: 16, gap: 4 },
});
