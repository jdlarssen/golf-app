// #3104 tillegg 1: «Banen er fast» bare på en fast bane (Type B).
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import messages from '@/messages/no.json';
import { CourseFixHeading } from './CourseFixHeading';

function renderHeading(mode: 'direct' | 'propose', fixedAt: string | null) {
  render(
    <NextIntlClientProvider locale="no" messages={messages}>
      <CourseFixHeading mode={mode} course={{ name: 'Losby GK', fixedAt }} />
    </NextIntlClientProvider>,
  );
}

describe('CourseFixHeading', () => {
  it('en fast bane: «Foreslå en endring» og «Banen er fast»', () => {
    renderHeading('propose', '2026-11-01T10:00:00Z');
    expect(screen.getByTestId('course-fix-heading')).toHaveTextContent(messages.courseForm.rett.proposeHeading);
    expect(screen.getByTestId('course-fix-subtitle')).toHaveTextContent(messages.courseForm.rett.proposeSubtitle);
  });

  it('en annen spillers bane som ikke er fast: sier hvem som la den inn, ikke «Banen er fast»', () => {
    renderHeading('propose', null);
    expect(screen.getByTestId('course-fix-subtitle')).toHaveTextContent(
      messages.courseForm.rett.proposeSubtitleNotYours,
    );
    expect(screen.getByTestId('course-fix-subtitle')).not.toHaveTextContent('Banen er fast');
  });

  it('din egen bane: «Rett banen» med navnet', () => {
    renderHeading('direct', null);
    expect(screen.getByTestId('course-fix-heading')).toHaveTextContent(messages.courseForm.rett.directHeading);
    expect(screen.getByTestId('course-fix-subtitle')).toHaveTextContent('Du la inn Losby GK');
  });
});
