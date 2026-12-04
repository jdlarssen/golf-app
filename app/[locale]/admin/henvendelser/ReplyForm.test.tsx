import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

// #3074 (Type C): the reply the admin wrote stays in the form when «Send
// svar» comes back with an error. React 19 resets a form after its action,
// so this only holds because the textarea is controlled. The action itself is
// tested in actions.test.ts.
const action = vi.fn(async (_prev: unknown, _formData: FormData) => ({ error: 'send_failed' as const }));
vi.mock('./actions', () => ({
  sendContactReplyAction: (prev: unknown, formData: FormData) => action(prev, formData),
}));

import { ReplyForm, type ReplyFormLabels } from './ReplyForm';

const labels: ReplyFormLabels = {
  label: 'Svar',
  help: 'Hjelp',
  send: 'Send svar',
  sending: 'Sender',
  errors: {
    invalid: 'E-invalid',
    text_too_long: 'E-too-long',
    send_failed: 'E-send-failed',
    send_unknown: 'E-send-unknown',
    db: 'E-db',
  },
};

beforeEach(() => action.mockClear());

describe('ReplyForm', () => {
  it('keeps the typed reply and shows the error when the send fails', async () => {
    render(<ReplyForm id="c1" labels={labels} />);
    const textarea = screen.getByRole('textbox') as HTMLTextAreaElement;
    fireEvent.change(textarea, { target: { value: 'Hei!\nAndre linje' } });
    fireEvent.submit(document.querySelector('form')!);

    expect(await screen.findByTestId('contact-reply-error')).toHaveTextContent('E-send-failed');
    expect(textarea.value).toBe('Hei!\nAndre linje');
    const sent = action.mock.calls[0]![1];
    expect(sent.get('id')).toBe('c1');
    expect(sent.get('reply')).toBe('Hei!\nAndre linje');
  });

  it('sends the same text again on the next try', async () => {
    render(<ReplyForm id="c1" labels={labels} />);
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Andre forsøk' } });
    fireEvent.submit(document.querySelector('form')!);
    await screen.findByTestId('contact-reply-error');
    fireEvent.submit(document.querySelector('form')!);
    await waitFor(() => expect(action).toHaveBeenCalledTimes(2));
    expect(action.mock.calls[1]![1].get('reply')).toBe('Andre forsøk');
  });
});
