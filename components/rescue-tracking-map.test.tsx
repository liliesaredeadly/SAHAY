// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import {act, cleanup, fireEvent, render, screen} from '@testing-library/react';
import type {ReactNode} from 'react';
import {afterEach, expect, it, vi} from 'vitest';
import type {RescuePoint} from '../types/rescue-tracking';
import RescueTrackingMap from './rescue-tracking-map';

const mocks = vi.hoisted(() => ({
  map: {fitBounds: vi.fn(), getContainer: () => document.createElement('div')},
  errors: [] as (() => void)[], move: () => {}, tiles: vi.fn(), circle: vi.fn(),
}));
vi.mock('react-leaflet', () => ({
  MapContainer: ({children}: {children: ReactNode}) => <div>{children}</div>,
  TileLayer: (props: {eventHandlers: {tileerror: () => void}}) => {
    mocks.tiles(props); mocks.errors.push(props.eventHandlers.tileerror); return null;
  },
  useMapEvents: ({movestart}: {movestart: () => void}) => {mocks.move = movestart; return mocks.map;},
  Circle: (props: unknown) => {mocks.circle(props); return null;},
  CircleMarker: ({children}: {children: ReactNode}) => children,
  Tooltip: ({children}: {children: ReactNode}) => <span>{children}</span>,
}));

const point: RescuePoint = {latitude: 10, longitude: 20, accuracy: 9, sessionId: null,
  startedAt: '2026-12-11T10:00:00Z', capturedAt: '2026-12-11T10:00:05Z',
  receivedAt: '2026-12-11T10:00:06Z', expiresAt: '2026-12-11T10:15:00Z'};
const props = {team: point, victim: null, destination: {latitude: 11, longitude: 21, label: 'School'}, teamName: 'River Team'};
afterEach(() => {cleanup(); vi.clearAllMocks(); mocks.errors.length = 0;});

it('uses attributed canonical OSM tiles, origin referrers, accuracy circles and a retry control', () => {
  render(<RescueTrackingMap {...props}/>);
  expect(mocks.tiles).toHaveBeenCalledWith(expect.objectContaining({referrerPolicy: 'origin',
    url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', attribution: expect.stringContaining('www.openstreetmap.org/copyright')}));
  expect(mocks.circle).toHaveBeenCalledWith(expect.objectContaining({radius: 9, center: [10, 20]}));
  expect(screen.getByText('Incident destination')).toBeVisible();
  act(() => mocks.errors.at(-1)!());
  expect(screen.getByRole('status')).toHaveTextContent('Map tiles could not load');
  fireEvent.click(screen.getByRole('button', {name: 'Retry tiles'}));
  expect(screen.queryByRole('status')).toBeNull();
  expect(mocks.tiles.mock.calls.length).toBeGreaterThan(1);
});

it('preserves a deliberate pan through updates and supports explicit recenter and follow', () => {
  window.matchMedia = vi.fn().mockReturnValue({matches: true});
  const {rerender} = render(<RescueTrackingMap {...props}/>);
  expect(mocks.map.fitBounds).toHaveBeenCalledTimes(1);
  act(() => mocks.move());
  const follow = screen.getByRole('button', {name: 'Follow locations'});
  expect(follow).toHaveAttribute('aria-pressed', 'false');
  rerender(<RescueTrackingMap {...props} team={{...point, latitude: 12, capturedAt: '2026-12-11T10:00:15Z'}}/>);
  expect(mocks.map.fitBounds).toHaveBeenCalledTimes(1);
  expect(mocks.circle).toHaveBeenLastCalledWith(expect.objectContaining({center: [12, 20]}));
  fireEvent.click(screen.getByRole('button', {name: 'Recenter map'}));
  expect(mocks.map.fitBounds).toHaveBeenCalledTimes(2);
  fireEvent.click(follow);
  expect(follow).toHaveAttribute('aria-pressed', 'true');
});
