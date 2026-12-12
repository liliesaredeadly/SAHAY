import type {Incident,HumanitarianNeed} from '../../types/domain';
import {maskPii} from '../../lib/security/pii';
import {HttpError} from '../../lib/security/http';
import {REVIEW_RESPONSE_BYTES} from './payload';
export type ExportIncident=Pick<Incident,'id'|'title'|'severity'|'status'|'verificationStatus'|'createdAt'|'updatedAt'>&{needs:Pick<HumanitarianNeed,'domain'|'status'>[]};
function cell(value:unknown){let text=String(value??'');if(/^[\s\u0000-\u001f]*[=+@-]/.test(text))text="'"+text;return '"'+text.replaceAll('"','""')+'"';}
export function exportCsv(incidents:ExportIncident[],maxBytes=REVIEW_RESPONSE_BYTES){
 const lines:string[]=[];let bytes=0;
 const append=(row:unknown[])=>{const line=row.map(cell).join(',')+'\r\n';bytes+=Buffer.byteLength(line,'utf8');if(bytes>maxBytes)throw new HttpError(400,'Narrow the filters to export less than 4 MB. No partial export was created.');lines.push(line);};
 append(['Incident ID','Title','Severity','Status','Verification','Needs','Reported at','Updated at']);
 for(const i of incidents)append([i.id,maskPii(i.title),i.severity??'Unknown',i.status,i.verificationStatus,i.needs.map(n=>`${n.domain}:${n.status}`).join('; '),i.createdAt,i.updatedAt]);
 return lines.join('');
}
