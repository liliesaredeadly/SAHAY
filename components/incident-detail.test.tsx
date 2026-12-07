// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach,expect,it,vi } from 'vitest';
import { cleanup,fireEvent,render,screen,within } from '@testing-library/react';
import type { Incident,Profile } from '../types/domain';
import { IncidentDetail } from './incident-detail';
const operator:Profile={id:'op',displayName:'Operator',role:'operator'};
const incident:Incident={id:'incident-1',title:'Source needs review',disasterDomain:null,severity:null,verificationStatus:'needs_verification',status:'active',reportedLocation:null,locationVerified:false,latitude:null,longitude:null,affectedPeople:null,injuries:null,confidence:null,explanation:'Unassessed source',flags:[],needs:[{id:'need-1',incidentId:'incident-1',domain:'rescue_evacuation',title:'Rescue request',urgency:null,confidence:null,explanation:'Source requires assessment',evidence:[],status:'OPEN',version:3,updatedAt:'2026-12-07T10:00:00Z',resolutionNotes:null}],reports:[{id:'report-1',incidentId:'incident-1',originalText:'Water rising. Please help.',reportedLocation:null,createdAt:'2026-12-07T10:00:00Z',channel:'web',processingStatus:'queued',language:[],normalizedText:null,media:[],error:null}],suggestions:[],evidence:[],duplicateCandidateIds:[],createdAt:'2026-12-07T10:00:00Z',updatedAt:'2026-12-07T10:00:00Z',version:4};
afterEach(cleanup);
const panel=(patch:Partial<Incident>={},profile=operator)=>{const onAction=vi.fn().mockResolvedValue(undefined),onNeed=vi.fn().mockResolvedValue(undefined);render(<IncidentDetail incident={{...incident,...patch}} profile={profile} onAction={onAction} onNeed={onNeed}/>);return {onAction,onNeed};};
it('preserves unknown facts and disables confirmation for unassessed severity',()=>{
 panel();
 expect(within(screen.getByRole('region',{name:'Incident facts'})).getAllByText('Unknown').length).toBeGreaterThanOrEqual(3);
 expect(screen.getByRole('button',{name:'Confirm assessment'})).toBeDisabled();
 expect(screen.getAllByText('Unassessed').length).toBeGreaterThanOrEqual(1);
});
it('keeps original reported place apart from an operator assessment place',()=>{
 panel({reportedLocation:'Operator shelter',reports:[{...incident.reports[0],reportedLocation:'Original school'}]});
 const original=screen.getByRole('region',{name:'Original sources'});
 expect(within(original).getByText('Original school')).toBeInTheDocument();
 expect(within(original).queryByText('Operator shelter')).not.toBeInTheDocument();
 expect(within(screen.getByRole('region',{name:'Incident facts'})).getByText('Operator shelter')).toBeInTheDocument();
});
it('requires resolution notes and sends the independent need version',()=>{
 const {onNeed}=panel({severity:'S1',needs:[{...incident.needs[0],urgency:'U0'}]});
 fireEvent.change(screen.getByLabelText('Status for Rescue request'),{target:{value:'RESOLVED'}});
 expect(screen.getByRole('button',{name:'Update Rescue request'})).toBeDisabled();
 fireEvent.change(screen.getByLabelText('Notes for Rescue request'),{target:{value:'Synthetic exercise complete; operator checked all people.'}});
 fireEvent.click(screen.getByRole('button',{name:'Update Rescue request'}));
 expect(onNeed).toHaveBeenCalledWith('need-1',3,'RESOLVED','Synthetic exercise complete; operator checked all people.');
});
it('shows urgency separately from severity and prevents a field viewer from changing needs',()=>{
 panel({severity:'S2',needs:[{...incident.needs[0],urgency:'U0'}]},{...operator,role:'field_viewer'});
 expect(screen.getByText('U0 · Immediate danger')).toBeInTheDocument();
 expect(screen.getByText('S2 · Urgent')).toBeInTheDocument();
 expect(screen.getByLabelText('Status for Rescue request')).toBeDisabled();
 expect(screen.getByRole('button',{name:'Edit assessment'})).toBeDisabled();
});
it('names the exact attachment and timestamp for visual source evidence',()=>{
 panel({reports:[{...incident.reports[0],media:[{id:'asset-two',reportId:'report-1',kind:'video',status:'processing',filename:'clip-two.mp4',mime:'video/mp4',bytes:1000,durationSeconds:10,playbackUrl:null,transcript:null,error:null}]}],evidence:[{field:'visual_observation',quote:'Water is visible',source:'video',atSeconds:2,mediaId:'asset-two'}]});
 expect(screen.getByText(/clip-two.mp4 · 2s/)).toBeInTheDocument();
});
it('makes linked child sources read-only so they cannot acquire hidden operational needs',()=>{
 panel({canonicalIncidentId:'canonical-1',severity:'S1'});
 expect(screen.getByText(/Linked source/)).toBeInTheDocument();
 expect(screen.getByRole('button',{name:'Edit assessment'})).toBeDisabled();
 expect(screen.getByLabelText('Status for Rescue request')).toBeDisabled();
});
