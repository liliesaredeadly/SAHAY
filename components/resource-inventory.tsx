'use client';
import {useEffect,useState,type FormEvent} from 'react';
import {NEED_DOMAINS} from '../types/domain';
import {resourceKinds,type ResponseResource} from '../domains/review/resources';
import {ApiError,errorMessage,request} from '../hooks/api';
import {formatTimestamp} from '../lib/dates';
import {needNames,humanise} from './domain-format';
import {Button} from './ui/button';
import {Input} from './ui/input';
import {Modal} from './modal';
import {Card} from './ui/card';
import {OperationsAudit} from './operations-audit';
import styles from './resource-inventory.module.css';

export function ResourceInventory() {
  const [page,setPage] = useState(0), [refresh,setRefresh] = useState(0);
  const [items,setItems] = useState<ResponseResource[]>([]), [more,setMore] = useState(false), [loading,setLoading] = useState(true);
  const [editor,setEditor] = useState<'new'|ResponseResource|null>(null), [busy,setBusy] = useState(false);
  const [error,setError] = useState(''), [formError,setFormError] = useState(''), [notice,setNotice] = useState('');
  const [conflict,setConflict]=useState(false);
  useEffect(()=>{
    const abort = new AbortController();
    setLoading(true); setError('');
    request<{resources:ResponseResource[];hasMore:boolean}>(`/api/operational/resources?page=${page}`,{signal:abort.signal})
      .then(data=>{if (!abort.signal.aborted) {setItems(data.resources);setMore(data.hasMore);}})
      .catch(cause=>{if (!abort.signal.aborted) setError(errorMessage(cause));})
      .finally(()=>{if (!abort.signal.aborted) setLoading(false);});
    return ()=>abort.abort();
  },[page,refresh]);
  function edit(value:'new'|ResponseResource) {setEditor(value);setFormError('');setNotice('');setConflict(false);}
  async function useLatest(){if(!editor||editor==='new')return;setBusy(true);try{const data=await request<{resource:ResponseResource}>('/api/operational/resources?id='+editor.id);setEditor(data.resource);setConflict(false);setFormError('Latest capacity and reservations loaded. Your draft is preserved; check it before saving.');}catch(cause){setFormError(errorMessage(cause));}finally{setBusy(false);}}
  async function save(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !editor) return;
    const fields = new FormData(event.currentTarget);
    const common = {capacity:Number(fields.get('capacity')),notes:fields.get('notes')};
    const body = editor==='new'?{mode:'create',...common,name:fields.get('name'),kind:fields.get('kind'),
      needDomain:fields.get('needDomain'),base:fields.get('base'),unit:fields.get('unit')}:
      {mode:'update',id:editor.id,version:editor.version,...common};
    setBusy(true);setFormError('');
    try {
      await request('/api/operational/resources',{method:'POST',body:JSON.stringify(body)});
      setEditor(null);setNotice('Inventory recorded.');setRefresh(n=>n+1);
    } catch(cause) {setFormError(errorMessage(cause));setConflict(cause instanceof ApiError&&cause.status===409);setRefresh(n=>n+1);}
    finally {setBusy(false);}
  }
  return <>
    <div className="page-heading"><div><h1>Resource inventory</h1><p>Record the teams, equipment and supplies available to the control room.</p></div>
      <Button onClick={()=>edit('new')}>Add resource</Button></div>
    <Card className="info-panel">
      <div className={styles.heading}><h2>Recorded capacity</h2><OperationsAudit label="All capacity history"/>
        <Button size="sm" variant="outline" disabled={loading} onClick={()=>setRefresh(n=>n+1)}>Refresh inventory</Button></div>
      {notice&&<p role="status">{notice}</p>}
      {loading?<p role="status">Loading resources…</p>:error?<p role="alert">{error}</p>:items.length===0?<p>No resources have been recorded. Add the first resource with its checked capacity and base.</p>:
        <div className={styles.scroll}><table className={styles.table}><caption className="sr-only">Staff-recorded availability by resource and base</caption>
          <thead><tr><th>Resource</th><th>Base</th><th>Capacity</th><th>Reserved</th><th>Available</th><th>Checked</th><th><span className="sr-only">Actions</span></th></tr></thead>
          <tbody>{items.map(item=><tr key={item.id}><th scope="row">{item.name}<small>{humanise(item.kind)} · {needNames[item.need_domain]}</small></th>
            <td>{item.base}</td><td>{item.capacity} {item.unit}</td><td>{item.reserved}</td><td><strong>{item.available}</strong></td>
            <td>{formatTimestamp(item.checked_at)}</td><td><Button size="sm" variant="outline" onClick={()=>edit(item)} aria-label={'Update capacity for '+item.name}>Update capacity</Button><OperationsAudit resourceId={item.id}/></td></tr>)}</tbody>
        </table></div>}
      {(page>0||more)&&<div className={styles.heading}><Button size="sm" disabled={loading||page===0} variant="outline" onClick={()=>setPage(n=>n-1)}>Previous page</Button>
        <span>Page {page+1}</span><Button size="sm" disabled={loading||!more} variant="outline" onClick={()=>setPage(n=>n+1)}>Next page</Button></div>}
    </Card>
    {editor&&<Modal title={editor==='new'?'Add resource':'Update capacity · '+editor.name} onClose={()=>{if(!busy)setEditor(null);}}>
      <form onSubmit={save}><div className="modal-content">
        {editor==='new'&&<>
          <label className="field-label">Resource or team name<Input name="name" required maxLength={120}/></label>
          <div className="field-grid"><label className="field-label">Kind<select name="kind" className="select-input">{resourceKinds.map(kind=><option key={kind} value={kind}>{humanise(kind)}</option>)}</select></label>
            <label className="field-label">Need supported<select name="needDomain" className="select-input">{NEED_DOMAINS.map(domain=><option key={domain} value={domain}>{needNames[domain]}</option>)}</select></label></div>
          <label className="field-label">Base or storage location<Input name="base" required maxLength={160}/></label>
          <label className="field-label">Unit of measure<Input name="unit" placeholder="e.g. teams, boats, litres" required maxLength={40}/></label>
        </>}
        <label className="field-label">Total usable capacity{editor!=='new'?' ('+editor.unit+')':''}
          <Input type="number" name="capacity" min={editor==='new'?0:editor.reserved} max={1000000} step={1} defaultValue={editor==='new'?'':editor.capacity} required/></label>
        {editor!=='new'&&<p className="detail-note">Active reservations currently hold {editor.reserved} {editor.unit}.</p>}
        <label className="field-label">Capacity check notes<textarea className="text-area" name="notes" minLength={3} maxLength={2000} required placeholder="How and when was this capacity checked?"/></label>
        {formError&&<p role="alert">{formError}</p>}{conflict&&<Button type="button" variant="outline" disabled={busy} onClick={()=>void useLatest()}>Load latest capacity and keep draft</Button>}
      </div><div className="modal-footer"><Button type="button" variant="outline" disabled={busy} onClick={()=>setEditor(null)}>Cancel</Button>
        <Button type="submit" disabled={busy||conflict}>{busy?'Saving…':'Save capacity'}</Button></div></form>
    </Modal>}
  </>;
}
