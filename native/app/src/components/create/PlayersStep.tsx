// native/app/src/components/create/PlayersStep.tsx
// Native N6a (#1854, #2753): steg 5 — hvem spiller, og på hvilket lag.
//
// **Du står alltid øverst og kan ikke tas bort.** Arrangøren er med i sin egen
// runde; en avhukbar rad ville bare vært en felle.
//
// **Unntaket er en klubbturnering (#2753).** Der er lista klubbens medlemmer,
// du med, og ingen er valgt fra start: arrangøren legges ikke inn av seg selv,
// og lista kan stå tom fordi medlemmene melder seg på selv (nettets regel,
// `rosterOptionalAtPublish`). Antallet formatet krever sjekkes ved start.
//
// **Påmeldingsvalget for en kompisrunde (#2840 del 4)** står over lista
// (`RegistrationChoice`), og med påmelding kan lista stå tom (`rosterOptionalAtPublish`).
// Med lagpåmelding via lenken (`organiserStartsOnRoster` er usann) er det ingen liste:
// lagene melder seg på selv, og du melder på laget ditt fra runden etter publisering.
//
// **Lista er medspillere, ikke venner.** `users`-RLS-en gir egen rad, admin og
// delte spill — en venn du aldri har spilt med er ikke navnlesbar herfra, og
// gjester kan ikke opprettes fra appen i det hele tatt. Begge begrensningene
// er bokført i kontrakten; hint-teksten peker til nettsiden for nye folk i
// stedet for å late som lista er komplett.
//
// **Taket sperrer, formatet gjør det ikke.** Er rosteret over `maxPlayersForMode`,
// låses de uvalgte radene — ellers ville en niende spiller blitt stille
// droppet av payload-byggeren. Passer ikke ANTALLET formatet (wolf med to),
// står det bare en rolig linje: å låse noe der ville hindret arrangøren i å
// bygge rosteret ferdig.
//
// **Lagknappene vokser med rosteret** (#2148). Taket er 20 par, men en rad med
// tjue knapper under hver spiller er støy når fire er valgt. Antallet følger
// derfor `teamGridSize` fra `teamFormatLimits`, samme regel som lag-rutenettet
// på nettsiden, og et lag som alt har spillere vises alltid. Et fullt lag er
// grått for de andre, men ikke for de to som står i det.
//
// **Tee-settet velges her, ikke i profilen** (#1859, web-paritet). Raden står
// under hver valgt spiller og kommer FØR lag-chipsene: hvem → hvilken tee →
// hvilket lag. Settet fryser banehandicapet ved start, så et sett teen ikke
// rater er ikke et valg — de chipsene står grå. Rater teen bare ett sett,
// finnes det ikke noe valg å ta, og raden byttes ut med én rolig linje.
import { useState, type ReactNode } from 'react';
import { ActivityIndicator, StyleSheet, Text, TextInput, View } from 'react-native';
import { Tap } from '../Tap';
import type { RosterCandidate } from '../../data/createGame';
import { APP_MODE_LABELS, type AppGameMode } from '../../lib/appFormats';
import { displayName } from '../../lib/display';
import {
  describePlayerCounts,
  maxPlayersForMode,
  rosterFitsMode,
  type TeamLayout,
} from '../../lib/rosterLimits';
import { teamGridSize } from '../../../../../lib/games/teamFormatLimits';
import { CLUB_TEXT } from '../../lib/arrangementCopy';
import { CREATE_ON_WEB_PATH } from '../../lib/createGameCopy';
import { formatHcpNb } from '../../lib/profileCopy';
import type { TeeGenderAvailability } from '../../lib/teeChoice';
import type { DraftPlayer, TeeGenderUi } from '../../lib/wizardPayload';
import { FONTS, interLine, useTheme } from '../../theme';
import { WebLinkButton } from '../WebLinkButton';
import { Chips, Field, linkTarget, Note, SelectRow, type ChipOption } from './primitives';

/** Tee- og lagvalget står 8 pt under spillerraden, ikke klistret til den (#2716). */
const CHIP_ROW = { marginTop: 8 } as const;

function teamOptions(layout: TeamLayout, userId: string, players: DraftPlayer[]) {
  const noun = layout.noun === 'lag' ? 'Lag' : 'Side';
  if (layout.noun === 'side') {
    return Array.from({ length: layout.slots }, (_, i) => ({
      value: i + 1,
      label: `${noun} ${i + 1}`,
      testID: `create-team-${userId}-${i + 1}`,
    }));
  }

  const membersByTeam = new Map<number, string[]>();
  for (const p of players) {
    if (p.teamNumber === null) continue;
    membersByTeam.set(p.teamNumber, [...(membersByTeam.get(p.teamNumber) ?? []), p.userId]);
  }
  const highestTeam = Math.max(0, ...membersByTeam.keys());
  const count = Math.min(
    layout.slots,
    Math.max(teamGridSize(players.length, layout.size), highestTeam),
  );

  return Array.from({ length: count }, (_, i) => {
    const team = i + 1;
    const members = membersByTeam.get(team) ?? [];
    return {
      value: team,
      label: `${noun} ${team}`,
      testID: `create-team-${userId}-${team}`,
      disabled: members.length >= layout.size && !members.includes(userId),
    };
  });
}

