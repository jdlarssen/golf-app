// #3174 (tegning 6): «Matchene dine» på spillets side for et rundekort. Alt
// regnes av bundelen og de lokale slagene, så det virker uten nett.
import { StyleSheet, Text, View } from 'react-native';
import type { MatchOverview, OwnMatch } from '../../lib/roundMatches';
import { pointsFor } from '../../lib/roundMatches';
import { cupPoints, CUP_TEXT } from '../../lib/cupCopy';
import {
  afterHoleLine,
  capitalized,
  decidedLine,
  finishedCount,
  nextOnHole,
  notStartedCount,
  pointsText,
  pointsWon,
  ROUND_MATCH_TEXT,
  standingText,
  tallyLine,
} from '../../lib/roundMatchesCopy';
import { FONTS, interLine, useTheme } from '../../theme';
import { FoldCard, MatchHeading, MatchRow, RowCard, type MatchRowProps } from '../cup/MatchRows';

export function OwnMatches({
  overview,
  onOpen,
}: {
  overview: MatchOverview;
  /** Åpne tavla for matchen. */
  onOpen: (gameId: string) => void;
}) {
  const { colors } = useTheme();
  const { now, finished, notStarted, tally, through, many, nextStart } = overview;
  if (now.length + finished.length + notStarted.length === 0) {
    return overview.loaded ? null : (
      <Text style={[styles.missing, { color: colors.muted }]} testID="own-matches-missing">
        {ROUND_MATCH_TEXT.missing}
      </Text>
    );
  }

  const base = (row: OwnMatch): Omit<MatchRowProps, 'right'> => ({
    what: `${row.type} · ${row.holes}`,
    who: row.against,
    whoSpoken: row.against,
    onOpen: () => onOpen(row.match.id),
    testID: `own-match-${row.match.id}`,
  });
  const nowRow = (row: OwnMatch): MatchRowProps => ({
    ...base(row),
    sub: afterHoleLine(row.standing.state === 'ongoing' ? through : null, row.match.winPoints),
    right: standingText(row.standing, row.side),
  });
  const finishedRow = (row: OwnMatch): MatchRowProps => {
    // «Avslutt likevel» kan stoppe en match før den er avgjort. Den gir ingen poeng.
    if (row.standing.state !== 'decided') return { ...base(row), sub: CUP_TEXT.matchEnded, right: '' };
    return {
      ...base(row),
      sub: decidedLine(row.standing, row.side, row.alone),
      right: many ? standingText(row.standing, row.side) : pointsWon(pointsFor(row)),
    };
  };
  const waitingRow = (row: OwnMatch): MatchRowProps => ({
    ...base(row),
    // Før start er det ingen tavle å åpne.
    onOpen: undefined,
    sub: pointsText(row.match.winPoints),
    right: '',
  });
  const rows = (list: OwnMatch[], build: (row: OwnMatch) => MatchRowProps) => () =>
    list.map((row) => <MatchRow key={row.match.id} variant="row" {...build(row)} />);
  const cards = (list: OwnMatch[], build: (row: OwnMatch) => MatchRowProps) =>
    list.map((row) => <MatchRow key={row.match.id} variant="card" {...build(row)} />);

  if (!many) {
    return (
      <View style={styles.list} testID="own-matches">
        {now.length > 0 ? <MatchHeading>{ROUND_MATCH_TEXT.nowHeading}</MatchHeading> : null}
        {cards(now, nowRow)}
        {finished.length > 0 ? <MatchHeading>{ROUND_MATCH_TEXT.finishedHeading}</MatchHeading> : null}
        {cards(finished, finishedRow)}
        {notStarted.length > 0 ? (
          <MatchHeading>
            {now.length + finished.length > 0 ? ROUND_MATCH_TEXT.notStartedHeading : ROUND_MATCH_TEXT.heading}
          </MatchHeading>
        ) : null}
        {cards(notStarted, waitingRow)}
      </View>
    );
  }

  return (
    <View style={styles.list} testID="own-matches">
      {now.length > 0 ? (
        <>
          <MatchHeading>{ROUND_MATCH_TEXT.nowHeading}</MatchHeading>
          <RowCard testID="own-matches-now">{rows(now, nowRow)()}</RowCard>
        </>
      ) : null}
      {finished.length + notStarted.length > 0 ? (
        <MatchHeading>{now.length > 0 ? ROUND_MATCH_TEXT.restHeading : ROUND_MATCH_TEXT.heading}</MatchHeading>
      ) : null}
      {finished.length > 0 ? (
        <FoldCard
          title={finishedCount(finished.length)}
          sub={capitalized(tallyLine(tally))}
          right={cupPoints(tally.points)}
          testID="own-matches-finished"
        >
          {rows(finished, finishedRow)}
        </FoldCard>
      ) : null}
      {notStarted.length > 0 ? (
        <FoldCard
          title={notStartedCount(notStarted.length)}
          sub={nextStart === null ? null : nextOnHole(nextStart)}
          testID="own-matches-waiting"
        >
          {rows(notStarted, waitingRow)}
        </FoldCard>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { gap: 8 },
  missing: { ...interLine(13, 18, { multiline: true }), fontFamily: FONTS.sans, marginTop: 8 },
});
