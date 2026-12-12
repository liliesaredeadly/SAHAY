'use client';

import {useCallback, useEffect, useState} from 'react';
import {createClient} from '../lib/supabase/browser';
import {Button} from './ui/button';
import {Card} from './ui/card';

interface Applicant {id: string; display_name: string;}

export function StaffRequests() {
  const [requests, setRequests] = useState<Applicant[]>([]);
  const [notes, setNotes] = useState<Record<string,string>>({});
  const [busy, setBusy] = useState(true);
  const [message, setMessage] = useState('');
  const load = useCallback(async () => {
    setBusy(true);
    try {
      const {data,error} = await createClient().from('profiles').select('id,display_name')
        .eq('role','citizen').not('control_room_requested_at','is',null)
        .order('control_room_requested_at').order('id').limit(20);
      if (error) throw error;
      setRequests(data ?? []);
    } catch {
      setMessage('Requests could not be loaded. Refresh to try again.');
    } finally {setBusy(false);}
  }, []);
  useEffect(() => {void load();}, [load]);

  async function approve(id: string) {
    setBusy(true);
    setMessage('');
    try {
      const {error} = await createClient().rpc('approve_control_room_request', {
        p_user_id: id, p_notes: notes[id]?.trim(),
      });
      if (error) throw error;
      setMessage('Operator access granted.');
      await load();
    } catch {
      setMessage('Approval could not be saved. Refresh the requests and try again.');
      setBusy(false);
    }
  }
  return <Card className="info-panel" aria-labelledby="staff-requests-heading">
    <h3 id="staff-requests-heading">Control-room access requests</h3>
    <p>Verify the applicant’s identity with your control room before granting operator access.</p>
    <Button variant="outline" disabled={busy} onClick={() => {setMessage(''); void load();}}>Refresh requests</Button>
    <p role="status">{message || (busy ? 'Loading…' : requests.length ? '' : 'No pending requests.')}</p>
    {requests.map(person => <form key={person.id} onSubmit={event => {event.preventDefault(); void approve(person.id);}}>
      <h4>{person.display_name}</h4><p>Account ID <code>{person.id}</code></p>
      <label className="field-label">Verification note
        <input className="ui-input" required maxLength={500} value={notes[person.id] ?? ''} disabled={busy}
          onChange={event => setNotes({...notes,[person.id]:event.target.value})}/>
      </label>
      <Button type="submit" disabled={busy || !notes[person.id]?.trim()}>Grant operator access</Button>
    </form>)}
  </Card>;
}
