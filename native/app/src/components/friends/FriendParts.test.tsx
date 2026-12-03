// native/app/src/components/friends/FriendParts.test.tsx
// K8-8 (#3042): «Du»-sirkelen under «Mot hverandre» (tone `soft`). Type C.
//
// I natt-drakten er `primarySoft` (#1F2C24) nesten lik kortet (#1C2A22), kontrast
// 1,03, så sirkelen forsvant. Den får en ring i `primary` (5,66 mot kortet). I
// lys drakt er sirkelen som i designet, uten ring.
import { render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { PALETTES } from '../../theme';
import { Avatar } from './FriendParts';

let mockScheme: 'light' | 'dark' = 'light';
jest.mock('react-native/Libraries/Utilities/useColorScheme', () => ({
  __esModule: true,
  default: () => mockScheme,
}));

/** Stilen til sirkelen rundt initialene. */
function circleStyle(initials: string) {
  const circle = screen.getByText(initials, { includeHiddenElements: true }).parent;
  return StyleSheet.flatten(circle?.props.style);
}

describe('Avatar, tone soft', () => {
  it('natt: sirkelen har en ring i primary, så den synes mot kortet', async () => {
    mockScheme = 'dark';
    await render(<Avatar name="" initials="SA" tone="soft" size={44} />);
    expect(circleStyle('SA')).toMatchObject({
      backgroundColor: PALETTES.dark.primarySoft,
      borderWidth: 1.5,
      borderColor: PALETTES.dark.primary,
      width: 44,
      height: 44,
    });
  });

  it('lys: sirkelen er som i designet, uten ring', async () => {
    mockScheme = 'light';
    await render(<Avatar name="" initials="SA" tone="soft" size={44} />);
    const style = circleStyle('SA');
    expect(style.backgroundColor).toBe(PALETTES.light.primarySoft);
    expect(style.borderWidth).toBeUndefined();
  });

  it.each(['strong', 'warm'] as const)('natt: tonen %s er uendret, uten ring', async (tone) => {
    mockScheme = 'dark';
    await render(<Avatar name="" initials="SA" tone={tone} size={44} />);
    expect(circleStyle('SA').borderWidth).toBeUndefined();
  });
});
