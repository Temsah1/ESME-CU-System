// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { I18nProvider, useI18n } from './I18nProvider';
import { LOCALE_STORAGE_KEY } from './dictionaries';

function LocaleProbe() {
  const { locale, dir, isRtl, toggleLocale, t } = useI18n();
  return (
    <div dir={dir} data-testid="probe">
      <span data-testid="locale">{locale}</span>
      <span data-testid="dir">{dir}</span>
      <span data-testid="rtl">{String(isRtl)}</span>
      <span data-testid="label">{t('nav.item.tasks')}</span>
      <button type="button" onClick={toggleLocale}>
        {t('shell.action.switchLanguage')}
      </button>
    </div>
  );
}

describe('i18n & RTL foundation', () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.lang = 'en';
    document.documentElement.dir = 'ltr';
  });

  afterEach(() => {
    cleanup();
  });

  it('defaults to English LTR and switches document dir/lang cleanly to Arabic RTL', () => {
    render(
      <I18nProvider>
        <LocaleProbe />
      </I18nProvider>,
    );

    expect(screen.getByTestId('locale').textContent).toBe('en');
    expect(screen.getByTestId('dir').textContent).toBe('ltr');
    expect(screen.getByTestId('label').textContent).toBe('Tasks Command');
    expect(document.documentElement.dir).toBe('ltr');
    expect(document.documentElement.lang).toBe('en');

    fireEvent.click(screen.getByRole('button', { name: 'العربية' }));

    expect(screen.getByTestId('locale').textContent).toBe('ar');
    expect(screen.getByTestId('dir').textContent).toBe('rtl');
    expect(screen.getByTestId('rtl').textContent).toBe('true');
    expect(screen.getByTestId('label').textContent).toBe('إدارة المهام');
    expect(document.documentElement.dir).toBe('rtl');
    expect(document.documentElement.lang).toBe('ar');
    expect(localStorage.getItem(LOCALE_STORAGE_KEY)).toBe('ar');
  });
});
