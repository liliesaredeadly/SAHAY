// Fixed control-room timezone keeps server-rendered and browser timestamps consistent.
const options={timeZone:'Asia/Kolkata'};
export function formatTime(value:string|Date=new Date()){return new Intl.DateTimeFormat('en-IN',{...options,hour:'2-digit',minute:'2-digit',timeZoneName:'short'}).format(new Date(value));}
export function formatDate(value:string|Date=new Date()){return new Intl.DateTimeFormat('en-IN',{...options,day:'numeric',month:'short',year:'numeric'}).format(new Date(value));}
export function formatTimestamp(value:string|Date){return `${formatDate(value)} · ${formatTime(value)}`;}
