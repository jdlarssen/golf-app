// #2580 (punkt 19): «Per har 2 av 4 utslag» for arrangøren, på godkjenningen og
// avslutt-skjermen. Linjene regnes i `teeShotOrganizerNotice` (lib/teeShotTeams.ts),
// som webbens `TeeShotOrganizerNotice`; her tegnes de i `warningText`. Ikke
// tegnet på lerretet, så flaten følger webbens blokk.
import { StyleSheet, Text, View } from 'react-native';
import type { BundlePlayer } from '../data/gameBundle';
import { teeShotOrganizerNotice, type TeeShotRowLike } from '../lib/teeShotTeams';
import { useTeamTeeShots } from '../lib/useTeamTeeShots';
import { useScoreCatchUp } from '../lib/useScoreCatchUp';
import { FONTS, interLine, useTheme } from '../theme';

export function TeeShotOrganizerNotice({
  players,
  minimum,
  rows,
  teamNameOf,
}: {
  players: readonly BundlePlayer[];
  minimum: number;
  rows: readonly TeeShotRowLike[];
  /** #2479: what a team is called (`teamNameOf(game)`). Without it every team is «Lag N». */
  teamNameOf?: (teamNumber: number) => string;
}) {
  const { colors } = useTheme();
  const lines = teeShotOrganizerNotice(players, minimum, rows, teamNameOf);
  if (lines.length === 0) return null;
  return (
    <View style={[styles.box, { backgroundColor: colors.warningSoft }]} testID="tee-shot-organizer">
      {lines.map((line) => (
        <Text key={line.key} style={[styles.line, { color: colors.warningText }]}>
          {line.text}
        </Text>
      ))}
    </View>
  );
}

const noReload = async () => undefined;

/**
 * Samme blokk med egen henting, for avslutt-skjermen, som ellers ikke leser
 * den lokale basen. Monteres bare for spill med innstillingen, så et spill uten
 * den henter ingenting nytt. Arrangøren som ikke spiller, får radene fordi
 * lesepolicyen slipper inn den som laget spillet. Feiler første lesing, står
 * ingenting: blokka er et tillegg, og avslutt-skjermen skal ikke falle for den.
 */
export function TeeShotOrganizerNoticeLive({
  gameId,
  players,
  minimum,
  teamNameOf,
}: {
  gameId: string;
  players: readonly BundlePlayer[];
  minimum: number;
  teamNameOf?: (teamNumber: number) => string;
}) {
  const { rows, reload, loaded } = useTeamTeeShots(gameId, { enabled: true, failQuietly: true });
  useScoreCatchUp(gameId, noReload, { reloadTeeShots: reload });
  if (!loaded) return null;
  return <TeeShotOrganizerNotice players={players} minimum={minimum} rows={rows} teamNameOf={teamNameOf} />;
}

const styles = StyleSheet.create({
  box: { borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12, gap: 2 },
  line: { ...interLine(14, 20), fontFamily: FONTS.sans },
});
