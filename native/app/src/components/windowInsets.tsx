// native/app/src/components/windowInsets.tsx
// #3101: vinduets egen luft, også under bunnmenyen. Mens menyen står, sier
// `useSafeAreaInsets()` 0 nederst for alt i stakken, fordi menyen tar systemlinja
// selv (`TabBarFrame`). Et ark (`Modal`) arver den konteksten, men står over hele
// vinduet, og knappene nederst ville havnet over hjemindikatoren. Arkene leser
// derfor `useWindowInsets()`. Utenfor menyen er det de vanlige målene.
//
// Alle ark i navigatoren bruker denne (`windowInsets.test.ts` låser det).
//
// Her bor også menyens høyde (`useTabBarHeight`), for en skjerm som regner i
// vinduets mål. Fila har ingen avhengigheter, så skjermene kan lese begge uten å
// dra inn menyen.
import { createContext, useContext, type ReactNode } from 'react';
import { useSafeAreaInsets, type EdgeInsets } from 'react-native-safe-area-context';

const WindowInsetsContext = createContext<EdgeInsets | null>(null);

/** Gir skjermene under vinduets mål, før menyen setter bunnen til 0. */
export function WindowInsetsProvider({ insets, children }: { insets: EdgeInsets; children: ReactNode }) {
  return <WindowInsetsContext.Provider value={insets}>{children}</WindowInsetsContext.Provider>;
}

/** Luften rundt vinduet, uansett om bunnmenyen står. For ark over hele vinduet. */
export function useWindowInsets(): EdgeInsets {
  const own = useContext(WindowInsetsContext);
  const insets = useSafeAreaInsets();
  return own ?? insets;
}

const TabBarHeightContext = createContext(0);
const TabBarPlacedContext = createContext(false);

/** Gir skjermene under menyens høyde, eller 0 når den ikke står, og om skjermen har menyen. */
export function TabBarHeightProvider({
  height,
  placed,
  children,
}: {
  height: number;
  placed: boolean;
  children: ReactNode;
}) {
  return (
    <TabBarPlacedContext.Provider value={placed}>
      <TabBarHeightContext.Provider value={height}>{children}</TabBarHeightContext.Provider>
    </TabBarPlacedContext.Provider>
  );
}

/**
 * Hvor høy menyen er nederst i vinduet, systemlinja med, eller 0 når den ikke står.
 * For skjermer som regner i vinduets mål.
 */
export function useTabBarHeight(): number {
  return useContext(TabBarHeightContext);
}

/** Om skjermen har menyen. Også sant mens tastaturet er oppe og menyen er borte så lenge. */
export function useTabBarPlaced(): boolean {
  return useContext(TabBarPlacedContext);
}
