// native/app/src/components/create/CourseStep.test.tsx
// #3097 PR 4: «Hvor og når?» (Type B/C): «Sist brukt»-kortene, tee-knappene med
// prikk, døra til «Ny bane», tee-off med «Nå» / «Senere», dato og tidshjul, og
// «Legg til tee» mot en falsk rute. Reglene bak er testet for seg
// (`recentCourseCards.test.ts`, `teeOffChoice.test.ts`, `courseChange.test.ts`).
// jest.config.js pinner TZ=UTC, så telefonens klokke og UTC er det samme her.
/* eslint-disable @typescript-eslint/no-require-imports -- jest.mock-fabrikken heises over importene og må bruke require */
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { useState } from 'react';
import { Dimensions, Platform, StyleSheet } from 'react-native';
import { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import type { CourseChangeResult } from '../../data/courseChange';
import type { CourseOption } from '../../data/createGame';
import { CourseStep } from './CourseStep';
import * as zoneModule from '../../lib/deviceTimeZone';
import { forecastWindow, toWeatherSteps } from '../../../../../lib/weather/forecastWindow';
import metAnswer from '../../../../../lib/weather/__fixtures__/met-compact-stiklestad-2026-12-20.json';

jest.mock('react-native-safe-area-context', () => require('../../test/safeAreaMock').safeAreaMock());
// #2464 PR 2: værlinja under sonen spør serveren; her svarer mocken.
const mockFetchCourseWeather = jest.fn();
jest.mock('../../data/courseWeather', () => ({
  fetchCourseWeather: (...args: unknown[]) => mockFetchCourseWeather(...args),
}));
beforeEach(() => {
  mockFetchCourseWeather.mockReset();
  mockFetchCourseWeather.mockResolvedValue(null);
});

// Torsdag 17. desember 2026 kl. 12.00.
const NOW = new Date(2026, 11, 17, 12, 0).getTime();
const SATURDAY = new Date(2026, 11, 19, 9, 0);

const COURSES: CourseOption[] = [
  {
    id: 'losby',
    name: 'Losby Golfklubb',
    tees: [
      { id: 'gul', name: 'Gul', color: 'yellow', hasMens: true, hasLadies: true, hasJuniors: false },
      { id: 'men3', name: "Men's III", color: null, hasMens: true, hasLadies: false, hasJuniors: false },
    ],
  },
  { id: 'byneset', name: 'Byneset North', nineHoles: true, tees: [] },
  { id: 'oslo', name: 'Oslo GK', tees: [] },
];

// #3097 tillegg 5: linjene er sammenfoldet til de åpnes, så innholdet leses etter ett trykk.
const openLine = (id: 'course' | 'tee' | 'teeoff') => fireEvent.press(screen.getByTestId(`create-${id}-line`));

function props(over: Partial<Parameters<typeof CourseStep>[0]> = {}) {
  return {
    courses: COURSES,
    failed: false,
    courseId: null,
    teeBoxId: null,
    teeOff: SATURDAY,
    onCourse: jest.fn(),
    onTee: jest.fn(),
    onTeeOff: jest.fn(),
    onRetry: jest.fn(),
    onCreateCourse: jest.fn(),
    isAdmin: false,
    nowMs: NOW,
    ...over,
  };
}

/** Foreldrene (`CreateGame`): banevalget nullstiller teen, og en bane med én tee får den valgt. */
function Parent({ initial = {} }: { initial?: { courseId?: string | null; teeBoxId?: string | null } }) {
  const [courseId, setCourseId] = useState<string | null>(initial.courseId ?? null);
  const [teeBoxId, setTeeBoxId] = useState<string | null>(initial.teeBoxId ?? null);
  return (
    <CourseStep
      {...props({ courseId, teeBoxId })}
      courses={[...COURSES, { id: 'solo', name: 'Solo GK', tees: [{ id: 'enkel', name: 'Hvit', color: 'white', hasMens: true, hasLadies: true, hasJuniors: false }] }]}
      onCourse={(id) => {
        setCourseId(id);
        const tees = [...COURSES, { id: 'solo', tees: [{ id: 'enkel' }] }].find((c) => c.id === id)?.tees ?? [];
        setTeeBoxId(tees.length === 1 ? tees[0]!.id : null);
      }}
      onTee={setTeeBoxId}
    />
  );
}

describe('kortet «Bane og tidspunkt» (#3097 tillegg 5)', () => {
  it('uten bane står Bane åpen, og Tee sier «Velg bane først», dempet og uten pil', async () => {
    await render(<CourseStep {...props()} />);
    expect(screen.getByText('Bane og tidspunkt')).toBeTruthy();
    expect(screen.getByTestId('create-course-value')).toHaveTextContent('Velg bane');
    expect(screen.getByTestId('create-course-list')).toBeTruthy();
    expect(screen.getByTestId('create-tee-no-course')).toHaveTextContent('Velg bane først');
    expect(screen.getByTestId('create-tee-line').props.accessibilityState).toMatchObject({ disabled: true });
    // Pila er dekor for skjermleseren (skjult), så den leses med skjulte elementer.
    expect(screen.queryByTestId('create-tee-line-arrow', { includeHiddenElements: true })).toBeNull();
    expect(screen.getByTestId('create-course-line-arrow', { includeHiddenElements: true })).toBeTruthy();
    // Et trykk på en dempet linje åpner ingenting.
    await fireEvent.press(screen.getByTestId('create-tee-line'));
    expect(screen.queryByTestId('create-tee-buttons')).toBeNull();
    expect(screen.getByTestId('create-course-list')).toBeTruthy();
  });

  it('linjene viser det som er valgt: bane, tee med prikk og tee-off', async () => {
    const { rerender } = await render(<CourseStep {...props({ courseId: 'losby', teeBoxId: 'gul' })} />);
    expect(screen.getByTestId('create-course-value')).toHaveTextContent('Losby Golfklubb');
    expect(screen.getByTestId('create-tee-value')).toHaveTextContent('Gul');
    expect(within(screen.getByTestId('create-tee-line')).getByTestId('tee-dot-yellow')).toBeTruthy();
    expect(screen.getByTestId('create-teeoff-value')).toHaveTextContent('Lør. 19. des. kl. 09:00');
    // Alt er valgt, så alle tre linjene står sammenfoldet.
    expect(screen.queryByTestId('create-course-list')).toBeNull();
    expect(screen.queryByTestId('create-tee-buttons')).toBeNull();
    expect(screen.queryByTestId('create-teeoff')).toBeNull();
    expect(screen.getByTestId('create-teeoff-line').props.accessibilityLabel).toBe('Tee-off, Lør. 19. des. kl. 09:00');

    await rerender(<CourseStep {...props({ courseId: 'losby', teeBoxId: 'gul' })} teeOffNow={{ value: true, onChange: jest.fn() }} />);
    expect(screen.getByTestId('create-teeoff-value')).toHaveTextContent('Nå');
  });

  it('et trykk åpner linja på stedet, og bare én linje er åpen', async () => {
    await render(<CourseStep {...props({ courseId: 'losby', teeBoxId: 'gul' })} />);
    await openLine('tee');
    expect(screen.getByTestId('create-tee-buttons')).toBeTruthy();
    expect(screen.getByTestId('create-tee-line').props.accessibilityState).toMatchObject({ expanded: true });
    await openLine('teeoff');
    expect(screen.queryByTestId('create-tee-buttons')).toBeNull();
    expect(screen.getByTestId('create-teeoff')).toBeTruthy();
    // Et nytt trykk lukker den.
    await openLine('teeoff');
    expect(screen.queryByTestId('create-teeoff')).toBeNull();
  });

  it('en bane foldes sammen når den er valgt, og Tee åpnes når ingen tee er valgt', async () => {
    await render(<Parent />);
    await fireEvent.press(screen.getByTestId('create-course-losby'));
    expect(screen.queryByTestId('create-course-list')).toBeNull();
    expect(screen.getByTestId('create-course-value')).toHaveTextContent('Losby Golfklubb');
    expect(screen.getByTestId('create-tee-buttons')).toBeTruthy();
    expect(screen.getByTestId('create-tee-value')).toHaveTextContent('Velg tee');
  });

  it('en bane med én tee har teen valgt, så Tee blir stående sammenfoldet', async () => {
    await render(<Parent />);
    await fireEvent.press(screen.getByTestId('create-course-solo'));
    expect(screen.queryByTestId('create-course-list')).toBeNull();
    expect(screen.queryByTestId('create-tee-buttons')).toBeNull();
    expect(screen.getByTestId('create-tee-value')).toHaveTextContent('Hvit');
  });

  describe('valgt og ikke valgt knapp har samme størrelse', () => {
    const fontSizeOf = (testID: string) =>
      StyleSheet.flatten(within(screen.getByTestId(testID)).getByText(/./).props.style).fontSize;
    const heightOf = (testID: string) => StyleSheet.flatten(screen.getByTestId(testID).props.style).minHeight;

    it('«Nå» og «Senere»', async () => {
      const onChange = jest.fn();
      const { rerender } = await render(<CourseStep {...props()} teeOffNow={{ value: false, onChange }} />);
      await openLine('teeoff');
      expect(fontSizeOf('create-teeoff-now')).toBeGreaterThan(0);
      expect(fontSizeOf('create-teeoff-now')).toBe(fontSizeOf('create-teeoff-later'));
      expect(heightOf('create-teeoff-now')).toBe(heightOf('create-teeoff-later'));
      await rerender(<CourseStep {...props()} teeOffNow={{ value: true, onChange }} />);
      expect(fontSizeOf('create-teeoff-now')).toBe(fontSizeOf('create-teeoff-later'));
      expect(heightOf('create-teeoff-now')).toBe(heightOf('create-teeoff-later'));
    });

    it('«I dag» og «Annen dag»', async () => {
      const { rerender } = await render(<CourseStep {...props({ teeOff: new Date(2026, 11, 17, 15, 0) })} />);
      await openLine('teeoff');
      expect(screen.getByTestId('create-teeoff-today').props.accessibilityState).toMatchObject({ selected: true });
      expect(fontSizeOf('create-teeoff-today')).toBe(fontSizeOf('create-teeoff-other-day'));
      expect(heightOf('create-teeoff-today')).toBe(heightOf('create-teeoff-other-day'));
      await rerender(<CourseStep {...props({ teeOff: SATURDAY })} />);
      expect(screen.getByTestId('create-teeoff-other-day').props.accessibilityState).toMatchObject({ selected: true });
      expect(fontSizeOf('create-teeoff-today')).toBe(fontSizeOf('create-teeoff-other-day'));
      expect(heightOf('create-teeoff-today')).toBe(heightOf('create-teeoff-other-day'));
    });
  });

  it('dato og tid står på én rad, med sonen under', async () => {
    jest.spyOn(zoneModule, 'deviceTimeZone').mockReturnValue('Europe/Oslo');
    try {
      await render(<CourseStep {...props()} />);
      await openLine('teeoff');
      const date = screen.getByTestId('create-teeoff-date-field');
      const time = screen.getByTestId('create-teeoff-time');
      expect(screen.getByTestId('create-teeoff-date')).toHaveTextContent('Lør. 19. des.');
      expect(time).toHaveTextContent('09:00');
      // Samme forelder: én rad.
      expect(date.parent?.parent).toBe(time.parent?.parent);
      expect(screen.getByTestId('create-teeoff-zone')).toHaveTextContent('Norsk tid');
    } finally {
      jest.restoreAllMocks();
    }
  });

  it('en tee-off som har passert, står rød på den sammenfoldede linja', async () => {
    await render(<CourseStep {...props({ courseId: 'losby', teeBoxId: 'gul', teeOff: new Date(2026, 11, 17, 10, 0) })} />);
    expect(StyleSheet.flatten(screen.getByTestId('create-teeoff-value').props.style).color).toBe('#B8463E');
  });
});

describe('«Sist brukt» og søket', () => {
  it('to kort med nettets linjer, og døra til «Ny bane» står også da', async () => {
    const onCourse = jest.fn();
    await render(
      <CourseStep
        {...props({ onCourse })}
        recentCourses={[
          { courseId: 'byneset', seasonRounds: 3, lastPlayedDay: '2026-12-12' },
          { courseId: 'oslo', seasonRounds: 0, lastPlayedDay: '2026-08-12' },
          { courseId: 'losby', seasonRounds: 1, lastPlayedDay: '2026-12-01' },
        ]}
      />,
    );
    expect(screen.getByText('Sist brukt')).toBeTruthy();
    expect(screen.getByTestId('create-recent-byneset')).toHaveTextContent(/9 hull · 3 runder i vinter/);
    expect(screen.getByTestId('create-recent-oslo')).toHaveTextContent(/Sist 12\. aug/);
    expect(screen.queryByTestId('create-recent-losby')).toBeNull();
    // #3044, jest står på stor skrift: to kort i bredden ga banenavnet tre bokstaver per linje.
    expect(screen.getByTestId('create-recent-byneset')).toHaveStyle({ width: '100%' });
    // Med kort er lista lukket til søket brukes.
    expect(screen.queryByTestId('create-course-list')).toBeNull();
    expect(screen.getByTestId('create-course-new')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('create-recent-byneset'));
    expect(onCourse).toHaveBeenCalledWith('byneset');

    // Banevalget foldet Bane sammen; åpne linja igjen for søket.
    await openLine('course');
    await fireEvent.changeText(screen.getByTestId('create-course-search'), 'losby');
    expect(within(screen.getByTestId('create-course-list')).getByText('Losby Golfklubb')).toBeTruthy();
    expect(screen.queryByTestId('create-course-oslo')).toBeNull();
  });

  it('uten historikk står lista åpen, med «Bane» som etikett', async () => {
    await render(<CourseStep {...props()} />);
    expect(screen.getByText('Bane')).toBeTruthy();
    expect(screen.getByTestId('create-course-losby')).toBeTruthy();
    expect(screen.getByTestId('create-tee-no-course')).toHaveTextContent('Velg bane først');
  });
});

describe('tee-knappene', () => {
  it('prikken har teens farge, og en ukjent farge får den nøytrale', async () => {
    const onTee = jest.fn();
    await render(<CourseStep {...props({ courseId: 'losby', teeBoxId: 'gul', onTee })} />);
    await openLine('tee');
    const gul = screen.getByTestId('create-tee-gul');
    expect(gul.props.accessibilityState).toMatchObject({ selected: true });
    expect(within(gul).getByTestId('tee-dot-yellow')).toBeTruthy();
    expect(gul).toHaveTextContent(/herre · dame/);
    expect(within(screen.getByTestId('create-tee-men3')).getByTestId('tee-dot-none')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('create-tee-men3'));
    expect(onTee).toHaveBeenCalledWith('men3');
  });

  it('et valgt tee foldes sammen og står på linja med prikk og navn', async () => {
    await render(<Parent initial={{ courseId: 'losby' }} />);
    // Bane valgt uten tee: Tee står åpen.
    expect(screen.getByTestId('create-tee-buttons')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('create-tee-gul'));
    expect(screen.queryByTestId('create-tee-buttons')).toBeNull();
    expect(screen.queryByTestId('create-tee-line-body')).toBeNull();
    expect(screen.getByTestId('create-tee-value')).toHaveTextContent('Gul');
    expect(within(screen.getByTestId('create-tee-line')).getByTestId('tee-dot-yellow')).toBeTruthy();
    // Åpnes linja igjen, står valget merket, og et nytt valg foldes også.
    await openLine('tee');
    expect(screen.getByTestId('create-tee-gul').props.accessibilityState).toMatchObject({ selected: true });
    await fireEvent.press(screen.getByTestId('create-tee-men3'));
    expect(screen.queryByTestId('create-tee-buttons')).toBeNull();
    expect(screen.getByTestId('create-tee-value')).toHaveTextContent("Men's III");
  });

  it('velger veiviseren en tee mens en annen linje står åpen, blir den linja stående', async () => {
    const { rerender } = await render(<CourseStep {...props({ courseId: 'losby' })} />);
    await openLine('teeoff');
    expect(screen.getByTestId('create-teeoff')).toBeTruthy();
    // Veiviseren velger en tee mens Tee-off står åpen: Tee-off blir stående.
    await rerender(<CourseStep {...props({ courseId: 'losby', teeBoxId: 'gul' })} />);
    expect(screen.getByTestId('create-teeoff')).toBeTruthy();
  });
});

describe('#3099: hvilken tid klokka står i', () => {
  afterEach(() => jest.restoreAllMocks());

  it('sier «Norsk tid» når telefonen står i Norge', async () => {
    jest.spyOn(zoneModule, 'deviceTimeZone').mockReturnValue('Europe/Oslo');
    await render(<CourseStep {...props()} />);
    await openLine('teeoff');
    expect(screen.getByTestId('create-teeoff-zone')).toHaveTextContent('Norsk tid');
  });

  it('sier hvor langt telefonens tid er fra norsk tid ellers', async () => {
    jest.spyOn(zoneModule, 'deviceTimeZone').mockReturnValue('Asia/Dubai');
    await render(<CourseStep {...props({ teeOff: new Date('2026-12-19T09:00:00.000Z') })} />);
    await openLine('teeoff');
    expect(screen.getByTestId('create-teeoff-zone')).toHaveTextContent(
      'Telefonens tid, 3 timer foran norsk tid',
    );
  });
});

describe('tee-off (eierens valg 17.12)', () => {
  it('«Senere» viser dato og tid; tidshjulet er telefonens, med timer og minutter i 1 minutts steg', async () => {
    await render(<CourseStep {...props()} />);
    await openLine('teeoff');
    expect(screen.getByTestId('create-teeoff-other-day').props.accessibilityState).toMatchObject({ selected: true });
    expect(screen.getByTestId('create-teeoff-time')).toHaveTextContent('09:00');
    await fireEvent.press(screen.getByTestId('create-teeoff-time'));
    const wheel = screen.getByTestId('create-teeoff-wheel');
    // Komponenten sender `display` videre som `displayIOS` til hjulet.
    expect(wheel.props).toMatchObject({ mode: 'time', displayIOS: 'spinner', minuteInterval: 1, locale: 'nb-NO' });
  });

  // Orkestratorens valg B: klokka er 12.00, og lørdagens 09:00 har passert i dag.
  it('«I dag» flytter en passert tid til neste hele kvarter', async () => {
    const onTeeOff = jest.fn();
    await render(<CourseStep {...props({ onTeeOff })} />);
    await openLine('teeoff');
    await fireEvent.press(screen.getByTestId('create-teeoff-today'));
    expect(onTeeOff).toHaveBeenCalledWith(new Date(2026, 11, 17, 12, 15));
  });

  it('«Annen dag» åpner kalenderen', async () => {
    const onTeeOff = jest.fn();
    await render(<CourseStep {...props({ teeOff: new Date(2026, 11, 17, 15, 0), onTeeOff })} />);
    await openLine('teeoff');
    expect(screen.getByTestId('create-teeoff-today').props.accessibilityState).toMatchObject({ selected: true });
    await fireEvent.press(screen.getByTestId('create-teeoff-other-day'));
    const calendar = screen.getByTestId('create-teeoff-calendar');
    expect(calendar.props).toMatchObject({ mode: 'date', displayIOS: 'inline' });
    await fireEvent(calendar, 'valueChange', {}, new Date(2026, 11, 24));
    expect(onTeeOff).toHaveBeenCalledWith(new Date(2026, 11, 24, 15, 0));
  });

  // Evaluatorens funn 3: hjulet og raden skal aldri vise hver sin tid. En passert
  // tid tas imot som på nettet; feillinja sier fra, og «Neste» venter (CreateGame).
  it('en passert tid i dag tas imot, raden viser den, og feillinja sier fra', async () => {
    const onTeeOff = jest.fn();
    const { rerender } = await render(<CourseStep {...props({ teeOff: new Date(2026, 11, 17, 15, 0), onTeeOff })} />);
    await openLine('teeoff');
    expect(screen.queryByTestId('create-teeoff-past')).toBeNull();
    await fireEvent.press(screen.getByTestId('create-teeoff-time'));
    await fireEvent(screen.getByTestId('create-teeoff-wheel'), 'valueChange', {}, new Date(2026, 0, 1, 10, 0));
    expect(onTeeOff).toHaveBeenCalledWith(new Date(2026, 11, 17, 10, 0));
    await rerender(<CourseStep {...props({ teeOff: new Date(2026, 11, 17, 10, 0), onTeeOff })} />);
    expect(screen.getByTestId('create-teeoff-time')).toHaveTextContent('10:00');
    expect(screen.getByTestId('create-teeoff-past')).toHaveTextContent(
      'Tee-off kan ikke være i fortiden. Velg et tidspunkt fra nå av.',
    );
  });

  // Evaluatorens funn 2: klokka leses ved hver tegning, ikke bare da steget åpnet.
  it('står steget åpent over midnatt, er i går ikke lenger «I dag»', async () => {
    const teeOff = new Date(2026, 11, 17, 23, 50);
    const { rerender } = await render(<CourseStep {...props({ teeOff, nowMs: new Date(2026, 11, 17, 23, 0).getTime() })} />);
    await openLine('teeoff');
    expect(screen.getByTestId('create-teeoff-today').props.accessibilityState).toMatchObject({ selected: true });
    await rerender(<CourseStep {...props({ teeOff, nowMs: new Date(2026, 11, 18, 0, 30).getTime() })} />);
    expect(screen.getByTestId('create-teeoff-other-day').props.accessibilityState).toMatchObject({ selected: true });
    expect(screen.getByTestId('create-teeoff-past')).toBeTruthy();
  });

  it('«Nå» viser «Dere står på banen» i stedet for dato og tid', async () => {
    const onChange = jest.fn();
    const { rerender } = await render(<CourseStep {...props()} teeOffNow={{ value: false, onChange }} />);
    await openLine('teeoff');
    await fireEvent.press(screen.getByTestId('create-teeoff-now'));
    expect(onChange).toHaveBeenCalledWith(true);
    await rerender(<CourseStep {...props()} teeOffNow={{ value: true, onChange }} />);
    expect(screen.getByTestId('create-teeoff-now-box')).toHaveTextContent(/Dere står på banen/);
    expect(screen.queryByTestId('create-teeoff-time')).toBeNull();
  });

  it('uten «Nå» (cupen) står bare dato og tid', async () => {
    await render(<CourseStep {...props()} />);
    await openLine('teeoff');
    expect(screen.queryByTestId('create-teeoff-now')).toBeNull();
  });

  it('på Android åpner «Annen dag» datodialogen og «Tid» spinner-dialogen', async () => {
    const restore = jest.replaceProperty(Platform, 'OS', 'android');
    const open = jest.spyOn(DateTimePickerAndroid, 'open').mockImplementation(() => {});
    try {
      await render(<CourseStep {...props()} />);
      await openLine('teeoff');
      await fireEvent.press(screen.getByTestId('create-teeoff-other-day'));
      expect(open).toHaveBeenLastCalledWith(expect.objectContaining({ mode: 'date' }));
      await fireEvent.press(screen.getByTestId('create-teeoff-time'));
      expect(open).toHaveBeenLastCalledWith(
        expect.objectContaining({ mode: 'time', display: 'spinner', is24Hour: true }),
      );
      expect(screen.queryByTestId('create-teeoff-wheel')).toBeNull();
    } finally {
      open.mockRestore();
      restore.restore();
    }
  });

  it('«Shotgun-start» med nettets tekst', async () => {
    const onChange = jest.fn();
    await render(<CourseStep {...props()} shotgun={{ value: false, onChange }} />);
    expect(screen.getByText('Alle flightene starter samtidig, hver fra sitt eget hull.')).toBeTruthy();
    await fireEvent(screen.getByTestId('create-shotgun'), 'valueChange', true);
    expect(onChange).toHaveBeenCalledWith(true);
  });
});

describe('«Legg til tee» (kontrakt-tillegg 18.12)', () => {
  function renderWith(answer: CourseChangeResult) {
    const onAddTee = jest.fn(async () => answer);
    const onTeeAdded = jest.fn();
    return {
      onAddTee,
      onTeeAdded,
      view: render(<CourseStep {...props({ courseId: 'losby' })} onAddTee={onAddTee} onTeeAdded={onTeeAdded} />),
    };
  }

  async function fillRed() {
    await fireEvent.press(screen.getByTestId('create-tee-add'));
    // Gul har banen fra før, så den tilbys ikke.
    expect(screen.queryByTestId('add-tee-color-yellow')).toBeNull();
    await fireEvent.press(screen.getByTestId('add-tee-color-red'));
    await fireEvent.changeText(screen.getByTestId('add-tee-slope-ladies'), '126');
    await fireEvent.changeText(screen.getByTestId('add-tee-cr-ladies'), '71,4');
    await fireEvent.press(screen.getByTestId('add-tee-sheet-done'));
  }

  it('lagret: teen sendes, veiviseren får navnet, og arket sier «Banen er lagret»', async () => {
    const { onAddTee, onTeeAdded, view } = renderWith({ ok: true, mode: 'saved' });
    await view;
    await fillRed();
    await waitFor(() => expect(screen.getByTestId('add-tee-saved')).toBeTruthy());
    expect(onAddTee).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'Rød', color: 'red', slope_ladies: '126', course_rating_ladies: '71,4' }),
    );
    expect(onTeeAdded).toHaveBeenCalledWith('Rød');
    expect(screen.getByTestId('add-tee-saved')).toHaveTextContent(/Banen er lagret/);
  });

  it('arket står utenfor linja: foldes Tee når veiviseren velger den nye teen, blir svaret stående', async () => {
    const onAddTee = jest.fn(async () => ({ ok: true, mode: 'saved' }) as CourseChangeResult);
    const { rerender } = await render(
      <CourseStep {...props({ courseId: 'losby' })} onAddTee={onAddTee} onTeeAdded={jest.fn()} />,
    );
    await fillRed();
    await waitFor(() => expect(screen.getByTestId('add-tee-saved')).toBeTruthy());
    expect(within(screen.getByTestId('create-tee-line-body')).queryByTestId('add-tee-saved')).toBeNull();
    // Veiviseren velger teen etter navn: Tee foldes, og arket mister ikke svaret.
    await rerender(
      <CourseStep {...props({ courseId: 'losby', teeBoxId: 'gul' })} onAddTee={onAddTee} onTeeAdded={jest.fn()} />,
    );
    expect(screen.queryByTestId('create-tee-line-body')).toBeNull();
    expect(screen.getByTestId('create-tee-value')).toHaveTextContent('Gul');
    expect(screen.getByTestId('add-tee-saved')).toHaveTextContent(/Banen er lagret/);
  });

  // #3104 19.12: et forslag gir en tee runden kan bruke med en gang.
  it('forslag: veiviseren får den nye teen med id, og arket sier at admin godkjenner den for andre', async () => {
    const { onTeeAdded, view } = renderWith({ ok: true, mode: 'proposed', teeId: 'tee-rod' });
    await view;
    await fillRed();
    await waitFor(() => expect(screen.getByTestId('add-tee-proposed')).toBeTruthy());
    expect(onTeeAdded).toHaveBeenCalledWith('Rød', 'tee-rod');
    expect(screen.getByTestId('add-tee-proposed')).toHaveTextContent(/Teen er valgt/);
    expect(screen.getByTestId('add-tee-proposed')).toHaveTextContent(
      /Du kan spille fra Rød i dette spillet nå\. Admin får beskjed og må godkjenne teen før andre kan bruke den\./,
    );
  });

  it('forslag fra en eldre rute uten id: ingen tee velges, arket sier det samme', async () => {
    const { onTeeAdded, view } = renderWith({ ok: true, mode: 'proposed', teeId: null });
    await view;
    await fillRed();
    await waitFor(() => expect(screen.getByTestId('add-tee-proposed')).toBeTruthy());
    expect(onTeeAdded).not.toHaveBeenCalled();
  });

  // #3097 tillegg 4 (K14-2): ruta sletter ditt ventende forslag før det nye lagres,
  // så arket sier det, med «Rett banen» sine ord (`COURSE_CHANGE_TEXT.pending`).
  describe('et ventende forslag fra før (K14-2)', () => {
    function renderPending(loadPendingSince: () => Promise<string | null>) {
      return render(
        <CourseStep
          {...props({ courseId: 'losby' })}
          onAddTee={jest.fn(async () => ({ ok: true, mode: 'proposed' }) as CourseChangeResult)}
          loadPendingSince={loadPendingSince}
        />,
      );
    }

    it('sier at den nye teen kommer med i det ventende forslaget, med datoen', async () => {
      await renderPending(async () => '2026-12-12T10:00:00Z');
      await fireEvent.press(screen.getByTestId('create-tee-add'));
      await waitFor(() => expect(screen.getByTestId('add-tee-pending')).toBeTruthy());
      expect(screen.getByTestId('add-tee-pending')).toHaveTextContent(
        'Du sendte et forslag på banen 12. desember, og admin har ikke sett på det ennå. Den nye teen kommer med i forslaget, sammen med tee-ene du har foreslått før.',
      );
    });

    it('uten ventende forslag står ingen advarsel', async () => {
      const load = jest.fn(async () => null);
      await renderPending(load);
      await fireEvent.press(screen.getByTestId('create-tee-add'));
      await waitFor(() => expect(load).toHaveBeenCalledTimes(1));
      expect(screen.queryByTestId('add-tee-pending')).toBeNull();
    });

    it('en lesing som feiler stopper ikke arket: skjemaet står, uten advarsel', async () => {
      const load = jest.fn(async () => {
        throw new Error('nede');
      });
      await renderPending(load);
      await fireEvent.press(screen.getByTestId('create-tee-add'));
      await waitFor(() => expect(load).toHaveBeenCalledTimes(1));
      expect(screen.getByTestId('add-tee-color-red')).toBeTruthy();
      expect(screen.queryByTestId('add-tee-pending')).toBeNull();
    });
  });

  it('uten farge eller med et halvt sett går ingen kall ut, og feilen fra ruta står i arket', async () => {
    const { onAddTee, view } = renderWith({ ok: false, reason: 'rate_limited' });
    await view;
    await fireEvent.press(screen.getByTestId('create-tee-add'));
    await fireEvent.press(screen.getByTestId('add-tee-sheet-done'));
    expect(screen.getByTestId('add-tee-error')).toHaveTextContent('Velg hvilken tee som mangler.');
    await fireEvent.press(screen.getByTestId('add-tee-color-red'));
    await fireEvent.changeText(screen.getByTestId('add-tee-slope-ladies'), '126');
    await fireEvent.press(screen.getByTestId('add-tee-sheet-done'));
    expect(screen.getByTestId('add-tee-error')).toHaveTextContent('Rød trenger både slope og CR');
    expect(onAddTee).not.toHaveBeenCalled();

    await fireEvent.changeText(screen.getByTestId('add-tee-cr-ladies'), '71,4');
    await fireEvent.press(screen.getByTestId('add-tee-sheet-done'));
    await waitFor(() => expect(onAddTee).toHaveBeenCalledTimes(1));
    expect(screen.getByTestId('add-tee-error')).toHaveTextContent(/mange forslag/);
  });

  it('uten «Legg til tee» (cupen) står knappen ikke', async () => {
    await render(<CourseStep {...props({ courseId: 'losby' })} />);
    expect(screen.queryByTestId('create-tee-add')).toBeNull();
  });
});

