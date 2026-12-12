// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import {act, cleanup, fireEvent, render, screen, waitFor} from '@testing-library/react';
import {AuthForm} from './auth-form';

const {auth, router} = vi.hoisted(() => ({
  auth: {
    signInWithPassword: vi.fn(),
    resetPasswordForEmail: vi.fn(),
    updateUser: vi.fn(),
  },
  router: {replace: vi.fn(), refresh: vi.fn()},
}));

vi.mock('../lib/supabase/browser', () => ({createClient: () => ({auth})}));
vi.mock('../lib/supabase/env', () => ({isSupabaseConfigured: () => true}));
vi.mock('next/navigation', () => ({useRouter: () => router}));

const network = vi.fn(() => {
  throw new Error('Auth component tests must not contact a network service.');
});

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal('fetch', network);
});

afterEach(() => {
  cleanup();
  expect(network).not.toHaveBeenCalled();
  vi.unstubAllGlobals();
});

it('blocks another login while busy, then recovers from an SDK error and permits a successful retry', async () => {
  let complete!: (result: {error: Error | null}) => void;
  auth.signInWithPassword.mockReturnValueOnce(new Promise(resolve => {complete = resolve;}));
  auth.signInWithPassword.mockResolvedValueOnce({error: null});

  render(<AuthForm mode="login"/>);
  const email = screen.getByLabelText('Email address');
  const password = screen.getByPlaceholderText('Enter your password');
  const submit = await screen.findByRole('button', {name: 'Sign in to your workspace'});
  fireEvent.change(email, {target: {value: 'citizen@example.test'}});
  fireEvent.change(password, {target: {value: 'synthetic-password'}});
  fireEvent.click(submit);

  expect(submit).toBeDisabled();
  expect(email).toBeDisabled();
  expect(password).toBeDisabled();
  expect(auth.signInWithPassword).toHaveBeenCalledExactlyOnceWith({
    email: 'citizen@example.test', password: 'synthetic-password',
  });
  // Submit the form directly as well as relying on the disabled button.
  fireEvent.submit(submit.closest('form')!);
  expect(auth.signInWithPassword).toHaveBeenCalledTimes(1);
  expect(router.replace).not.toHaveBeenCalled();

  await act(async () => {complete({error: new Error('Invalid login credentials')});});
  expect(await screen.findByRole('alert')).toHaveTextContent('Invalid login credentials');
  await waitFor(() => expect(submit).toBeEnabled());
  expect(email).toBeEnabled();
  expect(password).toBeEnabled();
  expect(router.refresh).not.toHaveBeenCalled();

  fireEvent.click(submit);
  await waitFor(() => expect(router.replace).toHaveBeenCalledExactlyOnceWith('/dashboard'));
  expect(router.refresh).toHaveBeenCalledTimes(1);
  expect(auth.signInWithPassword).toHaveBeenCalledTimes(2);
  expect(screen.queryByRole('alert')).toBeNull();
});

it('requests recovery on the current origin and acknowledges it without disclosing account existence', async () => {
  auth.resetPasswordForEmail.mockResolvedValue({error: null});
  render(<AuthForm mode="forgot-password"/>);
  fireEvent.change(screen.getByLabelText('Email address'), {target: {value: 'unlisted@example.test'}});
  fireEvent.click(await screen.findByRole('button', {name: 'Send reset link'}));

  const status = await screen.findByRole('status');
  expect(auth.resetPasswordForEmail).toHaveBeenCalledExactlyOnceWith('unlisted@example.test', {
    redirectTo: `${window.location.origin}/api/auth/callback?next=/reset-password`,
  });
  expect(status).toHaveTextContent('If an account matches this email, a reset link has been sent.');
  expect(status).not.toHaveTextContent('unlisted@example.test');
  expect(screen.getByRole('button', {name: 'Send reset link'})).toBeEnabled();
  expect(router.replace).not.toHaveBeenCalled();
  expect(router.refresh).not.toHaveBeenCalled();
  expect(auth.signInWithPassword).not.toHaveBeenCalled();
  expect(auth.updateUser).not.toHaveBeenCalled();
});

it('preserves mismatched password fields and sends no password mutation', async () => {
  render(<AuthForm mode="reset-password"/>);
  const password = screen.getByPlaceholderText('At least 8 characters');
  const confirmation = screen.getByLabelText('Confirm new password');
  fireEvent.change(password, {target: {value: 'synthetic-password'}});
  fireEvent.change(confirmation, {target: {value: 'different-password'}});
  fireEvent.click(await screen.findByRole('button', {name: 'Update password'}));

  expect(await screen.findByRole('alert')).toHaveTextContent('The passwords do not match.');
  expect(password).toHaveValue('synthetic-password');
  expect(confirmation).toHaveValue('different-password');
  expect(screen.getByRole('button', {name: 'Update password'})).toBeEnabled();
  expect(auth.updateUser).not.toHaveBeenCalled();
  expect(auth.signInWithPassword).not.toHaveBeenCalled();
  expect(auth.resetPasswordForEmail).not.toHaveBeenCalled();
  expect(router.replace).not.toHaveBeenCalled();
  expect(router.refresh).not.toHaveBeenCalled();
});
