// native/app/src/components/create/PlayersStep.tsx
// Native N6a (#1854, #2753), #3097 PR 5: steg 4 — «Hvem skal spille?».
//
// **Tegnet som nettets velger** (`PlayerPickerGrid`, artboardet `Spillere-forslag`;
// `Nyttspill-4-spillere` er eldre enn velgeren, og nettet vinner der de er ulike):
// søket, spillerne som kort i fire kolonner (tre under 360 pt), og linja under.
// «+ Gjest» og «E-post» er to knapper på én rad under kortene (tillegg 5). Brettet nederst med «3 av 4 ·
// én til» og knappen videre er `PlayerTray`, som veiviseren legger under
// rullefeltet. Lag og sider fordeles på en egen skjerm (`TeamsStep`).
//
// **Rekkefølgen er nettets** (`orderPickerPlayers`): du først, så de du spilte
// med sist, så resten etter navn, og de uten navn sist. «Sist spilt» leses fra
// vennelista (`fetchFriends`); feiler den, står de etter navn.
//
// **Du står alltid først og kan ikke tas bort.** Arrangøren er med i sin egen
// runde, og kortet ditt er valgt for godt. Unntaket er en klubbturnering (#2753):
// der er lista klubbens medlemmer, du med, og ingen er valgt fra start.
//
// **Påmeldingsvalget for en kompisrunde (#2840 del 4)** står over kortene
// (`RegistrationChoice`). Med lagpåmelding via lenken (`organiserStartsOnRoster`
// er usann) er det ingen liste: lagene melder seg på selv.
//
// **Et trykk velger, et nytt tar bort.** Kortet blir stående. Mens søket har
// tekst, står bare kortene som passer. Over 16 kort folder resten seg bak «Vis
// alle N», men en valgt spiller og en gjest står alltid.
//
// **Taket sperrer, formatet gjør det ikke.** Ved taket (`maxPlayersForMode`) er de
// uvalgte kortene grå, ellers ville en spiller blitt stille droppet. Passer ikke
// antallet formatet, står en rolig linje.
//
// **Tee per spiller** (#2437, tillegg 3) står her for formatene uten lagskjerm:
// én rad per valgt spiller med tee-tegnet og kategoritegnet (`PlayerTeeSigns`).
// Har banen én tee og rater den bare ett sett, er det ikke noe å velge, og én
// linje står i stedet.
import { useState, type ReactNode } from 'react';
import { ActivityIndicator, StyleSheet, Text, TextInput, useWindowDimensions, View, type LayoutChangeEvent } from 'react-native';
import { useSearchToTop } from '../KeyboardInset';
import { Tap } from '../Tap';
import { HakeIcon, KonvoluttIcon } from '../icons/Icons';
import type { RosterCandidate, TeeOption } from '../../data/createGame';
import type { CreatedGuest } from '../../data/guests';
import { APP_MODE_LABELS, type AppGameMode } from '../../lib/appFormats';
import { displayName, shortNamesAmong } from '../../lib/display';
import {
  describePlayerCounts,
  maxPlayersForMode,
  rosterFitsMode,
  type TeamLayout,
} from '../../lib/rosterLimits';
import type { TeeBoxRatings } from '../../../../../lib/games/teeRating';
import type { KnockoutSize } from '../../../../../lib/knockout/setup';
import { inviteEmailRoom } from '../../../../../lib/wizard/playerTarget';
import { orderPickerPlayers } from '../../../../../lib/wizard/pickerOrder';
import { nameInitials } from '../../../../../lib/names/initials';
import { CLUB_TEXT } from '../../lib/arrangementCopy';
import { GUEST_BADGE, PLAYER_GRID } from '../../lib/guestCopy';
import { formatHcpNb } from '../../lib/profileCopy';
import { PLAYERS_TEXT, TEAMS_TEXT } from '../../lib/teamsCopy';
import type { TeeGenderAvailability } from '../../lib/teeChoice';
import { MIXED_SETUP_TEXT } from '../../lib/mixedRoundSetupCopy';
import { hasSeatsInSetup, type DraftPlayer, type TeeGenderUi } from '../../lib/wizardPayload';
import { DISC_TEXT_CAP, FONTS, PILL, interLine, useTheme } from '../../theme';
import { useEarlierGuests } from './EarlierGuests';
import { GuestForm } from './GuestForm';
import { InviteEmailForm, InviteEmailList } from './InviteEmailFields';
import type { TypedEmailField } from './useTypedInviteEmail';
import type { TypedGuest } from './useTypedGuest';
import { linkTarget, MiniChip, Note } from './primitives';
import { PlayerTeeSigns } from './TeeSign';
import { useStackedText } from '../../lib/useStackedText';
import { LineText, useWrappingRow } from '../LineText';

