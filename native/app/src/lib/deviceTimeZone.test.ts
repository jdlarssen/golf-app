import { deviceTimeZone } from './deviceTimeZone';

// Type A: logikk. `Intl.DateTimeFormat` byttes ut, så testen ikke leser sona til maskinen.
function fakeIntl(read: () => string | undefined) {
  return jest.spyOn(Intl, 'DateTimeFormat').mockImplementation(
    () => ({ resolvedOptions: () => ({ timeZone: read() }) }) as unknown as Intl.DateTimeFormat,
  );
}

describe('deviceTimeZone (#3099)', () => {
  afterEach(() => jest.restoreAllMocks());

  it('gir sona telefonen melder', () => {
    fakeIntl(() => 'Asia/Dubai');
    expect(deviceTimeZone()).toBe('Asia/Dubai');
  });

  it('gir Oslo når Intl kaster', () => {
    fakeIntl(() => {
      throw new Error('ingen Intl');
    });
    expect(deviceTimeZone()).toBe('Europe/Oslo');
  });

  it('gir Oslo for en forskyvning som «+03:00»', () => {
    fakeIntl(() => '+03:00');
    expect(deviceTimeZone()).toBe('Europe/Oslo');
  });

  it('gir Oslo når sona mangler', () => {
    fakeIntl(() => undefined);
    expect(deviceTimeZone()).toBe('Europe/Oslo');
  });
});
