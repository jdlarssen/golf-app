// #3174 (tegning 7): matchene i en bygget cuprunde. Få matcher: ett kort hver,
// dine først. Mange: én linje per gruppe med gruppas stilling, som åpnes.
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { AppCupMatch } from '../../../../../lib/cup/appCupView';
import type { CupSideAwardDetailRow, CupSideAwardHoleGroup } from '../../../../../lib/cup/sideAwardDetails';
import { CUP_APP_TEXT, CUP_TEXT, cupPoints } from '../../lib/cupCopy';
import { myCardLine, showAll, type CupLiveModel, type LiveGroup, type LiveRow } from '../../lib/cupLive';
import { formatMessage } from '../../lib/kavalkadeCopy';
import { pointsText } from '../../lib/roundMatchesCopy';
import { useStackedText } from '../../lib/useStackedText';
import { FONTS, interLine, useTheme } from '../../theme';
import { ChevronIcon } from '../icons/Icons';
import { Tap } from '../Tap';
import { FoldCard, MatchHeading, MatchRow, RowCard } from './MatchRows';

type Open = (match: AppCupMatch) => (() => void) | undefined;

function Row({ row, variant, open }: { row: LiveRow; variant: 'card' | 'row'; open: Open }) {
  const { colors } = useTheme();
  const { side1, side2 } = row.live;
  return (
    <MatchRow
      variant={variant}
      what={row.what}
      who={
        variant === 'card' ? (
          <>
            {side1} <Text style={[styles.mot, { color: colors.muted }]}>{CUP_TEXT.mot}</Text> {side2}
          </>
        ) : (
          `${side1} ${CUP_TEXT.mot} ${side2}`
        )
      }
      whoSpoken={`${side1} ${CUP_TEXT.mot} ${side2}`}
      sub={row.sub}
      right={row.right}
      rightIsText={!row.decided}
      onOpen={open(row.match)}
      testID={`cup-match-${row.match.gameId}`}
    />
  );
}

export function CupLiveMatches({
  model,
  open,
  onOpenCard,
}: {
  model: CupLiveModel;
  /** Veien inn i matchen, eller `undefined` når det ikke er noe å åpne. */
  open: Open;
  /** Åpne spillets side for rundekortet mitt. */
  onOpenCard: (gameId: string) => void;
}) {
  const { colors } = useTheme();
  const { mine, rest, groups, myCards } = model;

  if (!model.many) {
    return (
      <View style={[styles.list, styles.few]}>
        {mine.length > 0 ? <MatchHeading>{CUP_APP_TEXT.mineHeading}</MatchHeading> : null}
        {mine.map((row) => (
          <Row key={row.match.gameId} row={row} variant="card" open={open} />
        ))}
        {rest.length > 0 ? (
          <MatchHeading>{mine.length > 0 ? CUP_APP_TEXT.restHeading : CUP_TEXT.matchesHeading}</MatchHeading>
        ) : null}
        {rest.map((row) => (
          <Row key={row.match.gameId} row={row} variant="card" open={open} />
        ))}
      </View>
    );
  }

  return (
    <View style={[styles.list, styles.many]}>
      {myCards.map((card) => (
        <Tap
          key={card.gameId}
          accessibilityRole="button"
          onPress={() => onOpenCard(card.gameId)}
          style={[styles.door, { backgroundColor: colors.surface, borderColor: colors.border }]}
          testID={`cup-my-card-${card.gameId}`}
        >
          <View style={styles.doorText}>
            <Text style={[styles.strong, { color: colors.text }]}>
              {myCards.length > 1 ? `${CUP_APP_TEXT.mineFold} · ${card.label}` : CUP_APP_TEXT.mineFold}
            </Text>
            <Text style={[styles.sub, { color: colors.muted }]}>{myCardLine(card)}</Text>
          </View>
          <ChevronIcon direction="right" color={colors.primary} size={16} strokeWidth={2} />
        </Tap>
      ))}
      <MatchHeading>{CUP_APP_TEXT.allHeading}</MatchHeading>
      {groups.map((group) => (
        <GroupFold key={group.group.gameId} group={group} open={open} />
      ))}
    </View>
  );
}

