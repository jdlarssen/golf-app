// Native (#1832): mottakerne av bingo, bango og bongo — på hullet.
//
// Formatet deler ut tre poeng per hull, og ingen av dem kan leses ut av
// scorekortet: hvem som var først på green er noe flighten SER og blir enige
// om. Derfor er dette registrering, ikke utregning, og derfor er den åpen for
// alle deltakere (`bbb_holes_write` slipper enhver spiller i spillet til —
// samme som webbens `BingoBangoBongoEntry`).
//
// To ting styrer kortet:
//
//  1. **Bare den trykte kategorien skrives (#1950).** Et tapp på «Bango»
//     sender `{ key, userId }` for bango og ingenting om bingo og bongo, så to
//     i flighten som registrerer ulike kategorier samtidig beholder begge.
//     Hele raden fra poll-øyeblikksbildet ville nullet den andres kategori.
//     Et tapp som ikke endrer det kortet viser («Ingen» på en tom kategori),
//     sender ingenting og henter på nytt (#2090): bildet kan være gammelt.
//     Har hentingen IKKE lyktes, er knappene likevel låst, med en ærlig
//     forklaring: uten kjent tilstand viser kortet tomme rader, så et tapp
//     ville overskrive en registrering i den kategorien som spilleren ikke
//     ser, eller tømme den med «Ingen».
//  2. **Finished-låsen ligger i datalaget.** RLS håndhever den ikke; webben
//     gjør det i sin server action, og `setBingoBangoBongoHole` speiler den.
//     Knappene er dessuten låst når runden ikke er aktiv — men et spill som
//     ble avsluttet mens telefonen sto i lomma treffer fortsatt låsen, og da
//     er det den norske meldingen spilleren får.
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Tap } from '../Tap';
import { isBingoBangoBongoNoOp } from '../../../../../lib/bbb/mergeBingoBangoBongoCategory';
import { dismissUnsavedChoices, startChoiceSave, unsavedError } from '../../../../../lib/choices/unsavedChoices';
import type { BingoBangoBongoHoleInput } from '../../../../../lib/scoring/modes/types';
import { setBingoBangoBongoHole } from '../../data/choices';
import { describeChoiceFailure } from '../../lib/actionFeedback';
import { givenTo } from '../../lib/unsavedChoiceCopy';
import { useUnsavedChoices } from '../../lib/useUnsavedChoices';
import { TAP, useTheme } from '../../theme';
import { HOLE_TEXT_CAP } from './holeTextCap';

/** Nøkkel, overskrift og forklaring — webbens copy, ord for ord. */
const CATEGORIES = [
  { key: 'bingoUserId', label: 'Bingo', description: 'Første ball på green' },
  {
    key: 'bangoUserId',
    label: 'Bango',
    description: 'Nærmest hullet når alle er på green',
  },
  { key: 'bongoUserId', label: 'Bongo', description: 'Første ball i hull' },
] as const;

type CategoryKey = (typeof CATEGORIES)[number]['key'];

export interface BingoBangoBongoPlayer {
  userId: string;
  name: string;
}

