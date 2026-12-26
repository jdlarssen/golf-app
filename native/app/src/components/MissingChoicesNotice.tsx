// Linja om hull uten Wolf- eller bingovalg på avslutt-skjermen, som webbens
// `MissingChoicesNote`. Den stopper aldri avslutningen. Flaten er den samme som
// «Hvem sitt utslag» har der (`TeeShotOrganizerNotice`).
import { useCallback, useState } from 'react';
import { StyleSheet, Text } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import type { MissingChoices } from '../../../../lib/games/missingChoices';
import { getDb, listScoresForGame } from '../data/db';
import type { GameBundle } from '../data/gameBundle';
import { readMissingChoices } from '../data/missingChoices';
import { seedGameScores } from '../data/seedScores';
import { choiceSourceFor } from '../lib/choiceSource';
import { missingChoicesLine } from '../lib/missingChoicesCopy';
import { FONTS, interLine, useTheme } from '../theme';

/**
 * Henter slagene og valgene når skjermen får fokus og når runden er lest på
 * nytt. Feiler noe, står det ingenting: linja er et tillegg, og
 * avslutt-skjermen skal ikke falle for den.
 */
export function MissingChoicesNotice({ bundle, userId }: { bundle: GameBundle; userId: string }) {
  const { colors } = useTheme();
  const [missing, setMissing] = useState<MissingChoices | null>(null);
  const gameId = bundle.game.id;
  const hasChoices = choiceSourceFor(bundle.game.gameMode) !== null;

  useFocusEffect(
    useCallback(() => {
      if (!hasChoices) return;
      let current = true;
      void (async () => {
        try {
          await seedGameScores(gameId);
          const scores = await listScoresForGame(await getDb(), gameId);
          const next = await readMissingChoices(bundle, scores, userId);
          if (current) setMissing(next);
        } catch (err: unknown) {
          console.error('[MissingChoicesNotice] lesing feilet', err);
          if (current) setMissing(null);
        }
      })();
      return () => {
        current = false;
      };
    }, [bundle, gameId, hasChoices, userId]),
  );

  if (missing === null) return null;
  return (
    <Text
      style={[styles.box, { backgroundColor: colors.warningSoft, color: colors.warningText }]}
      testID="missing-choices"
    >
      {missingChoicesLine(missing, bundle.players)}
    </Text>
  );
}

const styles = StyleSheet.create({
  box: {
    ...interLine(14, 20),
    fontFamily: FONTS.sans,
    marginTop: 12,
    marginHorizontal: 16,
    borderRadius: 12,
    overflow: 'hidden',
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
});
