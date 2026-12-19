// native/app/src/lib/klubbhusSections.ts
// #3101: menyen i appens Klubbhus: grupper med rader, i rekkefølge, som
// `ENABLED_TABS` for fanene. Eieren 18.12: «Jeg tenker at vi må tilrettelegge
// Klubbhuset så vi er klar for å legge til en ny ting "eks spill" eller "liga" osv.»
// Eieren 19.12 valgte lista framfor flisene, i Profils mønster.
//
// Et nytt rom er én rad her og en skjerm i navigasjonen. Klubbhuset, raden og
// bunnmenyen endres ikke. Lista er kode: ingen innstilling fra serveren og ingen
// bryter per bruker. En gruppe uten rader som står på, vises ikke.
import type { ScreenProps } from '../navigation';
import { TOPPLISTE_TEXT } from './topplisteCopy';
import { KLUBBHUS_TEXT } from './klubbhusCopy';

/** Det en rad får når den trykkes. */
export type KlubbhusRowContext = {
  navigation: ScreenProps<'Klubbhus'>['navigation'];
  /** Dine initialer til «Du er på …» på Topplista; `undefined` til profilen er lest. */
  selfInitials: string | undefined;
};

export type KlubbhusRow = {
  key: string;
  label: string;
  /** Én kort linje om hva rommet viser. */
  sublabel: string;
  enabled: boolean;
  open: (context: KlubbhusRowContext) => void;
};

export type KlubbhusSection = {
  key: string;
  /** Overskriften over gruppen. */
  heading: string;
  rows: readonly KlubbhusRow[];
};

export const KLUBBHUS_SECTIONS: readonly KlubbhusSection[] = [
  {
    key: 'games',
    heading: KLUBBHUS_TEXT.groupGames,
    rows: [
      {
        key: 'tournaments',
        label: KLUBBHUS_TEXT.tournaments,
        sublabel: KLUBBHUS_TEXT.tournamentsSub,
        enabled: true,
        open: ({ navigation }) => navigation.navigate('Terminliste'),
      },
    ],
  },
  {
    key: 'club',
    heading: KLUBBHUS_TEXT.groupClub,
    rows: [
      {
        key: 'courses',
        label: KLUBBHUS_TEXT.courses,
        sublabel: KLUBBHUS_TEXT.coursesSub,
        enabled: true,
        open: ({ navigation }) => navigation.navigate('Courses'),
      },
      {
        key: 'toppliste',
        label: TOPPLISTE_TEXT.heading,
        sublabel: KLUBBHUS_TEXT.topplisteSub,
        enabled: true,
        open: ({ navigation, selfInitials }) => navigation.navigate('Toppliste', { selfInitials }),
      },
      {
        key: 'aeresliste',
        label: TOPPLISTE_TEXT.aeresHeading,
        sublabel: TOPPLISTE_TEXT.aeresLinkSubtitle,
        enabled: true,
        open: ({ navigation }) => navigation.navigate('Aeresliste', { from: 'klubbhus' }),
      },
    ],
  },
];
