// #3199 (tegningen «Trekningen»): ballene i runde 1 og hvem som møter hvem, og
// valgene for hele sluttspillet på én linje hver. Skjermen viser og melder valg;
// veiviseren holder dem. «Neste» er veiviserens.
import { useState, type ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { TEE_INTERVAL_CHOICES, type TeeInterval } from '../../../../../lib/games/flightTeeTimes';
import { MINI_CUP_TIE_RULES, type MiniCupTieRule } from '../../../../../lib/games/miniCup';
import { knockoutMatchName } from '../../../../../lib/knockout/bracket';
import { ballTeeOffs } from '../../../../../lib/knockout/roundPlan';
import { KNOCKOUT_ROUND2_FOR, type KnockoutRound2For, type KnockoutSize } from '../../../../../lib/knockout/setup';
import { formatStubClock } from '../../lib/homeDates';
import { MINI_CUP_SETUP_TEXT } from '../../lib/formatSetupCopy';
import type { Draw, DrawWay } from '../../lib/knockoutSetup';
import { DRAW_TEXT, round2ForText } from '../../lib/knockoutSetupCopy';
import { MINI_CUP_TEXT, miniCupT } from '../../lib/miniCupCopy';
import { useStackedText } from '../../lib/useStackedText';
import { FONTS, useTheme } from '../../theme';
import { Card, OutlinedButton, RadioMark, text } from '../cup/round/parts';
import { ValueRow } from '../knockout/parts';
import { Tap } from '../Tap';

/** Tak på den største teksten, så «Trekningen» får plass på én linje på en 375-telefon. */
const TITLE_CAP = 2.3;

type Row = 'way' | 'tie' | 'round2' | 'interval' | 'allowance';

export function KnockoutDrawStep({
  size,
  draw,
  nameOf,
  canDrawByHandicap,
  teeOffAt,
  intervalMinutes,
  tie,
  round2For,
  allowancePct,
  allowanceField,
  onDraw,
  onSwap,
  onInterval,
  onTie,
  onRound2For,
}: {
  size: KnockoutSize;
  draw: Draw;
  nameOf: (userId: string) => string;
  canDrawByHandicap: boolean;
  /** Når ball A går ut. */
  teeOffAt: string;
  intervalMinutes: TeeInterval;
  tie: MiniCupTieRule;
  round2For: KnockoutRound2For;
  allowancePct: number;
  /** Samme felt som under de avanserte innstillingene. */
  allowanceField: ReactNode;
  onDraw: (way: DrawWay) => void;
  onSwap: (one: string, other: string) => void;
  onInterval: (minutes: TeeInterval) => void;
  onTie: (tie: MiniCupTieRule) => void;
  onRound2For: (round2For: KnockoutRound2For) => void;
}) {
  const { colors } = useTheme();
  const [chosen, setChosen] = useState<string | null>(null);
  const [open, setOpen] = useState<Row | null>(null);
  const teeOffs = ballTeeOffs(teeOffAt, intervalMinutes, draw.balls.length);
  const round2 = round2ForText(size);
  const isFixed = draw.way === 'handicap' && !draw.isSwapped;

  const press = (userId: string) => {
    if (chosen !== null) onSwap(chosen, userId);
    setChosen(chosen === null ? userId : null);
  };
  const drawAgain = (way: DrawWay) => {
    setChosen(null);
    onDraw(way);
  };

  const row = (id: Row, label: string, value: string, body: ReactNode) => (
    <View key={id}>
      <ValueRow
        label={label}
        value={value}
        expanded={open === id}
        ruled={id !== 'way'}
        onPress={() => setOpen(open === id ? null : id)}
        testID={`draw-row-${id}`}
      />
      {open === id ? body : null}
    </View>
  );

  return (
    <View testID="create-step-draw" style={styles.root}>
      <View style={styles.head}>
        <Text
          accessibilityRole="header"
          style={[text.t26, styles.title, { color: colors.text }]}
          maxFontSizeMultiplier={TITLE_CAP}
          testID="create-step-title"
        >
          {DRAW_TEXT.title}
        </Text>
        {chosen !== null ? (
          <OutlinedButton label={DRAW_TEXT.cancel} onPress={() => setChosen(null)} small style={styles.headButton} testID="draw-cancel" />
        ) : isFixed ? null : (
          <OutlinedButton label={DRAW_TEXT.again} onPress={() => drawAgain('random')} small style={styles.headButton} testID="draw-again" />
        )}
      </View>
      <Text style={[text.p13, styles.hint, { color: colors.muted }]} accessibilityLiveRegion="polite" testID="draw-hint">
        {chosen === null ? DRAW_TEXT.tapTwo : DRAW_TEXT.tapOther(nameOf(chosen))}
      </Text>

      {draw.balls.map((seats, i) => {
        const ball = i + 1;
        const match = (id: 'sf1' | 'sf2', one: string, other: string) => {
          const name = knockoutMatchName({ size, round: 1, ball }, id);
          return (
            <Match
              name={name && miniCupT('matchName', { match: name.name, place: name.name === 'for_place' ? name.place : 0 })}
              players={[one, other]}
              nameOf={nameOf}
              ball={ball}
              ruled={id === 'sf2'}
              chosen={chosen}
              onPress={press}
            />
          );
        };
        return (
          <View key={ball} testID={`draw-ball-${ball}`}>
            <View style={styles.ballHead} accessible accessibilityRole="header">
              <Text style={[text.p12, styles.semi, { color: colors.muted }]}>{DRAW_TEXT.ball(ball)}</Text>
              <Text style={[text.p12, styles.semi, { color: colors.muted }]}>{formatStubClock(teeOffs[i])}</Text>
            </View>
            <Card>
              {match('sf1', seats[0], seats[1])}
              {match('sf2', seats[2], seats[3])}
            </Card>
          </View>
        );
      })}

      <Text accessibilityRole="header" style={[text.p12, styles.semi, styles.choices, { color: colors.muted }]}>
        {DRAW_TEXT.choices}
      </Text>
      <Card>
        {row(
          'way',
          DRAW_TEXT.way,
          draw.isSwapped ? DRAW_TEXT.swapped : DRAW_TEXT.ways[draw.way].title,
          <Options
            id="way"
            options={(['random', 'handicap'] as const).map((way) => {
              const isOff = way === 'handicap' && !canDrawByHandicap;
              return { value: way, title: DRAW_TEXT.ways[way].title, hint: isOff ? DRAW_TEXT.handicapMissing : DRAW_TEXT.ways[way].hint, isOff };
            })}
            selected={draw.isSwapped ? null : draw.way}
            onSelect={drawAgain}
          />,
        )}
        {row(
          'tie',
          DRAW_TEXT.tie,
          MINI_CUP_SETUP_TEXT.ties[tie].title,
          <Options
            id="tie"
            options={MINI_CUP_TIE_RULES.map((value) => ({ value, ...MINI_CUP_SETUP_TEXT.ties[value] }))}
            selected={tie}
            onSelect={onTie}
          />,
        )}
        {row(
          'round2',
          DRAW_TEXT.round2,
          round2[round2For].title,
          <Options
            id="round2"
            options={KNOCKOUT_ROUND2_FOR.map((value) => ({ value, ...round2[value] }))}
            selected={round2For}
            onSelect={onRound2For}
          />,
        )}
        {row(
          'interval',
          DRAW_TEXT.interval,
          DRAW_TEXT.minutes(intervalMinutes),
          <Options
            id="interval"
            options={TEE_INTERVAL_CHOICES.map((value) => ({ value, title: DRAW_TEXT.minutes(value) }))}
            selected={intervalMinutes}
            onSelect={onInterval}
          />,
        )}
        {row(
          'allowance',
          DRAW_TEXT.allowance,
          DRAW_TEXT.percent(allowancePct),
          <View style={styles.field}>{allowanceField}</View>,
        )}
      </Card>
    </View>
  );
}

/** «Kvartfinale», og de to navnene som kan byttes. */
function Match({
  name,
  players,
  nameOf,
  ball,
  ruled,
  chosen,
  onPress,
}: {
  name: string | null;
  players: readonly [string, string];
  nameOf: (userId: string) => string;
  ball: number;
  ruled: boolean;
  chosen: string | null;
  onPress: (userId: string) => void;
}) {
  const { colors } = useTheme();
  // Med stor tekst står navnene under hverandre, ellers brytes de midt i ordet.
  const stacked = useStackedText();
  const player = (userId: string, opponent: string) => {
    const on = userId === chosen;
    return (
      <Tap
        accessibilityRole="button"
        accessibilityLabel={DRAW_TEXT.meets(nameOf(userId), nameOf(opponent), ball)}
        accessibilityState={{ selected: on }}
        onPress={() => onPress(userId)}
        style={[
          styles.player,
          stacked ? null : styles.grow,
          on
            ? { backgroundColor: colors.chosenFill, borderColor: colors.primary, borderWidth: 2 }
            : { backgroundColor: colors.bg, borderColor: colors.fieldBorder },
        ]}
        testID={`draw-player-${userId}`}
      >
        <Text style={[styles.name, on && styles.semi, { color: colors.text }]}>{nameOf(userId)}</Text>
      </Tap>
    );
  };
  const [one, other] = players;
  return (
    <View style={ruled ? { borderTopWidth: 1, borderTopColor: colors.divider } : null}>
      <Text style={[text.p13, styles.matchName, { color: colors.muted }]}>{name}</Text>
      <View style={[styles.players, stacked && styles.playersStacked]}>
        {player(one, other)}
        <Text style={[text.p12, stacked && styles.center, { color: colors.muted }]}>{MINI_CUP_TEXT.versusWord}</Text>
        {player(other, one)}
      </View>
    </View>
  );
}

function Options<T extends string | number>({
  id,
  options,
  selected,
  onSelect,
}: {
  id: Row;
  options: readonly { value: T; title: string; hint?: string; isOff?: boolean }[];
  selected: T | null;
  onSelect: (value: T) => void;
}) {
  const { colors } = useTheme();
  return (
    <View accessibilityRole="radiogroup">
      {options.map(({ value, title, hint, isOff = false }, i) => {
        const on = value === selected;
        return (
          <Tap
            key={value}
            accessibilityRole="radio"
            accessibilityState={{ selected: on, checked: on, disabled: isOff }}
            disabled={isOff}
            onPress={() => {
              if (!on) onSelect(value);
            }}
            style={[styles.option, i > 0 && { borderTopWidth: 1, borderTopColor: colors.divider }, isOff && styles.off]}
            testID={`draw-${id}-${value}`}
          >
            <RadioMark on={on} />
            <View style={styles.grow}>
              <Text style={[on ? text.b14 : text.p14, { color: colors.text }]}>{title}</Text>
              {hint ? <Text style={[text.p13, { color: colors.muted }]}>{hint}</Text> : null}
            </View>
          </Tap>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  // Tegningen har alt 16 fra kanten; skjermen har 20.
  root: { marginHorizontal: -4 },
  head: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', alignContent: 'center', justifyContent: 'space-between', gap: 8, minHeight: 44, marginTop: -6 },
  title: { flexShrink: 1 },
  headButton: { minHeight: 44 },
  hint: { marginTop: 4 },
  ballHead: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: 10, marginTop: 16, marginBottom: 6 },
  semi: { fontFamily: FONTS.sansSemiBold },
  choices: { marginTop: 20, marginBottom: 6 },
  matchName: { paddingTop: 9, paddingHorizontal: 12 },
  players: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingTop: 4, paddingHorizontal: 10, paddingBottom: 10 },
  playersStacked: { flexDirection: 'column', alignItems: 'stretch' },
  player: { minHeight: 44, borderWidth: 1, borderRadius: 12, paddingVertical: 4, paddingHorizontal: 8, alignItems: 'center', justifyContent: 'center' },
  name: { fontFamily: FONTS.sansMedium, fontSize: 15, lineHeight: 20, textAlign: 'center' },
  center: { textAlign: 'center' },
  grow: { flex: 1, minWidth: 0 },
  option: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48, paddingVertical: 7, paddingHorizontal: 12 },
  off: { opacity: 0.55 },
  field: { paddingHorizontal: 12, paddingTop: 4, paddingBottom: 12 },
});
