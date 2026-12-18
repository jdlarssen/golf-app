import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import cases from './__fixtures__/courseEditCases.json';
import { courseEditMode, proposeReason } from './courseAccess';

const VIEWER = 'viewer-id';
const OTHER = 'other-id';

describe('courseEditMode (#3104 B1)', () => {
  it.each(cases.cases)('$name → $expected', (c) => {
    const createdBy = c.creator === 'viewer' ? VIEWER : c.creator === 'other' ? OTHER : null;
    const mode = courseEditMode(
      { createdBy, fixedAt: c.fixed ? '2026-12-12T10:00:00Z' : null },
      { userId: VIEWER, isAdmin: c.viewer === 'admin' },
    );
    expect(mode).toBe(c.expected);
  });

  it('the pgTAP suite asserts can_edit_course_directly() on every case, with the same answer', () => {
    const sql = fs.readFileSync(
      path.join(process.cwd(), 'supabase/tests/course_fixed_and_proposals_rls_test.sql'),
      'utf8',
    );
    for (const c of cases.cases) {
      expect(sql, c.name).toContain(`'B1 ${c.name}: ${c.expected}'`);
    }
  });
});

describe('proposeReason (#3104 tillegg 1)', () => {
  it('«fast» bare når fixed_at er satt', () => {
    expect(proposeReason({ fixedAt: '2026-11-01T10:00:00Z' })).toBe('fixed');
    expect(proposeReason({ fixedAt: null })).toBe('not_yours');
  });
});
