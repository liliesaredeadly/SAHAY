// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import {afterEach, expect, it, vi} from 'vitest';
import {cleanup, fireEvent, render, screen} from '@testing-library/react';
import {AuthForm} from './auth-form';
import LoginPage from '../app/login/page';
import {NearbyReports} from './nearby-reports';

const {rpc, signUp} = vi.hoisted(() => ({rpc: vi.fn(), signUp: vi.fn()}));
vi.mock('../lib/supabase/browser', () => ({createClient: () => ({rpc, auth: {signUp}})}));
vi.mock('../lib/supabase/env', () => ({isSupabaseConfigured: () => true}));
vi.mock('next/navigation', () => ({useRouter: () => ({replace: vi.fn(), refresh: vi.fn()})}));
vi.mock('./workspace-provider', () => ({useWorkspace: () => ({demo: false, incidents: []})}));

afterEach(() => {cleanup(); vi.clearAllMocks(); vi.unstubAllGlobals();});

it.each(['citizen','control_room'])('sends %s as a workspace request at signup', async workspace => {
  signUp.mockResolvedValue({data:{session:null}, error:null});
  render(<AuthForm mode="register"/>);
  expect(screen.getByRole('radio',{name:/^Citizen/})).toBeChecked();
  if (workspace === 'control_room') fireEvent.click(screen.getByRole('radio',{name:/Control-room staff/}));
  fireEvent.change(screen.getByLabelText('Your name'),{target:{value:'Test user'}});
  fireEvent.change(screen.getByLabelText('Email address'),{target:{value:'sample@example.test'}});
  fireEvent.change(screen.getByPlaceholderText('At least 8 characters'),{target:{value:'example-test-password'}});
  fireEvent.click(screen.getByRole('button',{name:/^Create account/}));
  await screen.findByText(/Check your email/);
  expect(signUp.mock.calls[0][0].options.data).toEqual({display_name:'Test user',registration_workspace:workspace});
});

it('asks for location on click and sends only rounded coordinates to the nearby lookup', async () => {
  const getCurrentPosition = vi.fn(success => success({coords:{latitude:22.59471,longitude:88.36779}}));
  vi.stubGlobal('navigator',{geolocation:{getCurrentPosition}});
  rpc.mockReturnValue({abortSignal: async () => ({data:[{category:'flood',severity:'S2',distance_band:5}]})});
  render(<NearbyReports/>);
  expect(getCurrentPosition).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button',{name:'Use my location'}));
  await screen.findByText('Flood report');
  expect(screen.getByText('2–5 km away')).toBeVisible();
  expect(rpc).toHaveBeenCalledWith('nearby_citizen_reports',{p_latitude:22.59,p_longitude:88.37});
});

it('keeps a denied location request separate from an empty result', async () => {
  vi.stubGlobal('navigator',{geolocation:{getCurrentPosition: (_ok:unknown,fail:Function)=>fail({code:1})}});
  render(<NearbyReports/>);
  fireEvent.click(screen.getByRole('button',{name:'Use my location'}));
  expect(await screen.findByRole('alert')).toHaveTextContent('Location access is off');
  expect(rpc).not.toHaveBeenCalled();
  expect(screen.queryByText(/No verified active reports/)).toBeNull();
});


it('explains a failed authentication callback with an accessible alert', async () => {
  render(await LoginPage({searchParams: Promise.resolve({error: 'auth_callback'})}));
  expect(screen.getByRole('alert')).toHaveTextContent(/link could not be verified/i);
  expect(screen.getByRole('link', {name: 'Forgot password?'})).toBeVisible();
});

it.each([undefined, 'untrusted-provider-details', ['auth_callback', 'untrusted-provider-details']])('does not display arbitrary authentication query errors: %s', async error => {
  render(await LoginPage({searchParams: Promise.resolve({error})}));
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.queryByText(/untrusted-provider-details/)).toBeNull();
});
