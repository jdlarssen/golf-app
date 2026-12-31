// Native (#1832): Bingo Bango Bongo-visningen.
//
// Ett kort per spiller i stedet for én bred tabell: formatet har fire tall per
// spiller (bingo, bango, bongo og summen), og seks kolonner på en telefon gir
// avkuttede navn og brekte overskrifter. Kortet er samme oppdeling webben
// bruker — navn og fordeling til venstre, totalen stor til høyre.
//
// Poengene kommer fra prestasjonene, ikke fra slagene: en spiller kan lede
// lenge før noen har tastet et tall. Motoren har rangert radene; her sorteres
// ingenting om.
//
// #3113: på en avsluttet runde er hvert kort en knapp som åpner scorekortet
// til spilleren, med pila ytterst.
import { StyleSheet, Text, View } from 'react-native';
import { BOARD_TEXT } from '../../lib/boardCopy';
import { formatMessage } from '../../lib/kavalkadeCopy';
import { openRoundCardLabel } from '../../lib/roundCardCopy';
import type { BingoBangoBongoResult } from '../../../../../lib/scoring/modes/types';
import type { Settlement } from '../../../../../lib/scoring/settlement';
import { useTheme } from '../../theme';
import { LineText } from '../LineText';
import { CardChevron, CardRow, firstOf, type CardOwnerOf } from './CardRow';
import { RESULT_TEXT_CAP } from './resultTextCap';
import { SettlementCard } from './SettlementCard';

export function BingoBangoBongoView({
  result,
  settlement,
  nameOf,
  shortNameOf = nameOf,
  onOpenCard,
  cardOwnerOf = firstOf,
}: {
  result: BingoBangoBongoResult;
  /** Pengeoppgjøret (#2221), eller null når spillet ikke har kroner per poeng. */
  settlement: Settlement | null;
  nameOf: (userId: string) => string;
  /** Fornavnet i hintet på kortet som åpner scorekortet. */
  shortNameOf?: (userId: string) => string;
  /** #3113: kortet åpner scorekortet til spilleren (avsluttet runde, deltaker). */
  onOpenCard?: (userId: string) => void;
  /** #3113: hvem kortet åpner (den første som fortsatt er med). */
  cardOwnerOf?: CardOwnerOf;
}) {
  const { colors, ui } = useTheme();
  const anyPoints = result.players.some((player) => player.totalPoints > 0);

  return (
    <View testID="bbb-view">
      {result.players.map((player) => {
        const owner = onOpenCard ? cardOwnerOf([player.userId]) : null;
        return (
        <CardRow
          key={player.userId}
          onPress={owner && onOpenCard ? () => onOpenCard(owner) : undefined}
          hint={openRoundCardLabel(shortNameOf(player.userId))}
          label={[
            formatMessage(BOARD_TEXT.srPlace, { rank: player.rank }),
            nameOf(player.userId),
            `${player.bingos} bingo, ${player.bangos} bango, ${player.bongos} bongo`,
            formatMessage(BOARD_TEXT.srPoints, { total: player.totalPoints }),
          ].join(', ')}
          style={[ui.card, styles.row, player.rank === 1 ? { borderColor: colors.accent } : null]}
          testID={`bbb-player-${player.userId}`}
        >
          <Text maxFontSizeMultiplier={RESULT_TEXT_CAP} style={[ui.value, ui.num, styles.rank, { color: colors.muted }]}>
            {player.rank}
          </Text>
          <View style={styles.detail}>
            <LineText maxFontSizeMultiplier={RESULT_TEXT_CAP} style={ui.body}>
              {nameOf(player.userId)}
            </LineText>
            <Text
              maxFontSizeMultiplier={RESULT_TEXT_CAP}
              style={[ui.muted, ui.num]}
              testID={`bbb-player-${player.userId}-breakdown`}
            >
              {player.bingos} bingo · {player.bangos} bango · {player.bongos} bongo
            </Text>
          </View>
          <Text
            maxFontSizeMultiplier={RESULT_TEXT_CAP}
            style={[ui.value, ui.num]}
            testID={`bbb-player-${player.userId}-points`}
          >
            {player.totalPoints}
          </Text>
          {owner ? <CardChevron color={colors.muted} testID={`bbb-player-${player.userId}-chevron`} /> : null}
        </CardRow>
        );
      })}

      {!anyPoints ? (
        <Text style={ui.muted} testID="bbb-no-points">
          Ingen prestasjoner er registrert ennå.
        </Text>
      ) : null}

      {settlement ? <SettlementCard settlement={settlement} nameOf={nameOf} /> : null}

      <Text style={ui.muted}>
        Bingo = først på green · Bango = nærmest hullet · Bongo = først i hull.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  rank: { minWidth: 28, textAlign: 'center' },
  detail: { flex: 1, gap: 2 },
});
