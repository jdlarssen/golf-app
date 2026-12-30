// #3174: ett spill i runden. Når en ny match starter, hvem som møtes, hva som avgjør, og
// hva matchen er verdt. Endringene ligger i skjermen til du trykker «Lagre».
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { HoleRange } from '../../../../../../lib/scoring/holeSegment';
import {
  ROUND_INTERVALS,
  everyNthHole,
  holesOverlap,
  intervalOf,
  isTeamBallKind,
  newPart,
  samePoints,
  withPart,
  withScoring,
  withWinPoints,
  type BestBallScoring,
  type DraftGame,
  type DraftPart,
  type RoundInterval,
} from '../../../../../../lib/cup/roundDraft';
import { cupPoints } from '../../../lib/cupCopy';
import { formatMessage } from '../../../lib/kavalkadeCopy';
import { useStackedText } from '../../../lib/useStackedText';
import { INTERVAL_TEXT, KIND_TEXT, ROUND_TEXT, gameCountLine, holesLabel, rangeText, teamBallClosesLine } from '../../../lib/roundSetupCopy';
import { fraunces, TAP, useTheme } from '../../../theme';
import { LukkIcon } from '../../icons/Icons';
import { Tap } from '../../Tap';
import { Card, Label, LinkButton, PageHead, PartStrip, Pills, PrimaryButton, RadioMark, Stepper, text } from './parts';

const OWN = 'egne';
const MAX_POINTS = 20;

