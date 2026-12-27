// Linja om hull uten Wolf- eller bingovalg på avslutt-skjermen, som webbens
// `MissingChoicesNote`. Den stopper aldri avslutningen. Flaten er den samme som
// «Hvem sitt utslag» har der (`TeeShotOrganizerNotice`). I en Minicup sier den
// hvilke finaler som ikke har noen vinner (#3199).
import { useCallback, useState } from 'react';
import { StyleSheet, Text } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { miniCupOpenFinalsLine } from '../../../../lib/leaderboard/miniCupText';
import { getDb, listScoresForGame } from '../data/db';
import type { GameBundle } from '../data/gameBundle';
import { readMissingChoices } from '../data/missingChoices';
import { seedGameScores } from '../data/seedScores';
import { choiceSourceFor } from '../lib/choiceSource';
import { miniCupT } from '../lib/miniCupCopy';
import { miniCupResultFor } from '../lib/miniCupGame';
import { missingChoicesLine } from '../lib/missingChoicesCopy';
import { FONTS, interLine, useTheme } from '../theme';

/**
 * Henter slagene og valgene når skjermen får fokus og når runden er lest på
 * nytt. Feiler noe, står det ingenting: linja er et tillegg, og
 * avslutt-skjermen skal ikke falle for den.
 */
export function MissingChoicesNotice({ bundle, userId }: { bundle: GameBundle; userId: string }) {
  const { colors } = useTheme();
  const [line, setLine] = useState<string | null>(null);
  const gameId = bundle.game.id;
  const isMiniCup = bundle.game.gameMode === 'mini_cup';
  const canLack = isMiniCup || choiceSourceFor(bundle.game.gameMode) !== null;

  useFocusEffect(
    useCallback(() => {
      if (!canLack) return;
      let current = true;
      void (async () => {
        try {
          const fromServer = await seedGameScores(gameId);
          const scores = await listScoresForGame(await getDb(), gameId);
          // Gir serveren ingen slag, vet vi ikke om runden er tom eller lesingen kom tomhendt.
          const cup = isMiniCup && fromServer > 0 ? miniCupResultFor(bundle, scores) : null;
          const missing = isMiniCup ? null : await readMissingChoices(bundle, scores, userId);
          if (!current) return;
          setLine(cup ? miniCupOpenFinalsLine(cup, miniCupT) : missing && missingChoicesLine(missing, bundle.players));
        } catch (err: unknown) {
          console.error('[MissingChoicesNotice] lesing feilet', err);
          if (current) setLine(null);
        }
      })();
      return () => {
        current = false;
      };
    }, [bundle, canLack, gameId, isMiniCup, userId]),
  );

  if (line === null) return null;
  return (
    <Text
      style={[styles.box, { backgroundColor: colors.warningSoft, color: colors.warningText }]}
      testID="missing-choices"
    >
      {line}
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
