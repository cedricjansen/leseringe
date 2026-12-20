// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { catalog } from '../../core/catalog.ts';
import { createI18n, I18nContext } from '../../core/i18n.ts';
import { NewPassword, newPasswordReady, repeatMismatch } from './NewPassword.tsx';

afterEach(cleanup);

function Harness() {
  const [password, setPassword] = useState('');
  const [repeat, setRepeat] = useState('');
  return (
    <I18nContext.Provider value={createI18n(catalog, 'en', () => undefined)}>
      <NewPassword password={password} repeat={repeat} onPassword={setPassword} onRepeat={setRepeat} />
      <button type="submit" disabled={!newPasswordReady(password, repeat)}>
        Save
      </button>
    </I18nContext.Provider>
  );
}

describe('FR-AUTH-012: a new password is entered twice', () => {
  it('is ready only when long enough and both match', () => {
    expect(newPasswordReady('a long passphrase', 'a long passphrase')).toBe(true);
    expect(newPasswordReady('short', 'short')).toBe(false);
    expect(newPasswordReady('a long passphrase', 'a long passphrasE')).toBe(false);
  });

  it('names a mismatch only once the repetition goes astray, not while it is unfinished', () => {
    expect(repeatMismatch('a long passphrase', '')).toBe(false);
    expect(repeatMismatch('a long passphrase', 'a long')).toBe(false);
    expect(repeatMismatch('a long passphrase', 'a lonx')).toBe(true);
    expect(repeatMismatch('a long passphrase', 'a long passphrase!')).toBe(true);
  });

  it('shows the rule before typing, ticks it, names a mismatch, and waits with the button', () => {
    render(<Harness />);
    const first = screen.getByLabelText('New password');
    const second = screen.getByLabelText('Repeat new password');
    // Password managers fill both.
    expect(first.getAttribute('autocomplete')).toBe('new-password');
    expect(second.getAttribute('autocomplete')).toBe('new-password');
    expect(screen.getByText('At least 12 characters')).toBeTruthy();
    expect(first.getAttribute('aria-describedby')).toBe('password-rule');
    const save = screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement;

    fireEvent.change(first, { target: { value: 'a long passphrase' } });
    expect(document.getElementById('password-rule')?.classList.contains('met')).toBe(true);
    fireEvent.change(second, { target: { value: 'a lonx' } });
    expect(screen.getByText('The passwords do not match yet.')).toBeTruthy();
    expect(second.getAttribute('aria-invalid')).toBe('true');
    expect(save.disabled).toBe(true);

    fireEvent.change(second, { target: { value: 'a long passphrase' } });
    expect(screen.queryByText('The passwords do not match yet.')).toBeNull();
    expect(save.disabled).toBe(false);
  });

  it('has a show/hide button on each field', () => {
    render(<Harness />);
    const shows = screen.getAllByRole('button', { name: 'Show password' });
    expect(shows).toHaveLength(2);
    const [showFirst] = shows;
    if (!showFirst) throw new Error('no button');
    fireEvent.click(showFirst);
    expect(screen.getByLabelText('New password').getAttribute('type')).toBe('text');
    expect(screen.getByLabelText('Repeat new password').getAttribute('type')).toBe('password');
    expect(screen.getByRole('button', { name: 'Hide password' }).getAttribute('aria-pressed')).toBe('true');
  });
});
