import { expect, it } from 'vitest';
import { withoutHash } from './PageAnalytics';

it.each([
  ['https://tornygolf.no/foring#hemmelig', 'https://tornygolf.no/foring'],
  ['https://tornygolf.no/baner?by=oslo', 'https://tornygolf.no/baner?by=oslo'],
])('the page statistics never see what is after # (%s)', (url, expected) => {
  expect(withoutHash({ type: 'pageview', url })).toEqual({ type: 'pageview', url: expected });
});
