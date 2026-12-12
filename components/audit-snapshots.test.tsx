// @vitest-environment jsdom
import {cleanup,fireEvent,render,screen,within} from '@testing-library/react';
import {afterEach,expect,it} from 'vitest';
import {demoIncidents,demoProfile} from '../lib/demo';
import {IncidentDetail} from './incident-detail';
afterEach(cleanup);
it('shows the recorded actor, time and before/after values without inventing history for older events',async()=>{
 Object.defineProperties(HTMLDialogElement.prototype,{showModal:{configurable:true,value:function(this:HTMLDialogElement){this.open=true;}},close:{configurable:true,value:function(this:HTMLDialogElement){this.open=false;}}});
 const recorded={id:'snapshot',incidentId:'incident',actorId:'12345678-0000-4000-8000-000000000001',actorRole:'operator' as const,action:'incident_state_changed',notes:null,createdAt:'2026-12-12T00:00:00Z',detail:{previous_status:'active',status:'resolved',previous_verification_status:'needs_verification',verification_status:'confirmed',previous_severity:null,severity:'S2',previous_affected_people:null,affected_people:14,previous_version:4,version:5,changed_fields:['status','verification_status','severity','affected_people']}};
 const needEvent={...recorded,id:'need-snapshot',action:'need_state_changed',detail:{previous_status:'OPEN',status:'IN_PROGRESS',previous_urgency:null,urgency:'U1',need_domain:'medical',previous_version:2,version:3,changed_fields:['status','urgency']}};
 render(<IncidentDetail incident={demoIncidents[0]} profile={demoProfile} demo onAction={async()=>{}} onNeed={async()=>{}} onAuditPage={async()=>({entries:[recorded,needEvent,{id:'legacy',incidentId:'incident',actorId:null,action:'confirm',notes:'Historical reason kept',createdAt:'2026-12-11T00:00:00Z'}],nextCursor:null})}/>);
 fireEvent.click(screen.getByRole('button',{name:'Audit history'}));await screen.findByText('Incident State Changed');
 const event=screen.getByText('Incident State Changed').closest('li')!;expect(within(event).getByText('Operator · 12345678')).toBeTruthy();expect(event.querySelector('time')?.getAttribute('datetime')).toBe('2026-12-12T00:00:00Z');
 for(const text of ['Status: Active → Resolved','Verification: Needs verification → Confirmed','Severity: Unknown → S2 · Urgent','Affected people: Unknown → 14','Version: 4 → 5'])expect(within(event).getByText(text)).toBeTruthy();
 expect(within(event).getByText('Changed fields: Status, Verification, Severity, Affected people')).toBeTruthy();
 const need=screen.getByText('Need State Changed').closest('li')!;for(const text of ['Status: Open → In progress','Urgency: Unknown → U1 · Critical','Need Domain: Medical'])expect(within(need).getByText(text)).toBeTruthy();
 const legacy=screen.getByText('Historical reason kept').closest('li')!;expect(legacy.textContent).not.toContain('→');expect(screen.getByText('Before-and-after values are shown only when they were recorded. Older events retain their original notes and metadata.')).toBeTruthy();
});
