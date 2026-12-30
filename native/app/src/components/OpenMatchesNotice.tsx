// #3199: linja om matcher uten vinner på avslutt-skjermen, som webbens
// `OpenMatchesNote`. Den stopper aldri avslutningen. Flaten er den samme som
// linja om Wolf og bingo har der (`MissingChoicesNotice`).
import { useCallback, useState } from 'react';
import { StyleSheet, Text } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { isKnockoutBall } from '../../../../lib/games/miniCup';
import { openFinals, openFinalsLine, openMatchesLine } from '../../../../lib/knockout/openMatches';
import { getDb, listScoresForGame } from '../data/db';
import type { GameBundle } from '../data/gameBundle';
import { fetchKnockout, fetchKnockoutIdOf } from '../data/knockout';
import { fetchOpenFinals } from '../data/openFinals';
import { seedGameScores } from '../data/seedScores';
import { miniCupT } from '../lib/miniCupCopy';
import { miniCupResultFor } from '../lib/miniCupGame';
import { FONTS, interLine, useTheme } from '../theme';

/** Leses når skjermen får fokus og når runden er lest på nytt. Feiler noe, står det ingenting. */
export function OpenMatchesNotice({
  bundle,
  isWaiting,
}: {
  bundle: GameBundle;
  /** Slag i telefonens kø er ikke sendt. De kan gi en match en vinner, så linja leses når de er framme. */
  isWaiting: boolean;
}) {
  const { colors } = useTheme();
  const [line, setLine] = useState<string | null>(null);
  const isKnockout = bundle.game.gameMode === 'mini_cup';

  useFocusEffect(
    useCallback(() => {
      if (!isKnockout || isWaiting) return;
      let current = true;
      void (async () => {
        const next = await lineFor(bundle).catch((err: unknown) => {
          console.error('[OpenMatchesNotice] lesing feilet', err);
          return null;
        });
        if (current) setLine(next);
      })();
      return () => {
        current = false;
      };
    }, [bundle, isKnockout, isWaiting]),
  );

  if (line === null) return null;
  return (
    <Text
      style={[styles.box, { backgroundColor: colors.warningSoft, color: colors.warningText }]}
      testID="open-matches"
    >
      {line}
    </Text>
  );
}

async function lineFor(bundle: GameBundle): Promise<string | null> {
  const { id, modeConfig } = bundle.game;
  if (isKnockoutBall(modeConfig)) {
    // Om en match kan avgjøres etterpå, avhenger av de andre ballene.
    const knockoutId = await fetchKnockoutIdOf(id);
    const answer = knockoutId ? await fetchKnockout(knockoutId) : null;
    return answer?.ok ? openMatchesLine(answer.knockout, id, miniCupT) : null;
  }
  // Uten slag på telefonen (arrangøren spiller ikke selv, eller ingen har ført noe) svarer serveren.
  const hasStrokes = (await seedGameScores(id)) > 0;
  const result = hasStrokes ? miniCupResultFor(bundle, await listScoresForGame(await getDb(), id)) : null;
  const open = result ? openFinals(result) : await fetchOpenFinals(id);
  return open && openFinalsLine(open, miniCupT);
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
