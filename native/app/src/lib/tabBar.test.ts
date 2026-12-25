// #3101: reglene for bunnmenyen (Type A). Tegningen står i `BottomNav.test.tsx`, og
// fanetrykkene i en ekte navigator i `BottomNav.navigator.test.tsx`.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import source from '../../../../messages/no.json';
import {
  BLOCKS_TAB_RESET,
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
  it('Hjem, Klubbhuset og Profil står på, Innboks står av (eierens svar 18.12)', () => {
    expect(ENABLED_TABS).toEqual({ home: true, inbox: false, clubhouse: true, profile: true });
    expect(visibleTabs(ENABLED_TABS)).toEqual(['home', 'clubhouse', 'profile']);
    expect(showsTabBar(['Home'], ENABLED_TABS)).toBe(true);
    expect(isTabRoot('Profile', ENABLED_TABS)).toBe(true);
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
  it.each(['Hole', 'CreateGame', 'CreateCourse', 'CreateCup', 'EndGame', 'CupGenerate', 'GameReady'] as const)(
    'ikke på %s',
    (route) => {
      expect(SHOWS_TAB_BAR[route]).toBe(false);
      expect(showsTabBar(['Home', route], ON)).toBe(false);
    },
  );

  it.each(['Home', 'Inbox', 'Profile', 'Klubbhus', 'Courses', 'GameHome', 'Leaderboard', 'League', 'Cup'] as const)(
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
    expect(hidden).toEqual(['CreateCourse', 'CreateCup', 'CreateGame', 'CupGenerate', 'EndGame', 'GameReady', 'Hole', 'LeagueSurvey']);
  });

  it('ligger en skjerm med sperre under, står ingen meny (veiviseren under «Rediger profil»)', () => {
    expect(showsTabBar(['Home', 'CreateGame', 'EditProfile'], ON)).toBe(false);
    expect(showsTabBar(['Home', 'GameHome', 'EndGame', 'PaymentStatus'], ON)).toBe(false);
    expect(showsTabBar(['Home', 'GameHome', 'Leaderboard'], ON)).toBe(true);
  });

  it('hullsiden under tavla og scorekortet sperrer ingenting: de har menyen', () => {
    expect(showsTabBar(['Home', 'GameHome', 'Hole', 'Leaderboard'], ON)).toBe(true);
    expect(showsTabBar(['Home', 'GameHome', 'Hole', 'Scorecard'], ON)).toBe(true);
    expect(showsTabBar(['Home', 'GameHome', 'Hole'], ON)).toBe(false);
  });

  it('før navigatoren har en skjerm, står ingen meny', () => {
    expect(showsTabBar([], ON)).toBe(false);
  });

  // Et fanetrykk bytter stakken. En skjerm med `usePreventRemove` ville stanset det og
  // gått ett steg tilbake i stedet, så den skal ikke ha menyen.
  it('BLOCKS_TAB_RESET er skjermene som sperrer tilbake, og de står uten meny', () => {
    const files = (dir: string): string[] =>
      readdirSync(dir).flatMap((name) => {
        const full = join(dir, name);
        if (statSync(full).isDirectory()) return name === 'test' ? [] : files(full);
        return /\.tsx?$/.test(name) && !name.includes('.test.') ? [full] : [];
      });
    const users = files(join(__dirname, '..'))
      .filter((file) => /usePreventRemove\(|addListener\('beforeRemove'/.test(readFileSync(file, 'utf8')))
      .map((file) => relative(join(__dirname, '..'), file))
      .sort();
    // En komponent som sperrer, må ha skjermen sin i lista.
    const SCREEN_OF: Record<string, string> = { 'components/cup/round/RoundSetupFlow.tsx': 'CupGenerate' };
    expect(users).toEqual([
      'components/cup/round/RoundSetupFlow.tsx',
      'screens/CreateCourse.tsx',
      'screens/CreateCup.tsx',
      'screens/CreateGame.tsx',
      'screens/CupGenerate.tsx',
      'screens/EndGame.tsx',
      'screens/LeagueSurvey.tsx',
    ]);
    const routes = [
      ...new Set(users.map((file) => SCREEN_OF[file] ?? file.replace('screens/', '').replace('.tsx', ''))),
    ].sort();
    expect([...BLOCKS_TAB_RESET].sort()).toEqual(routes);
    for (const route of BLOCKS_TAB_RESET) expect(SHOWS_TAB_BAR[route]).toBe(false);
  });
});

describe('activeTab', () => {
  it('fanens forside og skjermene under den i hierarkiet', () => {
    expect(activeTab('Profile', ON)).toBe('profile');
    expect(activeTab('EditProfile', ON)).toBe('profile');
    expect(activeTab('Klubbhus', ON)).toBe('clubhouse');
  });

  it('rommene som Klubbhuset åpner, markerer Klubbhuset (#3101)', () => {
    for (const route of ['Courses', 'Toppliste', 'Terminliste']) expect(activeTab(route, ON)).toBe('clubhouse');
    expect(showsTabBar(['Home', 'Klubbhus', 'Courses'], ON)).toBe(true);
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
