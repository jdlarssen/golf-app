import { describe, expect, it } from 'vitest';
import { receiptLabelFor, type RettReceiptLabel } from './rettReturn';

// Type A: which way the «Rett banen» receipt offers (#2495). `next` wins; the
// Baner list in Klubbhuset is the one `next` that is not the wizard.
describe('receiptLabelFor', () => {
  it.each<[string | null, string | null, RettReceiptLabel]>([
    ['/klubbhuset/baner', '/baner/oppdal', 'backToCourses'],
    ['/klubbhuset/baner', null, 'backToCourses'],
    ['/klubbhuset/baner?vis=alle', null, 'backToCourses'],
    ['/klubbhuset/banerX', null, 'backToGame'],
    ['/klubbhuset', null, 'backToGame'],
    ['/opprett-spill?steg=2', '/baner/oppdal', 'backToGame'],
    [null, '/baner/oppdal', 'backToCourse'],
    [null, null, 'toWizard'],
  ])('next %o, course page %o → %s', (next, coursePage, expected) => {
    expect(receiptLabelFor(next, coursePage)).toBe(expected);
  });
});