export function GamePage({
  game,
  isNew,
  onChange,
  onSave,
  onRemove,
}: {
  game: DraftGame;
  isNew: boolean;
  onChange: (game: DraftGame) => void;
  onSave: () => void;
  onRemove: () => void;
}) {
  const { colors } = useTheme();
  const [own, setOwn] = useState(() => intervalOf(game.parts) === null);
  // Hullene du valgte selv, om du er innom et av de faste valgene.
  const [ownParts, setOwnParts] = useState<DraftPart[]>(() => (own ? game.parts : []));
  const [perPart, setPerPart] = useState(false);
  /** Første hull i et strekk som ikke har fått siste hull ennå. */
  const [first, setFirst] = useState<number | null>(null);
  const singles = game.kind === 'singles';
  const same = samePoints(game.parts);
  const split = game.parts.length > 0 && (perPart || same === null);

  const choose = (value: RoundInterval | typeof OWN) => {
    if (own) setOwnParts(game.parts);
    setFirst(null);
    setOwn(value === OWN);
    if (value === OWN) {
      if (!own) onChange({ ...game, parts: ownParts });
      return;
    }
    if (!own && intervalOf(game.parts) === value) return;
    onChange({ ...game, parts: everyNthHole(value).map(newPart) });
  };
  const setParts = (change: (part: DraftPart, index: number) => DraftPart) =>
    onChange({ ...game, parts: game.parts.map(change) });

  const allowance = (
    <Stepper
      label={ROUND_TEXT.allowance}
      value={game.allowancePct}
      display={`${game.allowancePct}\u00A0%`}
      min={0}
      max={100}
      step={5}
      onChange={(allowancePct) => onChange({ ...game, allowancePct })}
      testID="round-allowance"
    />
  );

  return (
    <>
      <PageHead title={KIND_TEXT[game.kind].name} sub={KIND_TEXT[game.kind].long} />

      <Label>{ROUND_TEXT.whenNew}</Label>
      <Pills<RoundInterval | typeof OWN>
        value={own ? OWN : (intervalOf(game.parts) ?? OWN)}
        onChange={choose}
        options={[
          ...ROUND_INTERVALS.map((n) => ({ value: n, label: INTERVAL_TEXT[n], testID: `round-interval-${n}` })),
          { value: OWN, label: ROUND_TEXT.ownHoles, testID: 'round-interval-own' },
        ]}
      />
      {own ? (
        <OwnHoles game={game} first={first} setFirst={setFirst} onChange={onChange} />
      ) : (
        <View style={styles.strip}>
          <PartStrip games={[game]} label={(own, i) => rangeText(own.parts[i].holes)} />
        </View>
      )}
      {singles && game.parts.length > 0 ? <CountLine game={game} /> : null}
      {isTeamBallKind(game.kind) && game.parts.length > 0 ? (
        <Text style={[text.p13, styles.countLine, { color: colors.muted }]} testID="round-team-ball-closes">
          {teamBallClosesLine(game.parts.map((part) => part.holes))}
        </Text>
      ) : null}

      {singles && game.parts.length > 1 ? (
        <>
          <Label>{ROUND_TEXT.opponents}</Label>
          <Pills
            value={game.opponents}
            onChange={(opponents) => onChange({ ...game, opponents })}
            options={[
              { value: 'new', label: ROUND_TEXT.opponentsNew, testID: 'round-opponents-new' },
              { value: 'same', label: ROUND_TEXT.opponentsSame, testID: 'round-opponents-same' },
            ]}
          />
        </>
      ) : null}
      {game.kind !== 'bestBall' ? null : <Scoring game={game} onChange={(scoring) => onChange(withScoring(game, scoring))} />}

      {split ? (
        <PointsPerPart
          parts={game.parts}
          onChange={(index, part) => setParts((old, i) => (i === index ? part : old))}
          onSame={() => {
            const [{ winPoints, tiePoints }] = game.parts;
            setPerPart(false);
            setParts((part) => ({ ...part, winPoints, tiePoints }));
          }}
        />
      ) : null}

      {same && !split ? (
        <>
          <Pair
            left={
              <>
                <Label>{singles ? ROUND_TEXT.pointsPerMatch : ROUND_TEXT.pointsWin}</Label>
                <WinStepper
                  label={singles ? ROUND_TEXT.pointsPerMatch : ROUND_TEXT.pointsWin}
                  part={game.parts[0]}
                  onChange={({ winPoints }) => setParts((part) => withWinPoints(part, winPoints))}
                  testID="round-win"
                />
              </>
            }
            right={
              singles ? (
                <>
                  <Label>{ROUND_TEXT.allowance}</Label>
                  {allowance}
                </>
              ) : (
                <>
                  <Label>{ROUND_TEXT.pointsTie}</Label>
                  <TieStepper
                    part={game.parts[0]}
                    onChange={({ tiePoints }) => setParts((part) => ({ ...part, tiePoints }))}
                    testID="round-tie"
                  />
                </>
              )
            }
          />
          {singles ? <TieLine points={same.tiePoints} /> : null}
          {singles || game.parts.length > 1 ? (
            <LinkButton label={ROUND_TEXT.morePoints} onPress={() => setPerPart(true)} testID="round-more-points" />
          ) : null}
        </>
      ) : null}

      {singles && same && !split ? null : (
        <>
          <Label>{ROUND_TEXT.allowance}</Label>
          {allowance}
        </>
      )}

      <View style={styles.push}>
        <PrimaryButton
          label={isNew ? KIND_TEXT[game.kind].add : ROUND_TEXT.saveGame}
          onPress={onSave}
          disabled={game.parts.length === 0 || first !== null}
          testID="round-game-save"
        />
        {isNew ? null : (
          <LinkButton label={ROUND_TEXT.removeGame} onPress={onRemove} danger centered testID="round-game-remove" />
        )}
      </View>
    </>
  );
}

function CountLine({ game }: { game: DraftGame }) {
  const { colors } = useTheme();
  return (
    <Text style={[text.p13, styles.countLine, { color: colors.muted }]} testID="round-game-count">
      {gameCountLine(game)}
    </Text>
  );
}

function TieLine({ points }: { points: number }) {
  const { colors } = useTheme();
  return (
    <Text style={[text.p13, styles.countLine, { color: colors.muted }]} testID="round-tie-line">
      {formatMessage(ROUND_TEXT.tieLine, { points: cupPoints(points) })}
    </Text>
  );
}

function Pair({ left, right }: { left: React.ReactNode; right: React.ReactNode }) {
  const stacked = useStackedText();
  if (stacked) {
    return (
      <>
        {left}
        {right}
      </>
    );
  }
  return (
    <View style={styles.pair}>
      <View style={styles.half}>{left}</View>
      <View style={styles.half}>{right}</View>
    </View>
  );
}