/** Flere kort enn dette folder seg bak «Vis alle N» (nettets `PICKER_COLLAPSED_CARDS`). */
export const PICKER_COLLAPSED_CARDS = 16;
const GAP = 8;

const TEE_GENDERS = ['M', 'D', 'J'] as const;
const TEE_WORD: Record<TeeGenderUi, string> = { M: 'herre', D: 'dame', J: 'junior' };

/**
 * Linja som står i stedet for tegnene når det ikke er noe å velge mellom.
 * `null` betyr «vis tegnene». Har banen flere tee-er (`teeCount`), kan hver
 * spiller få en annen tee, så tegnene står selv om rundens tee rater ett sett.
 */
export function teeChoiceNote(avail: TeeGenderAvailability, teeCount = 1): string | null {
  const rated = TEE_GENDERS.filter((g) => avail[g]);
  if (rated.length === 0) {
    return 'Teen mangler rating. Gå tilbake og velg en annen for å komme videre.';
  }
  if (rated.length > 1 || teeCount > 1) return null;
  return `Teen har bare ${TEE_WORD[rated[0]!]}-sett, så alle spiller derfra.`;
}

/** Et kort i velgeren: en spiller, eller deg selv. */
interface CardPerson {
  id: string;
  name: string | null;
  nickname: string | null;
  hcpIndex: number | null;
  pending: boolean;
  isGuest: boolean;
}

function toCard(c: RosterCandidate): CardPerson {
  return {
    id: c.id,
    name: c.name || null,
    nickname: c.nickname,
    hcpIndex: c.hcpIndex,
    pending: c.pending,
    isGuest: c.isGuest === true,
  };
}

