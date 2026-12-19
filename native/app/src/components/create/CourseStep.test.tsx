// native/app/src/components/create/CourseStep.test.tsx
// #3097 PR 4: «Hvor og når?» (Type B/C): «Sist brukt»-kortene, tee-knappene med
// prikk, døra til «Ny bane», tee-off med «Nå» / «Senere», dato og tidshjul, og
// «Legg til tee» mot en falsk rute. Reglene bak er testet for seg
// (`recentCourseCards.test.ts`, `teeOffChoice.test.ts`, `courseChange.test.ts`).
// jest.config.js pinner TZ=UTC, så telefonens klokke og UTC er det samme her.
/* eslint-disable @typescript-eslint/no-require-imports -- jest.mock-fabrikken heises over importene og må bruke require */
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { Platform } from 'react-native';
import { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import type { CourseChangeResult } from '../../data/courseChange';
import type { CourseOption } from '../../data/createGame';
import { CourseStep } from './CourseStep';
import * as zoneModule from '../../lib/deviceTimeZone';

jest.mock('react-native-safe-area-context', () => require('../../test/safeAreaMock').safeAreaMock());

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
    // Med kort er lista lukket til søket brukes.
    expect(screen.queryByTestId('create-course-list')).toBeNull();
    expect(screen.getByTestId('create-course-new')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('create-recent-byneset'));
    expect(onCourse).toHaveBeenCalledWith('byneset');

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
    const gul = screen.getByTestId('create-tee-gul');
    expect(gul.props.accessibilityState).toMatchObject({ selected: true });
    expect(within(gul).getByTestId('tee-dot-yellow')).toBeTruthy();
    expect(gul).toHaveTextContent(/herre · dame/);
    expect(within(screen.getByTestId('create-tee-men3')).getByTestId('tee-dot-none')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('create-tee-men3'));
    expect(onTee).toHaveBeenCalledWith('men3');
  });
});

describe('#3099: hvilken tid klokka står i', () => {
  afterEach(() => jest.restoreAllMocks());

  it('sier «Norsk tid» når telefonen står i Norge', async () => {
    jest.spyOn(zoneModule, 'deviceTimeZone').mockReturnValue('Europe/Oslo');
    await render(<CourseStep {...props()} />);
    expect(screen.getByTestId('create-teeoff-zone')).toHaveTextContent('Norsk tid');
  });

  it('sier hvor langt telefonens tid er fra norsk tid ellers', async () => {
    jest.spyOn(zoneModule, 'deviceTimeZone').mockReturnValue('Asia/Dubai');
    await render(<CourseStep {...props({ teeOff: new Date('2026-12-19T09:00:00.000Z') })} />);
    expect(screen.getByTestId('create-teeoff-zone')).toHaveTextContent(
      'Telefonens tid, 3 timer foran norsk tid',
    );
  });
});

describe('tee-off (eierens valg 17.12)', () => {
  it('«Senere» viser dato og tid; tidshjulet er telefonens, med timer og minutter i 1 minutts steg', async () => {
    await render(<CourseStep {...props()} />);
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
    await fireEvent.press(screen.getByTestId('create-teeoff-today'));
    expect(onTeeOff).toHaveBeenCalledWith(new Date(2026, 11, 17, 12, 15));
  });

  it('«Annen dag» åpner kalenderen', async () => {
    const onTeeOff = jest.fn();
    await render(<CourseStep {...props({ teeOff: new Date(2026, 11, 17, 15, 0), onTeeOff })} />);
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
    expect(screen.getByTestId('create-teeoff-today').props.accessibilityState).toMatchObject({ selected: true });
    await rerender(<CourseStep {...props({ teeOff, nowMs: new Date(2026, 11, 18, 0, 30).getTime() })} />);
    expect(screen.getByTestId('create-teeoff-other-day').props.accessibilityState).toMatchObject({ selected: true });
    expect(screen.getByTestId('create-teeoff-past')).toBeTruthy();
  });

  it('«Nå» viser «Dere står på banen» i stedet for dato og tid', async () => {
    const onChange = jest.fn();
    const { rerender } = await render(<CourseStep {...props()} teeOffNow={{ value: false, onChange }} />);
    await fireEvent.press(screen.getByTestId('create-teeoff-now'));
    expect(onChange).toHaveBeenCalledWith(true);
    await rerender(<CourseStep {...props()} teeOffNow={{ value: true, onChange }} />);
    expect(screen.getByTestId('create-teeoff-now-box')).toHaveTextContent(/Dere står på banen/);
    expect(screen.queryByTestId('create-teeoff-time')).toBeNull();
  });

  it('uten «Nå» (cupen) står bare dato og tid', async () => {
    await render(<CourseStep {...props()} />);
    expect(screen.queryByTestId('create-teeoff-now')).toBeNull();
  });

  it('på Android åpner «Annen dag» datodialogen og «Tid» spinner-dialogen', async () => {
    const restore = jest.replaceProperty(Platform, 'OS', 'android');
    const open = jest.spyOn(DateTimePickerAndroid, 'open').mockImplementation(() => {});
    try {
      await render(<CourseStep {...props()} />);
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

  it('forslag: arket sier at admin får beskjed, og ingen tee velges', async () => {
    const { onTeeAdded, view } = renderWith({ ok: true, mode: 'proposed' });
    await view;
    await fillRed();
    await waitFor(() => expect(screen.getByTestId('add-tee-proposed')).toBeTruthy());
    expect(screen.getByTestId('add-tee-proposed')).toHaveTextContent(
      /Takk\. Admin får beskjed, og du får svar i innboksen\./,
    );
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

    it('sier at det nye forslaget erstatter det gamle, med datoen', async () => {
      await renderPending(async () => '2026-12-12T10:00:00Z');
      await fireEvent.press(screen.getByTestId('create-tee-add'));
      await waitFor(() => expect(screen.getByTestId('add-tee-pending')).toBeTruthy());
      expect(screen.getByTestId('add-tee-pending')).toHaveTextContent(
        'Du har alt sendt et forslag 12. desember. Admin har ikke sett på det ennå. Et nytt forslag erstatter det gamle.',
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