function WinStepper({
  label,
  part,
  onChange,
  testID,
}: {
  label: string;
  part: DraftPart;
  onChange: (part: DraftPart) => void;
  testID: string;
}) {
  return (
    <Stepper
      label={label}
      value={part.winPoints}
      display={cupPoints(part.winPoints)}
      min={1}
      max={MAX_POINTS}
      step={1}
      onChange={(points) => onChange(withWinPoints(part, points))}
      testID={testID}
    />
  );
}

function TieStepper({ part, onChange, testID }: { part: DraftPart; onChange: (part: DraftPart) => void; testID: string }) {
  return (
    <Stepper
      label={ROUND_TEXT.pointsTie}
      value={part.tiePoints}
      display={cupPoints(part.tiePoints)}
      min={0}
      max={part.winPoints}
      step={0.5}
      onChange={(tiePoints) => onChange({ ...part, tiePoints })}
      testID={testID}
    />
  );
}

/** Seier og likt for hvert strekk. */
function PointsPerPart({
  parts,
  onChange,
  onSame,
}: {
  parts: readonly DraftPart[];
  onChange: (index: number, part: DraftPart) => void;
  onSame: () => void;
}) {
  const { colors } = useTheme();
  return (
    <View testID="round-points-per-part">
      {parts.map((part, i) => (
        <View key={part.holes.from}>
          <Text style={[text.t18, styles.partHead, { color: colors.text }]} accessibilityRole="header">
            {holesLabel(part.holes)}
          </Text>
          <Pair
            left={
              <>
                <Label>{ROUND_TEXT.pointsWin}</Label>
                <WinStepper
                  label={`${ROUND_TEXT.pointsWin}, ${holesLabel(part.holes)}`}
                  part={part}
                  onChange={(next) => onChange(i, next)}
                  testID={`round-win-${part.holes.from}`}
                />
              </>
            }
            right={
              <>
                <Label>{ROUND_TEXT.pointsTie}</Label>
                <TieStepper part={part} onChange={(next) => onChange(i, next)} testID={`round-tie-${part.holes.from}`} />
              </>
            }
          />
        </View>
      ))}
      {parts.length > 1 ? (
        <LinkButton label={ROUND_TEXT.samePoints} onPress={onSame} testID="round-same-points" />
      ) : null}
    </View>
  );
}

function Scoring({ game, onChange }: { game: DraftGame; onChange: (scoring: BestBallScoring) => void }) {
  const { colors } = useTheme();
  const options: { value: BestBallScoring; title: string; hint: string }[] = [
    { value: 'holes', title: ROUND_TEXT.scoringHoles, hint: ROUND_TEXT.scoringHolesHint },
    { value: 'strokes', title: ROUND_TEXT.scoringStrokes, hint: ROUND_TEXT.scoringStrokesHint },
  ];
  return (
    <>
      <Label>{ROUND_TEXT.scoring}</Label>
      <View style={styles.stack}>
        {options.map(({ value, title, hint }) => {
          const on = game.scoring === value;
          return (
            <Tap
              key={value}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              onPress={() => onChange(value)}
              style={[
                styles.choice,
                on
                  ? { borderWidth: 2, padding: 11, borderColor: colors.primary, backgroundColor: colors.chosenFill }
                  : { borderColor: colors.border, backgroundColor: colors.surface },
              ]}
              testID={`round-scoring-${value}`}
            >
              <RadioMark on={on} />
              <View style={styles.half}>
                <Text style={[text.b14, { color: colors.text }]}>{title}</Text>
                <Text style={[text.p13, { color: on ? colors.text : colors.muted }]}>{hint}</Text>
              </View>
            </Tap>
          );
        })}
      </View>
    </>
  );
}

/** Seks i hver rad: brede nok til å treffe, også på den smaleste telefonen. */
const HOLE_ROWS = [0, 6, 12].map((start) => Array.from({ length: 6 }, (_, i) => start + i + 1));

