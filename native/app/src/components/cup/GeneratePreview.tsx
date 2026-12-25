// #2752: steg 2 i «Fordel & generer»: forslaget, med bytte av spillere. Nettets
// `Step2Preview` og `Step2Confirm`. Bare for en plan med egne økter fra nettet: alt annet
// settes opp i `RoundSetupFlow` (#3174). På nettet er plassene `<select>`. Her åpner et trykk lista under kortet, og valget lukker den.
import { useState, type ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { playerLookup, type CupBatchMatch, type PlanMatch, type WizardPlayer } from '../../../../../lib/cup/matchPlan';
import type { CupBundleFormat } from '../../../../../lib/cup/cupPairing';
import { PlayerPicker, PlayerSlot } from './PlayerPicker';
import { FORMAT_LABELS, GENERATE_TEXT } from '../../lib/cupGenerateCopy';
import { formatMessage } from '../../lib/kavalkadeCopy';
import { FONTS, fraunces, interLine, useTheme } from '../../theme';

type SharedProps = {
  matches: readonly PlanMatch[];
  team1Name: string;
  team2Name: string;
  team1Players: WizardPlayer[];
  team2Players: WizardPlayer[];
};

export function GeneratePreview({
  disabled,
  onMatchChange,
  ...shared
}: SharedProps & {
  /** Under innsendingen: det som er sendt, skal ikke kunne endres på skjermen. */
  disabled: boolean;
  onMatchChange: (matchId: string, side: 'side1' | 'side2', idx: number, userId: string) => void;
}) {
  return (
    <View pointerEvents={disabled ? 'none' : 'auto'} testID="cup-generate-proposal">
      <PlainPreview {...shared} onMatchChange={onMatchChange} />
    </View>
  );
}

function PlainPreview({
  matches,
  team1Name,
  team2Name,
  team1Players,
  team2Players,
  onMatchChange,
}: SharedProps & {
  onMatchChange: (matchId: string, side: 'side1' | 'side2', idx: number, userId: string) => void;
}) {
  const { colors, ui } = useTheme();
  const [open, setOpen] = useState<string | null>(null);
  const name = nameLookup(team1Players, team2Players);
  const formats = [...new Set(matches.map((match) => match.format))];

  const sideOf = (match: PlanMatch, side: 'side1' | 'side2') => {
    const team = side === 'side1' ? team1Name : team2Name;
    const ids = side === 'side1' ? match.side1 : match.side2;
    return (
      <View style={styles.side}>
        <Text style={[styles.label, { color: colors.muted }]}>{team}</Text>
        {ids.map((userId, idx) => {
          const key = `${match.id}:${side}:${idx}`;
          return (
            <PlayerSlot
              key={key}
              name={name(userId)}
              open={open === key}
              label={formatMessage(GENERATE_TEXT.matchPlayer, { match: match.label, team, n: idx + 1 })}
              onPress={() => setOpen(open === key ? null : key)}
              testID={`cup-generate-slot-${key}`}
            />
          );
        })}
      </View>
    );
  };

  const pickerFor = (match: PlanMatch) => {
    const parts = open?.split(':');
    if (!parts || parts[0] !== match.id) return null;
    const side = parts[1] as 'side1' | 'side2';
    const idx = Number(parts[2]);
    const ids = side === 'side1' ? match.side1 : match.side2;
    const current = ids[idx];
    return (
      <PlayerPicker
        players={pickerRows(side === 'side1' ? team1Players : team2Players)}
        isDisabled={(id) => id !== current && ids.includes(id)}
        current={current}
        onChoose={(id) => {
          setOpen(null);
          if (id !== current) onMatchChange(match.id, side, idx, id);
        }}
        testID={`cup-generate-picker-${match.id}`}
      />
    );
  };

  return (
    <View testID="cup-generate-preview">
      {formats.map((format) => (
        <View key={format}>
          <Text style={[ui.sectionTitle, styles.heading]}>{FORMAT_LABELS[format]}</Text>
          {matches
            .filter((match) => match.format === format)
            .map((match) => (
              <Card key={match.id} testID={`cup-generate-match-${match.id}`}>
                <Text style={[styles.label, { color: colors.muted }]}>{match.label}</Text>
                <View style={styles.versus}>
                  {sideOf(match, 'side1')}
                  <Text style={[styles.mot, { color: colors.muted }]}>{GENERATE_TEXT.mot}</Text>
                  {sideOf(match, 'side2')}
                </View>
                {pickerFor(match)}
              </Card>
            ))}
        </View>
      ))}
    </View>
  );
}

export function GenerateRecap({
  matches,
  courseName,
  teeName,
}: {
  matches: readonly CupBatchMatch[];
  courseName: string;
  teeName: string;
}) {
  const { colors, ui } = useTheme();
  const byFormat = new Map<CupBundleFormat, number>();
  for (const match of matches) byFormat.set(match.format, (byFormat.get(match.format) ?? 0) + 1);
  return (
    <View testID="cup-generate-recap">
      <Text style={[ui.sectionTitle, styles.heading]}>{GENERATE_TEXT.recapHeading}</Text>
      <Card>
        <Text style={[styles.label, { color: colors.muted }]}>{GENERATE_TEXT.courseTee}</Text>
        <Text style={[styles.value, { color: colors.text }]}>{`${courseName} · ${teeName}`}</Text>
        <Text style={[styles.label, styles.recapLabel, { color: colors.muted }]}>{GENERATE_TEXT.matches}</Text>
        {[...byFormat.entries()].map(([format, count]) => (
          <Text key={format} style={[styles.value, { color: colors.text }]}>
            {`${count} ${FORMAT_LABELS[format]}`}
          </Text>
        ))}
        <Text style={[styles.total, { color: colors.primary }]} testID="cup-generate-total">
          {formatMessage(GENERATE_TEXT.matchesTotal, { count: matches.length })}
        </Text>
      </Card>
    </View>
  );
}

const pickerRows = (players: readonly WizardPlayer[]) => players.map((p) => ({ id: p.id, name: p.displayName }));

function nameLookup(team1Players: WizardPlayer[], team2Players: WizardPlayer[]) {
  const lookup = playerLookup(team1Players, team2Players);
  return (userId: string) => lookup(userId)?.displayName ?? '';
}

function Card({ children, testID }: { children: ReactNode; testID?: string }) {
  const { colors } = useTheme();
  return (
    <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]} testID={testID}>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  heading: { marginTop: 16 },
  card: { borderWidth: 1, borderRadius: 14, padding: 12, gap: 6, marginTop: 8 },
  label: { ...interLine(12, 16), fontFamily: FONTS.sansSemiBold },
  versus: { flexDirection: 'row', gap: 8, alignItems: 'flex-start' },
  side: { flex: 1, minWidth: 0, gap: 6 },
  mot: { ...interLine(12, 16), fontFamily: FONTS.sansSemiBold, paddingTop: 14, minWidth: 24, textAlign: 'center' },
  value: { ...interLine(14, 19), fontFamily: FONTS.sans },
  recapLabel: { marginTop: 6 },
  total: { ...fraunces(500, 15, 20), marginTop: 2 },
});