export function PlayersStep({
  candidates,
  failed,
  meId,
  self,
  selfPending,
  mode,
  players,
  teamLayout,
  teeAvailability,
  teeRatings = null,
  tees = [],
  roundTee = null,
  teePerPlayer,
  lastPlayed,
  onToggle,
  onTee,
  onTeeBox = () => {},
  onRetry,
  guests,
  inviteEmails,
  onAddGuest,
  typedEmail,
  typedGuest,
  onRemoveEmail,
  club = false,
  registration = null,
  listHeading = null,
  organiserOnRoster = true,
  rosterOptional = club,
  knockoutSize = null,
}: {
  /** `null` mens hentingen pågår. */
  candidates: RosterCandidate[] | null;
  /** #3097: gjestene laget i denne veiviseren, valgt eller ikke. */
  guests: readonly RosterCandidate[];
  /** #3097: adressene fra «E-post», i rekkefølgen de ble lagt til. */
  inviteEmails: readonly string[];
  /** Gjesten er laget (`GuestForm`): legg den i lista, valgt. */
  onAddGuest: (guest: CreatedGuest) => void;
  /** #3199: det som står i e-postfeltet. Det følger med når arrangøren går videre. */
  typedEmail: TypedEmailField;
  /** Gjesten som er skrevet, men ikke lagt til. Veiviseren eier den, som adressen. */
  typedGuest: TypedGuest;
  onRemoveEmail: (email: string) => void;
  failed: boolean;
  meId: string;
  /**
   * Ditt eget kort: navnet og indeksen fra profilen din. `roster_candidates` gir
   * aldri kalleren tilbake, så kandidatlista vet det ikke.
   */
  self: { name: string | null; nickname: string | null; hcpIndex: number | null } | null;
  /** Din egen profil mangler navn eller handicap. */
  selfPending: boolean;
  mode: AppGameMode;
  players: DraftPlayer[];
  teamLayout: TeamLayout | null;
  /** Hvilke tee-sett den valgte teen rater. Alle tre når ingen tee er valgt. */
  teeAvailability: TeeGenderAvailability;
  /** Teens tall per kategori, til kategoriarket. */
  teeRatings?: TeeBoxRatings | null;
  /** #3105: banens tee-er og rundens, til tee-tegnet. Tom = bare kategoritegnet. */
  tees?: readonly TeeOption[];
  roundTee?: TeeOption | null;
  /** «Tee per spiller» står her (formatet har ingen lagskjerm). */
  teePerPlayer: boolean;
  /** Id → sist dere spilte sammen (ISO), til nettets rekkefølge. */
  lastPlayed: ReadonlyMap<string, string | null>;
  onToggle: (candidate: RosterCandidate) => void;
  onTee: (userId: string, teeGender: TeeGenderUi) => void;
  /** #3105: spilleren får en egen tee (rundens = ingen egen). */
  onTeeBox?: (userId: string, teeBoxId: string) => void;
  onRetry: () => void;
  /** Klubbturnering: medlemmene, du med, og ingen fast plass for deg (#2753). */
  club?: boolean;
  /** #2840 del 4: påmeldingsvalget for en kompisrunde, over kortene. */
  registration?: ReactNode;
  /** Linja under påmeldingsvalget («Hvem spiller?» eller «Lista kan stå tom»). */
  listHeading?: string | null;
  /** Usann med lagpåmelding via lenken: da står ingen liste (`organiserStartsOnRoster`). */
  organiserOnRoster?: boolean;
  /** Lista kan stå tom ved publisering (`rosterOptionalAtPublish`): ingen merknad om antallet. */
  rosterOptional?: boolean;
  /** #3199: hele sluttspillet har så mange. Alle plassene trekkes, så ingen inviteres på e-post. */
  knockoutSize?: KnockoutSize | null;
}) {
  const { ref: searchBox, onFocus: searchFocus, onBlur: searchBlur } = useSearchToTop();
  const { colors, ui } = useTheme();
  const [search, setSearch] = useState('');
  // #3209: Byttelag trenger fire spillere med en plass i oppsettet, og en adresse kan ikke få en.
  const emails = !hasSeatsInSetup(mode) && knockoutSize === null;
  const [openForm, setOpenForm] = useState<'guest' | 'email' | null>(
    typedGuest.isTyped ? 'guest' : typedEmail.value !== '' && emails ? 'email' : null,
  );
  const earlierGuests = useEarlierGuests(openForm === 'guest');
  const [showAll, setShowAll] = useState(false);
  const [gridWidth, setGridWidth] = useState(0);
  const { width: screenWidth } = useWindowDimensions();
  const stacked = useStackedText();

  const chosen = new Map(players.map((p) => [p.userId, p]));
  const teeNote = teeChoiceNote(teeAvailability, tees.length);
  // #2753: med lag følger taket lagstørrelsen (39 med tremannslag).
  const cap = knockoutSize ?? maxPlayersForMode(mode, teamLayout?.size);
  const atCap = players.length >= cap;
  // Brettet under sier hvor mange som mangler i et sluttspill.
  const fits = knockoutSize !== null || rosterFitsMode(mode, players.length);
  // Nettets regel: en valgt spiller går alltid foran en adresse.
  const emailRoom = inviteEmailRoom({ cap, selected: players.length });

  // #2840: med lagpåmelding via lenken er det ingen liste (tegningen).
  if (registration && !organiserOnRoster) {
    return <View testID="create-step-players">{registration}</View>;
  }

  const byId = new Map<string, RosterCandidate>();
  // Lista sist: en gjest som har fått konto, står i begge (#3174).
  for (const c of [...guests, ...(candidates ?? [])]) byId.set(c.id, c);
  const lastPlayedStats = new Map(
    [...lastPlayed].map(([id, lastPlayedAt]) => [id, { lastPlayedAt }] as const),
  );
  const listed = (candidates ?? []).filter((c) => club || c.id !== meId).map(toCard);
  const selfCard: CardPerson[] =
    club || self === null
      ? []
      : [{ id: meId, name: self.name, nickname: self.nickname, hcpIndex: self.hcpIndex, pending: selfPending, isGuest: false }];
  const ordered = [
    ...orderPickerPlayers([...selfCard, ...listed], lastPlayedStats, meId),
    ...guests.filter((g) => !listed.some((c) => c.id === g.id)).map(toCard),
  ];

  // #3097: to Ola i listen skal ikke begge stå som «Ola». Navnene stilles opp
  // mot hele lista, ikke bare de synlige kortene, så kortet ikke bytter navn
  // når «Vis alle» åpnes. Et kort som venter, har ikke noe navn å skille på.
  const shortNames = shortNamesAmong(ordered.map((p) => ({ name: p.pending ? null : p.name, nickname: p.nickname })));
  const shortNameById = new Map(ordered.map((p, i) => [p.id, shortNames[i]] as const));

  const needle = search.trim().toLowerCase();
  const searching = needle !== '';
  const matching = ordered.filter((p) => !searching || displayName(p).toLowerCase().includes(needle));
  const folded = !searching && !showAll && ordered.length > PICKER_COLLAPSED_CARDS;
  const cards = folded
    ? ordered.filter((p, i) => i < PICKER_COLLAPSED_CARDS || chosen.has(p.id) || p.isGuest)
    : matching;

  // Fire kolonner, tre når skjermen er smalere enn 360 pt: nettets
  // `min-[360px]:grid-cols-4` er en skjermbredde, ikke bredden på rutenettet.
  // Bredden rundes ned, ellers blir summen et lite brøkpunkt for bred, og Yoga
  // bryter linja etter tre kort.
  // Med stor skrift to kolonner: i fire sto navnene som «A…» (#3044).
  const columns = stacked ? 2 : screenWidth < 360 ? 3 : 4;
  const cardWidth = gridWidth > 0 ? Math.floor((gridWidth - GAP * (columns - 1)) / columns) : 76;

  const toggle = (p: CardPerson) => {
    const candidate = byId.get(p.id);
    if (candidate) onToggle(candidate);
  };

  return (
    <View testID="create-step-players">
      {registration ?? null}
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

      {club ? <Note testID="create-roster-club">{CLUB_TEXT.emptyRoster}</Note> : null}

      {!fits && !rosterOptional ? (
        <Note testID="create-roster-fit">
          {`${APP_MODE_LABELS[mode]} spilles med ${describePlayerCounts(mode)}. Du har ${players.length}.`}
        </Note>
      ) : null}

      <View ref={searchBox} style={styles.search}>
        <TextInput
          testID="create-player-search"
          style={ui.input}
          value={search}
          onChangeText={setSearch}
          onFocus={searchFocus}
          onBlur={searchBlur}
          placeholder={PLAYERS_TEXT.searchPlaceholder}
          placeholderTextColor={colors.muted}
          autoCapitalize="none"
          autoCorrect={false}
          accessibilityLabel={PLAYERS_TEXT.searchPlaceholder}
        />
      </View>

      <Text style={[styles.kicker, { color: colors.muted }]} accessibilityRole="header" testID="create-players-kicker">
        {club ? PLAYERS_TEXT.kickerClub : PLAYERS_TEXT.kickerFriends}
      </Text>

      {searching && matching.length === 0 ? (
        <Text style={[styles.small, { color: colors.muted }]} testID="create-players-no-match">
          {PLAYERS_TEXT.noSearchResults}
        </Text>
      ) : null}

      <View
        style={styles.grid}
        onLayout={(e: LayoutChangeEvent) => setGridWidth(e.nativeEvent.layout.width)}
        testID="create-player-grid"
      >
        {cards.map((p) => {
          const isMe = !club && p.id === meId;
          const selected = isMe || chosen.has(p.id);
          return (
            <PlayerCard
              key={p.id}
              person={p}
              shortName={shortNameById.get(p.id) ?? null}
              width={cardWidth}
              selected={selected}
              locked={isMe}
              disabled={!selected && atCap}
              onPress={() => toggle(p)}
            />
          );
        })}
      </View>

      {folded ? (
        <Tap
          testID="create-players-show-all"
          accessibilityRole="button"
          onPress={() => setShowAll(true)}
          style={[styles.showAll, { borderColor: colors.border, backgroundColor: colors.surface }]}
        >
          <Text style={[styles.showAllText, { color: colors.text }]}>{PLAYERS_TEXT.showAll(ordered.length)}</Text>
        </Tap>
      ) : null}

      {/* #3097 tillegg 5: «Gjest» og «E-post» står på én rad under rutene. */}
      <View style={[styles.addRow, stacked && styles.addRowStacked]} testID="create-add-row">
        <AddButton
          testID="create-guest-card"
          label={PLAYER_GRID.guest}
          icon={<Text style={[styles.plus, { color: colors.primary }]}>+</Text>}
          open={openForm === 'guest'}
          disabled={atCap && openForm !== 'guest'}
          onPress={() => {
            // Gjesteskjemaet tar e-postfeltets plass: adressen følger samme regel som på «Neste».
            if (openForm === 'email' && !typedEmail.settle()) return;
            // Lukker arrangøren skjemaet selv, er det som står der, forkastet.
            if (openForm === 'guest') typedGuest.clear();
            setOpenForm(openForm === 'guest' ? null : 'guest');
          }}
        />
        {emails ? (
          <AddButton
            testID="create-email-card"
            label={PLAYER_GRID.email}
            icon={<KonvoluttIcon color={colors.primary} size={18} />}
            open={openForm === 'email'}
            disabled={atCap && openForm !== 'email'}
            onPress={() => {
              if (openForm === 'guest' && !typedGuest.settle()) return;
              // Lukker arrangøren feltet selv, er det som står der, forkastet.
              if (openForm === 'email') typedEmail.clear();
              setOpenForm(openForm === 'email' ? null : 'email');
            }}
          />
        ) : null}
      </View>

      <Text style={[styles.small, styles.gridHint, { color: colors.muted }]}>
        {emails ? PLAYER_GRID.hint : MIXED_SETUP_TEXT.guestHint}
      </Text>

      {/* #3097: nye folk legges til med «+ Gjest» og «E-post», ikke på nettsiden. */}
      {!rosterOptional && knockoutSize === null && candidates !== null && listed.length === 0 && guests.length === 0 && !club ? (
        <Note testID="create-players-empty">
          {emails
            ? 'Du har ingen medspillere å velge fra ennå. Du kan opprette runden med bare deg selv.'
            : MIXED_SETUP_TEXT.noPlayers}
        </Note>
      ) : null}

      {openForm === 'guest' ? (
        <GuestForm
          typed={typedGuest}
          testID="create-guest-form"
          kicker
          teeAvailability={teeAvailability}
          disabled={atCap}
          earlierGuests={earlierGuests}
          inRound={guests}
          // `roster_candidates` gir aldri kalleren tilbake, så ditt navn kommer fra profilen.
          people={players.map((p) => ({
            id: p.userId,
            name: (byId.get(p.userId) ?? (p.userId === meId ? self : null))?.name ?? null,
          }))}
          onAdded={(guest, more) => {
            onAddGuest(guest);
            if (!more) setOpenForm(null);
          }}
        />
      ) : null}
      {emails && openForm === 'email' ? (
        <InviteEmailForm typed={typedEmail} />
      ) : null}
      {emails ? <InviteEmailList emails={inviteEmails} room={emailRoom} onRemove={onRemoveEmail} /> : null}

      {atCap ? (
        <Note testID="create-roster-cap">
          {`Formatet tar ${cap} spillere. Vil du bytte noen, må du ta bort en først.`}
        </Note>
      ) : null}

      {teePerPlayer && players.length > 0 ? (
        <TeePerPlayer
          players={players}
          nameOf={(id) => {
            if (id === meId && self) return displayName(self);
            const c = byId.get(id);
            return c ? displayName(c) : '';
          }}
          hcpOf={(id) => {
            if (id === meId) return self && !selfPending ? self.hcpIndex : null;
            const c = byId.get(id);
            return c && !c.pending ? c.hcpIndex : null;
          }}
          teeNote={teeNote}
          teeAvailability={teeAvailability}
          teeRatings={teeRatings}
          tees={tees}
          roundTee={roundTee}
          onTee={onTee}
          onTeeBox={onTeeBox}
        />
      ) : null}
    </View>
  );
}

