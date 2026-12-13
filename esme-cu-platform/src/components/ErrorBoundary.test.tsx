// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import {
  ErrorBoundary,
  registerErrorReporter,
  type ErrorReportPayload,
} from './ErrorBoundary';
import { I18nProvider } from '../i18n/I18nProvider';

function ThrowingWidget({ shouldThrow }: { shouldThrow: boolean }) {
  if (shouldThrow) {
    throw new Error('Simulated widget explosion');
  }
  return <div data-testid="healthy-widget">Widget recovered cleanly</div>;
}

describe('ErrorBoundary', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('isolates a thrown error inside the offending widget without blanking sibling widgets', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const onError = vi.fn<(payload: ErrorReportPayload) => void>();
    const globalReporter = vi.fn<(payload: ErrorReportPayload) => void>();
    const unregister = registerErrorReporter(globalReporter);

    try {
      render(
        <I18nProvider initialLocale="en">
          <div data-testid="dashboard-shell-frame">
            <div data-testid="healthy-sibling">Sidebar &amp; Header Still Live</div>
            <ErrorBoundary region="dashboard-view:tasks" variant="route" onError={onError}>
              <ThrowingWidget shouldThrow />
            </ErrorBoundary>
          </div>
        </I18nProvider>,
      );

      expect(screen.getByTestId('healthy-sibling').textContent).toContain('Sidebar & Header Still Live');
      const fallback = screen.getByRole('alert');
      expect(fallback.getAttribute('data-error-boundary')).toBe('dashboard-view:tasks');
      expect(fallback.textContent).toContain('This view hit an unexpected error');
      expect(fallback.textContent).toContain('Simulated widget explosion');

      expect(onError).toHaveBeenCalledTimes(1);
      expect(onError.mock.calls[0]?.[0]?.region).toBe('dashboard-view:tasks');
      expect(globalReporter).toHaveBeenCalledTimes(1);
    } finally {
      unregister();
    }
  });

  it('allows resetting and re-rendering the protected region on retry', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const state = { broken: true };
    const RecoverableWidget = () => <ThrowingWidget shouldThrow={state.broken} />;

    render(
      <I18nProvider initialLocale="en">
        <ErrorBoundary region="widget:kpi-chart" variant="widget">
          <RecoverableWidget />
        </ErrorBoundary>
      </I18nProvider>,
    );
    expect(screen.getByRole('alert').textContent).toContain('Section failed to render');

    state.broken = false;
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(screen.getByTestId('healthy-widget').textContent).toBe('Widget recovered cleanly');
  });
});
