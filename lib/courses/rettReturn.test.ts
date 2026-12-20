import { describe, expect, it } from 'vitest';
import { courseFixHref, receiptLabelFor, type RettReceiptLabel } from './rettReturn';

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

// Type A: the way to «Rett banen» (#2495). From the Baner list `next` leads
// back there; elsewhere the page keeps its own way back.
describe('courseFixHref', () => {
  it.each<[string, string | undefined, string]>([
    ['oppdal', undefined, '/baner/oppdal/rett'],
    ['oppdal', '/klubbhuset/baner', '/baner/oppdal/rett?next=%2Fklubbhuset%2Fbaner'],
    ['bø gk', '/klubbhuset/baner', '/baner/b%C3%B8%20gk/rett?next=%2Fklubbhuset%2Fbaner'],
  ])('%s, next %o → %s', (slug, next, expected) => {
    expect(courseFixHref(slug, next)).toBe(expected);
  });
});