/**
 * «Tee per spiller»: én rad per valgt spiller med tee-tegnet og kategoritegnet.
 * Delt med lagskjermen (`TeamsStep`).
 */
export function TeePerPlayer({
  players,
  nameOf,
  hcpOf,
  teeNote = null,
  teeAvailability,
  teeRatings,
  tees,
  roundTee,
  onTee,
  onTeeBox,
}: {
  players: readonly DraftPlayer[];
  nameOf: (userId: string) => string;
  hcpOf: (userId: string) => number | null;
  teeNote?: string | null;
  teeAvailability: TeeGenderAvailability;
  teeRatings: TeeBoxRatings | null;
  tees: readonly TeeOption[];
  roundTee: TeeOption | null;
  onTee: (userId: string, teeGender: TeeGenderUi) => void;
  onTeeBox: (userId: string, teeBoxId: string) => void;
}) {
  const { colors } = useTheme();
  const wrap = useWrappingRow();
  return (
    <View testID="create-tee-per-player">
      <Text style={[styles.kicker, { color: colors.muted }]} accessibilityRole="header">
        {TEAMS_TEXT.teePerPlayerHeading}
      </Text>
      {teeNote ? (
        <Note testID="create-tee-note">{teeNote}</Note>
      ) : (
        <>
        <Text style={[styles.teeDescription, { color: colors.muted }]} testID="create-tee-description">
          {TEAMS_TEXT.teePerPlayerDescription}
        </Text>
        <View style={[styles.list, { borderColor: colors.border, backgroundColor: colors.surface }]}>
          {players.map((p, i) => (
            <View
              key={p.userId}
              style={[styles.teeRow, i > 0 && { borderTopWidth: 1, borderTopColor: colors.divider }]}
              testID={`create-tee-row-${p.userId}`}
            >
              <LineText style={[styles.teeName, wrap.text, { color: colors.text }]}>
                {nameOf(p.userId)}
              </LineText>
              <PlayerTeeSigns
                teeTestID={`create-tee-chip-${p.userId}`}
                categoryTestID={`create-tee-sign-${p.userId}`}
                playerName={nameOf(p.userId)}
                tees={tees}
                roundTee={roundTee}
                teeBoxId={p.teeBoxId}
                category={p.teeGender}
                hcpIndex={hcpOf(p.userId)}
                fallbackAvailability={teeAvailability}
                fallbackRatings={teeRatings}
                onTeeBox={(id) => onTeeBox(p.userId, id)}
                onCategory={(g) => onTee(p.userId, g)}
              />
            </View>
          ))}
        </View>
        </>
      )}
    </View>
  );
}