function GroupFold({ group, open }: { group: LiveGroup; open: Open }) {
  const { colors } = useTheme();
  const [all, setAll] = useState(false);
  const rows = all ? group.rows : group.rows.slice(0, group.shown);
  return (
    <FoldCard
      title={group.group.label}
      sub={group.sub}
      right={group.score}
      testID={`cup-group-${group.group.gameId}`}
    >
      {() => [
        ...rows.map((row) => <Row key={row.match.gameId} row={row} variant="row" open={open} />),
        ...(rows.length < group.rows.length
          ? [
              <Tap
                key="all"
                accessibilityRole="button"
                onPress={() => setAll(true)}
                style={styles.all}
                testID={`cup-group-all-${group.group.gameId}`}
              >
                <Text style={[styles.strong, { color: colors.primary }]}>{showAll(group.rows.length)}</Text>
              </Tap>,
            ]
          : []),
      ]}
    </FoldCard>
  );
}

const SIDE_KIND = { ctp: CUP_TEXT.kindCtp, ld: CUP_TEXT.kindLd, gir: CUP_TEXT.kindGir } as const;

function sideOutcome(row: CupSideAwardDetailRow, teamName: (team: 1 | 2) => string): string | null {
  if (row.kind === 'gir') {
    if (!row.registered) return null;
    return row.teams.map((team) => `${teamName(team.team)} ${team.count ?? 0}`).join(' · ');
  }
  if (row.outcome === 'noWinner') return CUP_TEXT.sideAwardNoWinner;
  if (row.outcome !== 'won') return null;
  return row.winnerTeam === null
    ? row.winnerName
    : formatMessage(CUP_TEXT.sideAwardWinnerOnTeam, { name: row.winnerName ?? '', team: teamName(row.winnerTeam) });
}

/** Sidepoengene mens runden går. I en ferdig cup står de i `CupResults`. */
export function CupLiveSideAwards({
  awards,
  teamName,
}: {
  awards: readonly CupSideAwardHoleGroup[];
  teamName: (team: 1 | 2) => string;
}) {
  const { colors } = useTheme();
  const stacked = useStackedText();
  const rows = awards.flatMap((group) => group.rows);
  if (rows.length === 0) return null;
  const waiting = rows.some((row) => (row.kind === 'gir' ? !row.registered : row.outcome === 'unregistered'));
  return (
    <View style={[styles.list, styles.few]} testID="cup-live-side-awards">
      <MatchHeading>{CUP_APP_TEXT.sideHeading}</MatchHeading>
      <RowCard>
        {rows.map((row) => {
          const slot =
            row.kind !== 'gir' && row.showSlot
              ? ` ${formatMessage(CUP_TEXT.slotOfCount, { slot: row.slot, count: row.slotCount })}`
              : '';
          const outcome = sideOutcome(row, teamName);
          return (
            <View key={row.id} style={[styles.side, stacked && styles.sideStacked]}>
              <View style={stacked ? null : styles.doorText}>
                <Text style={[styles.sideName, { color: colors.text }]}>
                  {`${SIDE_KIND[row.kind]} · ${formatMessage(CUP_TEXT.holeShort, { n: row.holeNumber })}${slot}`}
                </Text>
                {outcome ? <Text style={[styles.sub, { color: colors.muted }]}>{outcome}</Text> : null}
              </View>
              <Text style={[styles.sub, { color: colors.muted }]}>
                {row.kind !== 'gir' && row.outcome === 'won' ? `+${cupPoints(row.points)}` : pointsText(row.points)}
              </Text>
            </View>
          );
        })}
      </RowCard>
      {waiting ? <Text style={[styles.later, { color: colors.muted }]}>{CUP_APP_TEXT.sideLater}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { gap: 8 },
  // Avstanden til det over: 18 pt til en overskrift, 12 pt til et kort.
  few: { marginTop: 8 },
  many: { marginTop: 12 },
  mot: { ...interLine(12, 16), fontFamily: FONTS.sans },
  door: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6, paddingHorizontal: 12, borderWidth: 1, borderRadius: 14 },
  doorText: { flex: 1, minWidth: 0 },
  strong: { ...interLine(14, 20, { multiline: true }), fontFamily: FONTS.sansSemiBold },
  sub: { ...interLine(13, 18, { multiline: true }), fontFamily: FONTS.sans },
  all: { minHeight: 56, justifyContent: 'center', paddingVertical: 6, paddingHorizontal: 12 },
  side: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 9, paddingHorizontal: 12 },
  sideStacked: { flexDirection: 'column', alignItems: 'flex-start', gap: 2 },
  sideName: { ...interLine(14, 20, { multiline: true }), fontFamily: FONTS.sans },
  later: { ...interLine(12, 16, { multiline: true }), fontFamily: FONTS.sans, marginTop: -2 },
});