export function BingoBangoBongoCard({
  gameId,
  holeNumber,
  gameStatus,
  players,
  saved,
  loaded,
  onSaved,
}: {
  gameId: string;
  holeNumber: number;
  gameStatus: string;
  players: readonly BingoBangoBongoPlayer[];
  /** Lagret rad for hullet, eller `null` når ingen har registrert noe ennå. */
  saved: BingoBangoBongoHoleInput | null;
  /** Falsk når hentingen ikke har lyktes — da er kortet skrivebeskyttet. */
  loaded: boolean;
  onSaved: () => Promise<void>;
}) {
  const { ui } = useTheme();
  // Optimistisk overlag som lever nøyaktig så lenge skrivingen gjør: valget
  // vises med en gang, og når refetchen har landet er `saved` fasiten igjen.
  // Ingen langlivet kopi av server-tilstanden — den fella er #1219 i miniatyr.
  const [pending, setPending] = useState<BingoBangoBongoHoleInput | null>(null);
  const [saving, setSaving] = useState(false);
  // Feilen bor utenfor kortet, så den står når spilleren har byttet hull.
  const unsaved = useUnsavedChoices();
  const errorFor = (key: CategoryKey) => unsavedError(unsaved, gameId, holeNumber, (k) => k === key);

  const current: BingoBangoBongoHoleInput = pending ??
    saved ?? {
      holeNumber,
      bingoUserId: null,
      bangoUserId: null,
      bongoUserId: null,
    };
  const locked = !loaded || gameStatus !== 'active' || saving;

  async function select(key: CategoryKey, userId: string | null) {
    if (locked) return;
    // Feilet forrige valg, sendes navnet selv om det alt står på skjermen: da
    // vet spilleren at det er lagret. «Ingen» på en tom rad sendes aldri (#2090).
    const confirms = userId !== null && errorFor(key) !== null;
    if (isBingoBangoBongoNoOp(current, key, userId) && !confirms) {
      // Samme som vises: ingen skriving, bare en fersk henting. Feiler den,
      // står bildet som før, akkurat som når pollingen feiler.
      dismissUnsavedChoices(gameId, holeNumber, key);
      setSaving(true);
      try {
        await onSaved();
      } catch {
        // Neste poll prøver igjen.
      } finally {
        setSaving(false);
      }
      return;
    }
    // Overlaget viser hele raden; bare den trykte kategorien sendes.
    const next: BingoBangoBongoHoleInput = { ...current, holeNumber, [key]: userId };
    setPending(next);
    setSaving(true);
    const save = startChoiceSave({
      gameId,
      holeNumber,
      keys: [key],
      what: givenTo(
        CATEGORIES.find((c) => c.key === key)!.label,
        players.find((p) => p.userId === userId)?.name ?? null,
      ),
    });
    try {
      const result = await setBingoBangoBongoHole(
        { gameId, holeNumber, key, userId },
        gameStatus,
      );
      if (result.ok) {
        save.saved();
        await onSaved();
      } else {
        save.failed(describeChoiceFailure(result.error));
      }
    } catch {
      save.failed('Fikk ikke lagret. Sjekk nettet og prøv igjen.');
    } finally {
      // Uansett utfall: slipp overlaget. Gikk det bra, har refetchen landet
      // det samme; gikk det galt, skal kortet vise det som faktisk står.
      setPending(null);
      setSaving(false);
    }
  }

  return (
    <View style={ui.card} testID="bbb-card">
      <Text maxFontSizeMultiplier={HOLE_TEXT_CAP} style={ui.body}>Bingo Bango Bongo</Text>
      <Text maxFontSizeMultiplier={HOLE_TEXT_CAP} style={ui.muted}>
        Tre poeng per hull — ett for hver prestasjon. Alle i flighten kan
        registrere.
      </Text>

      {loaded ? null : (
        <Text maxFontSizeMultiplier={HOLE_TEXT_CAP} style={ui.muted} testID="bbb-notice">
          Fikk ikke tak i registreringene for dette hullet. De dukker opp når
          nettet er tilbake.
        </Text>
      )}

      {CATEGORIES.map((category) => {
        const selected = current[category.key];
        const error = errorFor(category.key);
        return (
          <View key={category.key} style={styles.row} testID={`bbb-row-${category.key}`}>
            <Text maxFontSizeMultiplier={HOLE_TEXT_CAP} style={ui.muted}>
              {category.label} · {category.description}
            </Text>
            <View style={styles.chips}>
              {players.map((player) => (
                <Chip
                  key={player.userId}
                  testID={`bbb-${category.key}-${player.userId}`}
                  label={player.name}
                  // Et trykk på et navn velger alltid navnet; «Ingen» fjerner.
                  selected={selected === player.userId}
                  disabled={locked}
                  onPress={() => void select(category.key, player.userId)}
                />
              ))}
              <Chip
                testID={`bbb-${category.key}-ingen`}
                label="Ingen"
                selected={selected === null}
                disabled={locked}
                onPress={() => void select(category.key, null)}
              />
            </View>
            {error ? (
              <Text maxFontSizeMultiplier={HOLE_TEXT_CAP} style={ui.error} testID="bbb-error">
                {error}
              </Text>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}

function Chip({
  testID,
  label,
  selected,
  disabled,
  onPress,
}: {
  testID: string;
  label: string;
  selected: boolean;
  disabled: boolean;
  onPress: () => void;
}) {
  const { colors, hole, ui } = useTheme();
  // I sollys er kant og tekst svarte, så valget vises som fylt flate (#2252).
  const filled = selected && hole.selectedFill;
  return (
    <Tap
      style={[
        styles.chip,
        {
          backgroundColor: filled ? colors.primary : colors.bg,
          borderColor: filled ? colors.primary : selected ? colors.accent : colors.border,
          // Temaets kant (3 i sollys, #2252), én tykkere når valgt.
          borderWidth: selected ? hole.borderW + 1 : hole.borderW,
        },
        disabled && styles.chipDisabled,
      ]}
      disabled={disabled}
      onPress={onPress}
      testID={testID}
    >
      <Text maxFontSizeMultiplier={HOLE_TEXT_CAP} style={[selected ? ui.body : ui.muted, filled && { color: colors.onPrimary }]}>
        {label}
      </Text>
    </Tap>
  );
}

const styles = StyleSheet.create({
  row: { gap: 6 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: {
    minHeight: TAP,
    minWidth: TAP,
    borderRadius: 22,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipDisabled: { opacity: 0.4 },
});