/** Et navn på ti bokstaver får plass i et kort i to kolonner, 155 pt på 375, opp til 2,47. */
const CARD_NAME_TEXT_CAP = 2.4;

/** Ett spillerkort: initialer, fornavn, HCP (eller «Venter»), «Gjest», og haken når valgt. */
function PlayerCard({
  person,
  shortName,
  width,
  selected,
  locked,
  disabled,
  onPress,
}: {
  person: CardPerson;
  /** Fornavnet, eller fullt navn når en annen i lista har samme fornavn (#3097). */
  shortName: string | null;
  width: number;
  selected: boolean;
  locked: boolean;
  disabled: boolean;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  const shown = person.pending ? PLAYERS_TEXT.pendingName : (shortName ?? PLAYERS_TEXT.pendingName);
  return (
    <Tap
      testID={`create-player-${person.id}`}
      accessibilityRole="checkbox"
      accessibilityLabel={displayName(person)}
      accessibilityState={{ checked: selected, selected, disabled: disabled || locked }}
      disabled={disabled || locked}
      onPress={onPress}
      style={[
        styles.card,
        { width },
        selected
          ? { borderWidth: 2, borderColor: colors.primary, backgroundColor: colors.primarySoft }
          : { borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
        disabled && styles.dimmed,
      ]}
    >
      <View
        style={[
          styles.avatar,
          { backgroundColor: selected ? colors.surfaceStrong : colors.surface2 },
        ]}
      >
        <Text maxFontSizeMultiplier={DISC_TEXT_CAP} style={[styles.initials, { color: selected ? colors.onStrong : colors.muted }]}>
          {nameInitials(person.pending ? null : person.name)}
        </Text>
      </View>
      {/* Alle navn står i samme størrelse (11,5 pt halvfet), så en rad ser jevn ut.
          Et fornavn på 8–11 tegn (Kristian, Marianne, Alexander) er 51–69 pt, mot 69 pt
          tekstbredde i et kort på en 390 pt bred telefon; lengre navn kuttes med «…». */}
      <LineText maxFontSizeMultiplier={CARD_NAME_TEXT_CAP} style={[styles.cardName, { color: colors.text }]}>
        {shown}
      </LineText>
      {person.pending ? (
        <View style={[styles.waiting, { backgroundColor: colors.warningSoft }]}>
          <Text style={[styles.waitingText, { color: colors.warningText }]}>{PLAYERS_TEXT.waitingChip}</Text>
        </View>
      ) : (
        <Text style={[styles.cardHcp, { color: colors.muted }]}>
          {person.hcpIndex === null ? '' : PLAYERS_TEXT.hcp(formatHcpNb(person.hcpIndex))}
        </Text>
      )}
      {person.isGuest ? <MiniChip testID={`create-player-${person.id}-guest`}>{GUEST_BADGE}</MiniChip> : null}
      {selected ? (
        <View style={[styles.check, { backgroundColor: colors.primary }]}>
          <HakeIcon color={colors.onPrimary} size={11} />
        </View>
      ) : null}
    </Tap>
  );
}

/**
 * «+ Gjest» og «E-post»: to like brede knapper på én rad, 44 høye. Stiplet ramme
 * når skjemaet er lukket (nettets stiplede kort), valgt-rammen når det er åpent.
 */
function AddButton({
  testID,
  label,
  icon,
  open,
  disabled,
  onPress,
}: {
  testID: string;
  label: string;
  icon: ReactNode;
  open: boolean;
  disabled: boolean;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  const stacked = useStackedText();
  return (
    <Tap
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ expanded: open, disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[
        styles.addButton,
        stacked ? null : styles.addBeside,
        open
          ? { borderStyle: 'solid', borderWidth: 2, borderColor: colors.primary, backgroundColor: colors.primarySoft }
          : { borderWidth: 1, borderStyle: 'dashed', borderColor: colors.border },
        disabled && styles.dimmed,
      ]}
    >
      {icon}
      <Text style={[styles.dashedLabel, { color: colors.primary }]}>{label}</Text>
    </Tap>
  );
}

const styles = StyleSheet.create({
  search: { marginTop: 12 },
  // Tegningens `.sect`: 20 over, 14 pt halvfet i dempet farge.
  sect: { ...interLine(14, 18), fontFamily: FONTS.sansSemiBold, marginTop: 20 },
  // Nettets kicker over kortene: 12 pt halvfet, dempet, setningsform (DESIGN.md).
  kicker: { ...interLine(12, 16), fontFamily: FONTS.sansSemiBold, marginTop: 18, marginBottom: 8, paddingHorizontal: 4 },
  small: { ...interLine(12, 16), paddingHorizontal: 4 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: GAP },
  // #3097 tillegg 5: lavere kort, 78 mot nettets 92, så åtte venner står uten rulling:
  // avatar 36, navn, HCP, 16 i hjørnene.
  card: {
    minHeight: 78,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    paddingHorizontal: 4,
    paddingVertical: 6,
  },
  dimmed: { opacity: 0.5 },
  avatar: { width: 36, height: 36, borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
  initials: { ...interLine(13, 16), fontFamily: FONTS.sansSemiBold },
  cardName: { ...interLine(11.5, 15), fontFamily: FONTS.sansSemiBold, maxWidth: '100%' },
  cardHcp: { ...interLine(10, 13) },
  waiting: { borderRadius: 999, paddingHorizontal: 6, paddingVertical: 1 },
  waitingText: { ...interLine(10, 13), fontFamily: FONTS.sansSemiBold },
  check: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 18,
    height: 18,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addRow: { flexDirection: 'row', gap: GAP, marginTop: GAP },
  // Med stor skrift står «+ Gjest» over «E-post» (#3044).
  addRowStacked: { flexDirection: 'column' },
  addBeside: { flex: 1 },
  addButton: {
    minHeight: 44,
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  dashedLabel: { ...interLine(12, 16), fontFamily: FONTS.sansSemiBold },
  plus: { fontSize: 20, lineHeight: 22, fontFamily: FONTS.sans },
  showAll: {
    alignSelf: 'flex-start',
    minHeight: 44,
    marginTop: 10,
    paddingHorizontal: 16,
    borderRadius: PILL,
    borderWidth: 1,
    justifyContent: 'center',
  },
  showAllText: { ...interLine(14, 18), fontFamily: FONTS.sansSemiBold, textAlign: 'center' },
  gridHint: { marginTop: 10 },
  list: { borderWidth: 1, borderRadius: 16, overflow: 'hidden' },
  // #3105: navnet beholder 120 pt, som nettets 8rem. Et langt tee-navn («Black –
  // 6828 m») sender tegnene til en egen linje i stedet for å kutte navnet.
  teeRow: {
    minHeight: 60,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 10,
    rowGap: 8,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  teeName: { flexGrow: 1, flexShrink: 1, flexBasis: 120, minWidth: 120, ...interLine(15, 20), fontFamily: FONTS.sansSemiBold },
  teeDescription: { ...interLine(12, 17), paddingHorizontal: 4, marginBottom: 8 },
});