const TEE_GENDERS = ['M', 'D', 'J'] as const;

/** Chip-etikett. Samme ordforråd som `describeTee` i `CourseStep`. */
const TEE_LABELS: Record<TeeGenderUi, string> = {
  M: 'Herre',
  D: 'Dame',
  J: 'Junior',
};

function teeOptions(
  userId: string,
  avail: TeeGenderAvailability,
): ChipOption<TeeGenderUi>[] {
  return TEE_GENDERS.map((g) => ({
    value: g,
    label: TEE_LABELS[g],
    testID: `create-tee-gender-${userId}-${g}`,
    disabled: !avail[g],
  }));
}

/**
 * Linja som står i stedet for chipsene når det ikke er noe å velge mellom.
 * `null` betyr «vis chipsene».
 */
function teeChoiceNote(avail: TeeGenderAvailability): string | null {
  const rated = TEE_GENDERS.filter((g) => avail[g]);
  if (rated.length > 1) return null;
  if (rated.length === 0) {
    return 'Teen mangler rating. Gå tilbake og velg en annen for å komme videre.';
  }
  return `Teen har bare ${TEE_LABELS[rated[0]!].toLowerCase()}-sett, så alle spiller derfra.`;
}

export function PlayersStep({
  candidates,
  failed,
  meId,
  selfPending,
  mode,
  players,
  teamLayout,
  teeAvailability,
  onToggle,
  onTeam,
  onTee,
  onRetry,
  club = false,
  registration = null,
  listHeading = null,
  organiserOnRoster = true,
  rosterOptional = club,
}: {
  /** `null` mens hentingen pågår. */
  candidates: RosterCandidate[] | null;
  failed: boolean;
  meId: string;
  /**
   * Din egen profil mangler navn eller handicap. Leses fra din egen profil:
   * `roster_candidates` gir aldri kalleren tilbake, så kandidatlista vet det
   * ikke.
   */
  selfPending: boolean;
  mode: AppGameMode;
  players: DraftPlayer[];
  teamLayout: TeamLayout | null;
  /** Hvilke tee-sett den valgte teen rater. Alle tre når ingen tee er valgt. */
  teeAvailability: TeeGenderAvailability;
  onToggle: (candidate: RosterCandidate) => void;
  onTeam: (userId: string, teamNumber: number) => void;
  onTee: (userId: string, teeGender: TeeGenderUi) => void;
  onRetry: () => void;
  /** Klubbturnering: medlemmene, du med, og ingen fast rad for deg (#2753). */
  club?: boolean;
  /**
   * #2840 del 4: påmeldingsvalget for en kompisrunde. Står i stedet for tittelen
   * «Hvem spiller?», og lista får `listHeading` over seg.
   */
  registration?: ReactNode;
  listHeading?: string | null;
  /** Usann med lagpåmelding via lenken: da står ikke raden din (`organiserStartsOnRoster`). */
  organiserOnRoster?: boolean;
  /** Lista kan stå tom ved publisering (`rosterOptionalAtPublish`): ingen merknad om antallet. */
  rosterOptional?: boolean;
}) {
  const { colors, ui } = useTheme();
  const [search, setSearch] = useState('');

  const chosen = new Map(players.map((p) => [p.userId, p]));
  const teeNote = teeChoiceNote(teeAvailability);
  // #2753: med lag følger taket lagstørrelsen (39 med tremannslag).
  const cap = maxPlayersForMode(mode, teamLayout?.size);
  const atCap = players.length >= cap;
  const fits = rosterFitsMode(mode, players.length);

  const needle = search.trim().toLowerCase();
  const others = (candidates ?? [])
    .filter((c) => club || c.id !== meId)
    .filter(
      (c) => needle === '' || displayName(c).toLowerCase().includes(needle),
    );

  const searchInput = (
    <TextInput
      testID="create-player-search"
      style={ui.input}
      value={search}
      onChangeText={setSearch}
      placeholder="Søk etter navn"
      placeholderTextColor={colors.muted}
      autoCapitalize="none"
      autoCorrect={false}
    />
  );

  // #2840: med lagpåmelding via lenken er det ingen liste (tegningen). Lagene melder seg
  // på selv, og payloaden sender ingen spillere (`rosterForRegistration`).
  if (registration && !organiserOnRoster) {
    return <View testID="create-step-players">{registration}</View>;
  }

  return (
    <View testID="create-step-players">
      {registration ?? <Text style={ui.title}>Hvem spiller?</Text>}
      {registration && listHeading ? (
        <Text style={[styles.sect, { color: colors.muted }]} testID="create-players-heading">
          {listHeading}
        </Text>
      ) : null}

      {failed ? (
        <View style={ui.banner}>
          <Text style={ui.error} testID="create-players-error">
            Fikk ikke hentet spillerne. Sjekk nettet og prøv igjen.
          </Text>
          {/* #2928: en ekte knapp, som «Prøv igjen» i formatsteget. */}
          <Tap
            onPress={onRetry}
            hitSlop={linkTarget().hitSlop}
            testID="create-players-retry"
            accessibilityRole="button"
          >
            <Text style={ui.linkText}>Prøv igjen</Text>
          </Tap>
        </View>
      ) : null}

      {candidates === null && !failed ? (
        <View style={ui.banner}>
          <ActivityIndicator color={colors.primary} testID="create-players-loading" />
          <Text style={ui.muted}>Henter spillerne …</Text>
        </View>
      ) : null}

      <Text style={ui.muted} testID="create-roster-count">
        {`${players.length} av ${cap} spillere valgt`}
      </Text>

      {club ? <Note testID="create-roster-club">{CLUB_TEXT.emptyRoster}</Note> : null}

      {!fits && !rosterOptional ? (
        <Note testID="create-roster-fit">
          {`${APP_MODE_LABELS[mode]} spilles med ${describePlayerCounts(mode)}. Du har ${players.length}.`}
        </Note>
      ) : null}

      {/* Én linje for hele lista, ikke én per spiller: teen er den samme for
          alle, og fire like setninger ville vært støy. */}
      {teeNote ? <Note testID="create-tee-note">{teeNote}</Note> : null}

      {club ? null : (
        <>
          <SelectRow
            testID={`create-player-${meId}`}
            title="Deg"
            // #1979: din egen rad sa «Du er alltid med» selv når profilen din
            // manglet navn og handicap, mens hver ANNEN ufullført spiller ble
            // merket to linjer lenger ned. Merkingen står nå på begge.
            subtitle={
              selfPending
                ? 'Du er alltid med. Men du har ikke fullført profilen din ennå.'
                : 'Du er alltid med'
            }
            selected
          />
          {teeNote === null ? (
            <Chips
              testID={`create-tee-row-${meId}`}
              style={CHIP_ROW}
              value={chosen.get(meId)?.teeGender ?? null}
              onChange={(tee) => onTee(meId, tee)}
              options={teeOptions(meId, teeAvailability)}
            />
          ) : null}
          {teamLayout ? (
            <Chips
              testID={`create-team-row-${meId}`}
              style={CHIP_ROW}
              value={chosen.get(meId)?.teamNumber ?? null}
              onChange={(team) => onTeam(meId, team)}
              options={teamOptions(teamLayout, meId, players)}
            />
          ) : null}
        </>
      )}

      {!rosterOptional && candidates !== null && others.length === 0 && needle === '' ? (
        <>
          <Note testID="create-players-empty">
            Du har ingen medspillere å velge fra ennå. Du kan opprette runden med
            bare deg selv. Nye folk inviterer du på nettsiden.
          </Note>
          {/* #1891: veiviseren har ingen runde ennå, så det finnes ingen
              `/games/{id}/spillere` å peke på. Webbens egen veiviser er den
              nærmeste flaten som gater riktig — der ligger invitasjonen i
              samme flyt. */}
          <WebLinkButton
            label="Inviter på nettsiden"
            path={CREATE_ON_WEB_PATH}
            testID="create-players-empty-link"
          />
        </>
      ) : null}

      {candidates !== null && others.length > 0 ? (
        listHeading ? (
          // Overskriften over lista sier alt: søket står rett under, som på tegningen.
          <View style={styles.search}>{searchInput}</View>
        ) : (
          <Field label={club ? 'Medlemmer' : 'Medspillere'}>{searchInput}</Field>
        )
      ) : null}

      {others.map((candidate) => {
        const picked = chosen.get(candidate.id);
        return (
          <View key={candidate.id}>
            <SelectRow
              testID={`create-player-${candidate.id}`}
              title={displayName(candidate)}
              subtitle={
                candidate.pending
                  ? 'Har ikke fullført profilen sin ennå'
                  : `HCP ${formatHcpNb(candidate.hcpIndex)}`
              }
              selected={picked !== undefined}
              disabled={picked === undefined && atCap}
              onPress={() => onToggle(candidate)}
            />
            {picked && teeNote === null ? (
              <Chips
                testID={`create-tee-row-${candidate.id}`}
                style={CHIP_ROW}
                value={picked.teeGender}
                onChange={(tee) => onTee(candidate.id, tee)}
                options={teeOptions(candidate.id, teeAvailability)}
              />
            ) : null}
            {picked && teamLayout ? (
              <Chips
                testID={`create-team-row-${candidate.id}`}
                style={CHIP_ROW}
                value={picked.teamNumber}
                onChange={(team) => onTeam(candidate.id, team)}
                options={teamOptions(teamLayout, candidate.id, players)}
              />
            ) : null}
          </View>
        );
      })}

      {atCap ? (
        <Note testID="create-roster-cap">
          {`Formatet tar ${cap} spillere. Vil du bytte noen, må du ta bort en først.`}
        </Note>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  // Tegningens `.sect`: 20 over, 8 under, 14 pt halvfet i dempet farge.
  sect: { ...interLine(14, 18), fontFamily: FONTS.sansSemiBold, marginTop: 20 },
  search: { marginTop: 8 },
});
