export class ApiError extends Error{constructor(message:string,public status:number,public code:string){super(message);this.name='ApiError';}}
export const errorMessage=(error:unknown)=>error instanceof Error?error.message:'The request could not be completed. Please try again.';
export async function request<T>(path:string,init:RequestInit={}):Promise<T>{
 const deadline=new AbortController();
 const timer=setTimeout(()=>deadline.abort(new ApiError('The request timed out. Check your connection and try again.',408,'REQUEST_TIMEOUT')),20000);
 const signal=init.signal?AbortSignal.any([init.signal,deadline.signal]):deadline.signal;
 try {
 const response=await fetch(path,{...init,signal,credentials:'same-origin',headers:{...(init.body?{'Content-Type':'application/json'}:{}),...init.headers}});
 const data=await response.json().catch(()=>null) as T&{error?:string|{message?:string;code?:string}}|null;
 if(!response.ok){const error=data?.error;throw new ApiError(typeof error==='string'?error:error?.message??`Request failed (${response.status}).`,response.status,typeof error==='object'?error?.code??'REQUEST_FAILED':'REQUEST_FAILED');}
 if(data===null)throw new Error('The server response could not be read.');return data;
 } catch(error){if(signal.aborted)throw signal.reason;throw error;}finally{clearTimeout(timer);}
}
