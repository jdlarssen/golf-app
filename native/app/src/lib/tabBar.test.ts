// #3101: reglene for bunnmenyen (Type A). Tegningen står i `BottomNav.test.tsx`, og
// fanetrykkene i en ekte navigator i `BottomNav.navigator.test.tsx`.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import source from '../../../../messages/no.json';
import {
  ENABLED_TABS,
  SHOWS_TAB_BAR,
  TAB_TEXT,
  activeTab,
  isTabRoot,
  showsTabBar,
  tabRoutes,
  visibleTabs,
  type EnabledTabs,
} from './tabBar';

const ON: EnabledTabs = { home: true, inbox: false, clubhouse: true, profile: true };

describe('ordene er nettets (messages/no.json → nav)', () => {
  it('hver fane og menyens navn', () => {
    const web = source.nav;
    expect(TAB_TEXT).toEqual({
      ariaLabel: web.ariaLabel,
      home: web.home,
      inbox: web.inbox,
      clubhouse: web.clubhouse,
      profile: web.profile,
    });
  });
});

describe('ENABLED_TABS i appen', () => {
  it('Innboks står av, og Klubbhuset står av til retting av baner er med (PR 2)', () => {
    expect(ENABLED_TABS).toEqual({ home: true, inbox: false, clubhouse: false, profile: true });
  });

  it('da finnes ingen meny, så ingen ser Hjem og Profil alene', () => {
    expect(visibleTabs(ENABLED_TABS)).toEqual([]);
    expect(showsTabBar(['Home'], ENABLED_TABS)).toBe(false);
    expect(isTabRoot('Profile', ENABLED_TABS)).toBe(false);
  });
});

describe('visibleTabs', () => {
  it('Hjem, Klubbhuset og Profil i nettets rekkefølge, uten Innboks', () => {
    expect(visibleTabs(ON)).toEqual(['home', 'clubhouse', 'profile']);
  });

  it('med Innboks på står den som nummer to, som på nettet', () => {
    expect(visibleTabs({ ...ON, inbox: true })).toEqual(['home', 'inbox', 'clubhouse', 'profile']);
  });

  it('en fane som står av, er borte', () => {
    expect(visibleTabs({ ...ON, profile: false })).toEqual(['home', 'clubhouse']);
  });

  it('uten Klubbhuset er det ingen meny, også med andre faner på', () => {
    expect(visibleTabs({ ...ON, clubhouse: false, inbox: true })).toEqual([]);
  });
});

describe('hvor menyen står', () => {
  it.each(['Hole', 'CreateGame', 'CreateCourse', 'CreateCup', 'EndGame', 'CupGenerate'] as const)(
    'ikke på %s',
    (route) => {
      expect(SHOWS_TAB_BAR[route]).toBe(false);
      expect(showsTabBar(['Home', route], ON)).toBe(false);
    },
  );

  it.each(['Home', 'Inbox', 'Profile', 'Klubbhus', 'GameHome', 'Leaderboard', 'League', 'Cup'] as const)(
    'på %s',
    (route) => {
      expect(showsTabBar(['Home', route], ON)).toBe(true);
    },
  );

  it('alle andre skjermer har den, som på nettet', () => {
    const hidden = Object.entries(SHOWS_TAB_BAR)
      .filter(([, shows]) => !shows)
      .map(([route]) => route)
      .sort();
    expect(hidden).toEqual(['CreateCourse', 'CreateCup', 'CreateGame', 'CupGenerate', 'EndGame', 'Hole']);
  });

  it('ligger en skjerm uten meny under, står ingen meny (veiviseren under «Rediger profil»)', () => {
    expect(showsTabBar(['Home', 'CreateGame', 'EditProfile'], ON)).toBe(false);
    expect(showsTabBar(['Home', 'GameHome', 'Leaderboard'], ON)).toBe(true);
  });

  it('før navigatoren har en skjerm, står ingen meny', () => {
    expect(showsTabBar([], ON)).toBe(false);
  });

  // Et fanetrykk bytter stakken. En skjerm med `usePreventRemove` ville stanset det og
  // gått ett steg tilbake i stedet, så den skal ikke ha menyen.
  it('hver skjerm som sperrer tilbake med usePreventRemove, står uten meny', () => {
    const dir = join(__dirname, '../screens');
    const guarded = readdirSync(dir)
      .filter((file) => file.endsWith('.tsx') && !file.includes('.test.'))
      .filter((file) => /usePreventRemove\(/.test(readFileSync(join(dir, file), 'utf8')))
      .map((file) => file.replace('.tsx', ''))
      .sort();
    expect(guarded).toEqual(['CreateCourse', 'CreateCup', 'CreateGame', 'CupGenerate', 'EndGame']);
    for (const route of guarded) expect(SHOWS_TAB_BAR[route as keyof typeof SHOWS_TAB_BAR]).toBe(false);
  });
});

describe('activeTab', () => {
  it('fanens forside og skjermene under den i hierarkiet', () => {
    expect(activeTab('Profile', ON)).toBe('profile');
    expect(activeTab('EditProfile', ON)).toBe('profile');
    expect(activeTab('Klubbhus', ON)).toBe('clubhouse');
  });

  it('spillets side, ligaen og cupen hører til Hjem', () => {
    expect(activeTab('Home', ON)).toBe('home');
    expect(activeTab('GameHome', ON)).toBe('home');
    expect(activeTab('Scorecard', ON)).toBe('home');
    expect(activeTab('League', ON)).toBe('home');
    expect(activeTab('Cup', ON)).toBe('home');
  });

  it('Innboks er markert bare når den er en fane', () => {
    expect(activeTab('Inbox', { ...ON, inbox: true })).toBe('inbox');
    expect(activeTab('Inbox', ON)).toBe('home');
  });

  it('en fane som står av, kan ikke være markert', () => {
    expect(activeTab('EditProfile', { ...ON, profile: false })).toBe('home');
  });
});

describe('isTabRoot', () => {
  it('fanenes forsider, men ikke Hjem (den har ingen topp-rad)', () => {
    expect(isTabRoot('Profile', ON)).toBe(true);
    expect(isTabRoot('Klubbhus', ON)).toBe(true);
    expect(isTabRoot('Home', ON)).toBe(false);
    expect(isTabRoot('EditProfile', ON)).toBe(false);
  });

  it('Innboks bare når den er en fane', () => {
    expect(isTabRoot('Inbox', ON)).toBe(false);
    expect(isTabRoot('Inbox', { ...ON, inbox: true })).toBe(true);
  });
});

describe('tabRoutes', () => {
  it('Hjem alene, ellers fanens forside over Hjem', () => {
    expect(tabRoutes('home')).toEqual(['Home']);
    expect(tabRoutes('profile')).toEqual(['Home', 'Profile']);
    expect(tabRoutes('clubhouse')).toEqual(['Home', 'Klubbhus']);
    expect(tabRoutes('inbox')).toEqual(['Home', 'Inbox']);
  });
});