// #3044: på én rad ble klokka «09:0/0», og nedbøren gikk ut av kortet.
describe.each([
  ['vanlig', 1, false],
  ['1,2', 1.2, false],
  ['stor', 1.3, true],
  ['største', 3.1, true],
] as const)('tee-off med %s skrift', (_name, fontScale, stacked) => {
  const before = Dimensions.get('window');
  beforeEach(() => Dimensions.set({ window: { ...before, fontScale } }));
  afterEach(() => Dimensions.set({ window: before }));
  const styleOf = (node: { props: Record<string, unknown> }) => StyleSheet.flatten(node.props.style as object) as Record<string, unknown>;

  it(`datoen og klokka står ${stacked ? 'under hverandre' : 'på én rad'}`, async () => {
    await render(<CourseStep {...props({ courseId: 'losby', teeBoxId: 'gul' })} />);
    await openLine('teeoff');
    const cell = screen.getByTestId('create-teeoff-time').parent!;
    expect(styleOf(cell).flex).toBe(stacked ? undefined : 1);
    expect(styleOf(cell.parent!).flexDirection).toBe(stacked ? 'column' : 'row');
  });

  it(`været ${stacked ? 'går over flere linjer' : 'står på én linje med «·»'}`, async () => {
    mockFetchCourseWeather.mockResolvedValue(toWeatherSteps(metAnswer)!);
    await render(<CourseStep {...props({ courseId: 'losby', teeBoxId: 'gul', teeOff: new Date('2026-12-21T09:20:00.000Z') })} />);
    await openLine('teeoff');
    const row = (await screen.findByTestId('create-teeoff-weather-precip')).parent!;
    expect(styleOf(row).flexWrap).toBe(stacked ? 'wrap' : undefined);
    expect(screen.queryByText('·', { includeHiddenElements: true }) === null).toBe(stacked);
  });
});

