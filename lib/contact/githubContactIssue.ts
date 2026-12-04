// #3074: an e-mail to «Kontakt oss» becomes a GitHub issue with NO content.
//
// The repo is public, and the sender never agreed to be published. So the
// issue is the same every time: a fixed title, a fixed text and a link to the
// admin page. `createContactIssue` takes no argument from the e-mail at all,
// which is the guarantee; the content stays in contact_messages.
//
// The open issue is the orchestrator's signal to read the new messages (owner
// decision 04.12.2026). `closeContactIssue` closes it once an admin has
// answered, handled or deleted the message; it takes only the issue number.
//
// Same rules as lib/ideas/githubIdeaIssue.ts: best-effort, fail closed (no
// token means no call), and the token is GITHUB_IDEAS_PAT, never the loop PAT.

import 'server-only';

import { githubClient, LOOP_REPO } from '@/lib/loops/githubClient';
import type { GitHubClient } from '@/lib/loops/discordActions';
import { mailUrl } from '@/lib/mail/i18n';

export const CONTACT_ISSUE_TITLE = 'Ny henvendelse til Kontakt oss';
export const CONTACT_ISSUE_LABELS = ['area:mail', 'area:admin'];
/** Milestone «Backlog — uplanlagt / scale-triggered» (docs/issue-workflow.md). */
export const CONTACT_ISSUE_MILESTONE_NUMBER = 9;
export const CONTACT_ISSUE_CLOSE_COMMENT = 'Behandlet i admin.';
const GITHUB_TIMEOUT_MS = 4000;

/** The admin page the issue links to. */
export function contactAdminUrl(): string {
  return mailUrl('no', '/admin/henvendelser');
}

export function buildContactIssue(): { title: string; body: string } {
  return {
    title: CONTACT_ISSUE_TITLE,
    body:
      'Det har kommet en e-post til «Kontakt oss». Innholdet står bare i admin.\n\n' +
      `[Henvendelsene i admin](${contactAdminUrl()})`,
  };
}

type Deps = { client?: GitHubClient; token?: string | undefined };

function clientFor(deps: Deps): GitHubClient | null {
  const token = deps.token ?? process.env.GITHUB_IDEAS_PAT;
  return deps.client ?? (token ? githubClient(token, { timeoutMs: GITHUB_TIMEOUT_MS }) : null);
}

export type CreateContactIssueResult =
  | { ok: true; number: number }
  | { ok: false; reason: 'no-token' | 'github-error' };

export async function createContactIssue(deps: Deps = {}): Promise<CreateContactIssueResult> {
  const client = clientFor(deps);
  if (!client) return { ok: false, reason: 'no-token' };

  const { title, body } = buildContactIssue();
  try {
    const res = await client.rest('POST', `/repos/${LOOP_REPO}/issues`, {
      title,
      body,
      labels: CONTACT_ISSUE_LABELS,
      milestone: CONTACT_ISSUE_MILESTONE_NUMBER,
    });
    const json = res.json as { number?: unknown } | null;
    if (res.status === 201 && typeof json?.number === 'number') {
      return { ok: true, number: json.number };
    }
    console.error('[createContactIssue] GitHub svarte', res.status);
    return { ok: false, reason: 'github-error' };
  } catch (err) {
    console.error('[createContactIssue] kallet feilet', err instanceof Error ? err.name : 'unknown');
    return { ok: false, reason: 'github-error' };
  }
}

export type CloseContactIssueResult = { ok: true } | { ok: false; reason: 'no-token' | 'github-error' };

/** Comments «Behandlet i admin.» and closes the issue. Never throws. */
export async function closeContactIssue(
  issueNumber: number,
  deps: Deps = {},
): Promise<CloseContactIssueResult> {
  const client = clientFor(deps);
  if (!client) return { ok: false, reason: 'no-token' };

  const path = `/repos/${LOOP_REPO}/issues/${issueNumber}`;
  try {
    const comment = await client.rest('POST', `${path}/comments`, { body: CONTACT_ISSUE_CLOSE_COMMENT });
    if (comment.status !== 201) {
      console.error('[closeContactIssue] kommentaren feilet', issueNumber, comment.status);
      return { ok: false, reason: 'github-error' };
    }
    // «not planned», not «completed»: the issue is an alert, not build work.
    // The orchestrator's weekly pace counts every issue closed as completed
    // as one delivery, and a handled e-mail must not count as one.
    const closed = await client.rest('PATCH', path, { state: 'closed', state_reason: 'not_planned' });
    if (closed.status !== 200) {
      console.error('[closeContactIssue] lukkingen feilet', issueNumber, closed.status);
      return { ok: false, reason: 'github-error' };
    }
    return { ok: true };
  } catch (err) {
    console.error('[closeContactIssue] kallet feilet', issueNumber, err instanceof Error ? err.name : 'unknown');
    return { ok: false, reason: 'github-error' };
  }
}
