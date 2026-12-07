import type { IntakeInput, Report, ReviewAction } from '../../../packages/core/src/types';
export class ApiError extends Error {
 constructor(message:string, public status:number, public code:string) { super(message); this.name='ApiError'; }
}
export const errorMessage = (error:unknown) => error instanceof Error ? error.message : 'The request could not be completed. Please try again.';
export async function api<T>(path:string, init:RequestInit = {}):Promise<T> {
 const response=await fetch(`/api${path}`,{
  ...init, credentials:'same-origin',
  headers:{...(init.body ? {'Content-Type':'application/json'}:{}),...init.headers},
 });
 const data=await response.json().catch(()=>null) as T & {error?:{code?:string;message?:string}} | null;
 if(!response.ok) throw new ApiError(data?.error?.message || `Request failed (${response.status}). Please try again.`,response.status,data?.error?.code || 'REQUEST_FAILED');
 if(data===null)throw new ApiError('The server returned an unreadable response.',response.status,'INVALID_RESPONSE');
 return data;
}
export async function submitText(input:IntakeInput):Promise<Report> {
 const data=await api<{report:Report}>('/reports',{method:'POST',body:JSON.stringify(input)});return data.report;
}
export async function reviewReport(id:string,action:ReviewAction):Promise<Report> {
 const data=await api<{report:Report}>(`/reports/${encodeURIComponent(id)}/actions`,{method:'POST',body:JSON.stringify(action)});return data.report;
}
export function uploadVideo(input:{file:File;caption:string;reportedLocation:string},onProgress:(percent:number)=>void,signal:AbortSignal):Promise<Report> {
 return new Promise((resolve,reject)=>{
  const xhr=new XMLHttpRequest();
  xhr.open('POST','/api/reports/video'); xhr.withCredentials=true;
  xhr.upload.onprogress=event=>{if(event.lengthComputable)onProgress(Math.round(event.loaded/event.total*100));};
  const abort=()=>xhr.abort();
  signal.addEventListener('abort',abort,{once:true});
  const finish=()=>signal.removeEventListener('abort',abort);
  xhr.onload=()=>{
   finish();
   try {
    const data=JSON.parse(xhr.responseText) as {report:Report;error?:{code:string;message:string}};
    if(xhr.status<200||xhr.status>=300) reject(new ApiError(data.error?.message||'Video upload failed. Please try again.',xhr.status,data.error?.code||'UPLOAD_FAILED'));
    else if(!data.report)reject(new Error('The server did not acknowledge this video. Please try again.'));
    else resolve(data.report);
   }catch{reject(new Error('The upload response could not be read. Please try again.'));}
  };
  xhr.onerror=()=>{finish();reject(new Error('Video upload lost its connection. Please try again.'));};
  xhr.onabort=()=>{finish();reject(new DOMException('Upload cancelled','AbortError'));};
  const body=new FormData();body.append('caption',input.caption);body.append('reportedLocation',input.reportedLocation);body.append('file',input.file);
  if(signal.aborted){finish();reject(new DOMException('Upload cancelled','AbortError'));return;}
  xhr.send(body);
 });
}
