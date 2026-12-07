import {createHash} from 'node:crypto';
/** Stable retry identity; identical messages at distinct batch positions remain distinct sources. */
export function bulkItemKey(batch:string,index:number,text:string){let hex=createHash('sha256').update('sahay-bulk-v1\0'+batch+'\0'+index+'\0'+text).digest('hex').slice(0,32);hex=hex.slice(0,12)+'5'+hex.slice(13,16)+'89ab'[parseInt(hex[16],16)&3]+hex.slice(17);return `${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20)}`;}
