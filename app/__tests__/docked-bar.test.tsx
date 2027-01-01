import { describe, it, expect, beforeEach } from 'vitest';
import { CSS, block } from './cssTokens';

/**
 * Type A (#3192): a `.docked-bar` stands right above the bottom menu, and on the
 * edge of the screen when the page has no menu. The sign-up pages have both: no
 * menu when the page loads on its own, the menu when one comes from inside Tørny.
 */
const SAFE = 'env(safe-area-inset-bottom, 0px)';
const NO_MENU = 'body:not(:has([data-bottom-nav])) .docked-bar {';
const value = (body: string, name: string) => body.match(new RegExp(`(?:^|[;{\\s])${name}:\\s*([^;]+);`))?.[1];

describe('.docked-bar', () => {
  beforeEach(() => {
    document.body.innerHTML = '<main><div class="docked-bar"></div></main>';
  });
  const withoutMenu = () => document.querySelector(NO_MENU.slice(0, -2)) !== null;

  it('with the menu: right above it, and the menu keeps clear of the home indicator', () => {
    const bar = block('\n.docked-bar {');
    expect(value(bar, 'bottom')).toBe(`calc(59.5px + ${SAFE})`);
    expect(value(bar, 'padding-bottom')).not.toContain('safe-area');
    document.body.insertAdjacentHTML('beforeend', '<nav data-bottom-nav></nav>');
    expect(withoutMenu()).toBe(false);
  });

  it('without the menu: on the edge of the screen, and the bar keeps clear of it itself', () => {
    const bar = block(NO_MENU);
    expect(value(bar, 'bottom')).toBe('0');
    expect(value(bar, 'padding-bottom')).toContain(SAFE);
    expect(withoutMenu()).toBe(true);
  });

  it('the rule without the menu comes last, so it is the one that counts', () => {
    expect(CSS.indexOf(NO_MENU)).toBeGreaterThan(CSS.indexOf('\n.docked-bar {'));
  });
});