describe('#2464: været ved tee-off', () => {
  afterEach(() => jest.restoreAllMocks());
  // Samme lagrede MET-svar som nettets test (lib/weather/forecastWindow.test.ts).
  const STEPS = toWeatherSteps(metAnswer)!;
  const MONDAY = new Date('2026-12-21T09:20:00.000Z');

  it('står under sonen når en bane og «Senere» er valgt', async () => {
    jest.spyOn(zoneModule, 'deviceTimeZone').mockReturnValue('Europe/Oslo');
    mockFetchCourseWeather.mockResolvedValue(STEPS);
    await render(
      <CourseStep {...props({ courseId: 'losby', teeBoxId: 'gul', teeOff: MONDAY })} teeOffNow={{ value: false, onChange: jest.fn() }} />,
    );
    await openLine('teeoff');
    const line = await screen.findByTestId('create-teeoff-weather');
    expect(mockFetchCourseWeather).toHaveBeenCalledWith('losby');
    // Mandag 21.12 09:20Z, telefonen i Oslo: perioden er kl. 10.20–16.20 norsk tid.
    expect(screen.getByTestId('create-teeoff-weather-window')).toHaveTextContent('kl. 10.20–16.20:');
    const expected = forecastWindow(STEPS, MONDAY.toISOString())!;
    expect(screen.getByTestId('create-teeoff-weather-temp')).toHaveTextContent(
      expected.tempMinC === expected.tempMaxC ? `${expected.tempMinC}°` : `${expected.tempMinC}–${expected.tempMaxC}°`,
    );
    expect(screen.getByTestId('create-teeoff-weather-precip')).toHaveTextContent(`${String(expected.precipMm).replace('.', ',')} mm`);
    expect(screen.getByTestId('create-teeoff-weather-symbol').props.accessibilityLabel).toBeTruthy();
    expect(screen.getByTestId('create-teeoff-weather-credit')).toHaveTextContent(/Værdata fra Meteorologisk institutt/);
    expect(screen.getByTestId('create-teeoff-weather-credit').props.accessibilityLabel).toMatch(/Meteorologisk institutt\. Varselet blir mer presist/);
    expect(StyleSheet.flatten(screen.getByTestId('create-teeoff-weather-temp').props.style).fontVariant).toEqual(['tabular-nums']);

    // Linja står rett under sonen.
    const zone = screen.getByTestId('create-teeoff-zone');
    const siblings = zone.parent!.children as unknown[];
    expect(siblings.indexOf(line.parent === zone.parent ? line : line.parent!)).toBe(siblings.indexOf(zone) + 1);
  });

  it('står ikke når «Nå» er valgt', async () => {
    mockFetchCourseWeather.mockResolvedValue(STEPS);
    await render(
      <CourseStep {...props({ courseId: 'losby', teeBoxId: 'gul', teeOff: MONDAY })} teeOffNow={{ value: true, onChange: jest.fn() }} />,
    );
    await openLine('teeoff');
    expect(screen.queryByTestId('create-teeoff-weather')).toBeNull();
    expect(mockFetchCourseWeather).not.toHaveBeenCalled();
  });

  it('står ikke uten bane', async () => {
    await render(<CourseStep {...props({ teeOff: MONDAY })} />);
    await openLine('teeoff');
    expect(screen.queryByTestId('create-teeoff-weather')).toBeNull();
    expect(mockFetchCourseWeather).not.toHaveBeenCalled();
  });

  it('står ikke når serveren ikke har vær (feil eller uten nett gir null)', async () => {
    mockFetchCourseWeather.mockResolvedValue(null);
    await render(<CourseStep {...props({ courseId: 'losby', teeBoxId: 'gul', teeOff: MONDAY })} />);
    await openLine('teeoff');
    await waitFor(() => expect(mockFetchCourseWeather).toHaveBeenCalled());
    expect(screen.queryByTestId('create-teeoff-weather')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('står ikke for en dag utenfor varselet', async () => {
    mockFetchCourseWeather.mockResolvedValue(STEPS);
    await render(<CourseStep {...props({ courseId: 'losby', teeBoxId: 'gul', teeOff: new Date('2027-01-04T09:00:00.000Z') })} />);
    await openLine('teeoff');
    await waitFor(() => expect(mockFetchCourseWeather).toHaveBeenCalled());
    expect(screen.queryByTestId('create-teeoff-weather')).toBeNull();
  });
});

describe('«Hull» (#3198)', () => {
  const labels = () => screen.getAllByTestId(/^create-holes-(full|front9|back9)$/).map((node) => node);

  it('står under banen med de tre valgene, og et trykk sender valget', async () => {
    const onChange = jest.fn();
    await render(<CourseStep {...props({ courseId: 'losby', teeBoxId: 'gul', holes: { value: 'full', onChange } })} />);
    expect(labels()).toHaveLength(3);
    expect(screen.getByTestId('create-holes-full')).toHaveTextContent('Alle 18');
    expect(screen.getByTestId('create-holes-full').props.accessibilityState).toMatchObject({ checked: true });
    expect(screen.queryByTestId('create-holes-twice')).toBeNull();
    await fireEvent.press(screen.getByText('Siste ni'));
    expect(onChange).toHaveBeenCalledWith('back9');
  });

  it('en bane med 9 hull har «9 hull» og «18 hull», og sier at 18 er to ganger', async () => {
    await render(<CourseStep {...props({ courseId: 'byneset', holes: { value: 'full', onChange: jest.fn() } })} />);
    expect(labels()).toHaveLength(2);
    expect(screen.getByTestId('create-holes-front9')).toHaveTextContent('9 hull');
    expect(screen.getByTestId('create-holes-full')).toHaveTextContent('18 hull');
    expect(screen.getByTestId('create-holes-twice')).toHaveTextContent('Dere spiller banen to ganger.');
  });

  it('står ikke før en bane er valgt, og ikke for et format uten valget', async () => {
    const { rerender } = await render(<CourseStep {...props({ holes: { value: 'full', onChange: jest.fn() } })} />);
    expect(screen.queryByTestId('create-holes')).toBeNull();
    await rerender(<CourseStep {...props({ courseId: 'losby', teeBoxId: 'gul' })} />);
    expect(screen.queryByTestId('create-holes')).toBeNull();
  });
});
