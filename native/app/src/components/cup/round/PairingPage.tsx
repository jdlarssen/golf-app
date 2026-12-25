// #3174 (runde 6): hvem mot hvem, én gruppe om gangen. Appen har satt opp matchene. Med to
// spillere fra hvert lag finnes det bare to måter å sette opp singlene på, så «Bytt» er nok.
import { Fragment, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { partKey, singlesOn, type DraftGame, type DraftGroup, type Pairing } from '../../../../../../lib/cup/roundDraft';
import { formatMessage } from '../../../lib/kavalkadeCopy';
import { useStackedText } from '../../../lib/useStackedText';
import { KIND_TEXT, ROUND_TEXT, coverageText, holesLabel, rangeText } from '../../../lib/roundSetupCopy';
import { FONTS, TAP, useTheme } from '../../../theme';
import { Tap } from '../../Tap';
import { BottomSheet, Card, DoorRow, LinkButton, PageHead, Pills, PrimaryButton, SectionLabel, text } from './parts';

type NameOf = (id: string) => string;
type Team = 'team1' | 'team2';
const TEAMS: readonly Team[] = ['team1', 'team2'];
/** En spiller som har lag, men ingen gruppe. */
export type PlayerLeft = { id: string; team: Team };

export function PairingPage({
  games,
  groups,
  left,
  nameOf,
  notes,
  onSwap,
  onTrade,
  onDone,
}: {
  games: readonly DraftGame[];
  groups: readonly DraftGroup[];
  left: readonly PlayerLeft[];
  nameOf: NameOf;
  notes: readonly { id: string; text: string }[];
  onSwap: (groupIndex: number, key: string) => void;
  onTrade: (a: string, b: string) => void;
  onDone: () => void;
}) {
  const { colors } = useTheme();
  const [chosen, setChosen] = useState(0);
  const [moving, setMoving] = useState(false);
  const index = Math.min(chosen, groups.length - 1);
  const group = groups[index];
  const singles = games.filter((game) => game.kind === 'singles' && game.parts.length > 0);
  const canMove = groups.length > 1 || left.length > 0;
  return (
    <>
      <PageHead title={ROUND_TEXT.pairing} sub={singles.length > 0 ? ROUND_TEXT.pairingBody : ROUND_TEXT.pairingBodyTeams} />
      {groups.length > 1 ? (
        <View style={styles.groups}>
          <Pills
            value={index}
            onChange={setChosen}
            options={groups.map((_, i) => ({
              value: i,
              label: formatMessage(ROUND_TEXT.group, { n: i + 1 }),
              testID: `round-group-${i + 1}`,
            }))}
          />
        </View>
      ) : null}
      <TeamsCard games={games} group={group} nameOf={nameOf} />
      {singles.length > 0 ? (
        <>
          <SectionLabel>{KIND_TEXT.singles.name}</SectionLabel>
          <Card>
            {singles.map((game, g) => (
              <Fragment key={game.id}>
                {game.parts.map((part, i) => (
                  <SinglesRow
                    key={part.holes.from}
                    holes={part.holes}
                    pairs={singlesOn(game, i, group)}
                    nameOf={nameOf}
                    ruled={g > 0 || i > 0}
                    onSwap={() => onSwap(index, partKey(game, part))}
                    testID={`round-pair-${game.id}-${part.holes.from}`}
                  />
                ))}
              </Fragment>
            ))}
          </Card>
        </>
      ) : null}
      {canMove ? (
        <LinkButton label={ROUND_TEXT.movePlayer} onPress={() => setMoving(true)} testID="round-move-player" />
      ) : null}
      {notes.map((note) => (
        <Text key={note.id} style={[text.p13, styles.note, { color: colors.warningText }]} testID={`round-note-${note.id}`}>
          {note.text}
        </Text>
      ))}
      <View style={styles.push}>
        <PrimaryButton label={ROUND_TEXT.done} onPress={onDone} testID="round-pairing-done" />
      </View>
      {moving ? (
        <MoveSheet
          groups={groups}
          left={left}
          index={index}
          nameOf={nameOf}
          onTrade={(a, b) => {
            setMoving(false);
            onTrade(a, b);
          }}
          onClose={() => setMoving(false)}
        />
      ) : null}
    </>
  );
}

/** Spillene der laget møter laget, i rekkefølgen på kortet. */
const TEAM_KINDS = ['foursomes', 'greensome', 'bestBall'] as const;

/** Lagene i gruppa. Lagmatchene er gitt av dem, så hvert spill er én linje for alle hullene det går på. */
function TeamsCard({ games, group, nameOf }: { games: readonly DraftGame[]; group: DraftGroup; nameOf: NameOf }) {
  const { colors } = useTheme();
  const teams = `${group.team1.map(nameOf).join(' / ')} ${ROUND_TEXT.mot} ${group.team2.map(nameOf).join(' / ')}`;
  const played = TEAM_KINDS.map((kind) => ({
    lead: KIND_TEXT[kind].name as string,
    holes: games.filter((game) => game.kind === kind).flatMap((game) => game.parts.map((part) => part.holes)),
  }))
    .filter(({ holes }) => holes.length > 0)
    .map(({ lead, holes }) => ({ lead, line: `${teams} ${coverageText(holes)}.` }));
  const lines = played.length > 0 ? played : [{ lead: ROUND_TEXT.teamsInGroup as string, line: `${teams}.` }];
  return (
    <View style={[styles.info, { backgroundColor: colors.surface, borderColor: colors.border }]} testID="round-group-teams">
      {lines.map(({ lead, line }) => (
        <Text key={lead} style={[text.p13, { color: colors.muted }]}>
          <Text style={[styles.lead, { color: colors.text }]}>{`${lead}:`}</Text>
          {` ${line}`}
        </Text>
      ))}
    </View>
  );
}

function SinglesRow({
  holes,
  pairs,
  nameOf,
  ruled,
  onSwap,
  testID,
}: {
  holes: { from: number; to: number };
  pairs: readonly Pairing[];
  nameOf: NameOf;
  ruled: boolean;
  onSwap: () => void;
  testID: string;
}) {
  const { colors } = useTheme();
  const stacked = useStackedText();
  return (
    <View
      style={[styles.pairRow, stacked && styles.pairStacked, ruled && [styles.ruled, { borderTopColor: colors.divider }]]}
      testID={testID}
    >
      <Text style={[text.p13, !stacked && styles.holes, { color: colors.muted }]}>{holesLabel(holes)}</Text>
      <View style={stacked ? null : styles.grow}>
        {pairs.map(({ player1, player2 }) => (
          <Text key={player1} style={[text.t15, { color: colors.text }]}>
            {nameOf(player1)}
            <Text style={[styles.mot, { color: colors.muted }]}>{` ${ROUND_TEXT.mot} `}</Text>
            {nameOf(player2)}
          </Text>
        ))}
      </View>
      <Tap
        accessibilityRole="button"
        accessibilityLabel={formatMessage(ROUND_TEXT.swapLabel, { holes: `hull ${rangeText(holes)}` })}
        onPress={onSwap}
        style={[styles.swap, stacked && styles.swapStacked]}
        testID={`${testID}-swap`}
      >
        <Text style={[text.p13, styles.swapText, { color: colors.primary }]}>{ROUND_TEXT.swap}</Text>
      </Tap>
    </View>
  );
}

/** To spillere på samme lag bytter plass: først hvem, så med hvem. */
function MoveSheet({
  groups,
  left,
  index,
  nameOf,
  onTrade,
  onClose,
}: {
  groups: readonly DraftGroup[];
  left: readonly PlayerLeft[];
  index: number;
  nameOf: NameOf;
  onTrade: (a: string, b: string) => void;
  onClose: () => void;
}) {
  const [who, setWho] = useState<{ id: string; team: Team } | null>(null);
  const here = formatMessage(ROUND_TEXT.group, { n: index + 1 });
  // Alle på samme lag som ikke går i denne gruppa.
  const others = (team: Team) => [
    ...groups.flatMap((group, i) =>
      i === index ? [] : group[team].map((id) => ({ id, sub: formatMessage(ROUND_TEXT.group, { n: i + 1 }) })),
    ),
    ...left.filter((player) => player.team === team).map(({ id }) => ({ id, sub: ROUND_TEXT.notInGroup })),
  ];
  const rows = who
    ? others(who.team).map((row) => ({ ...row, onPress: () => onTrade(who.id, row.id) }))
    : TEAMS.filter((team) => others(team).length > 0).flatMap((team) =>
        groups[index][team].map((id) => ({ id, sub: here, onPress: () => setWho({ id, team }) })),
      );
  return (
    <BottomSheet
      title={who ? formatMessage(ROUND_TEXT.moveWith, { name: nameOf(who.id) }) : ROUND_TEXT.moveWho}
      onClose={onClose}
      testID="round-move-sheet"
    >
      <Card style={styles.moveList}>
        {rows.map((row, i) => (
          <DoorRow
            key={row.id}
            title={nameOf(row.id)}
            sub={row.sub}
            ruled={i > 0}
            onPress={row.onPress}
            testID={`round-move-${row.id}`}
          />
        ))}
      </Card>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1, minWidth: 0 },
  groups: { marginTop: 12 },
  info: { marginTop: 12, gap: 4, borderWidth: 1, borderRadius: 12, paddingVertical: 11, paddingHorizontal: 12 },
  lead: { fontFamily: FONTS.sansSemiBold },
  pairRow: { minHeight: 54, flexDirection: 'row', alignItems: 'center', gap: 10, paddingLeft: 12, paddingVertical: 5 },
  pairStacked: { flexDirection: 'column', alignItems: 'flex-start', gap: 2, paddingRight: 12 },
  ruled: { borderTopWidth: 1 },
  holes: { width: 78 },
  mot: { fontSize: 12, fontFamily: FONTS.sans },
  swap: { minHeight: TAP, minWidth: TAP, paddingHorizontal: 12, alignItems: 'center', justifyContent: 'center' },
  swapStacked: { paddingHorizontal: 0, alignItems: 'flex-start' },
  swapText: { fontFamily: FONTS.sansMedium },
  note: { marginTop: 10 },
  moveList: { marginTop: 14 },
  push: { marginTop: 'auto', paddingTop: 16 },
});
