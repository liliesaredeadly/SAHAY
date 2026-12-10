// Only machine-generated metadata belongs in logs. Source text, URLs, provider
// payloads, exceptions and user/worker credentials never enter this interface.
type LogEvent = 'worker_started'|'worker_stopped'|'worker_start_failed'|'queue_unavailable'|
  'queue_recovered'|'pulse_unavailable'|'pulse_recovered'|'job_started'|'job_write_failed'|'api_failure';
type LogFields = {jobId?:string;generation?:number;status?:number;reference?:string;concurrency?:number};

export function logEvent(event:LogEvent,fields:LogFields={},level:'info'|'error'='info') {
  const entry = JSON.stringify({at:new Date().toISOString(),level,event,...fields});
  if (level==='error') console.error(entry); else console.info(entry);
}
