// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import {afterEach,expect,it} from 'vitest';
import {cleanup,fireEvent,render,screen,within} from '@testing-library/react';
import {demoIncidents} from '../lib/demo';
import type {OperationalStats} from '../hooks/operational-stats';
import {OperationalOverview} from './operational-overview';
afterEach(cleanup);
const globalStats:OperationalStats={total:6000,totalReported:12400,active:5400,critical:850,awaitingVerification:2100,unassessed:200,openNeeds:17250,resolved:600,severity:{S0:40,S1:810,S2:2000,S3:1500,S4:1000,unknown:650},disasters:{flood:3900,fire:900,unknown:1200},needs:{rescue_evacuation:1250,medical:3200,food_water:7500}};
const countIn=(name:string)=>within(screen.getByRole('group',{name}));
it('uses global RPC metrics and distributions rather than counts from the loaded incident page',()=>{
 render(<OperationalOverview stats={globalStats} incidents={demoIncidents.slice(0,1)} demo={false} loading={false}/>);
 expect(countIn('Reports received').getByText('12,400')).toBeInTheDocument();
 expect(countIn('Active incidents').getByText('5,400')).toBeInTheDocument();
 expect(countIn('Critical incidents').getByText('850')).toBeInTheDocument();
 expect(countIn('Need verification').getByText('2,100')).toBeInTheDocument();
 expect(countIn('Awaiting assistance').getByText('17,250')).toBeInTheDocument();
 expect(countIn('Resolved incidents').getByText('600')).toBeInTheDocument();
 fireEvent.click(screen.getByText('Operational overview'));
 expect(within(screen.getByRole('list',{name:'Incident priority distribution'})).getByText('40')).toBeInTheDocument();
 expect(within(screen.getByRole('list',{name:'Disaster domain distribution'})).getByText('3,900')).toBeInTheDocument();
 expect(within(screen.getByRole('list',{name:'Humanitarian need distribution'})).getByText('7,500')).toBeInTheDocument();
 expect(screen.getByText(/All records you can access/)).toBeInTheDocument();
});
it('does not fabricate zero or loaded-page counts when global statistics are missing',()=>{
 render(<OperationalOverview stats={null} incidents={demoIncidents} demo={false} loading={false}/>);
 const metrics=within(screen.getByRole('region',{name:'Dashboard metrics'}));
 expect(metrics.getAllByText('—')).toHaveLength(6);
 expect(metrics.queryByText('0')).not.toBeInTheDocument();
 expect(metrics.queryByText(String(demoIncidents.length))).not.toBeInTheDocument();
 fireEvent.click(screen.getByText('Operational overview'));
 expect(screen.getAllByText('Statistics unavailable')).toHaveLength(3);
});
it('shows placeholders while the initial global statistics query is loading',()=>{
 render(<OperationalOverview stats={globalStats} incidents={demoIncidents} demo={false} loading/>);
 expect(within(screen.getByRole('region',{name:'Dashboard metrics'})).getAllByText('—')).toHaveLength(6);
 expect(screen.queryByText('12,400')).not.toBeInTheDocument();
});
it('labels demo derivation and counts all supplied browser-session scenarios independently of live stats',()=>{
 render(<OperationalOverview stats={globalStats} incidents={demoIncidents} demo loading={false}/>);
 expect(countIn('Reports received').getByText('6')).toBeInTheDocument();
 expect(countIn('Active incidents').getByText('6')).toBeInTheDocument();
 expect(screen.queryByText('12,400')).not.toBeInTheDocument();
 expect(screen.getByText(/Synthetic · All browser-session scenarios/)).toBeInTheDocument();
});
