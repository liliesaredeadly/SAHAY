// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import {afterEach, expect, it, vi} from 'vitest';
import {cleanup, fireEvent, render, screen} from '@testing-library/react';
import {demoIncidents} from '../lib/demo';
import {ReportLanguageViews} from './report-languages';

afterEach(() => {cleanup(); vi.unstubAllGlobals();});

it('loads only the opened source through the authenticated endpoint and lets the operator retry', async () => {
  const original=demoIncidents[0].reports[0];
  const fetcher=vi.fn()
    .mockResolvedValueOnce(new Response('{}',{status:503}))
    .mockResolvedValueOnce(Response.json({translations:{...original.translations,provenance:'machine'}}));
  vi.stubGlobal('fetch',fetcher);
  render(<ReportLanguageViews report={{...original,translations:null}} demo={false}/>);
  expect(fetcher).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('Read translations'));
  await screen.findByRole('alert');
  fireEvent.click(screen.getByRole('button',{name:'Retry'}));
  expect(await screen.findByText(/স্কুলের কাছে/)).toHaveAttribute('lang','bn');
  expect(fetcher.mock.calls[0][0]).toBe('/api/reports/'+original.id+'/translations');
});
