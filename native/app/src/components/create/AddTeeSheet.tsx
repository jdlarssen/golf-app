// native/app/src/components/create/AddTeeSheet.tsx
// #3097 PR 4 (kontrakt-tillegg 18.12): «Legg til tee» på en valgt bane.
//
// Arrangøren velger teen som mangler (en farge banen ikke har, eller «+ Annen»
// med et navn) og fyller ut slope og CR for herre og dame, som tabellen på «Ny
// bane» (`TeeTable.tsx`). Grensene og «begge eller ingen» er de delte
// (`teeDraftProblem`), med setningene fra «Ny bane».
//
// Arket skriver ingenting selv: `onSubmit` går gjennom ruta (`courseChange.ts`).
// Svaret sier om teen er lagret (den som la inn en ufast bane) eller sendt som
// forslag til admin (alle andre, #3104). Arket viser hvilket, med nettets ord.
import { useEffect, useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { TEE_CHIP_ORDER, customNameProblem, emptyTee } from '../../../../../lib/courses/teeChips';
import { TEE_COLOR_NAMES, teeDotColor, type TeeColor } from '../../../../../lib/courses/teeColors';
import type { CourseChangeResult } from '../../data/courseChange';
import type { TeeOption } from '../../data/createGame';
import {
  COURSE_TEXT,
  describeCourseProblem,
  teeCellLabel,
  teeNameDuplicate,
} from '../../lib/courseCopy';
import { formatDayMonth } from '../../lib/display';
import { teeDraftProblem, type TeeDraft } from '../../lib/courseDraft';
import { ADD_TEE_TEXT, describeAddTeeFailure } from '../../lib/whereWhenCopy';
import { FONTS, TAP, TEE_DOT_COLORS, useTheme } from '../../theme';
import { Chips, Field } from './primitives';
import { SettingsSheet } from './SettingsSheet';

const OTHER = 'other';
type Choice = TeeColor | typeof OTHER;
type Gender = 'mens' | 'ladies';
const GENDERS: readonly Gender[] = ['mens', 'ladies'];

type Phase =
  | { kind: 'form'; error: string | null }
  | { kind: 'busy' }
  | { kind: 'done'; mode: 'saved' | 'proposed'; teeName: string };

function Dot({ color }: { color: TeeColor }) {
  return <View style={[styles.dot, { backgroundColor: TEE_DOT_COLORS[color] }]} />;
}

/** Teen arket sender, eller hva som mangler. */
export function teeFromChoice(
  choice: Choice | null,
  otherName: string,
  ratings: Pick<TeeDraft, 'slope_mens' | 'course_rating_mens' | 'slope_ladies' | 'course_rating_ladies'>,
  existing: readonly Pick<TeeOption, 'name'>[],
): { ok: true; tee: TeeDraft } | { ok: false; error: string } {
  if (choice === null) return { ok: false, error: ADD_TEE_TEXT.missingColor };
  const name = choice === OTHER ? otherName.trim() : TEE_COLOR_NAMES[choice];
  const existingRows = existing.map((t) => emptyTee(t.name, null));
  const nameProblem = customNameProblem(name, existingRows);
  if (nameProblem === 'empty') return { ok: false, error: ADD_TEE_TEXT.missingColor };
  if (nameProblem === 'duplicate') return { ok: false, error: teeNameDuplicate(name) };
  // «+ Annen» med et fargenavn blir fargens egen tee, som på «Ny bane» (`addCustomTee`).
  const color = choice === OTHER ? teeDotColor({ color: null, name }) : choice;
  const tee: TeeDraft = { ...emptyTee(name, color), ...ratings };
  const problem = teeDraftProblem([tee]);
  return problem ? { ok: false, error: describeCourseProblem(problem) } : { ok: true, tee };
}

export function AddTeeSheet({
  open,
  onClose,
  tees,
  onSubmit,
  onSaved,
  loadPendingSince,
}: {
  open: boolean;
  onClose: () => void;
  /** Tee-ene banen har, så en farge ikke tilbys to ganger. */
  tees: readonly TeeOption[];
  onSubmit: (tee: TeeDraft) => Promise<CourseChangeResult>;
  /**
   * Teen finnes på banen: veiviseren henter banene og velger den. Lagret: etter
   * navnet. Forslag (#3104 19.12): etter `teeId`, teen som bare du og spillet ser
   * til admin har godkjent den.
   */
  onSaved: (teeName: string, teeId?: string) => void;
  /**
   * K14-2: når ditt ventende forslag på banen kom, eller `null`. Den nye teen
   * legges til i det, og tee-ene du foreslo før, blir med (#3104 19.12). En lesing som feiler
   * gir ingen advarsel: ruta beholder det gamle forslaget hvis lagringen feiler.
   */
  loadPendingSince?: () => Promise<string | null>;
}) {
  const { colors, ui } = useTheme();
  const [choice, setChoice] = useState<Choice | null>(null);
  const [otherName, setOtherName] = useState('');
  const [ratings, setRatings] = useState({
    slope_mens: '',
    course_rating_mens: '',
    slope_ladies: '',
    course_rating_ladies: '',
  });
  const [phase, setPhase] = useState<Phase>({ kind: 'form', error: null });
  const [pendingSince, setPendingSince] = useState<string | null>(null);

  useEffect(() => {
    if (!loadPendingSince) return;
    let cancelled = false;
    loadPendingSince().then(
      (since) => {
        if (!cancelled) setPendingSince(since);
      },
      (err) => console.error('[AddTeeSheet] lesingen av ventende forslag feilet', err),
    );
    return () => {
      cancelled = true;
    };
    // Arket monteres når det åpnes, og `key` følger banen: lest én gang per åpning.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const taken = new Set(tees.map((t) => t.color ?? teeDotColor({ color: null, name: t.name })));
  const colorsLeft = TEE_CHIP_ORDER.filter((c) => !taken.has(c));

  async function submit() {
    const built = teeFromChoice(choice, otherName, ratings, tees);
    if (!built.ok) {
      setPhase({ kind: 'form', error: built.error });
      return;
    }
    setPhase({ kind: 'busy' });
    const result = await onSubmit(built.tee);
    if (!result.ok) {
      setPhase({ kind: 'form', error: describeAddTeeFailure(result.reason) });
      return;
    }
    if (result.mode === 'saved') onSaved(built.tee.name);
    else if (result.teeId) onSaved(built.tee.name, result.teeId);
    setPhase({ kind: 'done', mode: result.mode, teeName: built.tee.name });
  }

  const done = phase.kind === 'done';
  const labelName =
    choice === OTHER ? otherName.trim() || COURSE_TEXT.teeCustomNameLabel : choice ? TEE_COLOR_NAMES[choice] : '';
  return (
    <SettingsSheet
      open={open}
      title={ADD_TEE_TEXT.sheetTitle}
      onClose={onClose}
      testID="add-tee-sheet"
      action={
        done
          ? undefined
          : {
              label: phase.kind === 'busy' ? ADD_TEE_TEXT.submitting : ADD_TEE_TEXT.submit,
              onPress: () => void submit(),
              disabled: phase.kind === 'busy',
            }
      }
    >
      {done ? (
        <View style={styles.done} testID={`add-tee-${phase.mode}`}>
          <Text style={[ui.body, styles.doneHeading]}>
            {phase.mode === 'saved' ? ADD_TEE_TEXT.savedHeading : ADD_TEE_TEXT.proposedHeading}
          </Text>
          <Text style={ui.muted}>
            {phase.mode === 'saved' ? ADD_TEE_TEXT.savedBody(phase.teeName) : ADD_TEE_TEXT.proposedBody(phase.teeName)}
          </Text>
        </View>
      ) : (
        <View>
          {pendingSince ? (
            <View
              style={[styles.pending, { backgroundColor: colors.surface, borderColor: colors.border }]}
              testID="add-tee-pending"
            >
              <Text style={ui.muted}>{ADD_TEE_TEXT.pending(formatDayMonth(pendingSince) ?? '')}</Text>
            </View>
          ) : null}
          <Field label={ADD_TEE_TEXT.colorLegend}>
            <Chips<Choice>
              testID="add-tee-colors"
              value={choice}
              onChange={setChoice}
              options={[
                ...colorsLeft.map((color) => ({
                  value: color as Choice,
                  label: TEE_COLOR_NAMES[color],
                  testID: `add-tee-color-${color}`,
                  leading: <Dot color={color} />,
                })),
                { value: OTHER, label: COURSE_TEXT.teeChipOther, testID: 'add-tee-color-other' },
              ]}
            />
          </Field>
          {choice === OTHER ? (
            <TextInput
              testID="add-tee-name"
              style={[ui.input, styles.name]}
              accessibilityLabel={COURSE_TEXT.teeCustomNameLabel}
              value={otherName}
              onChangeText={setOtherName}
              placeholder={COURSE_TEXT.teeCustomNamePlaceholder}
              placeholderTextColor={colors.muted}
              autoCorrect={false}
            />
          ) : null}

          <Field label={COURSE_TEXT.teeTableKicker}>
            <View style={styles.columns}>
              {GENDERS.map((gender) => (
                <View key={gender} style={styles.column}>
                  <Text style={[ui.muted, styles.small]}>
                    {gender === 'mens' ? COURSE_TEXT.teeColMens : COURSE_TEXT.teeColLadies}
                  </Text>
                  <View style={styles.pair}>
                    <TextInput
                      testID={`add-tee-slope-${gender}`}
                      accessibilityLabel={teeCellLabel(
                        labelName,
                        gender === 'mens' ? COURSE_TEXT.teeGenderMens : COURSE_TEXT.teeGenderLadies,
                        COURSE_TEXT.teeFieldSlope,
                      )}
                      style={[ui.input, styles.number]}
                      value={ratings[`slope_${gender}`]}
                      onChangeText={(text) => setRatings((prev) => ({ ...prev, [`slope_${gender}`]: text }))}
                      keyboardType="number-pad"
                      maxLength={3}
                    />
                    <TextInput
                      testID={`add-tee-cr-${gender}`}
                      accessibilityLabel={teeCellLabel(
                        labelName,
                        gender === 'mens' ? COURSE_TEXT.teeGenderMens : COURSE_TEXT.teeGenderLadies,
                        COURSE_TEXT.teeFieldCr,
                      )}
                      style={[ui.input, styles.number]}
                      value={ratings[`course_rating_${gender}`]}
                      onChangeText={(text) =>
                        setRatings((prev) => ({ ...prev, [`course_rating_${gender}`]: text }))
                      }
                      keyboardType="decimal-pad"
                      maxLength={4}
                    />
                  </View>
                </View>
              ))}
            </View>
            <Text style={ui.muted}>{COURSE_TEXT.teeEmptyHint}</Text>
          </Field>
          {phase.kind === 'form' && phase.error ? (
            <Text style={[ui.error, styles.error]} accessibilityRole="alert" testID="add-tee-error">
              {phase.error}
            </Text>
          ) : null}
        </View>
      )}
    </SettingsSheet>
  );
}

const styles = StyleSheet.create({
  dot: { width: 14, height: 14, borderRadius: 7, borderWidth: 1, borderColor: 'rgba(0, 0, 0, 0.25)' },
  name: { marginTop: 8 },
  columns: { flexDirection: 'row', gap: 8 },
  column: { flex: 1, minWidth: 0, gap: 4 },
  pair: { flexDirection: 'row', gap: 4 },
  small: { fontSize: 11 },
  number: {
    flex: 1,
    minWidth: 0,
    minHeight: TAP,
    paddingHorizontal: 0,
    paddingVertical: 0,
    textAlign: 'center',
    fontSize: 15,
    fontVariant: ['tabular-nums'],
  },
  error: { marginTop: 12 },
  pending: { borderWidth: 1, borderRadius: 12, paddingVertical: 10, paddingHorizontal: 12, marginBottom: 8 },
  done: { gap: 6, paddingVertical: 8 },
  doneHeading: { fontFamily: FONTS.sansSemiBold },
});
