export type ObservedService='provider'|'storage'|'weather';
export type ObservationCode='OK'|'HTTP_ERROR'|'NETWORK_ERROR'|'INVALID_RESPONSE'|'TIMEOUT'|'RATE_LIMITED';
export function observationCode(error:unknown):ObservationCode {
  const value=error as {status?:number;code?:string;name?:string}|null;
  if(value?.status===429)return 'RATE_LIMITED';
  if(value?.code==='TIMEOUT'||value?.name==='TimeoutError')return 'TIMEOUT';
  if(['INVALID_RESPONSE','RESPONSE_TOO_LARGE','TRUNCATED'].includes(value?.code??''))return 'INVALID_RESPONSE';
  if(value?.status)return 'HTTP_ERROR';
  return 'NETWORK_ERROR';
}
/** Samples transport outcomes, not probes or semantic accuracy. No content is accepted. */
export function createServiceObserver(write:(service:ObservedService,success:boolean,code:ObservationCode)=>Promise<void>,clock=()=>Date.now()) {
  const sent=new Map<ObservedService,{at:number;success:boolean}>();
  return async(service:ObservedService,success:boolean,code:ObservationCode=success?'OK':'NETWORK_ERROR')=>{
    const last=sent.get(service),at=clock();
    if(last&&last.success===success&&at-last.at<60_000)return;
    sent.set(service,{at,success});
    try{await write(service,success,code);}catch{/* Monitoring never changes acceptance or processing authority. */}
  };
}
