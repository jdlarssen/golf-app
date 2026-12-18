import { SubmitButton } from '@/components/ui/SubmitButton';
import { decideProposalAction } from './actions';

export type PendingProposalRow = {
  id: string;
  /** «Ola N. · 12. des». */
  byline: string;
  /** What the proposal changes, one line each (`courseChangeLines`). */
  lines: string[];
};

export type PendingProposalsStrings = {
  heading: string;
  approve: string;
  approveBusy: string;
  reject: string;
  rejectBusy: string;
};

/**
 * «Forslag som venter (N)» on the course's edit page (#3104 B7): one row per
 * pending proposal, with «Godkjenn» and «Avvis». The admin does nothing else;
 * the proposal holds the whole course. Hidden when nothing waits.
 */
export function PendingProposalsSection({
  courseId,
  proposals,
  strings,
}: {
  courseId: string;
  proposals: PendingProposalRow[];
  strings: PendingProposalsStrings;
}) {
  if (proposals.length === 0) return null;
  return (
    <section data-testid="pending-proposals" className="rounded-2xl border border-border bg-surface p-5">
      <h2 className="font-serif text-base font-medium">{strings.heading}</h2>
      <ul className="mt-3 space-y-3">
        {proposals.map((p) => (
          <li key={p.id} className="rounded-lg border border-border bg-bg p-3" data-testid="pending-proposal">
            <div className="text-xs text-muted">{p.byline}</div>
            <ul className="mt-1.5 space-y-0.5 text-sm tabular-nums">
              {p.lines.map((line, i) => (
                <li key={i}>{line}</li>
              ))}
            </ul>
            <div className="mt-3 flex gap-2">
              <form action={decideProposalAction.bind(null, courseId, p.id, 'approve')}>
                <SubmitButton size="compact" className="px-4" pendingLabel={strings.approveBusy} data-testid="approve-proposal">
                  {strings.approve}
                </SubmitButton>
              </form>
              <form action={decideProposalAction.bind(null, courseId, p.id, 'reject')}>
                <SubmitButton
                  size="compact"
                  variant="secondary"
                  className="px-4"
                  pendingLabel={strings.rejectBusy}
                  data-testid="reject-proposal"
                >
                  {strings.reject}
                </SubmitButton>
              </form>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