/** Første trykk er første hull, andre trykk er siste. To trykk på samme hull er ett hull. */
function OwnHoles({
  game,
  first,
  setFirst,
  onChange,
}: {
  game: DraftGame;
  first: number | null;
  setFirst: (hole: number | null) => void;
  onChange: (game: DraftGame) => void;
}) {
  const { colors } = useTheme();
  const [taken, setTaken] = useState<number | null>(null);

  const press = (hole: number) => {
    const range: HoleRange = first === null ? { from: hole, to: hole } : { from: Math.min(first, hole), to: Math.max(first, hole) };
    const clash = game.parts.find((part) => holesOverlap(part.holes, range));
    if (clash) {
      setTaken(Math.max(clash.holes.from, range.from));
      return;
    }
    setTaken(null);
    if (first === null) {
      setFirst(hole);
      return;
    }
    setFirst(null);
    const next = withPart(game, range);
    if (next) onChange(next);
  };

  return (
    <>
      <Label>{first === null ? ROUND_TEXT.pickHoles : ROUND_TEXT.pickLast}</Label>
      <View style={styles.holes} testID="round-hole-grid">
        {HOLE_ROWS.map((row) => (
          <View key={row[0]} style={styles.holeRow}>
            {row.map((hole) => {
              const on = hole === first || game.parts.some(({ holes }) => hole >= holes.from && hole <= holes.to);
              return (
                <Tap
                  key={hole}
                  accessibilityRole="button"
                  accessibilityLabel={`Hull ${hole}`}
                  accessibilityState={{ selected: on }}
                  onPress={() => press(hole)}
                  style={[
                    styles.hole,
                    on
                      ? { backgroundColor: colors.primary, borderColor: colors.primary }
                      : { backgroundColor: colors.surface, borderColor: colors.fieldBorder },
                  ]}
                  testID={`round-hole-${hole}`}
                >
                  <Text style={[styles.holeText, { color: on ? colors.onPrimary : colors.text }]} maxFontSizeMultiplier={1.8}>
                    {hole}
                  </Text>
                </Tap>
              );
            })}
          </View>
        ))}
      </View>
      {taken !== null ? (
        <Text style={[text.p13, styles.clash, { color: colors.danger }]} accessibilityLiveRegion="polite" testID="round-hole-taken">
          {formatMessage(ROUND_TEXT.holeTaken, { hole: taken })}
        </Text>
      ) : null}
      {game.parts.length === 0 ? (
        <Text style={[text.p13, styles.clash, { color: colors.muted }]} testID="round-no-holes">
          {ROUND_TEXT.noHoles}
        </Text>
      ) : (
        <Card style={styles.ranges}>
          {game.parts.map((part, i) => (
            <View
              key={part.holes.from}
              style={[styles.range, i > 0 && [styles.ruled, { borderTopColor: colors.divider }]]}
              testID={`round-range-${part.holes.from}`}
            >
              <Text style={[text.b14, styles.half, { color: colors.text }]}>{holesLabel(part.holes)}</Text>
              <Tap
                accessibilityRole="button"
                accessibilityLabel={formatMessage(ROUND_TEXT.removeHoles, { holes: `hull ${rangeText(part.holes)}` })}
                onPress={() => {
                  setTaken(null);
                  onChange({ ...game, parts: game.parts.filter((other) => other !== part) });
                }}
                style={styles.remove}
                testID={`round-range-remove-${part.holes.from}`}
              >
                <LukkIcon color={colors.muted} size={18} strokeWidth={2} />
              </Tap>
            </View>
          ))}
        </Card>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  strip: { marginTop: 9, marginBottom: 8 },
  countLine: { marginTop: 8 },
  pair: { flexDirection: 'row', gap: 10, alignItems: 'flex-end' },
  half: { flex: 1, minWidth: 0 },
  partHead: { marginTop: 18 },
  stack: { gap: 8 },
  choice: { minHeight: 56, borderWidth: 1, borderRadius: 14, padding: 12, flexDirection: 'row', gap: 10 },
  holes: { gap: 4 },
  holeRow: { flexDirection: 'row', gap: 4 },
  hole: { flex: 1, minHeight: TAP, borderWidth: 1, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  holeText: { ...fraunces(500, 16, 20), textAlign: 'center' },
  clash: { marginTop: 8 },
  ranges: { marginTop: 12 },
  range: { flexDirection: 'row', alignItems: 'center', minHeight: TAP, paddingLeft: 12 },
  ruled: { borderTopWidth: 1 },
  remove: { width: TAP, minHeight: TAP, alignItems: 'center', justifyContent: 'center' },
  push: { marginTop: 'auto', paddingTop: 16 },
});
