// Native (#1832): Wolf-visningen.
//
// To seksjoner, samme rekkefølge som på web: hvem som leder pakken, og
// deretter hvordan poengene ble delt ut hull for hull. Alle hullene på banen
// står i lista, som på nettsiden (#1990) — men et hull der ingenting har
// skjedd ennå er en smal linje, ikke et fullt kort, så lista ikke blir en
// vegg av atten kort.
//
// Ingen egen poengformel her. `totalPoints`, `stake` og `outcome` kommer
// ferdig fra motoren; dette laget setter norske ord på dem via
// `leaderboardModel` — som i sin tur klassifiserer via den DELTE
// `lib/wolf/holeLabels`, samme kilde webben bruker.
import { StyleSheet, Text, View } from 'react-native';
import type { WolfResult } from '../../../../../lib/scoring/modes/types';
import type { Settlement } from '../../../../../lib/scoring/settlement';
import {
  wolfCatchUpRuleLine,
  wolfChoiceLabel,
  wolfHoleHasStory,
  wolfHolePointsLine,
  wolfOutcomeLabel,
} from '../../lib/leaderboardModel';
import { FONTS, useTheme } from '../../theme';
import { firstOf, type CardOwnerOf } from './CardRow';
import { SettlementCard } from './SettlementCard';
import { LeaderTable, plainBoardCard } from './Table';

export function WolfView({
  result,
  settlement,
  nameOf,
  shortNameOf = nameOf,
  onOpenCard,
  cardOwnerOf = firstOf,
}: {
  result: WolfResult;
  /** Pengeoppgjøret (#2221), eller null når spillet ikke har kroner per poeng. */
  settlement: Settlement | null;
  nameOf: (userId: string) => string;
  /** Fornavnet i hintet på raden som åpner kortet. */
  shortNameOf?: (userId: string) => string;
  /** #3113: raden i stillingen åpner kortet til spilleren (avsluttet runde, deltaker). */
  onOpenCard?: (userId: string) => void;
  /** #3113: hvem kortet åpner (den første som fortsatt er med). */
  cardOwnerOf?: CardOwnerOf;
}) {
  const { colors, ui } = useTheme();
  const blindWolves = result.players.filter((player) => player.blindWolfWins > 0);
  // #2314: regelen for de siste hullene står der spillerne ser hvor langt bak
  // de ligger. Bare i spill med catch-up-regelen.
  const catchUpRule = wolfCatchUpRuleLine(result);

  return (
    <View testID="wolf-view">
      <LeaderTable
        testID="leaderboard-table"
        onOpenCard={onOpenCard}
        columns={[
          { key: 'rank', label: '#', flex: 0.5, numeric: true },
          { key: 'name', label: 'Navn', flex: 3 },
          { key: 'points', label: 'Poeng', numeric: true },
          { key: 'wolfHoles', label: 'Wolf', numeric: true },
        ]}
        rows={result.players.map((player) => ({
          key: player.userId,
          highlight: player.rank === 1,
          cardTarget: cardOwnerOf([player.userId]) ? { userId: player.userId, name: shortNameOf(player.userId) } : undefined,
          cells: [
            player.rank,
            nameOf(player.userId),
            player.totalPoints,
            player.wolfHolesPlayed,
          ],
        }))}
      />
      {catchUpRule ? (
        <Text
          style={[styles.rule, { color: colors.text, borderLeftColor: colors.border }]}
          testID="wolf-catch-up-rule"
        >
          <Text style={styles.ruleLead}>{catchUpRule.lead}</Text> {catchUpRule.rest}
        </Text>
      ) : null}
      <Text style={ui.muted}>Wolf = hull der spilleren selv var Wolf.</Text>

      {blindWolves.length > 0 ? (
        <Text style={ui.muted} testID="wolf-blind-pots">
          Blind Wolf-potter:{' '}
          {blindWolves
            .map((player) => `${nameOf(player.userId)} ${player.blindWolfWins}`)
            .join(' · ')}
        </Text>
      ) : null}

      {/* Rett under stillingen, over hull-for-hull-lista — som på nettsiden. */}
      {settlement ? <SettlementCard settlement={settlement} nameOf={nameOf} /> : null}

      <Text style={ui.sectionTitle}>Hull for hull</Text>
      {result.holes.length === 0 ? (
        <Text style={ui.muted} testID="wolf-holes-empty">
          Listen fylles etter hvert som wolfen velger.
        </Text>
      ) : (
        result.holes.map((hole) => {
          if (!wolfHoleHasStory(hole)) {
            // Wolfen er kjent fra rotasjonen før valget er tatt, så linja sier
            // hvem som skal velge. «Venter» på utfallet droppes: to venter-ord
            // etter hverandre sier ikke mer enn ett.
            return (
              <View
                key={hole.holeNumber}
                style={[styles.pendingRow, { borderBottomColor: colors.border }]}
                testID={`wolf-hole-${hole.holeNumber}`}
              >
                <Text style={[ui.muted, ui.num]} testID={`wolf-hole-${hole.holeNumber}-pending`}>
                  {`Hull ${hole.holeNumber} · par ${hole.par} · Wolf: ${nameOf(
                    hole.wolfUserId,
                  )} · ${wolfChoiceLabel(hole.choice, hole.partnerUserId, nameOf)}`}
                </Text>
              </View>
            );
          }
          const pointsLine = wolfHolePointsLine(hole.pointsByPlayer, nameOf);
          return (
            <View
              key={hole.holeNumber}
              style={[ui.card, plainBoardCard]}
              testID={`wolf-hole-${hole.holeNumber}`}
            >
              <View style={styles.holeHead}>
                <Text style={[ui.body, ui.num]}>
                  Hull {hole.holeNumber} · par {hole.par}
                </Text>
                {/* Stake står bare når den faktisk har vokst: «1×» på hvert
                    hull ville vært støy, en 3× er det spillerne snakker om. */}
                {hole.stake > 1 ? (
                  <View style={ui.badge}>
                    <Text style={[ui.badgeText, ui.num]}>{hole.stake}×</Text>
                  </View>
                ) : null}
              </View>
              <Text style={ui.muted} testID={`wolf-hole-${hole.holeNumber}-line`}>
                {`Wolf: ${nameOf(hole.wolfUserId)} · ${wolfChoiceLabel(
                  hole.choice,
                  hole.partnerUserId,
                  nameOf,
                )} · ${wolfOutcomeLabel(hole.outcome)}`}
              </Text>
              {pointsLine ? (
                <Text
                  style={[ui.muted, ui.num]}
                  testID={`wolf-hole-${hole.holeNumber}-points`}
                >
                  {pointsLine}
                </Text>
              ) : null}
            </View>
          );
        })
      )}

      <Text style={ui.muted}>
        {result.scoring === 'net' ? 'Spilles på netto.' : 'Spilles på brutto.'}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  rule: {
    borderLeftWidth: 3,
    paddingLeft: 10,
    paddingVertical: 2,
    marginVertical: 8,
    fontSize: 13,
    lineHeight: 19,
    fontFamily: FONTS.sans,
  },
  ruleLead: { fontFamily: FONTS.sansSemiBold },
  holeHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  // Flukter med teksten inni kortene (16 pt inn), med en hårstrek under i
  // stedet for en ramme. Én tekstlinje er ca. 28 pt; et langt navn bryter
  // over to linjer i stedet for å kuttes, og selv da tar et uspilt hull under
  // halvparten av plassen til et kort.
  pendingRow: {
    paddingVertical: 6,
    paddingHorizontal: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
});
