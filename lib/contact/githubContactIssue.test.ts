import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import {
  buildContactIssue,
  closeContactIssue,
  CONTACT_ISSUE_CLOSE_COMMENT,
  CONTACT_ISSUE_LABELS,
  CONTACT_ISSUE_TITLE,
  createContactIssue,
} from './githubContactIssue';
import type { GitHubClient } from '@/lib/loops/discordActions';

function fakeClient(...answers: Array<{ status: number; json: unknown } | Error>) {
  const rest = vi.fn<GitHubClient['rest']>(async () => {
    const next = answers.shift();
    if (!next) throw new Error('no more answers');
    if (next instanceof Error) throw next;
    return next;
  });
  const client: GitHubClient = { rest, graphql: vi.fn<GitHubClient['graphql']>() };
  return { client, rest };
}

describe('createContactIssue', () => {
  it('posts the fixed title, text, labels and milestone, and nothing else', async () => {
    const { client, rest } = fakeClient({ status: 201, json: { number: 4242 } });
    expect(await createContactIssue({ client })).toEqual({ ok: true, number: 4242 });
    expect(rest).toHaveBeenCalledWith('POST', '/repos/jdlarssen/golf-app/issues', {
      title: CONTACT_ISSUE_TITLE,
      body: buildContactIssue().body,
      labels: CONTACT_ISSUE_LABELS,
      milestone: 9,
    });
  });

  it('takes no argument from the e-mail: the issue is the same for every e-mail', () => {
    // The signature is the guarantee (acceptance 3). Only the deps object.
    expect(createContactIssue.length).toBe(0);
    const issue = buildContactIssue();
    const sent = JSON.stringify({ ...issue, labels: CONTACT_ISSUE_LABELS });
    for (const part of ['Ola Nordmann', 'ola@example.com', 'Spørsmål om sletting', 'slette kontoen']) {
      expect(sent).not.toContain(part);
    }
    expect(issue).toMatchInlineSnapshot(`
      {
        "body": "Det har kommet en e-post til «Kontakt oss». Innholdet står bare i admin.

      [Henvendelsene i admin](https://tornygolf.no/admin/henvendelser)",
        "title": "Ny henvendelse til Kontakt oss",
      }
    `);
  });

  it('makes no call without a token (fail closed)', async () => {
    const prev = process.env.GITHUB_IDEAS_PAT;
    delete process.env.GITHUB_IDEAS_PAT;
    try {
      expect(await createContactIssue()).toEqual({ ok: false, reason: 'no-token' });
    } finally {
      if (prev !== undefined) process.env.GITHUB_IDEAS_PAT = prev;
    }
  });

  it('reports github-error on a bad status or a throw', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await createContactIssue({ client: fakeClient({ status: 422, json: {} }).client })).toEqual({
      ok: false,
      reason: 'github-error',
    });
    expect(await createContactIssue({ client: fakeClient(new Error('timeout')).client })).toEqual({
      ok: false,
      reason: 'github-error',
    });
  });
});

describe('closeContactIssue', () => {
  it('comments «Behandlet i admin.» and closes the issue as not planned (an alert, not a delivery)', async () => {
    const { client, rest } = fakeClient({ status: 201, json: {} }, { status: 200, json: {} });
    expect(await closeContactIssue(4242, { client })).toEqual({ ok: true });
    expect(rest).toHaveBeenNthCalledWith(1, 'POST', '/repos/jdlarssen/golf-app/issues/4242/comments', {
      body: CONTACT_ISSUE_CLOSE_COMMENT,
    });
    expect(rest).toHaveBeenNthCalledWith(2, 'PATCH', '/repos/jdlarssen/golf-app/issues/4242', {
      state: 'closed',
      state_reason: 'not_planned',
    });
  });

  it('does not close when the comment failed, and never throws', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { client, rest } = fakeClient({ status: 500, json: {} });
    expect(await closeContactIssue(1, { client })).toEqual({ ok: false, reason: 'github-error' });
    expect(rest).toHaveBeenCalledTimes(1);
    expect(await closeContactIssue(1, { client: fakeClient(new Error('x')).client })).toEqual({
      ok: false,
      reason: 'github-error',
    });
    expect(
      await closeContactIssue(1, { client: fakeClient({ status: 201, json: {} }, { status: 403, json: {} }).client }),
    ).toEqual({ ok: false, reason: 'github-error' });
  });

  it('makes no call without a token', async () => {
    const prev = process.env.GITHUB_IDEAS_PAT;
    delete process.env.GITHUB_IDEAS_PAT;
    try {
      expect(await closeContactIssue(7)).toEqual({ ok: false, reason: 'no-token' });
    } finally {
      if (prev !== undefined) process.env.GITHUB_IDEAS_PAT = prev;
    }
  });
});
