import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

vi.mock('./actions', () => ({ publishProductUpdateAction: vi.fn() }));

import { publishProductUpdateAction } from './actions';
import { PublishForm } from './PublishForm';

describe('PublishForm', () => {
  it('a lost answer keeps the id and the text, so the next press is the same one', async () => {
    vi.mocked(publishProductUpdateAction).mockRejectedValue(new TypeError('Failed to fetch'));
    render(<PublishForm formId="first" />);
    const field = (name: string) => document.querySelector<HTMLInputElement>(`[name="${name}"]`)!;
    fireEvent.change(field('title'), { target: { value: 'Cupen er her' } });
    fireEvent.change(field('body'), { target: { value: 'Les mer.' } });
    for (const tries of [1, 2]) {
      fireEvent.submit(document.querySelector('form')!);
      await waitFor(() => expect(publishProductUpdateAction).toHaveBeenCalledTimes(tries));
      expect(await screen.findByText('Klarte ikke å publisere. Prøv igjen om litt.')).toBeInTheDocument();
    }
    expect(vi.mocked(publishProductUpdateAction).mock.calls.map(([form]) => Object.fromEntries(form))).toEqual(
      Array(2).fill({ id: 'first', title: 'Cupen er her', body: 'Les mer.', link: '', cta_label: '' }),
    );
  });
});
