// #3209: «Hva spiller dere?» for noen av hullene i Byttelag.
import { StyleSheet, View } from 'react-native';
import type { MixedRoundGame, MixedRoundScoring } from '../../../../../lib/games/mixedRound';
import type { HoleStretch } from '../../../../../lib/games/mixedRoundDraft';
import { MIXED_ROUND_TEXT } from '../../lib/mixedRoundCopy';
import { holesTitle, lowestText, MIXED_SETUP_TEXT as TEXT } from '../../lib/mixedRoundSetupCopy';
import { Card, DoorRow } from '../cup/round/parts';
import { MixedRoundPage } from './MixedRoundParts';

export function MixedRoundGamePicker({
  stretch,
  scoring,
  onPick,
}: {
  stretch: HoleStretch;
  scoring: MixedRoundScoring;
  onPick: (game: MixedRoundGame) => void;
}) {
  const games: [MixedRoundGame, string][] = [
    ['best_ball', TEXT.bestBallLine],
    ['singles', TEXT.singlesLine],
    ['all', lowestText(scoring)],
  ];
  return (
    <MixedRoundPage title={holesTitle(stretch)} sub={TEXT.gameSub}>
      <View style={styles.list}>
        <Card>
          {games.map(([game, line], i) => (
            <DoorRow
              key={game}
              title={MIXED_ROUND_TEXT.game[game]}
              sub={line}
              serif
              ruled={i > 0}
              onPress={() => onPick(game)}
              testID={`mixed-game-${game}`}
            />
          ))}
        </Card>
      </View>
    </MixedRoundPage>
  );
}

const styles = StyleSheet.create({ list: { marginTop: 14 } });
