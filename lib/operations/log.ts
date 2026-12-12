import {ProviderError} from '../../packages/core/src/provider';

// Only machine-generated metadata is serialized. Source text, URLs, provider
// payloads, exception details and user/worker credentials never enter logs.

const providerCodes=['NOT_CONFIGURED','INVALID_CONFIG','INVALID_INPUT','UNSUPPORTED_MEDIA','UPSTREAM_ERROR',
  'INVALID_RESPONSE','REFUSED','TRUNCATED','ABORTED','TIMEOUT','NETWORK_ERROR','RESPONSE_TOO_LARGE'] as const;
type ProviderCode=typeof providerCodes[number]|'UNKNOWN_ERROR';
type AiFailureContext={jobId:string;generation:number;stage:'extraction'|'translation';hasImages:boolean};
type LogEvent = 'worker_started'|'worker_stopped'|'worker_start_failed'|'queue_unavailable'|
  'queue_recovered'|'pulse_unavailable'|'pulse_recovered'|'job_started'|'job_write_failed'|'api_failure'|'ai_request_failed'|
  'processed_media_cleanup_failed';
type LogFields = {jobId?:string;generation?:number;status?:number;reference?:string;concurrency?:number;
  code?:ProviderCode;retryable?:boolean;stage?:AiFailureContext['stage'];hasImages?:boolean};

export function logEvent(event:LogEvent,fields:LogFields={},level:'info'|'error'='info') {
  const entry = JSON.stringify({at:new Date().toISOString(),level,event,...fields});
  if (level==='error') console.error(entry); else console.info(entry);
}

export function logAiFailure(error:unknown,context:AiFailureContext) {
  if(!(error instanceof ProviderError))return;
  const code=providerCodes.find(value=>value===error.code)??'UNKNOWN_ERROR';
  const status=typeof error.status==='number'&&Number.isInteger(error.status)&&error.status>=100&&error.status<=599
    ?error.status:undefined;
  logEvent('ai_request_failed',{jobId:context.jobId,generation:context.generation,stage:context.stage,
    hasImages:context.hasImages===true,code,status,retryable:error.retryable===true},'error');
}
