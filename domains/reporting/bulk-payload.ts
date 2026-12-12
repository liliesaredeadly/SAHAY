import type {LanguagePreference} from './regions';

// Stay below the deployment platform's default request-body ceiling.
export const MAX_BULK_BODY_BYTES=4_000_000;
export const BULK_BODY_TOO_LARGE='This batch is too large. Submit a smaller batch; your draft is preserved.';

/** Check the exact JSON that fetch will transmit, including UTF-8 and escapes. */
export function serializeBulkRequest(input:{messages:readonly string[]}&LanguagePreference){
 const body=JSON.stringify(input);
 if(new TextEncoder().encode(body).byteLength>MAX_BULK_BODY_BYTES)throw new Error(BULK_BODY_TOO_LARGE);
 return body;
}
