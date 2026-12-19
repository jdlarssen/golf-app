// #3097 tillegg 5, punkt 11 (Type C): trykkflaten til bryteren er minst 44 pt
// høy. Før var den 32 (selve sporet) og leste på `hitSlop`, som Android ikke
// måler. Sporet er fortsatt 52 × 32, tegnet inni flaten.
import { render, screen } from '@testing-library/react-native';
import { expectTouchTarget } from '../test/touchTarget';
import { DesignSwitch } from './DesignSwitch';

it.each([true, false])('flaten er minst 44 pt og er fortsatt en bryter (på: %s)', async (value) => {
  await render(
    <DesignSwitch
      testID="sw"
      value={value}
      disabled={false}
      onValueChange={() => {}}
      label="Varsler"
      onColor="#1B4332"
      offColor="#999999"
    />,
  );
  const tap = screen.getByTestId('sw');
  expectTouchTarget(tap.props);
  expect(tap.props.accessibilityRole).toBe('switch');
  expect(tap.props.accessibilityState).toMatchObject({ checked: value });
});
